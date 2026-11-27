"""Background job orchestration.

Single entry point for running data collection and report generation, shared by the
REST API, webhooks, scheduler and Telegram bot. Guarantees that at most one job of
each kind runs at a time and keeps the status of the latest run in memory.
"""

from collections.abc import Awaitable, Callable
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from typing import Any

import structlog

from app.bot.telegram import report_to_html, telegram_bot
from app.database import AsyncSessionLocal
from app.services.collector_service import CollectorService
from app.services.report_generator import ReportGenerator

logger = structlog.get_logger()

COLLECT = "collect"
REPORT = "report"


@dataclass
class JobState:
    """Status of the latest run of a job."""

    status: str = "idle"  # idle | running | completed | failed
    started_at: datetime | None = None
    finished_at: datetime | None = None
    result: dict[str, Any] | None = None
    error: str | None = None


_states: dict[str, JobState] = {COLLECT: JobState(), REPORT: JobState()}


def get_states() -> dict[str, dict[str, Any]]:
    """Return a JSON-serialisable snapshot of all job states."""
    return {name: asdict(state) for name, state in _states.items()}


def is_running(name: str) -> bool:
    return _states[name].status == "running"


def try_start(name: str) -> bool:
    """Mark a job as running. Returns False if it is already running.

    Synchronous on purpose: there is no await between the check and the update,
    so it is atomic within the event loop.
    """
    if is_running(name):
        return False
    _states[name] = JobState(status="running", started_at=datetime.now(timezone.utc))
    return True


async def execute(name: str) -> dict[str, Any] | None:
    """Run a job that was previously marked as running via try_start()."""
    state = _states[name]
    try:
        result = await _RUNNERS[name]()
    except Exception as e:
        logger.exception("Job failed", job=name)
        state.status = "failed"
        state.error = str(e)
        result = None
    else:
        state.status = "completed"
        state.result = result
        logger.info("Job completed", job=name)
    finally:
        if state.status == "running":
            state.status = "failed"
            state.error = "Job cancelled"
        state.finished_at = datetime.now(timezone.utc)
    return result


async def run(name: str) -> dict[str, Any] | None:
    """Start and run a job in the current task (used by the scheduler)."""
    if not try_start(name):
        logger.warning("Job already running — skipped", job=name)
        return None
    return await execute(name)


async def _collect() -> dict[str, Any]:
    async with AsyncSessionLocal() as session:
        return await CollectorService(session).collect_all()


async def _report() -> dict[str, Any]:
    async with AsyncSessionLocal() as session:
        report = await ReportGenerator(session).generate_weekly_report()
        sent = await telegram_bot.send_report(report_to_html(report))
        if sent:
            report.status = "sent"
            report.sent_at = datetime.now(timezone.utc)
            await session.commit()
        return {"report_id": report.id, "sent": sent}


_RUNNERS: dict[str, Callable[[], Awaitable[dict[str, Any]]]] = {
    COLLECT: _collect,
    REPORT: _report,
}
