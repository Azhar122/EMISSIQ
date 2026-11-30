"""ESG / methane repair report and economics constants.

Aggregated from stored events, repair verifications, work orders, maintenance
and release episodes. The counterfactual ("without continuous monitoring") is an
explicit, labelled assumption: a leak would have run until the next quarterly
LDAR survey, on average 45 days.
"""

from __future__ import annotations

import datetime as dt

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select
from sqlalchemy.orm import Session

from .. import releases as rel
from ..config import get_settings
from ..db.models import Equipment, MaintenanceRecord, MethaneEvent, RepairVerification, WorkOrder
from .deps import get_db

router = APIRouter(prefix="/api", tags=["esg"])

BASELINE_HOURS = 1080  # 45 days between quarterly LDAR surveys
OMAN = dt.timezone(dt.timedelta(hours=4))

WHERE_TO_CHECK = {
    "C-03": "Dry gas seal housing, south-east (non-drive) end, 2.5 m above the skid",
    "T-02": "Tank roof: PV vent valve and thief hatch, north-east quadrant",
    "KOD-01": "Drain valve and level bridle, south side at grade",
    "C-02": "Cylinder 2 rod packing vent, north side",
    "SEP-01": "PSV-0102 on top of the vessel, east end",
    "PIG-01": "Closure door seal, west end",
    "V-14": "Instrument tubing fittings, east face",
}


def _aware(v: dt.datetime) -> dt.datetime:
    return v.replace(tzinfo=dt.timezone.utc) if v.tzinfo is None else v


def kg_value_omr() -> float:
    s = get_settings()
    return s.gas_price_omr_per_mmbtu * s.ch4_energy_mmbtu_per_kg


@router.get("/economics")
def economics():
    s = get_settings()
    return {
        "currency": s.display_currency,
        "omr_per_kg_ch4": round(kg_value_omr(), 5),
        "gwp100": s.gwp100_ch4,
        "gwp20": s.gwp20_ch4,
        "baseline_hours": BASELINE_HOURS,
    }


def _period(key: str, now: dt.datetime) -> tuple[dt.datetime, dt.datetime, str]:
    y = now.astimezone(OMAN).year
    if key == "q3":
        return dt.datetime(y, 7, 1, tzinfo=OMAN), dt.datetime(y, 10, 1, tzinfo=OMAN), f"Q3 {y}"
    if key == "q4":
        return dt.datetime(y, 10, 1, tzinfo=OMAN), now, f"Q4 {y} to date"
    return dt.datetime(y, 1, 1, tzinfo=OMAN), now, f"Year to date {y}"


@router.get("/esg/report")
def esg_report(period: str = Query("ytd", pattern="^(ytd|q4|q3)$"), db: Session = Depends(get_db)):
    rel.ensure_release_history(db)
    s = get_settings()
    now = dt.datetime.now(dt.timezone.utc)
    p0, p1, label = _period(period, now)
    price = kg_value_omr()
    gwp = s.gwp100_ch4

    events = [
        e for e in db.scalars(select(MethaneEvent)).all()
        if p0 <= _aware(e.started_at) < p1
    ]
    verifs = {v.event_id: v for v in db.scalars(select(RepairVerification)).all()}
    wos = {}
    for w in db.scalars(select(WorkOrder).order_by(WorkOrder.created_at)).all():
        if w.event_id:
            wos[w.event_id] = w
    eq_by_id = {e.id: e for e in db.scalars(select(Equipment)).all()}

    def dur_h(e: MethaneEvent) -> float:
        return (e.duration_s or 0) / 3600.0

    def avoided_kg(e: MethaneEvent) -> float:
        return (e.peak_emission_rate_kg_h or 0.0) * max(0.0, BASELINE_HOURS - dur_h(e))

    repaired = [e for e in events if e.status == "Closed" and e.id in verifs]
    eps = rel.episodes_between(db, p0, p1)
    measured_event_kg = sum(e.total_mass_kg or 0 for e in events)
    measured_ep_kg = sum(x.mass_kg for x in eps)
    released = measured_event_kg + measured_ep_kg
    avoided = sum(avoided_kg(e) for e in repaired)
    counterfactual = released + avoided
    annual_abatement = sum(verifs[e.id].ch4_avoided_kg_year for e in repaired)

    months = []
    for i in range(6):
        m = (now.astimezone(OMAN).replace(day=1, hour=0, minute=0, second=0, microsecond=0))
        # step back (5 - i) months
        y, mo = m.year, m.month - (5 - i)
        while mo <= 0:
            mo += 12
            y -= 1
        a = dt.datetime(y, mo, 1, tzinfo=OMAN)
        b = dt.datetime(y + (mo == 12), 1 if mo == 12 else mo + 1, 1, tzinfo=OMAN)
        ev = [e for e in db.scalars(select(MethaneEvent)).all() if a <= _aware(e.started_at) < b]
        act = sum(e.total_mass_kg or 0 for e in ev) + sum(x.mass_kg for x in rel.episodes_between(db, a, min(b, now)))
        av = sum(avoided_kg(e) for e in ev if e.status == "Closed" and e.id in verifs)
        months.append({"month": a.strftime("%b"), "actual_kg": round(act, 2), "baseline_kg": round(act + av, 2)})

    repair_rows = []
    for e in sorted(repaired, key=lambda x: x.started_at, reverse=True):
        eq = eq_by_id.get(e.attributed_equipment_id or "")
        w = wos.get(e.id)
        av = avoided_kg(e)
        repair_rows.append(
            {
                "event_id": e.id,
                "equipment": eq.name if eq else e.facility_id,
                "tag": eq.tag if eq else None,
                "repair": w.title if w else "Field crew repair",
                "work_order": w.id if w else None,
                "assignee": w.assignee if w else None,
                "repaired_at": (_aware(w.closed_at) if w and w.closed_at else _aware(e.ended_at or e.started_at)).isoformat(),
                "rate_before_kg_h": e.peak_emission_rate_kg_h,
                "ch4_avoided_kg": round(av, 1),
                "co2e_avoided_t": round(av * gwp / 1000, 2),
            }
        )

    # --- where to check next ---------------------------------------------
    checks: list[dict] = []
    open_events = [e for e in db.scalars(select(MethaneEvent)).all() if e.status != "Closed"]
    for e in open_events:
        eq = eq_by_id.get(e.attributed_equipment_id or "")
        if not eq:
            continue
        checks.append(
            {
                "priority": 1 if e.severity == "Critical" else 2,
                "tag": eq.tag,
                "name": eq.name,
                "why": f"{e.id} · {e.severity} · {(e.peak_emission_rate_kg_h or 0):.1f} kg/h",
                "check": WHERE_TO_CHECK.get(eq.tag, eq.name),
                "action": "Inspect, repair, then OGI re-scan to verify",
                "due": "Within 24 h",
            }
        )
    seen = {c["tag"] for c in checks}
    overdue = db.scalars(select(MaintenanceRecord).where(MaintenanceRecord.overdue.is_(True))).all()
    for m in overdue:
        eq = eq_by_id.get(m.equipment_id)
        if not eq or eq.tag in seen:
            continue
        seen.add(eq.tag)
        checks.append(
            {
                "priority": 2,
                "tag": eq.tag,
                "name": eq.name,
                "why": f"Overdue maintenance: {m.task}",
                "check": WHERE_TO_CHECK.get(eq.tag, eq.name),
                "action": m.task,
                "due": "Overdue",
            }
        )
    by_recent = rel.source_summary(db, 30)
    for row in by_recent:
        if row["tag"] in seen or row["pattern"] != "Intermittent":
            continue
        seen.add(row["tag"])
        eq = next((e for e in eq_by_id.values() if e.tag == row["tag"]), None)
        checks.append(
            {
                "priority": 3,
                "tag": row["tag"],
                "name": eq.name if eq else row["tag"],
                "why": f"Intermittent: {row['releases']} releases in 30 days, {row['mass_kg']:.1f} kg",
                "check": WHERE_TO_CHECK.get(row["tag"], row["tag"]),
                "action": "Reseat or replace the venting component; consider a fixed sensor",
                "due": "Next 30 days",
            }
        )
    checks.sort(key=lambda c: c["priority"])

    intermittent = [r for r in by_recent if r["releases"]]

    return {
        "period": period,
        "period_label": label,
        "generated_at": now.isoformat(),
        "baseline_hours": BASELINE_HOURS,
        "gwp100": gwp,
        "omr_per_kg": round(price, 5),
        "releases_detected": len(events),
        "repairs_verified": len(repaired),
        "methane_released_kg": round(released, 2),
        "methane_avoided_kg": round(avoided, 1),
        "baseline_kg": round(counterfactual, 1),
        "reduction_pct": round(avoided / counterfactual * 100, 1) if counterfactual else 0.0,
        "co2e_avoided_t": round(avoided * gwp / 1000, 1),
        "gas_value_recovered_omr": round(avoided * price, 0),
        "annual_abatement_t": round(annual_abatement / 1000, 1),
        "monthly": months,
        "repairs": repair_rows,
        "checks": checks,
        "intermittent_sources": intermittent,
        "is_simulated": True,
    }


@router.get("/alerts")
def alerts(limit: int = Query(30, ge=1, le=100), db: Session = Depends(get_db)):
    """Chronological alert feed derived from stored records (so it survives a
    page reload): event openings, work orders, verifications, recent vents."""
    rel.ensure_release_history(db)
    now = dt.datetime.now(dt.timezone.utc)
    eq_by_id = {e.id: e for e in db.scalars(select(Equipment)).all()}
    out: list[dict] = []
    for e in db.scalars(select(MethaneEvent).order_by(MethaneEvent.started_at.desc()).limit(20)).all():
        eq = eq_by_id.get(e.attributed_equipment_id or "")
        tag = eq.tag if eq else None
        sev = "crit" if e.severity in ("Critical", "High") and e.status != "Closed" else "warn" if e.status != "Closed" else "ok"
        out.append(
            {
                "t": _aware(e.started_at).isoformat(),
                "sev": sev,
                "msg": f"{e.id} {'closed' if e.status == 'Closed' else 'opened'}: {e.severity} release"
                + (f" at {tag}" if tag else "")
                + f", {(e.peak_emission_rate_kg_h or 0):.1f} kg/h",
                "ref": {"ev": e.id},
            }
        )
    for w in db.scalars(select(WorkOrder).order_by(WorkOrder.created_at.desc()).limit(10)).all():
        out.append(
            {
                "t": _aware(w.created_at).isoformat(),
                "sev": "info",
                "msg": f"{w.id} {w.status.lower()}: {w.title}",
                "ref": {"ev": w.event_id} if w.event_id else None,
            }
        )
    for x in rel.episodes_between(db, now - dt.timedelta(hours=8), now)[-6:]:
        out.append(
            {
                "t": _aware(x.started_at).isoformat(),
                "sev": "info",
                "msg": f"{x.tag} vent opened: {x.peak_rate_kg_h:.1f} kg/h ({x.id})",
                "ref": {"eq": x.tag},
            }
        )
    out.sort(key=lambda a: a["t"], reverse=True)
    return out[:limit]
