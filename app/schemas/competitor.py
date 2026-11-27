"""Pydantic schemas for Competitor."""

import re
from datetime import datetime

from pydantic import BaseModel, ConfigDict, field_validator


def normalize_domain(domain: str | None) -> str | None:
    """Normalize a user-supplied domain: strip scheme and trailing slashes.

    "https://Acme.com/" -> "Acme.com"; empty values -> None.
    """
    if not domain:
        return None
    value = re.sub(r"^https?://", "", domain.strip(), flags=re.IGNORECASE).rstrip("/")
    return value or None


class CompetitorCreate(BaseModel):
    """Schema for creating a new competitor."""

    name: str
    domain: str | None = None
    github_org: str | None = None
    producthunt_slug: str | None = None
    keywords: list[str] | None = None

    @field_validator("domain")
    @classmethod
    def clean_domain(cls, value: str | None) -> str | None:
        return normalize_domain(value)


class CompetitorUpdate(BaseModel):
    """Schema for updating an existing competitor."""

    name: str | None = None
    domain: str | None = None
    github_org: str | None = None
    producthunt_slug: str | None = None
    keywords: list[str] | None = None
    is_active: bool | None = None

    @field_validator("domain")
    @classmethod
    def clean_domain(cls, value: str | None) -> str | None:
        return normalize_domain(value)


class CompetitorOut(BaseModel):
    """Schema for competitor response."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    domain: str | None
    github_org: str | None
    producthunt_slug: str | None
    keywords: list[str] | None
    is_active: bool
    created_at: datetime
    updated_at: datetime
