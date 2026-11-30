"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { api } from "@/lib/api";
import { useDemo } from "@/components/DemoProvider";
import { toast } from "@/lib/twin/store";
import { PageHead } from "@/components/ui";
import { dFull, dt, f, fmtDur } from "@/lib/twin/model";

interface Esg {
  period_label: string; generated_at: string; baseline_hours: number; gwp100: number; omr_per_kg: number;
  releases_detected: number; repairs_verified: number; methane_released_kg: number; methane_avoided_kg: number; baseline_kg: number;
  reduction_pct: number; co2e_avoided_t: number; gas_value_recovered_omr: number; annual_abatement_t: number;
  monthly: { month: string; actual_kg: number; baseline_kg: number }[];
  repairs: { event_id: string; equipment: string; repair: string; work_order: string | null; assignee: string | null; repaired_at: string; rate_before_kg_h: number; ch4_avoided_kg: number; co2e_avoided_t: number }[];
  checks: { priority: number; tag: string; name: string; why: string; check: string; action: string; due: string }[];
  intermittent_sources: { tag: string; pattern: string; releases: number; duration_s: number; mass_kg: number }[];
}

export default function EsgPage() {
  const t = useTranslations();
  const demo = useDemo();
  const [period, setPeriod] = useState("ytd");
  const [r, setR] = useState<Esg | null>(null);
  useEffect(() => { api.get<Esg>(`/api/esg/report?period=${period}`).then(setR).catch(() => setR(null)); }, [period, demo.version]);

  const text = () => r ? `EmissIQ methane report · Fahud Demonstration Facility · ${r.period_label}
Releases detected: ${r.releases_detected} · repairs verified: ${r.repairs_verified}
Methane released (measured): ${f(r.methane_released_kg, 0)} kg
Methane avoided by early detection: ${f(r.methane_avoided_kg / 1000, 1)} t (${f(r.reduction_pct, 1)}% below the quarterly-survey baseline)
CO2e avoided: ${f(r.co2e_avoided_t, 0)} t · gas value recovered: ${f(r.gas_value_recovered_omr, 0)} OMR
Check next: ${r.checks.slice(0, 4).map((x) => `${x.tag} (${x.check})`).join("; ")}
Simulated demonstration data.` : "";
  async function copy() { try { await navigator.clipboard.writeText(text()); toast("Report summary copied"); } catch { toast("Copy blocked by the browser", true); } }
  function download() {
    const el = document.getElementById("esg"); if (!el) return;
    const css = Array.from(document.styleSheets).map((s) => { try { return Array.from(s.cssRules).map((x) => x.cssText).join("\n"); } catch { return ""; } }).join("\n");
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>EmissIQ Methane Report</title><style>${css}body{background:#f4ece3;padding:24px}</style></head><body><div class="repw">${el.innerHTML}</div></body></html>`;
    const u = URL.createObjectURL(new Blob([html], { type: "text/html" })), a = document.createElement("a");
    a.href = u; a.download = "EmissIQ_Methane_Report.html"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
    toast("Report saved as EmissIQ_Methane_Report.html");
  }

  const mx = r ? Math.max(...r.monthly.map((m) => m.baseline_kg), 1) : 1;
  return (
    <div>
      <PageHead title={t("esg.title")} sub={t("esg.subtitle")}>
        <select value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Report period"><option value="ytd">Year to date</option><option value="q4">Q4 to date</option><option value="q3">Q3</option></select>
        <button className="btn" onClick={copy}>Copy summary</button><button className="btn" onClick={() => window.print()}>Print / PDF</button><button className="btn gr" onClick={download}>Download report</button>
      </PageHead>
      <div className="repw" id="esg">
        {!r ? <div className="empty">Loading report…</div> : (<>
          <div className="r-h"><div><h1>Methane Emissions &amp; Repair Report</h1><p>Fahud Demonstration Facility and Oman portfolio · {r.period_label} · generated {dFull(r.generated_at)} GST</p></div><div className="r-logo">EMISSIQ<small>Methane intelligence for a cleaner tomorrow</small><small>Simulated demonstration data</small></div></div>
          <div className="r-hero">
            <div><small>Methane avoided by early detection</small><b>{f(r.methane_avoided_kg / 1000, 1)} t</b><em>vs. leaks running until the next quarterly survey</em></div>
            <div><small>Reduction vs. survey baseline</small><b>{f(r.reduction_pct, 1)}%</b><em>{f(r.baseline_kg / 1000, 1)} t baseline → {f(r.methane_released_kg / 1000, 2)} t actual</em></div>
            <div><small>CO₂-equivalent avoided</small><b>{f(r.co2e_avoided_t, 0)} t</b><em>GWP-100 = {r.gwp100} (IPCC AR6)</em></div>
            <div><small>Gas value recovered</small><b>{f(r.gas_value_recovered_omr, 0)} OMR</b><em>at {f(r.omr_per_kg, 3)} OMR per kg CH₄</em></div>
          </div>
          <div className="r-k"><div><small>Releases detected</small><b>{r.releases_detected}</b></div><div><small>Repairs completed and verified</small><b>{r.repairs_verified}</b></div><div><small>Methane released (measured)</small><b>{f(r.methane_released_kg, 0)} kg</b></div><div><small>Abatement locked in by repairs</small><b>{f(r.annual_abatement_t, 1)} t/yr</b></div></div>

          <h2 className="r-s">1. How much methane was cut <span>monthly, kg CH₄ · grey = without continuous monitoring · green = actual</span></h2>
          <div className="r-scroll"><svg viewBox="0 0 700 222" style={{ width: "100%", minWidth: 520 }}>
            {r.monthly.map((m, i) => { const x = 60 + i * 105, hc = (m.baseline_kg / mx) * 150, ha = Math.max(2, (m.actual_kg / mx) * 150), red = m.baseline_kg ? (1 - m.actual_kg / m.baseline_kg) * 100 : 0;
              return <g key={m.month}><rect x={x} y={180 - hc} width={38} height={hc} rx="3" fill="#d9cdbf" /><rect x={x + 42} y={180 - ha} width={38} height={ha} rx="3" fill="#2a6049" /><text x={x + 40} y={198} fontSize="12" textAnchor="middle" fill="#6c7a72">{m.month}</text><text x={x + 19} y={174 - hc} fontSize="10" textAnchor="middle" fill="#6c7a72">{f(m.baseline_kg / 1000, 1)} t</text><text x={x + 61} y={174 - ha} fontSize="10" textAnchor="middle" fill="#1f4b39" fontWeight="700">{f(m.actual_kg, 0)} kg</text>{m.baseline_kg > 0 && <text x={x + 40} y={214} fontSize="10.5" textAnchor="middle" fill="#2e7d5b" fontWeight="700">−{f(red, red > 99 ? 1 : 0)}%</text>}</g>; })}
            <line x1="50" x2="690" y1="180" y2="180" stroke="#e8ded2" /></svg></div>
          <p className="r-p">Continuous sensors and drone patrols found each release within minutes and crews repaired them within hours. Without continuous monitoring, the same leaks would have run until the next quarterly LDAR survey, on average {Math.round(r.baseline_hours / 24)} days. That difference is the methane avoided.</p>

          <h2 className="r-s">2. What was repaired <span>{r.repairs.length} repairs, each verified</span></h2>
          <div className="r-scroll"><table className="r-t"><thead><tr><th>Event</th><th>Equipment / location</th><th>Repair</th><th>Repaired</th><th className="n">Rate before</th><th className="n">After</th><th className="n">CH₄ avoided</th><th className="n">CO₂e avoided</th></tr></thead>
            <tbody>{r.repairs.map((x) => <tr key={x.event_id}><td><b>{x.event_id}</b></td><td>{x.equipment}</td><td>{x.repair}{x.work_order && <><br /><span style={{ color: "#6c7a72", fontSize: 11 }}>{x.work_order} · {x.assignee}</span></>}</td><td>{dt(x.repaired_at, { month: "short", day: "numeric", year: "numeric" })}</td><td className="n">{f(x.rate_before_kg_h, 1)} kg/h</td><td className="n"><span className="r-pill">0 · verified</span></td><td className="n">{f(x.ch4_avoided_kg, 0)} kg</td><td className="n">{f(x.co2e_avoided_t, 1)} t</td></tr>)}
              {!r.repairs.length && <tr><td colSpan={8}>No repairs closed in this period yet.</td></tr>}</tbody></table></div>

          <h2 className="r-s">3. Where to check next <span>open releases, overdue work and intermittent sources, with the exact spot to inspect</span></h2>
          <div className="r-chk">{r.checks.map((x, i) => <div key={x.tag}><i className={x.priority === 1 ? "" : x.priority === 2 ? "m" : "l"}>{i + 1}</i><div><b>{x.tag} · {x.name}</b><span>{x.why}</span><div className="w"><b style={{ display: "inline" }}>Check:</b> {x.check}</div><div className="w"><b style={{ display: "inline" }}>Action:</b> {x.action}</div></div><span className={`r-pill ${x.priority === 1 ? "r" : x.priority === 2 ? "a" : ""}`}>{x.due}</span></div>)}
            {!r.checks.length && <p className="r-p">Nothing needs checking right now.</p>}</div>

          <h2 className="r-s">4. Intermittent sources <span>from the release log, last 30 days</span></h2>
          <div className="r-scroll"><table className="r-t"><thead><tr><th>Source</th><th>Pattern</th><th className="n">Releases</th><th className="n">Time releasing</th><th className="n">CH₄</th></tr></thead>
            <tbody>{r.intermittent_sources.map((x) => <tr key={x.tag}><td><b>{x.tag}</b></td><td>{x.pattern}</td><td className="n">{x.releases}</td><td className="n">{fmtDur(x.duration_s * 1000)}</td><td className="n">{f(x.mass_kg, 1)} kg</td></tr>)}</tbody></table></div>

          <h2 className="r-s">5. Reporting alignment</h2>
          <div className="r-fw"><div><b>OGMP 2.0</b>Measurement-based, source-level quantification with site-level reconciliation: the evidence needed for Level 4–5 reporting.</div><div><b>Global Methane Pledge</b>Supports the shared goal of cutting methane 30% from 2020 levels by 2030.</div><div><b>Oman Vision 2040 · Net Zero 2050</b>Cuts upstream methane intensity and recovers saleable gas for the national grid.</div><div><b>GHG Protocol, Scope 1</b>Releases are logged with start, end, rate and method, ready for Scope 1 fugitive emissions accounting.</div></div>
          <div className="r-foot">Method: fixed TDLAS point sensors (1 s), met-mast wind, Gaussian plume inversion (±15%), drone OGI verification. Baseline assumes each leak would have run {r.baseline_hours} hours ({Math.round(r.baseline_hours / 24)} days, the average gap between quarterly LDAR surveys). GWP-100 {r.gwp100}. Gas valued at {f(r.omr_per_kg, 3)} OMR/kg. All figures are simulated demonstration data generated by EmissIQ.</div>
        </>)}
      </div>
    </div>
  );
}
