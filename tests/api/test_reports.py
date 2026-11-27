"""Tests for Reports API endpoints and job concurrency guard."""

from datetime import date

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.report import Report
from app.services import jobs


@pytest.mark.asyncio
async def test_list_and_get_reports(async_client: AsyncClient, db_session: AsyncSession):
    r1 = Report(
        period_start=date(2026, 1, 1),
        period_end=date(2026, 1, 8),
        content_markdown="# Report 1",
        content_json={"executive_summary": "Summary 1", "competitors": []},
        status="draft",
    )
    r2 = Report(
        period_start=date(2026, 1, 8),
        period_end=date(2026, 1, 15),
        content_markdown="# Report 2",
        content_json={"executive_summary": "Summary 2", "competitors": []},
        status="sent",
    )
    db_session.add_all([r1, r2])
    await db_session.commit()
    await db_session.refresh(r1)
    await db_session.refresh(r2)

    resp = await async_client.get("/api/v1/reports/")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data) == 2
    assert data[0]["id"] == r2.id

    single = await async_client.get(f"/api/v1/reports/{r1.id}")
    assert single.status_code == 200
    assert single.json()["content_markdown"] == "# Report 1"

    missing = await async_client.get("/api/v1/reports/99999")
    assert missing.status_code == 404


@pytest.mark.asyncio
async def test_bulk_delete_reports(async_client: AsyncClient, db_session: AsyncSession):
    r1 = Report(
        period_start=date(2026, 1, 1),
        period_end=date(2026, 1, 8),
        content_markdown="# R1",
        content_json={},
        status="draft",
    )
    r2 = Report(
        period_start=date(2026, 1, 8),
        period_end=date(2026, 1, 15),
        content_markdown="# R2",
        content_json={},
        status="draft",
    )
    db_session.add_all([r1, r2])
    await db_session.commit()
    await db_session.refresh(r1)
    await db_session.refresh(r2)

    resp = await async_client.request(
        "DELETE", "/api/v1/reports/", json={"report_ids": [r1.id]}
    )
    assert resp.status_code == 200
    assert resp.json()["deleted_count"] == 1

    remaining = (await async_client.get("/api/v1/reports/")).json()
    assert [r["id"] for r in remaining] == [r2.id]


@pytest.mark.asyncio
async def test_generate_report_conflict_when_running(
    async_client: AsyncClient, monkeypatch
):
    # Reset state cleanly after test
    async def noop(name: str):
        return None

    monkeypatch.setattr(jobs, "execute", noop)
    jobs._states[jobs.REPORT] = jobs.JobState()

    try:
        r1 = await async_client.post("/api/v1/reports/generate")
        assert r1.status_code == 202

        # Simulate still running
        jobs._states[jobs.REPORT] = jobs.JobState(status="running")
        r2 = await async_client.post("/api/v1/reports/generate")
        assert r2.status_code == 409
    finally:
        jobs._states[jobs.REPORT] = jobs.JobState()
