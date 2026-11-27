"""Webhooks API — triggers for n8n and external integrations."""

import secrets

from fastapi import APIRouter, BackgroundTasks, Depends, Header, HTTPException, Request

from app.api.deps import require_api_key
from app.bot.telegram import telegram_bot
from app.config import settings
from app.services import jobs

router = APIRouter(prefix="/api/v1/webhooks", tags=["webhooks"])


@router.post("/collect", dependencies=[Depends(require_api_key)])
async def webhook_collect(background_tasks: BackgroundTasks):
    """Trigger data collection via webhook (for n8n integration).

    Returns immediately; responds 409 if a collection is already running.
    """
    if not jobs.try_start(jobs.COLLECT):
        raise HTTPException(status_code=409, detail="Data collection is already running")
    background_tasks.add_task(jobs.execute, jobs.COLLECT)
    return {"status": "accepted", "message": "Data collection started"}


@router.post("/report", dependencies=[Depends(require_api_key)])
async def webhook_report(background_tasks: BackgroundTasks):
    """Trigger report generation via webhook (for n8n integration).

    Returns immediately; responds 409 if a report is already being generated.
    """
    if not jobs.try_start(jobs.REPORT):
        raise HTTPException(status_code=409, detail="Report generation is already running")
    background_tasks.add_task(jobs.execute, jobs.REPORT)
    return {"status": "accepted", "message": "Report generation started"}


@router.post("/telegram")
async def telegram_webhook(
    request: Request,
    x_telegram_bot_api_secret_token: str | None = Header(default=None),
):
    """Receive Telegram bot updates via webhook.

    Configure Telegram webhook URL to point here:
    POST https://your-domain.com/api/v1/webhooks/telegram
    If TELEGRAM_WEBHOOK_SECRET is set, pass it as `secret_token` to setWebhook.
    """
    expected = settings.telegram_webhook_secret
    if expected and not secrets.compare_digest(
        x_telegram_bot_api_secret_token or "", expected
    ):
        raise HTTPException(status_code=403, detail="Invalid Telegram secret token")

    data = await request.json()
    await telegram_bot.process_update(data)
    return {"status": "ok"}
