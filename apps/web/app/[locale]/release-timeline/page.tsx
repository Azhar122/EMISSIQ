"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { api } from "@/lib/api";
import { useTwin } from "@/lib/twin/store";
import { useGo } from "@/lib/twin/nav";
import { Kpi, PageHead, useWidth } from "@/components/ui";
import { EQ_BY_TAG, SOURCE_ORDER, SRC_COLOR, clock, dt, f, fmtDur, hm, rateColor } from "@/lib/twin/model";

interface Ep { id: string; tag: string; start: number; end: number | null; peak: number; kg: number; det: string }
interface ApiEp { id: string; tag: string; started_at: string; ended_at: string | null; peak_rate_kg_h: number; mass_kg: number; detected_by: string }
const PTAG: Record<string, string> = { Intermittent: "t-Medium", Continuous: "t-Critical", Episodic: "t-High", None: "s-Closed" };

function pattern(es: Ep[], days: number) {
  if (!es.length) return "None";
  if (es.length >= 3 && es.length / days >= 1) return "Intermittent";
  if (es.some((e) => !e.end) && es.length <= 2) return "Continuous";
  return "Episodic";
}

export default function ReleaseTimelinePage() {
  const t = useTranslations();
  const go = useGo();
  const { twin: T, tick } = useTwin();
  const [days, setDays] = useState(1);
  const [sel, setSel] = useState("T-02");
  const [hist, setHist] = useState<Ep[]>([]);
  const [tip, setTip] = useState<{ ep: Ep; x: number; y: number } | null>(null);

  useEffect(() => {
    const load = () => api.get<{ episodes: ApiEp[] }>(`/api/releases?days=${days}`).then((r) =>
      setHist(r.episodes.map((e) => ({ id: e.id, tag: e.tag, start: new Date(e.started_at).getTime(), end: e.ended_at ? new Date(e.ended_at).getTime() : null, peak: e.peak_rate_kg_h, kg: e.mass_kg, det: e.detected_by })))).catch(() => {});
    load(); const i = setInterval(load, 60000); return () => clearInterval(i);
  }, [days]);

  const now = Date.now(), t0 = now - days * 864e5;
  // backend history + this session's live episodes (a live episode is only added once, by id prefix)
  const eps = useMemo(() => [...hist, ...T.liveEps.filter((e) => (e.end ?? now) >= t0)].sort((a, b) => a.start - b.start),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hist, tick, days]);
  const live = SOURCE_ORDER.filter((tag) => T.leaks[tag].cur > 0 || T.leaks[tag].on);
  const dur = (e: Ep) => (e.end ?? now) - Math.max(e.start, t0);
  const totalDur = eps.reduce((s, e) => s + dur(e), 0), totalKg = eps.reduce((s, e) => s + e.kg, 0);
  const intKg = eps.filter((e) => pattern(eps.filter((x) => x.tag === e.tag), days) === "Intermittent").reduce((s, e) => s + e.kg, 0);

  return (
    <div>
      <PageHead title={t("releases.title")} sub={t("releases.subtitle")}>
        <div className="seg">{[[1, "24 hours"], [7, "7 days"], [30, "30 days"]].map(([d, n]) => <button key={d} className={days === d ? "on" : ""} onClick={() => setDays(d as number)}>{n}</button>)}</div>
      </PageHead>
      <div className="grid g4">
        <Kpi l="Releasing right now" v={live.filter((x) => T.leaks[x].cur > 0).length} d={live.filter((x) => T.leaks[x].cur > 0).join(", ") || "All sources quiet"} cls={live.length ? "bad" : "good"} />
        <Kpi l="Releases in window" v={eps.length} d={`${SOURCE_ORDER.filter((x) => pattern(eps.filter((e) => e.tag === x), days) === "Intermittent").length} intermittent source(s)`} />
        <Kpi l="Time releasing" v={f(totalDur / 36e5, 1)} u="h" d="summed across all sources" />
        <Kpi l="Methane released" v={f(totalKg, 1)} u="kg" d={`${totalKg ? f((intKg / totalKg) * 100, 0) : 0}% from intermittent sources`} />
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3>Releasing right now<span className="r">Timers run live</span></h3>
        <div className="grid g3">
          {live.map((tag) => {
            const l = T.leaks[tag], on = l.cur > 0, ep = l.ep;
            return (
              <div key={tag} className={`clock ${l.int ? "int" : ""} ${on ? "" : "off"}`}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}><b>{tag} · {EQ_BY_TAG[tag].type}</b><span className={`tag ${l.int ? "t-Medium" : "t-Critical"}`}>{l.int ? "Intermittent" : "Continuous"}</span></div>
                <div className="tm">{on && ep ? clock(now - ep.start) : clock(now - l.offSince)}</div>
                <div style={{ fontSize: 12.5 }}>{on && ep ? <>Releasing since <b>{hm(ep.start)}</b> · {f(l.cur, 1)} kg/h · <b>{f(ep.kg, 2)} kg</b> so far</> : <>Vent closed, quiet since <b>{hm(l.offSince)}</b>. It will reopen.</>}</div>
                <div className="muted" style={{ fontSize: 11.5, marginTop: 4 }}>{l.eventId ? l.eventId + " · " : ""}{l.whatIf ? "what-if release · " : ""}{l.int ? `demo cycle ${Math.round(l.per * l.duty)} s on / ${Math.round(l.per * (1 - l.duty))} s off` : "steady release"}</div>
                <button className="btn sm" style={{ marginTop: 10 }} onClick={() => go.openLive(tag)}>View in live twin</button>
              </div>
            );
          })}
          {!live.length && <div className="empty" style={{ gridColumn: "1/-1" }}>No active releases. All sources are sealed.</div>}
        </div>
      </div>

      <div className="card" style={{ marginTop: 16 }}>
        <h3>Release timeline by source<span className="r">Bar colour = peak rate · hover for details · click to analyse</span></h3>
        <Gantt eps={eps} days={days} sel={sel} onSel={setSel} setTip={setTip} tip={tip} />
        <div className="lgd">
          {[["rgb(255,214,102)", "under 3 kg/h"], ["rgb(255,150,40)", "3–10 kg/h"], ["rgb(220,50,60)", "10–30 kg/h"], ["rgb(150,10,10)", "30+ kg/h"]].map(([c, n]) => <span key={n}><i style={{ background: c }} />{n}</span>)}
          <span><i style={{ background: "#fff", border: "2px solid #c62828" }} />still releasing</span>
        </div>
      </div>

      <div className="grid" style={{ gridTemplateColumns: "minmax(0,1.25fr) minmax(0,1fr)", marginTop: 16 }}>
        <div className="card"><h3>Source patterns<span className="r">in selected window</span></h3>
          <div className="scroll"><table><thead><tr><th>Source</th><th>Pattern</th><th className="n">Releases</th><th className="n hide-s">Time releasing</th><th className="n">Duty</th><th className="n">CH₄ kg</th><th>Status</th></tr></thead>
            <tbody>{SOURCE_ORDER.map((tag) => {
              const es = eps.filter((e) => e.tag === tag), p = pattern(es, days), d = es.reduce((s, e) => s + dur(e), 0), l = T.leaks[tag], on = l.cur > 0, last = es.length ? Math.max(...es.map((e) => e.end ?? now)) : null;
              return <tr key={tag} className="clk" onClick={() => setSel(tag)}><td><b>{tag}</b><div className="muted" style={{ fontSize: 11 }}>{EQ_BY_TAG[tag].type}</div></td><td><span className={`tag ${PTAG[p]}`}>{p}</span></td><td className="n num">{es.length}</td><td className="n num hide-s">{es.length ? fmtDur(d) : "—"}</td><td className="n num">{f((d / (now - t0)) * 100, 1)}%</td><td className="n num">{f(es.reduce((s, e) => s + e.kg, 0), 1)}</td><td style={{ fontSize: 12 }}>{on && l.ep ? <b style={{ color: "var(--cr)" }}>● Releasing {clock(now - l.ep.start)}</b> : last ? "Quiet · last " + (days === 1 ? hm(last) : dt(last, { month: "short", day: "numeric" })) : <span className="muted">No releases</span>}</td></tr>;
            })}</tbody></table></div></div>
        <Intermittency eps={eps.filter((e) => e.tag === sel)} tag={sel} days={days} setSel={setSel} t0={t0} now={now} />
      </div>

      <div className="card" style={{ marginTop: 16, padding: "6px 8px" }}>
        <h3 style={{ padding: "12px 12px 0" }}>Release log</h3>
        <div className="scroll"><table><thead><tr><th>Release</th><th>Source</th><th>Started</th><th>Ended</th><th className="n">Duration</th><th className="n">Peak kg/h</th><th className="n">CH₄ kg</th><th className="hide-s">Detected by</th></tr></thead>
          <tbody>{eps.slice().sort((a, b) => b.start - a.start).slice(0, 40).map((x) => (
            <tr key={x.id} className="clk" onClick={() => setSel(x.tag)}><td className="mono">{x.id.startsWith("LIVE") ? "LIVE" : x.id}</td><td><span className="dot" style={{ background: SRC_COLOR[x.tag], marginInlineEnd: 6 }} />{x.tag}</td><td className="num">{dt(x.start, { month: "short", day: "numeric" })} {hm(x.start)}</td><td className="num">{x.end ? hm(x.end) : <b style={{ color: "var(--cr)" }}>ongoing</b>}</td><td className="n num">{fmtDur((x.end ?? now) - x.start)}</td><td className="n num">{f(x.peak, 1)}</td><td className="n num">{f(x.kg, 2)}</td><td className="hide-s muted" style={{ fontSize: 12 }}>{x.det}</td></tr>))}
            {!eps.length && <tr><td colSpan={8} className="empty">No releases in this window.</td></tr>}</tbody></table></div>
      </div>
    </div>
  );
}

function Gantt({ eps, days, sel, onSel, tip, setTip }: { eps: Ep[]; days: number; sel: string; onSel: (t: string) => void; tip: { ep: Ep; x: number; y: number } | null; setTip: (t: any) => void }) {
  const { ref, w } = useWidth<HTMLDivElement>();
  const now = Date.now(), t0 = now - days * 864e5, rows = SOURCE_ORDER, L = w < 640 ? 70 : 160, R = 40, T = 28, rh = 38, H = T + rows.length * rh + 10;
  const X = (t: number) => L + ((t - t0) / (now - t0)) * (w - L - R);
  const step = days === 1 ? 3 * 36e5 : days === 7 ? 864e5 : 5 * 864e5, first = Math.ceil((t0 + 144e5) / step) * step - 144e5;
  const ticks: number[] = []; for (let t = first; t <= now; t += step) ticks.push(t);
  return (
    <div ref={ref} style={{ position: "relative", overflowX: "auto" }}>
      {w > 0 && (
        <svg width={Math.max(w, 520)} height={H} style={{ display: "block" }} onMouseLeave={() => setTip(null)}>
          {rows.map((id, i) => <rect key={id} x={0} y={T + i * rh} width={w} height={rh} fill={id === sel ? "#eef5f0" : i % 2 ? "#fff" : "#fbf8f4"} />)}
          {ticks.map((tk) => <g key={tk}><line x1={X(tk)} x2={X(tk)} y1={T - 4} y2={H - 10} stroke="#e8ded2" /><text x={X(tk)} y={15} fontSize="10.5" fill="#9aa59f" textAnchor="middle">{days === 1 ? hm(tk) : dt(tk, { month: "short", day: "numeric" })}</text></g>)}
          {rows.map((id, i) => {
            const y = T + i * rh;
            return (
              <g key={id}>
                <text x={10} y={y + rh / 2 + 4} fontSize="12" fontWeight="700" fill="#17261f" style={{ cursor: "pointer" }} onClick={() => onSel(id)}>{id}</text>
                {w >= 640 && <text x={62} y={y + rh / 2 + 4} fontSize="11" fill="#6c7a72">{EQ_BY_TAG[id].type}</text>}
                {eps.filter((e) => e.tag === id).map((e) => {
                  const x1 = X(Math.max(e.start, t0)), x2 = X(Math.min(e.end ?? now, now));
                  return (
                    <g key={e.id}>
                      <rect x={x1} y={y + 8} width={Math.max(2.5, x2 - x1)} height={rh - 16} rx="3" fill={rateColor(e.peak)} stroke={e.end ? "#fff" : "#c62828"} strokeWidth={e.end ? 0.6 : 2} style={{ cursor: "pointer" }}
                        onClick={() => onSel(id)} onMouseMove={(ev) => { const r = ref.current!.getBoundingClientRect(); setTip({ ep: e, x: ev.clientX - r.left + 14, y: ev.clientY - r.top + 14 }); }} />
                      {!e.end && <text x={Math.min(x2 + 5, w - 36)} y={y + rh / 2 + 4} fontSize="10.5" fontWeight="800" fill="#c62828">LIVE</text>}
                    </g>
                  );
                })}
              </g>
            );
          })}
          <line x1={X(now)} x2={X(now)} y1={T - 6} y2={H - 10} stroke="#c62828" strokeWidth="1.5" strokeDasharray="3 3" />
          <text x={X(now)} y={T - 8} fontSize="10" fontWeight="700" fill="#c62828" textAnchor="end">now</text>
        </svg>
      )}
      {tip && (
        <div className="tip2" style={{ display: "block", left: Math.min(tip.x, w - 260), top: tip.y }}>
          <b>{tip.ep.id.startsWith("LIVE") ? "LIVE" : tip.ep.id} · {tip.ep.tag}</b><br />{dt(tip.ep.start, { month: "short", day: "numeric" })} {hm(tip.ep.start)} → {tip.ep.end ? hm(tip.ep.end) : <b style={{ color: "#ff8a80" }}>still releasing</b>}<br />
          Duration {fmtDur((tip.ep.end ?? Date.now()) - tip.ep.start)} · peak {f(tip.ep.peak, 1)} kg/h<br />{f(tip.ep.kg, 2)} kg CH₄ · {tip.ep.det}
        </div>
      )}
    </div>
  );
}

function Intermittency({ eps, tag, days, setSel, t0, now }: { eps: Ep[]; tag: string; days: number; setSel: (t: string) => void; t0: number; now: number }) {
  const { ref, w, h } = useWidth<HTMLDivElement>();
  const H = h || 220;
  const dur = eps.reduce((s, e) => s + (Math.min(e.end ?? now, now) - Math.max(e.start, t0)), 0), kg = eps.reduce((s, e) => s + e.kg, 0), n = eps.length;
  // share of release time inside a 07:00-15:00 walk-by survey window (what a periodic survey would see)
  let walk = 0, walkOn = 0;
  for (let i = 0; i < 400; i++) { const tt = t0 + ((now - t0) * i) / 400, hr = +dt(tt, { hour: "numeric", hourCycle: "h23" }) % 24; if (hr >= 7 && hr < 15) { walk++; if (eps.some((e) => e.start <= tt && (e.end ?? now) >= tt)) walkOn++; } }
  const noon = eps.filter((e) => { const hr = +dt(e.start, { hour: "numeric", hourCycle: "h23" }) % 24; return hr >= 11 && hr <= 17; }).length;
  let body: React.ReactNode = null;
  if (w) {
    const N = Math.max(60, Math.min(700, Math.floor(w))), L = 36, R = 10, T = 12, B = 22, iw = w - L - R, ih = H - T - B, mx = Math.max(1, ...eps.map((e) => e.peak)) * 1.2;
    const X = (i: number) => L + (i / N) * iw, Y = (v: number) => T + ih - (v / mx) * ih;
    let p = `M${X(0)} ${Y(0)}`;
    for (let i = 0; i <= N; i++) { const tt = t0 + ((now - t0) * i) / N, e = eps.find((x) => x.start <= tt && (x.end ?? now) >= tt); p += `L${X(i).toFixed(1)} ${Y(e ? e.peak : 0).toFixed(1)}`; }
    body = (
      <svg width={w} height={H}>
        {[0, 1, 2, 3].map((k) => { const v = (mx * k) / 3, y = Y(v); return <g key={k}><line x1={L} x2={w - R} y1={y} y2={y} stroke="#efe7de" /><text x={L - 5} y={y + 4} fontSize="10" fill="#9aa59f" textAnchor="end">{f(v, v < 10 ? 1 : 0)}</text></g>; })}
        <path d={`${p}L${X(N)} ${Y(0)}Z`} fill={SRC_COLOR[tag]} opacity=".28" /><path d={p} fill="none" stroke={SRC_COLOR[tag]} strokeWidth="1.6" />
        {(days === 1 ? [0, 0.25, 0.5, 0.75, 1] : [0, 0.5, 1]).map((k) => <text key={k} x={L + k * iw} y={H - 5} fontSize="10" fill="#9aa59f" textAnchor={k === 0 ? "start" : k === 1 ? "end" : "middle"}>{days === 1 ? hm(t0 + (now - t0) * k) : dt(t0 + (now - t0) * k, { month: "short", day: "numeric" })}</text>)}
        <text x={L} y={T - 2} fontSize="10" fill="#9aa59f">kg/h</text>
      </svg>
    );
  }
  return (
    <div className="card">
      <h3>Intermittency: {tag} {EQ_BY_TAG[tag].type.toLowerCase()}<span className="r"><select value={tag} onChange={(e) => setSel(e.target.value)} aria-label="Source" style={{ minHeight: 30, padding: "3px 8px", fontSize: 12 }}>{SOURCE_ORDER.map((r) => <option key={r}>{r}</option>)}</select></span></h3>
      <div ref={ref} style={{ height: 220, position: "relative" }}>{body}</div>
      <p className="muted" style={{ fontSize: 12.5, margin: "10px 0 0" }}>
        {n ? <><b>{tag}</b> released <b>{n}</b> time{n === 1 ? "" : "s"} in this window, <b>{fmtDur(dur)}</b> in total ({f((dur / (now - t0)) * 100, 0)}% of the time), <b>{f(kg, 1)} kg</b> CH₄. Average release {fmtDur(dur / n)}.{n >= 3 && <> {f((noon / n) * 100, 0)}% of releases start between 11:00 and 17:00{noon / n > 0.6 ? ": the signature of solar-driven tank breathing" : ""}.</>} A single walk-by survey during working hours (07:00–15:00) would catch it about <b>{f(walk ? (walkOn / walk) * 100 : 0, 0)}%</b> of the time; continuous monitoring catches every release.</> : `No releases from ${tag} in this window.`}
      </p>
    </div>
  );
}
void useRef;
