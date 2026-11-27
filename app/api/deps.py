"""Shared FastAPI dependencies."""

import secrets

from fastapi import Header, HTTPException

from app.config import settings


async def require_api_key(x_api_key: str | None = Header(default=None)) -> None:
    """Require a valid `X-API-Key` header when API_KEY is configured.

    If API_KEY is empty (the default), the API stays open.
    """
    if not settings.api_key:
        return
    if not secrets.compare_digest(x_api_key or "", settings.api_key):
        raise HTTPException(status_code=401, detail="Invalid or missing API key")
