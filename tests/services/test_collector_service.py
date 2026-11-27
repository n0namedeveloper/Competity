"""Tests for CollectorService parallel execution, deduplication, and error isolation."""

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.collectors.base import BaseCollector, CollectedItem, CollectorResult
from app.models.collected_data import CollectedData
from app.models.competitor import Competitor
from app.services.collector_service import CollectorService


class StubCollector(BaseCollector):
    source_name = "stub"

    def __init__(self, items: list[CollectedItem] | None = None, fail: bool = False):
        self._items = items or []
        self._fail = fail
        self.setup_called = False
        self.teardown_called = False

    async def setup(self) -> None:
        self.setup_called = True

    async def teardown(self) -> None:
        self.teardown_called = True

    async def collect(self, competitor) -> CollectorResult:
        if self._fail:
            raise RuntimeError("boom")
        return CollectorResult(items=list(self._items))


@pytest.mark.asyncio
async def test_collector_service_deduplicates_and_isolates_errors(db_session: AsyncSession):
    comp = Competitor(name="Acme", domain="acme.com", is_active=True)
    db_session.add(comp)
    await db_session.commit()

    item_a = CollectedItem(source="stub", source_url="https://acme.com/", content="same text")
    item_dup = CollectedItem(source="stub", source_url="https://acme.com/", content="same text")
    item_b = CollectedItem(source="stub", source_url="https://acme.com/pricing", content="new")

    good = StubCollector(items=[item_a, item_dup, item_b])
    bad = StubCollector(fail=True)
    bad.source_name = "bad_source"

    service = CollectorService(db_session)
    service._collectors = [good, bad]

    summary = await service.collect_all()

    assert summary["status"] == "completed"
    assert summary["total_items"] == 2
    assert summary["total_errors"] == 1
    assert good.setup_called and good.teardown_called
    assert bad.setup_called and bad.teardown_called

    # Running a second time with identical items should save 0 new rows
    summary2 = await service.collect_all()
    assert summary2["total_items"] == 0

    rows = (await db_session.execute(select(CollectedData))).scalars().all()
    assert len(rows) == 2
