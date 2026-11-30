"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { api } from "@/lib/api";
import { useTwin } from "@/lib/twin/store";
import { useGo } from "@/lib/twin/nav";
import { EQ, EQ_BY_TAG, f } from "@/lib/twin/model";
import { PageHead, SevTag, StatusTag } from "@/components/ui";
import { NewWorkOrderModal } from "@/components/NewWorkOrderModal";

const ORDER = ["Critical", "High", "Medium", "Low"];
interface PrioData { priority: string; score: number; factors: { name: string; value: number; weight: number | string }[] }
interface EqLite { maintenance: { overdue: boolean }[] }

export default function PriorityCenterPage() {
  const t = useTranslations();
  const go = useGo();
  const { twin: T, events, act } = useTwin();
  const [prio, setPrio] = useState<Record<string, PrioData>>({});
  const [overdue, setOverdue] = useState<Record<string, number>>({});
  const [wo, setWo] = useState<{ ev: string; tag: string | null; pr: string | null } | null>(null);

  const active = useMemo(() => events.filter((e) => e.status !== "Closed").sort((a, b) => ORDER.indexOf(a.priority || "Low") - ORDER.indexOf(b.priority || "Low") || (b.peak_emission_rate_kg_h ?? 0) - (a.peak_emission_rate_kg_h ?? 0)), [events]);
  useEffect(() => {
    active.slice(0, 8).forEach((e) => { if (!prio[e.id]) api.get<PrioData>(`/api/events/${e.id}/priority`).then((d) => setPrio((p) => ({ ...p, [e.id]: d }))).catch(() => {}); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active.map((e) => e.id).join()]);
  useEffect(() => {
    EQ.forEach((e) => api.get<EqLite>(`/api/equipment/${e.tag}`).then((d) => setOverdue((o) => ({ ...o, [e.tag]: d.maintenance.filter((m) => m.overdue).length }))).catch(() => {}));
  }, []);

  // Watchlist: a transparent heuristic from recurrence, maintenance backlog, release pattern and criticality.
  const watch = useMemo(() => {
    const activeTags = new Set(active.map((e) => e.equipment_tag));
    return EQ.filter((e) => !activeTags.has(e.tag)).map((e) => {
      const n = events.filter((x) => x.equipment_tag === e.tag).length;
      const od = overdue[e.tag] ?? 0, pat = T.patterns[e.tag];
      const risk = Math.min(95, Math.round(12 + n * 11 + od * 20 + (pat === "Intermittent" ? 18 : pat === "Episodic" ? 9 : 0) + e.crit * 0.15));
      const why = [n ? `${n} past event${n > 1 ? "s" : ""}` : "no past events", od ? `${od} overdue maintenance` : "maintenance current", pat && pat !== "None" ? `${pat.toLowerCase()} releases` : "no recent releases"].join(" · ");
      return { tag: e.tag, name: e.name, risk, why };
    }).sort((a, b) => b.risk - a.risk).slice(0, 3);
  }, [events, active, overdue, T.patterns]);

  return (
    <div>
      <PageHead title={t("priority.title")} sub={t("priority.subtitle")}><span className="muted" style={{ fontSize: 12 }}>Score = magnitude + financial loss + recurrence + equipment criticality (deterministic engine)</span></PageHead>
      <div className="grid" style={{ gap: 12 }}>
        {active.map((e, i) => {
          const p = prio[e.id];
          return (
            <div key={e.id} className="card pc">
              <span className="rk">{i + 1}</span>
              <div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><b style={{ fontSize: 15, cursor: "pointer" }} onClick={() => go.openEvent(e.id)}>{e.id}</b><SevTag s={e.severity} /><StatusTag s={e.status} />{e.priority && <span className={`tag t-${e.priority}`}>{e.priority} priority</span>}</div>
                <div className="muted" style={{ fontSize: 12.5 }}>{e.facility_name} · {e.equipment_name ?? "Unattributed"} · {f(e.peak_emission_rate_kg_h, 1)} kg/h</div>
                {p && <div className="fs">{p.factors.slice(0, 4).map((x) => <div key={x.name}><small><span>{x.name}</span><b>{Math.round(x.value * 100)}%</b></small><div className="bar"><i style={{ width: `${Math.max(0, Math.min(1, x.value)) * 100}%` }} /></div></div>)}</div>}
              </div>
              <div className="sc">
                <small className="muted">Priority score</small><br /><b className="num">{p ? Math.round(p.score * 100) : "—"}</b>
                <div className="muted" style={{ fontSize: 11.5 }}>{t("priority.gasValueLost")}: {f(e.gas_value_lost_omr, 2)} OMR</div>
                <div style={{ display: "flex", gap: 6, justifyContent: "flex-end", marginTop: 8, flexWrap: "wrap" }}>
                  <button className="btn sm" onClick={() => go.openEvent(e.id)}>Details</button>
                  <button className="btn sm red" onClick={() => setWo({ ev: e.id, tag: e.equipment_tag, pr: e.priority })}>Assign</button>
                </div>
              </div>
            </div>
          );
        })}
        {!active.length && <div className="card empty">No active events.</div>}
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h3>Watchlist: equipment likely to leak next<span className="r">Heuristic from recurrence, maintenance backlog and release pattern</span></h3>
        <div className="grid g3">
          {watch.map((w) => (
            <div key={w.tag} style={{ background: "#f7f1ea", borderRadius: 12, padding: 14, cursor: "pointer" }} onClick={() => go.openLive(w.tag)}>
              <div style={{ display: "flex", justifyContent: "space-between" }}><b>{w.tag}</b><span className="num" style={{ fontWeight: 700, color: w.risk > 50 ? "var(--hi)" : "var(--me)" }}>{w.risk}% risk</span></div>
              <div className="muted" style={{ fontSize: 12, margin: "4px 0 8px" }}>{EQ_BY_TAG[w.tag].name}. {w.why}</div>
              <div className="bar"><i style={{ width: `${w.risk}%`, background: w.risk > 50 ? "var(--hi)" : "var(--me)" }} /></div>
            </div>
          ))}
        </div>
      </div>
      <NewWorkOrderModal open={!!wo} onClose={() => setWo(null)} eventId={wo?.ev} tag={wo?.tag} priority={wo?.pr} onCreated={act.refresh} />
    </div>
  );
}
