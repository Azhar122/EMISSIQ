"""Equipment-level AI investigation.

The event investigator (ai/investigator.py) answers "which asset caused this
event". This endpoint answers the operator's other question: "what is going on
with THIS asset?", with or without an open event. It gathers read-only context
from the database (the trace the UI shows), then asks the configured provider
for a structured analysis. If no model is reachable, or the reply is unusable,
the same context is turned into a report by fixed rules and labelled as such.

Facts (rates, dates, counts) come from the database. The model only writes
narrative around them, and cannot operate plant equipment.
"""

from __future__ import annotations

import datetime as dt
import json
import logging
import math
import time

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import releases as rel
from ..ai.investigator import _parse_json
from ..ai.provider import build_provider
from ..ai.tools import INSPECTION_PLAYBOOK
from ..db.models import Equipment, MaintenanceRecord, MethaneEvent, Sensor, SensorReading, WeatherReading, WorkOrder
from .deps import get_db, not_found
from .esg import WHERE_TO_CHECK

log = logging.getLogger(__name__)
router = APIRouter(prefix="/api/investigate", tags=["investigate"])

HYPOTHESES = {
    "compressor": [
        ("Dry gas seal degradation", "Seal vent flow and seal service history point to the primary seal"),
        ("Seal-gas filter restriction", "A restricted seal-gas supply can push process gas to the vent"),
    ],
    "tank_vent": [
        ("Pressure-vacuum valve not reseating", "Releases follow tank breathing cycles and temperature"),
        ("Thief hatch gasket leak", "Gasket service is due and releases track vapour pressure"),
    ],
}
DEFAULT_HYP = [
    ("Flange or fitting leak", "Typical point source for this equipment class"),
    ("Valve packing wear", "Common cause of slow continuous releases"),
]


def _aware(v: dt.datetime | None) -> dt.datetime | None:
    if v is None:
        return None
    return v.replace(tzinfo=dt.timezone.utc) if v.tzinfo is None else v


def _gather(db: Session, tag: str) -> tuple[dict, list[dict]]:
    eq = db.scalars(select(Equipment).where(Equipment.tag == tag)).first() or db.get(Equipment, tag)
    if eq is None:
        raise not_found("equipment", tag)
    now = dt.datetime.now(dt.timezone.utc)
    trace: list[dict] = []
    ctx: dict = {"tag": eq.tag, "name": eq.name, "type": eq.equipment_type}

    maint = db.scalars(select(MaintenanceRecord).where(MaintenanceRecord.equipment_id == eq.id).order_by(MaintenanceRecord.due_at)).all()
    ctx["equipment"] = {
        "criticality_pct": round(eq.criticality * 100),
        "operating_state": eq.operating_state,
        "maintenance": [
            {"task": m.task, "discipline": m.discipline, "due": _aware(m.due_at).date().isoformat() if m.due_at else None, "overdue": m.overdue}
            for m in maint
        ],
    }
    trace.append({"tool": "get_equipment", "detail": f"{eq.tag}: {len(maint)} maintenance items, {sum(1 for m in maint if m.overdue)} overdue"})

    rel.ensure_release_history(db)
    eps = rel.episodes_between(db, now - dt.timedelta(days=30), now, eq.tag)
    hours = [0] * 24
    for e in eps:
        hours[_aware(e.started_at).astimezone(rel.OMAN).hour] += 1
    ctx["release_history_30d"] = {
        "episodes": len(eps),
        "total_kg": round(sum(e.mass_kg for e in eps), 2),
        "pattern": rel.classify_pattern(eps, 30),
        "peak_rate_kg_h": max((e.peak_rate_kg_h for e in eps), default=0),
        "longest_min": round(max((((_aware(e.ended_at) or now) - _aware(e.started_at)).total_seconds() / 60 for e in eps), default=0)),
        "episodes_by_hour": {f"{h:02d}:00": n for h, n in enumerate(hours) if n},
        "detected_by": rel.DETECTED_BY.get(eq.tag, "Fixed sensor network"),
        "releasing_now": any(e.ended_at is None for e in eps),
    }
    trace.append({"tool": "get_release_history", "detail": f"{len(eps)} episodes in 30 days, pattern {ctx['release_history_30d']['pattern']}"})

    events = db.scalars(select(MethaneEvent).where(MethaneEvent.attributed_equipment_id == eq.id).order_by(MethaneEvent.started_at.desc()).limit(8)).all()
    wos = db.scalars(select(WorkOrder).where(WorkOrder.equipment_id == eq.id).order_by(WorkOrder.created_at.desc()).limit(8)).all()
    ctx["events"] = [
        {"id": e.id, "status": e.status, "severity": e.severity, "rate_kg_h": e.peak_emission_rate_kg_h, "date": _aware(e.started_at).date().isoformat()}
        for e in events
    ]
    open_ev = next((e for e in events if e.status != "Closed"), None)
    ctx["open_event"] = (
        {"id": open_ev.id, "severity": open_ev.severity, "rate_kg_h": open_ev.peak_emission_rate_kg_h, "status": open_ev.status}
        if open_ev else None
    )
    ctx["work_orders"] = [{"id": w.id, "task": w.title, "priority": w.priority, "status": w.status} for w in wos]
    trace.append({"tool": "get_events_and_work_orders", "detail": f"{len(events)} events, {len(wos)} work orders"})

    wx = db.scalars(select(WeatherReading).order_by(WeatherReading.ts.desc())).first()
    wind_from = wx.wind_dir_deg if wx else 315.0
    wind_spd = wx.wind_speed_ms if wx else 5.1
    ctx["wind"] = {"speed_ms": round(wind_spd, 1), "from_deg": round(wind_from), "toward_deg": round((wind_from + 180) % 360)}
    trace.append({"tool": "get_wind", "detail": f"{wind_spd:.1f} m/s from {wind_from:.0f} deg"})

    sensors = db.scalars(select(Sensor)).all()
    latest: dict[str, float] = {}
    for s in sensors:
        r = db.scalars(select(SensorReading).where(SensorReading.sensor_id == s.id).order_by(SensorReading.ts.desc())).first()
        latest[s.tag] = r.ch4_ppm if r else s.baseline_ppm
    th = math.radians(wind_from + 180)
    wx_e, wx_n = math.sin(th), math.cos(th)
    in_path = []
    for s in sensors:
        dx, dy = s.x_m - eq.x_m, s.y_m - eq.y_m
        along = dx * wx_e + dy * wx_n
        cross = abs(-dx * wx_n + dy * wx_e)
        if along > 0 and cross < 8 + 0.2 * along:
            in_path.append({"id": s.tag, "ppm": round(latest[s.tag], 1), "along_wind_m": round(along), "cross_wind_m": round(cross)})
    ctx["sensors_downwind"] = in_path
    ctx["nearby_sources"] = [
        {"tag": o.tag, "dist_m": round(math.hypot(o.x_m - eq.x_m, o.y_m - eq.y_m))}
        for o in db.scalars(select(Equipment).where(Equipment.facility_id == eq.facility_id)).all()
        if o.id != eq.id and math.hypot(o.x_m - eq.x_m, o.y_m - eq.y_m) <= 90
    ]
    trace.append({"tool": "get_sensors", "detail": f"{len(sensors)} sensors read, {len(in_path)} in the plume path"})
    trace.append({"tool": "get_nearby_sources", "detail": f"{len(ctx['nearby_sources'])} assets within 90 m"})
    return ctx, trace


def _offline_report(ctx: dict) -> dict:
    tag, eqm = ctx["tag"], ctx["equipment"]
    h = ctx["release_history_30d"]
    overdue = [m for m in eqm["maintenance"] if m["overdue"]]
    hot = sorted(ctx["sensors_downwind"], key=lambda s: -s["ppm"])
    hyp = HYPOTHESES.get(ctx["type"], DEFAULT_HYP)
    open_ev = ctx.get("open_event")
    live = h["releasing_now"] or bool(open_ev)
    peak = max(h["peak_rate_kg_h"], (open_ev or {}).get("rate_kg_h") or 0)
    base = 78 if overdue else 62
    plays = INSPECTION_PLAYBOOK.get(ctx["type"])
    where = WHERE_TO_CHECK.get(tag, ctx["name"])
    evidence = [
        {"source": "get_release_history", "finding": f"{h['episodes']} episodes, {h['total_kg']} kg in 30 days, pattern {h['pattern']}, detected by {h['detected_by']}"},
        {"source": "get_wind", "finding": f"{ctx['wind']['speed_ms']} m/s from {ctx['wind']['from_deg']} deg"},
    ]
    if hot:
        evidence.append({"source": "get_sensors", "finding": f"{hot[0]['id']} downwind at {hot[0]['ppm']} ppm, {hot[0]['along_wind_m']} m along the plume path"})
    if overdue:
        evidence.append({"source": "get_equipment", "finding": "Overdue: " + "; ".join(f"{m['task']} (due {m['due']})" for m in overdue)})
    if open_ev:
        evidence.insert(0, {"source": "get_events_and_work_orders", "finding": f"Open event {open_ev['id']} ({open_ev['severity']}, {open_ev['rate_kg_h']} kg/h, status {open_ev['status']})"})
    if ctx["events"]:
        e0 = ctx["events"][0]
        evidence.append({"source": "get_events_and_work_orders", "finding": f"Last event {e0['id']} ({e0['severity']}, {e0['rate_kg_h']} kg/h, {e0['date']}), {len(ctx['events'])} on record"})
    return {
        "headline": (
            f"{tag} has an open release ({open_ev['id']}, {open_ev['severity']}); most likely {hyp[0][0].lower()}."
            if open_ev
            else f"{tag} is releasing methane now; most likely {hyp[0][0].lower()}."
            if live
            else f"{tag} has {h['episodes']} releases in 30 days ({h['pattern'].lower()}); nothing releasing right now."
        ),
        "confidence": base,
        "summary": "Rule-based reading of release history, wind, sensors and maintenance. "
        + ("; ".join(m["task"] for m in overdue) + " is overdue. " if overdue else "")
        + (f"Sensor {hot[0]['id']} downwind reads {hot[0]['ppm']} ppm. " if hot else ""),
        "evidence": evidence,
        "hypotheses": [{"cause": c, "confidence": base - 8 - i * 22, "why": w} for i, (c, w) in enumerate(hyp)],
        "ruled_out": [] if live else ["No release is open on this asset right now, so a live leak is ruled out"],
        "actions": [
            {"when": "Now" if live else "This week", "action": f"OGI re-scan of {tag} to pinpoint the leak point"},
            {"when": "Today", "action": "Complete the overdue maintenance item" if overdue else "Review the latest sensor trend"},
        ],
        "checks": [{"where": where, "what": (plays[2][0] if plays and plays[2] else "Scan with OGI and soap-test to confirm the leak point")}],
        "work_order": {
            "task": overdue[0]["task"] if overdue else (plays[0] if plays else "LDAR survey and repair"),
            "priority": "Critical" if live and peak >= 10 else "High" if live else "Medium",
            "role": (plays[1] if plays else "Mechanical technician"),
            "hours": 4,
        },
    }


PROMPT = """You are the EMISSIQ equipment investigator, a senior methane analyst for an Omani upstream operator.
Using ONLY the JSON context below (all data is simulated demonstration data), analyse equipment {tag}.
Never invent readings, dates or work orders. Say where data is thin. You cannot operate plant equipment; you only recommend.
Reply with ONLY a JSON object, no prose, no code fence:
{{"headline":"one sentence verdict","confidence":0-100,"summary":"2-3 sentences for a plant manager",
"evidence":[{{"source":"tool name","finding":"specific fact with numbers"}}],
"hypotheses":[{{"cause":"...","confidence":0-100,"why":"..."}}],
"ruled_out":["..."],
"actions":[{{"when":"Now|Today|This week","action":"..."}}],
"checks":[{{"where":"exact component/location","what":"what to look for"}}],
"work_order":{{"task":"...","priority":"Critical|High|Medium|Low","role":"crew role","hours":number}}}}
Give 3-5 evidence items, 2-3 hypotheses ranked by confidence, 2-4 actions, 2-3 checks.
CONTEXT:
{context}"""


@router.post("/equipment/{tag}")
def investigate_equipment(tag: str, db: Session = Depends(get_db)):
    started = time.perf_counter()
    ctx, trace = _gather(db, tag)
    provider = build_provider()
    report, mode, model = None, "scripted", ""
    if provider.name != "scripted":
        trace.append({"tool": "model", "detail": f"Asking {provider.name} to analyse the evidence"})
        try:
            resp = provider.chat(
                [
                    {"role": "system", "content": "You are a careful industrial methane analyst. Output JSON only."},
                    {"role": "user", "content": PROMPT.format(tag=ctx["tag"], context=json.dumps(ctx, default=str)[:12000])},
                ],
                None,
            )
            parsed = _parse_json(resp.content or "")
            if parsed and parsed.get("headline"):
                report, mode, model = parsed, provider.name, getattr(provider, "model", "")
        except Exception as exc:  # network, quota, malformed reply: fall back
            log.warning("equipment investigation via %s failed: %s", provider.name, exc)
            trace.append({"tool": "model", "detail": f"{provider.name} unavailable, using rule engine"})
    if report is None:
        report = _offline_report(ctx)
    trace.append({"tool": "report", "detail": "Report ready"})
    return {
        "tag": ctx["tag"],
        "provider": mode,
        "model": model,
        "trace": trace,
        "report": report,
        "duration_ms": int((time.perf_counter() - started) * 1000),
        "data_note": "Simulated demonstration data",
        "authority_note": "EMISSIQ recommends and drafts. It cannot operate plant equipment.",
    }
