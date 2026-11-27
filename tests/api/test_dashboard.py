"""Tests for Dashboard/System endpoints and optional API security guards."""

from datetime import date

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models.collected_data import CollectedData
from app.models.competitor import Competitor
from app.models.report import Report


@pytest.mark.asyncio
async def test_dashboard_stats_real_data(async_client: AsyncClient, db_session: AsyncSession):
    c1 = Competitor(name="Alpha", domain="alpha.com", is_active=True)
    c2 = Competitor(name="Beta", domain="beta.com", is_active=False)
    db_session.add_all([c1, c2])
    await db_session.flush()

    db_session.add_all([
        CollectedData(
            competitor_id=c1.id,
            source="website",
            source_url="https://alpha.com/",
            title="Alpha Home",
            content="Hello",
            content_hash="h1",
        ),
        CollectedData(
            competitor_id=c1.id,
            source="github",
            source_url="https://github.com/alpha",
            title="Alpha GH",
            content="[]",
            content_hash="h2",
        ),
    ])
    db_session.add(
        Report(
            period_start=date(2026, 2, 1),
            period_end=date(2026, 2, 8),
            content_markdown="# Report",
            content_json={
                "executive_summary": "Big week",
                "competitors": [
                    {
                        "competitor_name": "Alpha",
                        "new_launches": ["v2"],
                        "new_features": ["SSO", "API"],
                        "pricing_changes": ["Pro +$10"],
                    }
                ],
            },
            status="sent",
        )
    )
    await db_session.commit()

    resp = await async_client.get("/api/v1/dashboard/stats")
    assert resp.status_code == 200
    data = resp.json()
    assert data["competitors_total"] == 2
    assert data["competitors_active"] == 1
    assert data["items_last_7_days"] == 2
    assert data["reports_total"] == 1
    assert data["latest_report"]["new_launches"] == 1
    assert data["latest_report"]["new_features"] == 2
    assert data["latest_report"]["pricing_changes"] == 1
    assert data["activity"][0]["competitor"] == "Alpha"
    assert data["activity"][0]["total"] == 2


@pytest.mark.asyncio
async def test_system_status(async_client: AsyncClient):
    resp = await async_client.get("/api/v1/system/status")
    assert resp.status_code == 200
    data = resp.json()
    assert data["database"] == "ok"
    assert "ai" in data
    assert "telegram" in data
    assert len(data["collectors"]) == 5
    assert "scheduler" in data
    assert "security" in data


@pytest.mark.asyncio
async def test_optional_api_key_guard(async_client: AsyncClient, monkeypatch):
    monkeypatch.setattr(settings, "api_key", "super-secret")

    denied = await async_client.get("/api/v1/competitors/")
    assert denied.status_code == 401

    wrong = await async_client.get("/api/v1/competitors/", headers={"X-API-Key": "nope"})
    assert wrong.status_code == 401

    allowed = await async_client.get(
        "/api/v1/competitors/", headers={"X-API-Key": "super-secret"}
    )
    assert allowed.status_code == 200


@pytest.mark.asyncio
async def test_telegram_webhook_secret_guard(async_client: AsyncClient, monkeypatch):
    monkeypatch.setattr(settings, "telegram_webhook_secret", "tg-secret")

    denied = await async_client.post("/api/v1/webhooks/telegram", json={"update_id": 1})
    assert denied.status_code == 403

    allowed = await async_client.post(
        "/api/v1/webhooks/telegram",
        json={"update_id": 1},
        headers={"X-Telegram-Bot-Api-Secret-Token": "tg-secret"},
    )
    assert allowed.status_code == 200
