"""Tests for ReportGenerator website diffing, CommonMark output, and Telegram HTML."""

from datetime import date, datetime, timezone

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.bot.telegram import html_to_plain, render_report_html
from app.models.collected_data import CollectedData
from app.models.competitor import Competitor
from app.schemas.report import CompetitorAnalysis, WeeklyReport
from app.services.report_generator import ReportGenerator, compute_text_diff


def test_compute_text_diff_detects_pricing_change():
    old = "Starter: $10/mo\nPro: $29/mo\nEnterprise: Contact us"
    new = "Starter: $10/mo\nPro: $39/mo\nEnterprise: Contact us"
    diff = compute_text_diff(old, new)
    assert "-Pro: $29/mo" in diff
    assert "+Pro: $39/mo" in diff
    assert compute_text_diff(old, old) == ""


def test_telegram_html_escapes_special_chars():
    report = WeeklyReport(
        period_start=date(2026, 3, 1),
        period_end=date(2026, 3, 8),
        executive_summary="A & B <launched> new_v2_release",
        competitors=[
            CompetitorAnalysis(
                competitor_name="Acme <Inc>",
                new_launches=["Launch_1 & Launch_2"],
                pricing_changes=["Pro $10 -> $20"],
                key_insights=["Watch closely"],
            )
        ],
    )
    rendered = render_report_html(report)
    assert "<b>Acme &lt;Inc&gt;</b>" in rendered
    assert "Launch_1 &amp; Launch_2" in rendered
    assert "Pro $10 -&gt; $20" in rendered
    plain = html_to_plain(rendered)
    assert "Acme <Inc>" in plain
    assert "<b>" not in plain


@pytest.mark.asyncio
async def test_report_generator_uses_website_diff(db_session: AsyncSession, monkeypatch):
    comp = Competitor(name="Acme", domain="acme.com", is_active=True)
    db_session.add(comp)
    await db_session.flush()

    # Older snapshot (outside current week)
    old_snap = CollectedData(
        competitor_id=comp.id,
        source="website",
        source_url="https://acme.com/pricing",
        title="Acme — Pricing",
        content="Pro plan: $20/mo",
        content_hash="old_hash",
        collected_at=datetime(2026, 2, 1, 12, 0, tzinfo=timezone.utc),
    )
    # Current snapshot (inside reporting week)
    new_snap = CollectedData(
        competitor_id=comp.id,
        source="website",
        source_url="https://acme.com/pricing",
        title="Acme — Pricing",
        content="Pro plan: $35/mo",
        content_hash="new_hash",
        collected_at=datetime(2026, 3, 5, 12, 0, tzinfo=timezone.utc),
    )
    db_session.add_all([old_snap, new_snap])
    await db_session.commit()

    captured_raw: list[dict] = []

    async def fake_analyze(name: str, raw_items: list[dict]) -> CompetitorAnalysis:
        captured_raw.extend(raw_items)
        return CompetitorAnalysis(
            competitor_name=name,
            pricing_changes=["Pro plan increased from $20 to $35"],
            key_insights=["Significant price hike"],
        )

    async def fake_summarize(analyses):
        return "Acme raised its Pro plan price."

    generator = ReportGenerator(db_session)
    monkeypatch.setattr(generator.analyzer, "analyze_competitor", fake_analyze)
    monkeypatch.setattr(generator.analyzer, "summarize", fake_summarize)

    report = await generator.generate_weekly_report(period_end=date(2026, 3, 8))

    assert len(captured_raw) == 1
    assert "(CHANGES since previous snapshot)" in captured_raw[0]["title"]
    assert "-Pro plan: $20/mo" in captured_raw[0]["content"]
    assert "+Pro plan: $35/mo" in captured_raw[0]["content"]
    assert "## 🏢 Acme" in report.content_markdown
    assert report.content_json["executive_summary"] == "Acme raised its Pro plan price."
