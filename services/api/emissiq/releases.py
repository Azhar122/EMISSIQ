"""Release-episode history: seeding, listing and aggregation.

Every figure the Release Timeline and the source analytics show is computed here
from stored ReleaseEpisode rows. Nothing is hardcoded in the UI.
"""

from __future__ import annotations

import datetime as dt
import random
from collections import defaultdict

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .db.models import Equipment, MethaneEvent, ReleaseEpisode, WorkOrder
from .sim import layout

OMAN = dt.timezone(dt.timedelta(hours=4))

DETECTED_BY = {
    "C-03": "Fixed sensors S3 + S4",
    "C-02": "S1 + SCADA blowdown flag",
    "T-02": "Drone D-01 OGI (blind spot)",
    "PIG-01": "S6 + SCADA pigging log",
    "KOD-01": "Drone D-01 OGI (blind spot)",
    "SEP-01": "Sensor S5",
    "V-14": "Sensor S2",
}
SOURCE_ORDER = ["C-03", "C-02", "T-02", "PIG-01", "KOD-01", "SEP-01", "V-14"]


def _day_start(today: dt.date, days_ago: int) -> dt.datetime:
    d = today - dt.timedelta(days=days_ago)
    return dt.datetime(d.year, d.month, d.day, tzinfo=OMAN)


def generate_history(today: dt.date | None = None, days: int = 30, seed: int = 20260914) -> list[dict]:
    """Deterministic 30-day release history.

    T-02 breathes every sunny day (solar-driven tank breathing, 3-5 short
    episodes around 11:00-17:00), PIG-01 vents each pigging run, C-02 has rare
    short blowdowns, KOD-01 and SEP-01/V-14 have occasional small releases.
    """
    rng = random.Random(seed)
    today = today or dt.datetime.now(OMAN).date()
    now = dt.datetime.now(dt.timezone.utc)
    out: list[dict] = []

    def add(tag: str, start: dt.datetime, minutes: float, rate: float) -> None:
        end = start + dt.timedelta(minutes=minutes)
        if start >= now - dt.timedelta(minutes=2):
            return
        end = min(end, now - dt.timedelta(minutes=1))
        hours = (end - start).total_seconds() / 3600
        out.append({"tag": tag, "start": start, "end": end, "rate": rate, "kg": round(rate * hours, 3)})

    for d in range(days - 1, -1, -1):
        a = _day_start(today, d)
        t = a + dt.timedelta(hours=10.8 + rng.random() * 1.4)
        for _ in range(3 + rng.randrange(3)):
            m = 15 + rng.random() * 30
            add("T-02", t, m, round(2.2 + rng.random() * 2.4, 1))
            t += dt.timedelta(minutes=m + 15 + rng.random() * 45)
        if d % 5 == 2:
            add("PIG-01", a + dt.timedelta(hours=8.4 + rng.random() * 0.5), 25 + rng.random() * 15, round(4.8 + rng.random(), 1))
        if d in (3, 10, 18, 25):
            add("C-02", a + dt.timedelta(hours=6 + rng.random() * 12), 8 + rng.random() * 6, round(40 + rng.random() * 15))
        if d in (8, 20):
            add("KOD-01", a + dt.timedelta(hours=14 + rng.random() * 4), 120 + rng.random() * 60, round(1.2 + rng.random() * 0.8, 1))
        if d == 14:
            add("SEP-01", a + dt.timedelta(hours=10), 50, 2.1)
        if d == 23:
            add("V-14", a + dt.timedelta(hours=15.5), 35, 3.0)

    out.sort(key=lambda x: x["start"])
    return out


def ensure_release_history(db: Session) -> int:
    """Seed the history once if the table is empty. Idempotent, safe on deploy."""
    if db.scalar(select(func.count()).select_from(ReleaseEpisode)):
        return 0
    eq_ids = {e.tag: e.id for e in db.scalars(select(Equipment)).all()}
    if not eq_ids:
        return 0  # assets not seeded yet
    rows = generate_history()
    for i, r in enumerate(rows, 1):
        db.add(
            ReleaseEpisode(
                id=f"REL-{i:04d}",
                facility_id=layout.FACILITY_ID,
                equipment_id=eq_ids.get(r["tag"]),
                tag=r["tag"],
                started_at=r["start"].astimezone(dt.timezone.utc),
                ended_at=r["end"].astimezone(dt.timezone.utc),
                peak_rate_kg_h=r["rate"],
                mass_kg=r["kg"],
                detected_by=DETECTED_BY.get(r["tag"], "Fixed sensor network"),
            )
        )
    db.commit()
    return len(rows)


def _aware(v: dt.datetime | None) -> dt.datetime | None:
    if v is None:
        return None
    return v.replace(tzinfo=dt.timezone.utc) if v.tzinfo is None else v


def episodes_between(db: Session, start: dt.datetime, end: dt.datetime, tag: str | None = None) -> list[ReleaseEpisode]:
    q = select(ReleaseEpisode).where(ReleaseEpisode.started_at <= end)
    if tag:
        q = q.where(ReleaseEpisode.tag == tag)
    rows = db.scalars(q.order_by(ReleaseEpisode.started_at)).all()
    return [r for r in rows if (_aware(r.ended_at) or end) >= start]


def classify_pattern(episodes: list[ReleaseEpisode], days: float) -> str:
    """None / Intermittent / Episodic / Continuous, from episode count and rate."""
    if not episodes:
        return "None"
    live = any(e.ended_at is None for e in episodes)
    if len(episodes) >= 3 and len(episodes) / max(days, 1e-6) >= 1:
        return "Intermittent"
    if live and len(episodes) <= 2:
        return "Continuous"
    return "Episodic"


def episode_dict(e: ReleaseEpisode, now: dt.datetime) -> dict:
    s, en = _aware(e.started_at), _aware(e.ended_at)
    return {
        "id": e.id,
        "tag": e.tag,
        "started_at": s.isoformat(),
        "ended_at": en.isoformat() if en else None,
        "duration_s": ((en or now) - s).total_seconds(),
        "peak_rate_kg_h": e.peak_rate_kg_h,
        "mass_kg": e.mass_kg,
        "detected_by": e.detected_by,
        "live": en is None,
    }


def source_summary(db: Session, days: float) -> list[dict]:
    now = dt.datetime.now(dt.timezone.utc)
    start = now - dt.timedelta(days=days)
    eps = episodes_between(db, start, now)
    by: dict[str, list[ReleaseEpisode]] = defaultdict(list)
    for e in eps:
        by[e.tag].append(e)
    rows = []
    for tag in SOURCE_ORDER:
        es = by.get(tag, [])
        dur = sum(((_aware(e.ended_at) or now) - max(_aware(e.started_at), start)).total_seconds() for e in es)
        last = max(((_aware(e.ended_at) or now) for e in es), default=None)
        rows.append(
            {
                "tag": tag,
                "pattern": classify_pattern(es, days),
                "releases": len(es),
                "duration_s": dur,
                "duty_pct": round(dur / (days * 86400) * 100, 2),
                "mass_kg": round(sum(e.mass_kg for e in es), 3),
                "last_end": last.isoformat() if last else None,
                "live": any(e.ended_at is None for e in es),
            }
        )
    return rows


def analytics(db: Session, days: int = 30) -> dict:
    now = dt.datetime.now(dt.timezone.utc)
    today = now.astimezone(OMAN).date()
    first = _day_start(today, days - 1)
    eps = episodes_between(db, first, now)

    daily = []
    for i in range(days):
        a = first + dt.timedelta(days=i)
        daily.append({"date": a.date().isoformat(), "by_source": {t: 0.0 for t in SOURCE_ORDER}})
    for e in eps:
        k = (_aware(e.started_at).astimezone(OMAN).date() - first.date()).days
        if 0 <= k < days:
            daily[k]["by_source"][e.tag] = daily[k]["by_source"].get(e.tag, 0.0) + e.mass_kg

    by_tag: dict[str, float] = defaultdict(float)
    for e in eps:
        by_tag[e.tag] += e.mass_kg
    total = sum(by_tag.values()) or 1.0
    cum = 0.0
    pareto = []
    for tag, kg in sorted(by_tag.items(), key=lambda kv: kv[1], reverse=True):
        cum += kg
        pareto.append({"tag": tag, "mass_kg": round(kg, 2), "share_pct": round(kg / total * 100, 1), "cum_pct": round(cum / total * 100, 1)})

    patterns = {tag: classify_pattern([e for e in eps if e.tag == tag], days) for tag in SOURCE_ORDER}
    mix = {"Intermittent": 0.0, "Episodic": 0.0, "Continuous": 0.0}
    for e in eps:
        p = patterns.get(e.tag)
        if p in mix:
            mix[p] += e.mass_kg

    hours = [0.0] * 24
    for e in eps:
        hours[_aware(e.started_at).astimezone(OMAN).hour] += e.mass_kg

    det: dict[str, int] = defaultdict(int)
    for e in eps:
        d = e.detected_by or ""
        det["Drone OGI patrol" if d.startswith("Drone") else "Sensors + SCADA" if "SCADA" in d else "Fixed CH4 sensors"] += 1
    n = len(eps) or 1

    return {
        "days": days,
        "episodes": len(eps),
        "total_mass_kg": round(sum(by_tag.values()), 2),
        "daily_by_source": daily,
        "pareto": pareto,
        "sources_for_80_pct": next((i + 1 for i, p in enumerate(pareto) if p["cum_pct"] >= 80), len(pareto)),
        "pattern_mix_kg": {k: round(v, 2) for k, v in mix.items()},
        "patterns": patterns,
        "hour_of_day_kg": [round(h, 2) for h in hours],
        "detection_mix": [
            {"method": k, "count": v, "share_pct": round(v / n * 100, 1)}
            for k, v in sorted(det.items(), key=lambda kv: kv[1], reverse=True)
        ],
    }


def ensure_open_t02_event(db: Session) -> str | None:
    """Make sure the intermittent T-02 tank-vent release has an open event.

    T-02 sits outside fixed-sensor coverage, so it is found by drone OGI patrol,
    not by the sensor network. Demo resets only remove demo-run rows, so this
    record persists across Reset Demo. Idempotent.
    """
    from .engines.financial import environmental_impact, financial_impact
    from .engines.priority import score_priority
    from .pipeline import next_event_id

    eq = db.scalars(select(Equipment).where(Equipment.tag == "T-02")).first()
    if eq is None:
        return None
    existing = db.scalars(
        select(MethaneEvent).where(
            MethaneEvent.attributed_equipment_id == eq.id, MethaneEvent.status != "Closed"
        )
    ).first()
    if existing:
        return existing.id

    now = dt.datetime.now(dt.timezone.utc)
    started = now - dt.timedelta(hours=2, minutes=18)
    rate, duration = 3.4, 2.3 * 3600.0
    mass = rate * duration / 3600.0
    fin = financial_impact(mass, duration, rate, 0.55)
    env = environmental_impact(mass, duration, 0.55)
    prio = score_priority(rate, mass, duration, fin.annual_loss_omr, 4, eq.criticality, 0.74, 0.74)
    event_id = next_event_id(db, now)
    db.add(
        MethaneEvent(
            id=event_id,
            facility_id=layout.FACILITY_ID,
            attributed_equipment_id=eq.id,
            started_at=started,
            peak_at=started + dt.timedelta(minutes=40),
            duration_s=duration,
            peak_ch4_ppm=round(2.0 + rate * 3.6, 2),
            baseline_ch4_ppm=2.0,
            peak_zscore=round(rate * 28.0, 1),
            peak_emission_rate_kg_h=rate,
            total_mass_kg=round(mass, 4),
            uncertainty_pct=53.4,
            quantification_assumptions={
                "model": "Drone OGI patrol with TDLAS rate estimate",
                "validation_status": "Screening estimate, NOT a validated measurement",
                "note": "Intermittent tank breathing; outside fixed-sensor coverage",
            },
            detection_confidence=0.74,
            attribution_confidence=0.74,
            data_quality=0.9,
            priority=prio.priority,
            priority_score=prio.score,
            priority_factors=prio.factors,
            financial=fin.as_dict(),
            environmental=env.as_dict(),
            severity="High",
            status="Open",
            run_phase="historical",
        )
    )
    db.flush()
    wo_n = int(db.scalar(select(func.count()).select_from(WorkOrder)) or 0) + 1
    while db.get(WorkOrder, f"WO-{now.year}-{wo_n:04d}") is not None:
        wo_n += 1
    db.add(
        WorkOrder(
            id=f"WO-{now.year}-{wo_n:04d}",
            event_id=event_id,
            facility_id=layout.FACILITY_ID,
            equipment_id=eq.id,
            title="T-02 pressure-vacuum valve reseat and OGI re-scan",
            description="Intermittent tank-breathing release found by drone D-01. Reseat PV valve, replace thief hatch gasket, re-scan.",
            discipline="Mechanical",
            priority="High",
            status="Assigned",
            assignee="Salim Al-Balushi",
            created_by="EMISSIQ (drafted)",
            ai_drafted=True,
            audit_trail=[{"at": now.isoformat(), "actor": "EMISSIQ", "action": "Work order drafted from event"}],
        )
    )
    db.commit()
    return event_id
