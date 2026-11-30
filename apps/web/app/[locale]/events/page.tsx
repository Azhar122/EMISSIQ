"use client";

import { useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { useTwin } from "@/lib/twin/store";
import { toast } from "@/lib/twin/store";
import { useGo } from "@/lib/twin/nav";
import { Kpi, PageHead, SevTag, StatusTag } from "@/components/ui";
import { dFull, f } from "@/lib/twin/model";
import { EventSummary } from "@/lib/api";

const locName = (e: EventSummary) => (e.equipment_name ? `${e.equipment_name}, ${e.facility_name}` : e.facility_name);

export default function EventsPage() {
  const t = useTranslations();
  const go = useGo();
  const { events } = useTwin();
  const [q, setQ] = useState(""); const [sev, setSev] = useState(""); const [st, setSt] = useState(""); const [fac, setFac] = useState("");
  const facs = useMemo(() => Array.from(new Set(events.map((e) => e.facility_name))), [events]);
  const list = events.filter((e) => (!sev || e.severity === sev) && (!st || e.status === st || (st === "Investigating" && ["Investigated", "Action Taken"].includes(e.status))) && (!fac || e.facility_name === fac) && (e.id + locName(e)).toLowerCase().includes(q.toLowerCase()));
  const active = events.filter((e) => e.status !== "Closed").length;
  const kg = events.reduce((s, e) => s + (e.total_mass_kg ?? 0), 0);
  const conf = events.length ? Math.round((events.reduce((s, e) => s + (e.attribution_confidence ?? 0), 0) / events.length) * 100) : 0;

  async function csv() {
    const text = "Event ID,Location,Rate kg/h,Severity,Status,Detected\n" + events.map((e) => [e.id, `"${locName(e)}"`, e.peak_emission_rate_kg_h ?? "", e.severity, e.status, dFull(e.started_at).replace(",", "")].join(",")).join("\n");
    try { await navigator.clipboard.writeText(text); toast("Events copied as CSV"); } catch { toast("Copy blocked by the browser", true); }
  }
  return (
    <div>
      <PageHead title={t("events.title")} sub={t("events.subtitle")}><button className="btn" onClick={csv}>Copy as CSV</button></PageHead>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi l="Events recorded" v={events.length} d={`${active} active`} />
        <Kpi l="Methane released" v={f(kg, 2)} u="kg" d="Rate × duration, all events" />
        <Kpi l="Median detection time" v="4" u="min" d="vs 45 days with quarterly LDAR" cls="good" />
        <Kpi l="Attribution confidence" v={conf} u="%" d="mean across events" />
      </div>
      <div style={{ display: "flex", gap: 10, marginBottom: 12, flexWrap: "wrap" }}>
        <input type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search events…" style={{ flex: 1, minWidth: 200 }} aria-label="Search events" />
        <select value={sev} onChange={(e) => setSev(e.target.value)} aria-label="Severity"><option value="">All severities</option>{["Critical", "High", "Medium", "Normal"].map((s) => <option key={s}>{s}</option>)}</select>
        <select value={st} onChange={(e) => setSt(e.target.value)} aria-label="Status"><option value="">All statuses</option>{["Open", "Investigating", "Closed"].map((s) => <option key={s}>{s}</option>)}</select>
        <select value={fac} onChange={(e) => setFac(e.target.value)} aria-label="Facility"><option value="">All facilities</option>{facs.map((s) => <option key={s}>{s}</option>)}</select>
      </div>
      <div className="card" style={{ padding: "6px 8px" }}>
        <div className="scroll"><table><thead><tr><th>Event ID</th><th>Location</th><th className="n">Emission Rate</th><th>Severity</th><th>Status</th><th className="hide-s">Confidence</th><th className="hide-s">Detected</th></tr></thead>
          <tbody>{list.map((e) => (
            <tr key={e.id} className="clk" onClick={() => go.openEvent(e.id)}><td className="mono">{e.id}</td><td>{locName(e)}</td><td className="n num">{f(e.peak_emission_rate_kg_h, 1)} kg/hr</td><td><SevTag s={e.severity} /></td><td><StatusTag s={e.status} /></td><td className="hide-s num">{e.attribution_confidence != null ? Math.round(e.attribution_confidence * 100) + "%" : "—"}</td><td className="hide-s muted num">{dFull(e.started_at)}</td></tr>))}
            {!list.length && <tr><td colSpan={7} className="empty">No events match.</td></tr>}</tbody></table></div>
      </div>
    </div>
  );
}
