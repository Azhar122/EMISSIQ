"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { api, AnalyticsSummary } from "@/lib/api";
import { useDemo } from "@/components/DemoProvider";
import { useGo } from "@/lib/twin/nav";
import { useWidth, AreaLine, Bars, Donut, Kpi, PageHead } from "@/components/ui";
import { SOURCE_ORDER, SRC_COLOR, dt, f } from "@/lib/twin/model";

interface RelAn {
  days: number; episodes: number; total_mass_kg: number;
  daily_by_source: { date: string; by_source: Record<string, number> }[];
  pareto: { tag: string; mass_kg: number; share_pct: number; cum_pct: number }[]; sources_for_80_pct: number;
  pattern_mix_kg: Record<string, number>; patterns: Record<string, string>; hour_of_day_kg: number[];
  detection_mix: { method: string; count: number; share_pct: number }[];
}
const SEV_COL: Record<string, string> = { Critical: "#c62828", High: "#d9480f", Medium: "#b7791f", Normal: "#2e7d5b", Low: "#2e7d5b" };
const MIX_COL: Record<string, string> = { Intermittent: "#e0a100", Episodic: "#e8590c", Continuous: "#c62828" };

function StackBars({ days }: { days: RelAn["daily_by_source"] }) {
  const { ref, w } = useWidth<HTMLDivElement>();
  const H = 250;
  let body: React.ReactNode = null;
  if (w) {
    const L = 36, T = 8, B = 22, iw = w - L - 6, ih = H - T - B, tot = days.map((d) => SOURCE_ORDER.reduce((s, r) => s + (d.by_source[r] || 0), 0));
    const mx = Math.max(...tot) * 1.12 || 1, bw = iw / days.length;
    body = (
      <svg width={w} height={H}>
        {[0, 1, 2, 3, 4].map((k) => { const y = T + ih - (ih * k) / 4; return <g key={k}><line x1={L} x2={w - 6} y1={y} y2={y} stroke="#efe7de" /><text x={L - 5} y={y + 4} fontSize="10" fill="#9aa59f" textAnchor="end">{f((mx * k) / 4, 0)}</text></g>; })}
        {days.map((d, i) => { let y = T + ih; return <g key={d.date}>{SOURCE_ORDER.map((r) => { const h = ((d.by_source[r] || 0) / mx) * ih; if (h <= 0) return null; y -= h; return <rect key={r} x={L + i * bw + 1} y={y} width={Math.max(1, bw - 2)} height={h} fill={SRC_COLOR[r]}><title>{r} {f(d.by_source[r], 1)} kg</title></rect>; })}{i % (w < 500 ? 10 : 5) === 0 && <text x={L + i * bw + bw / 2} y={H - 6} fontSize="10" fill="#9aa59f" textAnchor="middle">{dt(d.date + "T12:00:00Z", { month: "short", day: "numeric" })}</text>}</g>; })}
      </svg>
    );
  }
  return <div ref={ref} style={{ height: H }}>{body}</div>;
}

function HourBars({ hours }: { hours: number[] }) {
  const { ref, w } = useWidth<HTMLDivElement>();
  const H = 200;
  let body: React.ReactNode = null;
  if (w) {
    const L = 30, T = 8, B = 20, iw = w - L - 4, ih = H - T - B, mx = Math.max(...hours) * 1.1 || 1, bw = iw / 24;
    body = (
      <svg width={w} height={H}>
        {hours.map((v, i) => { const h = (v / mx) * ih; return <g key={i}><rect x={L + i * bw + 1} y={T + ih - h} width={bw - 2} height={h} rx="2" fill={i >= 11 && i <= 17 ? "#e0a100" : "#c9b9a5"}><title>{i}:00 · {f(v, 1)} kg</title></rect>{i % 6 === 0 && <text x={L + i * bw + bw / 2} y={H - 5} fontSize="10" fill="#9aa59f" textAnchor="middle">{String(i).padStart(2, "0")}:00</text>}</g>; })}
        <text x={L - 4} y={T + 8} fontSize="10" fill="#9aa59f" textAnchor="end">{f(mx / 1.1, 0)}</text>
      </svg>
    );
  }
  return <div ref={ref} style={{ height: H }}>{body}</div>;
}

export default function AnalyticsPage() {
  const t = useTranslations();
  const demo = useDemo();
  const go = useGo();
  const [range, setRange] = useState(90);
  const [s, setS] = useState<AnalyticsSummary | null>(null);
  const [r, setR] = useState<RelAn | null>(null);
  useEffect(() => { api.get<AnalyticsSummary>(`/api/analytics/summary?days=${range}`).then(setS).catch(() => {}); }, [range, demo.version]);
  useEffect(() => { api.get<RelAn>("/api/releases/analytics?days=30").then(setR).catch(() => {}); }, [demo.version]);

  const daily = s?.daily_methane_detected_kg ?? [];
  const sev = Object.entries(s?.events_by_severity ?? {});
  const fac = s?.facility_comparison ?? [];
  return (
    <div>
      <PageHead title={t("analytics.title")} sub={t("analytics.subtitle")}>
        <div className="seg"><button className={range === 90 ? "on" : ""} onClick={() => setRange(90)}>90 days</button><button className={range === 30 ? "on" : ""} onClick={() => setRange(30)}>30 days</button></div>
      </PageHead>
      <div className="grid g4">
        <Kpi l={t("analytics.methaneDetected")} v={f(s?.methane_detected_kg ?? 0, 2)} u="kg" d={`${range}-day total · ${s?.event_count ?? 0} events`} sp={daily.map((d) => d.methane_kg)} c="#2a6049" />
        <Kpi l={t("analytics.methaneAvoided")} v={f(s?.methane_avoided_kg_year_projection ?? 0, 1)} u="kg" d="Projected per year from verified repairs" cls="good" />
        <Kpi l={t("analytics.financialLoss")} v={f(s?.financial_loss_detected_omr ?? 0, 2)} u="OMR" d="Gas value of released methane" />
        <Kpi l={t("analytics.valueRecovered")} v={f(s?.gas_value_recovered_omr_year_projection ?? 0, 2)} u="OMR" d="If repaired sources stayed sealed" cls="good" />
      </div>
      <div className="grid" style={{ gridTemplateColumns: "minmax(0,1.6fr) minmax(0,1fr)", marginTop: 16 }}>
        <div className="card"><h3>{t("analytics.dailyMethane")}</h3><AreaLine id="alin" height={260} data={daily.map((d) => d.methane_kg)} labels={daily.map((d) => dt(d.date + "T12:00:00Z", { month: "short", day: "numeric" }))} color="#1f4b39" marks={daily.map((d, i) => (d.methane_kg > 0 ? i : -1)).filter((i) => i >= 0)} /></div>
        <div className="card"><h3>{t("analytics.bySeverity")}</h3><Donut parts={sev as [string, number][]} colors={SEV_COL} label={String(sev.reduce((a, b) => a + b[1], 0))} unit="events" /></div>
      </div>
      <div className="grid g3" style={{ marginTop: 16 }}>
        <div className="card"><h3>{t("analytics.byFacility")}<span className="r">kg</span></h3><Bars rows={fac.sort((a, b) => b.methane_kg - a.methane_kg).map((x) => ({ k: x.facility_name, v: x.methane_kg, right: f(x.methane_kg, 2) }))} color="var(--gr)" /></div>
        <div className="card"><h3>{t("analytics.recurringEquipment")}</h3>
          <div style={{ display: "grid", gap: 8 }}>{(s?.recurring_equipment ?? []).map((q) => (
            <div key={q.tag} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", background: "#f7f1ea", borderRadius: 9, padding: "9px 12px", fontSize: 12.5, cursor: "pointer" }} onClick={() => go.openLive(q.tag)}><span>{q.tag} — {q.name.replace(q.tag, "").trim()}</span><span className={`tag ${q.event_count > 2 ? "t-High" : "t-Medium"}`}>{q.event_count} events</span></div>))}</div></div>
        <div className="card"><h3>Verified repairs</h3><div className="kpi"><div className="v num">{s?.verified_repair_count ?? 0}</div><div className="d good">Average resolution {f(s?.average_resolution_time_hours ?? 0, 1)} h</div></div><p className="muted" style={{ fontSize: 12, marginTop: 10 }}>{s?.note}</p></div>
      </div>
      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card"><h3>Daily methane by source, last 30 days<span className="r">kg/day, from release log</span></h3>
          {r ? <StackBars days={r.daily_by_source} /> : <div className="empty">Loading…</div>}
          <div className="lgd">{SOURCE_ORDER.map((x) => <span key={x}><i style={{ background: SRC_COLOR[x] }} />{x}</span>)}</div></div>
        <div className="card"><h3>Which sources matter<span className="r">share of 30-day methane</span></h3>
          {r && (<><div className="par muted" style={{ fontSize: 11 }}><span>Source</span><span>Methane</span><span style={{ textAlign: "end" }}>kg</span><span style={{ textAlign: "end" }}>cum.</span></div>
            {r.pareto.map((p) => <div className="par" key={p.tag}><b>{p.tag}</b><div className="bar" style={{ height: 12 }}><i style={{ width: `${(p.mass_kg / r.pareto[0].mass_kg) * 100}%`, background: SRC_COLOR[p.tag] }} /></div><span className="num" style={{ textAlign: "end" }}>{f(p.mass_kg, 0)}</span><span className="num muted" style={{ textAlign: "end" }}>{f(p.cum_pct, 0)}%</span></div>)}
            {r.pareto[0] && <p style={{ fontSize: 12.5, margin: "12px 0 0", background: "#f7f1ea", borderRadius: 10, padding: "10px 12px" }}><b>{r.sources_for_80_pct} source{r.sources_for_80_pct === 1 ? "" : "s"}</b> produce 80% of the methane. <b>{r.pareto[0].tag}</b> alone is {f(r.pareto[0].share_pct, 0)}%{r.patterns[r.pareto[0].tag] === "Intermittent" ? ", and it is intermittent: exactly the kind of source a quarterly survey misses" : ""}.</p>}</>)}</div>
      </div>
      <div className="grid g3" style={{ marginTop: 16 }}>
        <div className="card"><h3>Release pattern mix<span className="r">kg, 30 days</span></h3>{r && <Donut parts={Object.entries(r.pattern_mix_kg)} colors={MIX_COL} label={f(r.total_mass_kg, 0)} unit="kg CH₄" />}</div>
        <div className="card"><h3>When releases happen<span className="r">kg by hour of day</span></h3>{r && <HourBars hours={r.hour_of_day_kg} />}</div>
        <div className="card"><h3>How releases were found<span className="r">share of releases</span></h3>
          {r && <Bars rows={r.detection_mix.map((d) => ({ k: d.method, v: d.share_pct, right: `${d.count} · ${f(d.share_pct, 0)}%`, color: d.method.startsWith("Drone") ? "#5c7cad" : "var(--gr2)" }))} />}
          <p className="muted" style={{ fontSize: 12, margin: "10px 0 0" }}>Drone patrols cover T-02 and KOD-01, which sit outside fixed-sensor range.</p></div>
      </div>
      <p className="foot">Annual projections assume observed release duty cycles recur; they are projections, not measurements. Source charts use the release log (simulated demonstration data).</p>
    </div>
  );
}
