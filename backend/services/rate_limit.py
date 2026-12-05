from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, Request, status
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from models import RateLimitEvent


@dataclass(frozen=True)
class RateLimitRule:
    max_requests: int
    window_seconds: int


AUTH_RATE_LIMIT_RULES = (RateLimitRule(max_requests=10, window_seconds=300),)
SUBMIT_RATE_LIMIT_RULES = (
    RateLimitRule(max_requests=5, window_seconds=60),
    RateLimitRule(max_requests=30, window_seconds=3600),
)


def _ensure_utc(dt: datetime) -> datetime:
    # SQLite returns naive datetimes even on timezone=True columns
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def get_client_ip(request: Request) -> str:
    forwarded_for = request.headers.get("x-forwarded-for")
    if forwarded_for:
        first_ip = forwarded_for.split(",")[0].strip()
        if first_ip:
            return first_ip
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


def enforce_rate_limit(
    db: Session,
    bucket_key: str,
    rules: tuple[RateLimitRule, ...],
    *,
    now: datetime | None = None,
) -> None:
    current_time = _ensure_utc(now or datetime.now(timezone.utc))
    max_window = max(rule.window_seconds for rule in rules)
    prune_cutoff = current_time - timedelta(seconds=max_window)

    db.execute(
        delete(RateLimitEvent).where(
            RateLimitEvent.bucket_key == bucket_key,
            RateLimitEvent.created_at < prune_cutoff,
        )
    )

    events = list(
        db.scalars(
            select(RateLimitEvent.created_at)
            .where(
                RateLimitEvent.bucket_key == bucket_key,
                RateLimitEvent.created_at >= prune_cutoff,
            )
            .order_by(RateLimitEvent.created_at.asc())
        )
    )
    normalized_events = [_ensure_utc(ts) for ts in events]

    retry_after_candidates: list[int] = []
    for rule in rules:
        window_start = current_time - timedelta(seconds=rule.window_seconds)
        window_events = [ts for ts in normalized_events if ts >= window_start]
        if len(window_events) >= rule.max_requests:
            oldest_in_window = window_events[0]
            remaining = (
                oldest_in_window + timedelta(seconds=rule.window_seconds) - current_time
            ).total_seconds()
            retry_after_candidates.append(max(1, math.ceil(remaining)))

    if retry_after_candidates:
        db.commit()
        retry_after = max(retry_after_candidates)
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Rate limit exceeded. Please retry in {retry_after} seconds.",
            headers={"Retry-After": str(retry_after)},
        )

    db.add(RateLimitEvent(bucket_key=bucket_key, created_at=current_time))
    db.commit()
