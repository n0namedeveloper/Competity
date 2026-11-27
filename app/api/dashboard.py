"""Dashboard & system API — aggregated stats, system status and background jobs."""

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import require_api_key
from app.bot.telegram import telegram_bot
from app.config import settings
from app.database import get_db
from app.models.collected_data import CollectedData
from app.models.competitor import Competitor
from app.models.report import Report
from app.scheduler import scheduler
from app.services import jobs

router = APIRouter(prefix="/api/v1", tags=["dashboard"], dependencies=[Depends(require_api_key)])


@router.get("/dashboard/stats")
async def dashboard_stats(db: AsyncSession = Depends(get_db)):
    """Aggregated numbers for the Overview page."""
    since = datetime.now(timezone.utc) - timedelta(days=7)

    competitors = (
        await db.execute(select(Competitor).order_by(Competitor.name))
    ).scalars().all()

    # Items collected per competitor and source over the last 7 days
    counts = await db.execute(
        select(CollectedData.competitor_id, CollectedData.source, func.count())
        .where(CollectedData.collected_at >= since)
        .group_by(CollectedData.competitor_id, CollectedData.source)
    )
    by_competitor: dict[int, dict[str, int]] = {}
    for competitor_id, source, count in counts.all():
        by_competitor.setdefault(competitor_id, {})[source] = count

    activity = [
        {
            "competitor": c.name,
            "total": sum(by_competitor.get(c.id, {}).values()),
            "by_source": by_competitor.get(c.id, {}),
        }
        for c in competitors
        if c.is_active or c.id in by_competitor
    ]

    latest = (
        await db.execute(
            select(Report).order_by(Report.created_at.desc(), Report.id.desc()).limit(1)
        )
    ).scalar_one_or_none()

    latest_report = None
    if latest:
        content = latest.content_json or {}
        analyses = content.get("competitors", [])
        latest_report = {
            "id": latest.id,
            "period_start": latest.period_start,
            "period_end": latest.period_end,
            "status": latest.status,
            "created_at": latest.created_at,
            "executive_summary": content.get("executive_summary", ""),
            "new_launches": sum(len(a.get("new_launches", [])) for a in analyses),
            "new_features": sum(len(a.get("new_features", [])) for a in analyses),
            "pricing_changes": sum(len(a.get("pricing_changes", [])) for a in analyses),
        }

    return {
        "competitors_total": len(competitors),
        "competitors_active": sum(1 for c in competitors if c.is_active),
        "items_last_7_days": sum(a["total"] for a in activity),
        "last_collected_at": await db.scalar(select(func.max(CollectedData.collected_at))),
        "reports_total": await db.scalar(select(func.count()).select_from(Report)),
        "latest_report": latest_report,
        "activity": activity,
    }


@router.get("/system/status")
async def system_status(db: AsyncSession = Depends(get_db)):
    """Health of integrations and the scheduler. Never exposes secret values."""
    try:
        await db.execute(text("SELECT 1"))
        database = "ok"
    except Exception:
        database = "error"

    reddit_ready = bool(settings.reddit_client_id and settings.reddit_client_secret)
    collectors = [
        {"name": "website", "enabled": True, "note": "Playwright (Chromium)"},
        {
            "name": "github",
            "enabled": True,
            "note": "Authenticated" if settings.github_token else "No token — 60 requests/hour",
        },
        {
            "name": "producthunt",
            "enabled": bool(settings.producthunt_token),
            "note": "" if settings.producthunt_token else "PRODUCTHUNT_TOKEN not set",
        },
        {"name": "hackernews", "enabled": True, "note": "Algolia API, no auth"},
        {
            "name": "reddit",
            "enabled": reddit_ready,
            "note": "" if reddit_ready else "REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET not set",
        },
    ]

    return {
        "database": database,
        "ai": {"configured": bool(settings.deepseek_api_key), "model": settings.deepseek_model},
        "telegram": {
            "configured": bool(settings.telegram_bot_token),
            "ready": telegram_bot.is_ready,
            "chat_configured": bool(settings.telegram_chat_id),
            "webhook_secret": bool(settings.telegram_webhook_secret),
        },
        "collectors": collectors,
        "scheduler": {
            "running": scheduler.running,
            "jobs": [
                {
                    "id": job.id,
                    "name": job.name,
                    "next_run_time": getattr(job, "next_run_time", None),
                }
                for job in scheduler.get_jobs()
            ],
        },
        "jobs": jobs.get_states(),
        "security": {"api_key_enabled": bool(settings.api_key)},
    }


@router.get("/jobs")
async def list_jobs():
    """Status of the latest collection and report jobs (lightweight, for polling)."""
    return jobs.get_states()


@router.post("/collect", status_code=202)
async def start_collection(background_tasks: BackgroundTasks):
    """Start data collection in the background (409 if already running)."""
    if not jobs.try_start(jobs.COLLECT):
        raise HTTPException(status_code=409, detail="Data collection is already running")
    background_tasks.add_task(jobs.execute, jobs.COLLECT)
    return {"status": "accepted", "message": "Data collection started"}
