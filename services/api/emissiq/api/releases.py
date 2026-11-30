from __future__ import annotations

import datetime as dt

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from .. import releases as rel
from .deps import get_db

router = APIRouter(prefix="/api/releases", tags=["releases"])


@router.get("")
def list_releases(
    days: float = Query(1, ge=0.1, le=90),
    tag: str | None = None,
    db: Session = Depends(get_db),
):
    """Episodes in the window plus a per-source pattern summary."""
    rel.ensure_release_history(db)
    now = dt.datetime.now(dt.timezone.utc)
    eps = rel.episodes_between(db, now - dt.timedelta(days=days), now, tag)
    return {
        "window_days": days,
        "episodes": [rel.episode_dict(e, now) for e in eps],
        "sources": rel.source_summary(db, days),
        "is_simulated": True,
    }


@router.get("/analytics")
def release_analytics(days: int = Query(30, ge=7, le=90), db: Session = Depends(get_db)):
    rel.ensure_release_history(db)
    return rel.analytics(db, days)
