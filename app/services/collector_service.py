"""Collector service — orchestrates all data source collectors."""

import asyncio

import structlog
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.collectors.base import BaseCollector, CollectorResult
from app.collectors.github import GitHubCollector
from app.collectors.hackernews import HackerNewsCollector
from app.collectors.producthunt import ProductHuntCollector
from app.collectors.reddit import RedditCollector
from app.collectors.website import WebsiteCollector
from app.models.collected_data import CollectedData
from app.models.competitor import Competitor

logger = structlog.get_logger()

# How many competitors are collected concurrently (each runs all its collectors in parallel)
MAX_CONCURRENT_COMPETITORS = 3


class CollectorService:
    """Orchestrates data collection from all sources for all active competitors.

    Manages collector lifecycle (setup/teardown) and persists collected data.
    Network collection runs concurrently; persistence is sequential because an
    AsyncSession must not be used from several tasks at once.
    Deduplicates by content_hash — if identical content was already collected,
    it is skipped.
    """

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self._collectors: list[BaseCollector] = [
            WebsiteCollector(),
            GitHubCollector(),
            ProductHuntCollector(),
            HackerNewsCollector(),
            RedditCollector(),
        ]

    async def collect_all(self) -> dict:
        """Run all collectors for all active competitors.

        Returns:
            Summary dict with counts per source.
        """
        # Fetch active competitors
        result = await self.session.execute(
            select(Competitor).where(Competitor.is_active.is_(True))
        )
        competitors = result.scalars().all()

        if not competitors:
            logger.warning("No active competitors found — skipping collection")
            return {"status": "no_competitors", "total": 0}

        logger.info(f"Starting collection for {len(competitors)} competitors")

        summary = {
            "status": "completed",
            "competitors": {},
            "total_items": 0,
            "total_errors": 0,
            "setup_errors": {},
        }

        # Setup all collectors; those that fail to set up are skipped for this run
        collectors: list[BaseCollector] = []
        for collector in self._collectors:
            try:
                await collector.setup()
                collectors.append(collector)
            except Exception as e:
                logger.error(f"Failed to setup {collector.source_name}: {e}")
                summary["setup_errors"][collector.source_name] = str(e)
                summary["total_errors"] += 1

        try:
            semaphore = asyncio.Semaphore(MAX_CONCURRENT_COMPETITORS)

            async def collect_competitor(competitor: Competitor):
                async with semaphore:
                    outcomes = await asyncio.gather(
                        *(self._run_collector(c, competitor) for c in collectors)
                    )
                return competitor, outcomes

            gathered = await asyncio.gather(*(collect_competitor(c) for c in competitors))
        finally:
            # Teardown all collectors, even if collection crashed
            for collector in collectors:
                try:
                    await collector.teardown()
                except Exception as e:
                    logger.error(f"Failed to teardown {collector.source_name}: {e}")

        # Persist sequentially
        for competitor, outcomes in gathered:
            comp_summary = {"items": 0, "errors": 0, "sources": {}}

            for collector, outcome in zip(collectors, outcomes):
                if isinstance(outcome, Exception):
                    comp_summary["errors"] += 1
                    comp_summary["sources"][collector.source_name] = {"error": str(outcome)}
                    continue

                saved = await self._save_items(competitor, outcome)
                comp_summary["sources"][collector.source_name] = {
                    "collected": outcome.success_count,
                    "saved": saved,
                    "errors": outcome.error_count,
                }
                comp_summary["items"] += saved
                comp_summary["errors"] += outcome.error_count

            summary["competitors"][competitor.name] = comp_summary
            summary["total_items"] += comp_summary["items"]
            summary["total_errors"] += comp_summary["errors"]

        await self.session.commit()

        logger.info(
            "Collection completed",
            total_items=summary["total_items"],
            total_errors=summary["total_errors"],
        )
        return summary

    @staticmethod
    async def _run_collector(
        collector: BaseCollector, competitor: Competitor
    ) -> CollectorResult | Exception:
        """Run one collector, returning the exception instead of raising it."""
        try:
            return await collector.robust_collect(competitor)
        except Exception as e:
            logger.error(f"Collector {collector.source_name} failed for {competitor.name}: {e}")
            return e

    async def _save_items(self, competitor: Competitor, result: CollectorResult) -> int:
        """Save collected items to DB, skipping duplicates by content_hash.

        Existing hashes are fetched with a single query instead of one per item.
        """
        if not result.items:
            return 0

        hashes = {item.content_hash for item in result.items}
        existing = await self.session.execute(
            select(CollectedData.source, CollectedData.content_hash).where(
                CollectedData.competitor_id == competitor.id,
                CollectedData.content_hash.in_(hashes),
            )
        )
        seen = {(source, content_hash) for source, content_hash in existing.all()}

        saved = 0
        for item in result.items:
            key = (item.source, item.content_hash)
            if key in seen:
                continue
            seen.add(key)

            self.session.add(
                CollectedData(
                    competitor_id=competitor.id,
                    source=item.source,
                    source_url=item.source_url,
                    title=item.title,
                    content=item.content,
                    content_hash=item.content_hash,
                )
            )
            saved += 1

        return saved
