"""EMISSIQ FastAPI application entrypoint."""

from __future__ import annotations

import logging

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware

from .api import analytics, datasources, demo_routes, equipment, esg, events, facilities, investigate, releases, reports, workorders
from .db.init import init_db
from .ws import manager

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("emissiq")

app = FastAPI(title="EMISSIQ API", version="0.1.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # hackathon prototype; tighten before any real deployment
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(facilities.router)
app.include_router(equipment.router)
app.include_router(events.router)
app.include_router(workorders.router)
app.include_router(analytics.router)
app.include_router(datasources.router)
app.include_router(demo_routes.router)
app.include_router(reports.router)
app.include_router(releases.router)
app.include_router(esg.router)
app.include_router(investigate.router)


def _ensure_release_history() -> None:
    """Existing deployments predate the release_episodes table; backfill it once."""
    from .db.session import SessionLocal
    from .releases import ensure_open_t02_event, ensure_release_history

    db = SessionLocal()
    try:
        ensure_release_history(db)
        ensure_open_t02_event(db)
    except Exception:  # never block startup on a convenience backfill
        log.exception("release history backfill failed")
    finally:
        db.close()


@app.on_event("startup")
def on_startup() -> None:
    init_db()
    _ensure_release_history()
    log.info("EMISSIQ API ready")


@app.get("/health")
def health() -> dict:
    return {"status": "ok", "service": "emissiq-api"}


@app.websocket("/ws/live")
async def ws_live(ws: WebSocket) -> None:
    await manager.connect(ws)
    try:
        while True:
            # This socket is broadcast-only from the server's side; drain
            # whatever the client sends (pings, keepalives) without acting on it.
            await ws.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        await manager.disconnect(ws)
