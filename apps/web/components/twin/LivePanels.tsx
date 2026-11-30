"use client";

import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { DEMO_STAGES } from "@/lib/demoStages";
import { EQ, EQ_BY_TAG, SENSOR_COLORS, SENSOR_STATUS_LABEL, WHERE_TO_CHECK, compass, conc, f, hm, sensorStatus } from "@/lib/twin/model";
import { simState, useTwin } from "@/lib/twin/store";
import { useGo } from "@/lib/twin/nav";
import { useDemo } from "@/components/DemoProvider";
import { Spark } from "@/components/ui";
import { NewWorkOrderModal } from "@/components/NewWorkOrderModal";

const CHIPS: [string, string][] = [["attr", "Attribution overlay"], ["cov", "Coverage / blind spots"], ["plume", "CH₄ plume"], ["heat", "Ground concentration"], ["drone", "Drone patrol"], ["ogi", "OGI camera"], ["labels", "Labels"], ["night", "Night"]];

export function Chips() {
  const { twin: T, act } = useTwin();
  return (
    <div className="lvtop">
      {CHIPS.map(([k, n]) => (
        <button key={k} className={`chip ${T.tg[k as keyof typeof T.tg] ? "on" : ""}`} onClick={() => act.toggle(k as any)}><i />{n}</button>
      ))}
      {T.tg.cov && <span className="muted" style={{ fontSize: 12 }}>Fixed-sensor coverage {f(T.covPct, 0)}% of pad · T-02 and KOD-01 sit in blind spots</span>}
    </div>
  );
}

export function KpiStrip() {
  const { twin: T } = useTwin();
  const q = T.qNow, s3 = T.sensors[2], tq = Object.values(T.leaks).reduce((s, l) => s + l.cur, 0);
  const top = T.cand?.[0];
  const cells: [string, string, string, string][] = [
    ["Est. emission rate", T.qd ? f(q, 1) : q > 0 ? "≈" + f(q, 0) : "0.0", "kg/h", T.qd ? "±15% · plume inversion" : q > 0 ? "quantifying…" : "no C-03 release"],
    ["Peak CH₄ at S3", f(s3.v, 1), "ppm", "Background 2.0 ppm"],
    ["Gas value lost", f(tq * T.price, 2), "OMR/h", "All active sources"],
    ["CO₂ equivalent", f((tq * 24 * T.gwp) / 1000, 2), "t/day", `GWP-100 ×${T.gwp}`],
    ["Attribution", top ? top[0] : "—", top ? top[1] + "%" : "", T.stage >= 6 ? "Source attributed" : "awaiting candidates"],
  ];
  return (
    <div className="ks" style={{ margin: "0 0 14px" }}>
      {cells.map(([l, v, u, d]) => (
        <div className="card" key={l}><div className="l">{l}</div><div className="v num">{v}<small>{u}</small></div><div className="d">{d}</div></div>
      ))}
    </div>
  );
}

export function LeftTabs() {
  const [tab, setTab] = useState<"sn" | "wind" | "drn" | "pipe">("sn");
  return (
    <div className="card">
      <div className="tabs">
        {([["sn", "Sensors"], ["wind", "Wind"], ["drn", "Drone"], ["pipe", "Pipeline"]] as const).map(([k, n]) => (
          <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{n}</button>
        ))}
      </div>
      {tab === "sn" && <SensorList />}
      {tab === "wind" && <WindPanel />}
      {tab === "drn" && <DronePanel />}
      {tab === "pipe" && <PipelinePanel />}
    </div>
  );
}

function SensorList() {
  const { twin: T, act } = useTwin();
  return (
    <div>
      <div className="muted" style={{ fontSize: 11.5, margin: "-2px 0 4px" }}>{T.sensors.filter((s) => s.on).length}/6 online</div>
      {T.sensors.map((s) => {
        const st = sensorStatus(s.on, s.v);
        return (
          <div key={s.tag} className={`sn ${T.selSn === s.tag ? "sel" : ""}`} onClick={() => act.selectSn(s.tag)}>
            <span className={`tg ${st}`}>{s.tag}</span>
            <span style={{ width: 54, height: 22, flex: "none" }}><Spark d={s.h.slice(-30)} c={SENSOR_COLORS[st]} w={54} h={22} /></span>
            <span className="rd num">{s.on ? f(s.v, 1) : "—"}<small>{s.on ? "ppm · " + SENSOR_STATUS_LABEL[st] : "offline"}</small></span>
          </div>
        );
      })}
    </div>
  );
}

function WindPanel() {
  const { twin: T, act } = useTwin();
  const w = T.wind, r = T.leaks["C-03"].cur > 0 ? T.leaks["C-03"].reach : 0;
  return (
    <div>
      <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <svg width="70" height="70" viewBox="-35 -35 70 70">
          <circle r="32" fill="#f7f1ea" stroke="#e4d8c9" />
          {["N", "E", "S", "W"].map((c, i) => <text key={c} x={Math.sin((i * Math.PI) / 2) * 24} y={-Math.cos((i * Math.PI) / 2) * 24 + 3.5} fontSize="9" fill="#9aa59f" textAnchor="middle" fontWeight="700">{c}</text>)}
          <path d="M0 -17L6 9L0 4L-6 9Z" fill="#2a6049" transform={`rotate(${w.dir + 180})`} />
        </svg>
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 20, fontWeight: 700 }} className="num">{f(w.spd, 1)} <small className="muted" style={{ fontSize: 12 }}>m/s</small></div>
          <div className="muted" style={{ fontSize: 12 }}>from {compass(w.dir)} · {Math.round(w.dir)}° · stability D</div>
        </div>
      </div>
      <dl className="dr" style={{ marginTop: 10 }}>
        <dt>Plume carries toward</dt><dd>{compass(w.dir + 180)}</dd>
        <dt>Reach above 5 ppm</dt><dd className="num">{r} m</dd>
        <dt>Downwind sensors</dt><dd>{T.leaks["C-03"].cur > 0 ? "S3, S4" : "—"}</dd>
        <dt>Source</dt><dd>{T.replay ? "stored replay" : T.lastBackendTick && Date.now() - T.lastBackendTick < 4000 ? "backend stream" : w.live ? "met-mast (local)" : "manual"}</dd>
      </dl>
      <label className="muted" style={{ fontSize: 11, display: "flex", justifyContent: "space-between", marginTop: 10 }}>
        Direction<span><input type="checkbox" checked={w.live} onChange={(e) => act.setWind({ live: e.target.checked })} /> live met mast</span>
      </label>
      <input type="range" min={0} max={359} value={Math.round(w.dir)} aria-label="Wind direction" onChange={(e) => act.setWind({ dir: +e.target.value, live: false })} />
      <label className="muted" style={{ fontSize: 11 }}>Speed</label>
      <input type="range" min={0.5} max={12} step={0.1} value={w.spd} aria-label="Wind speed" onChange={(e) => act.setWind({ spd: +e.target.value, live: false })} />
    </div>
  );
}

function DronePanel() {
  const { twin: T, act } = useTwin();
  const D = T.drone;
  const label = D.mode === "patrol" ? "Autonomous patrol" : D.mode === "dispatch" ? "Dispatched to C-03" : "Hovering · verifying C-03";
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}><span className={`dot ${D.mode === "patrol" ? "d-n" : "d-e"}`} /><b style={{ fontSize: 13 }}>{label}</b></div>
      <dl className="dr" style={{ marginTop: 8 }}><dt>Battery</dt><dd className="num">{Math.round(D.bat)}%</dd><dt>Altitude</dt><dd className="num">{Math.round(D.alt)} m AGL</dd><dt>Payload</dt><dd>OGI 3.3 µm + TDLAS</dd></dl>
      <div style={{ display: "flex", gap: 6, marginTop: 10, flexWrap: "wrap" }}>
        <button className="btn sm" onClick={() => act.setDrone("dispatch")}>Dispatch to C-03</button>
        <button className="btn sm" onClick={() => act.setDrone("patrol")}>Resume patrol</button>
        <button className="btn sm" onClick={() => act.camera("drone")}>Follow cam</button>
      </div>
    </div>
  );
}

function PipelinePanel() {
  const { twin: T } = useTwin();
  const demo = useDemo();
  const s = T.stage;
  return (
    <div>
      <div className="muted" style={{ fontSize: 11.5, marginBottom: 6 }}>Event <b>{demo.eventId ?? "—"}</b></div>
      <ol className="stp">
        {DEMO_STAGES.map((st, i) => {
          const done = i < s || (s === DEMO_STAGES.length - 1 && !demo.running);
          return <li key={st.key} className={done ? "done" : i === s ? "cur" : ""}><i>{done ? "✓" : ""}</i>{st.label}</li>;
        })}
      </ol>
    </div>
  );
}

/** What-if simulator. It changes the twin only; backend event records are untouched. */
export function SimulatorPanel() {
  const { twin: T, act } = useTwin();
  const [tag, setTag] = useState("C-03");
  const [q, setQ] = useState(28.1);
  const [int, setInt] = useState(false);
  const l = T.leaks[tag];
  const s = simState[tag];
  const on = !!(s ? s.on : l.on);
  const pt = EQ_BY_TAG[tag];
  const ns = T.sensors.slice().sort((a, b) => Math.hypot(a.x - pt.x, a.z - pt.z) - Math.hypot(b.x - pt.x, b.z - pt.z))[0];
  const far = Math.hypot(ns.x - pt.x, ns.z - pt.z) > ns.rad;
  useEffect(() => { setQ(simState[tag]?.q ?? l.q ?? 6); setInt(simState[tag]?.int ?? l.int); /* eslint-disable-next-line */ }, [tag]);
  return (
    <div className="card sim">
      <h3>Release simulator</h3>
      <p className="muted" style={{ fontSize: 12, margin: "-6px 0 10px" }}>What-if only: sets a source and rate on the twin. The plume, sensors and numbers follow it. Backend event records are not changed.</p>
      <label className="muted" style={{ fontSize: 11.5, fontWeight: 600, display: "block" }}>Source
        <select value={tag} onChange={(e) => setTag(e.target.value)} style={{ width: "100%", marginTop: 4 }}>{EQ.map((e) => <option key={e.tag} value={e.tag}>{e.tag} · {e.type}</option>)}</select>
      </label>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", marginTop: 12 }}>
        <span className="muted" style={{ fontSize: 11.5, fontWeight: 600 }}>Release rate</span>
        <span className="big num">{f(q, 1)}<small className="muted" style={{ fontSize: 12, fontWeight: 600 }}> kg/h</small></span>
      </div>
      <input type="range" min={0.5} max={60} step={0.5} value={q} aria-label="Release rate" onChange={(e) => { setQ(+e.target.value); act.simRate(tag, +e.target.value); }} />
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10.5, color: "var(--mu)" }}><span>0.5</span><span>small leak · 5</span><span>super-emitter · 60</span></div>
      <div className="seg" style={{ width: "100%", marginTop: 10, display: "flex" }}>
        <button className={int ? "" : "on"} style={{ flex: 1 }} onClick={() => setInt(false)}>Continuous</button>
        <button className={int ? "on" : ""} style={{ flex: 1 }} onClick={() => setInt(true)}>Intermittent</button>
      </div>
      <dl className="dr" style={{ marginTop: 12 }}>
        <dt>Status</dt><dd style={{ color: on && l.cur > 0 ? "var(--cr)" : "inherit" }}>{on ? (l.cur > 0 ? "● Releasing" : "Intermittent · paused") : "Stopped"}</dd>
        <dt>Plume above 5 ppm</dt><dd className="num">{on && l.cur > 0 ? l.reach + " m long" : "—"}</dd>
        <dt>Nearest sensor</dt><dd className="num">{ns.tag} · {f(ns.v, 1)} ppm{far ? " · out of range" : ""}</dd>
        <dt>CO₂e · gas lost</dt><dd className="num">{f((l.cur * 24 * T.gwp) / 1000, 2)} t/d · {f(l.cur * T.price, 2)} OMR/h</dd>
      </dl>
      <button className={`btn ${on ? "" : "red"}`} style={{ width: "100%", marginTop: 10 }} onClick={() => (on ? act.simStop(tag) : act.simStart(tag, q, int))}>{on ? "Stop release" : "Start release"}</button>
    </div>
  );
}

export function AlertFeed() {
  const { twin: T, act } = useTwin();
  const go = useGo();
  return (
    <div className="card feed">
      <h3>Live alert feed<span className="r"><a href="#" onClick={(e) => { e.preventDefault(); window.dispatchEvent(new Event("emissiq:bell")); act.markRead(); }}>All alerts</a></span></h3>
      <div>
        {T.alerts.slice(0, 6).map((a) => (
          <div key={a.id} className="fe" onClick={() => go.alertRef(a.ref)}>
            <i className={{ crit: "c", warn: "w", info: "i", ok: "o" }[a.sev]} /><span>{a.msg}</span><time>{hm(a.t)}</time>
          </div>
        ))}
        {!T.alerts.length && <div className="muted" style={{ fontSize: 12.5 }}>No alerts yet.</div>}
      </div>
    </div>
  );
}

interface EqDetail {
  current_event: { id: string; status: string } | null;
  maintenance: { task: string; discipline: string; due_at: string | null; overdue: boolean }[];
  previous_events: { id: string; peak_emission_rate_kg_h: number | null; severity: string; started_at: string }[];
  recommended_inspection: { title: string; discipline: string; steps: string[]; linked_overdue_task: string | null };
}

export function DetailPanel() {
  const { twin: T, events, act, tick } = useTwin();
  const go = useGo();
  const demo = useDemo();
  const [d, setD] = useState<EqDetail | null>(null);
  const [wo, setWo] = useState<string | null>(null);
  const tag = T.selEq;
  useEffect(() => {
    setD(null);
    if (!tag) return;
    api.get<EqDetail>(`/api/equipment/${tag}`).then(setD).catch(() => {});
  }, [tag, demo.version]);

  if (T.selObj) return <ObjCard />;
  if (T.selSn) {
    const s = T.sensors.find((x) => x.tag === T.selSn)!, st = sensorStatus(s.on, s.v);
    return (
      <div className="card dp rpn">
        <button className="close" onClick={act.clearSel}>✕</button>
        <h2>Sensor {s.tag}</h2><div className="sub">Fixed point CH₄ detector · TDLAS</div>
        <div className="chips"><span className={`tag ${st === "n" ? "t-Normal" : st === "e" ? "t-Medium" : st === "c" ? "t-Critical" : "s-Closed"}`}>{SENSOR_STATUS_LABEL[st]}</span><span className="tag s-Closed">battery {s.bat}%</span></div>
        <div className="sec">Live reading</div>
        <div className="tiles"><div className={st === "c" ? "al" : ""}><small>CH₄ concentration</small><b className="num">{s.on ? f(s.v, 1) : "—"} ppm</b></div><div><small>Detection radius</small><b>{s.rad} m</b></div><div><small>Last calibration</small><b>{s.cal} days ago</b></div><div><small>Sample interval</small><b>1 s</b></div></div>
        <div className="sec">Last 60 seconds</div>
        <div style={{ height: 60 }}><Spark d={s.h} c={SENSOR_COLORS[st]} w={300} h={60} /></div>
      </div>
    );
  }
  const e = EQ_BY_TAG[tag || "C-03"];
  const ev = events.find((x) => x.equipment_tag === e.tag && x.status !== "Closed");
  const prev = events.filter((x) => x.equipment_tag === e.tag).slice(0, 5);
  const ovd = d?.maintenance.filter((m) => m.overdue).length ?? 0;
  const lk = T.leaks[e.tag];
  const nearC = conc(e.x, e.z, T.wind, Object.values(T.leaks));
  const cand = T.cand?.find((c) => c[0] === e.tag);
  const insp = d?.recommended_inspection;
  return (
    <div className="card dp rpn">
      <button className="close" onClick={act.clearSel}>✕</button>
      <h2>{e.tag}</h2><div className="sub">{e.name}</div>
      <div className="chips">
        <span className="tag s-InProgress">running</span><span className="tag s-Closed">criticality {e.crit}%</span>
        {ovd > 0 && <span className="tag s-Overdue">{ovd} overdue</span>}
        {cand && T.tg.attr && <span className="tag t-Critical">attribution {cand[1]}%</span>}
      </div>
      <div className="sec">Live process <span style={{ textTransform: "none", letterSpacing: 0 }}>· simulated</span></div>
      <div className="tiles">
        {e.proc.map(([n, v, u, j], i) => {
          let val: string | number = v;
          if (typeof v === "number") { const base = e.tag === "C-03" && i === 0 ? T.pressure : v + Math.sin(tick * 1.7 + i * 3.1) * j; val = f(base, v < 10 && v % 1 ? 2 : v > 100 ? 0 : 1); }
          return <div key={n}><small>{n}</small><b className="num">{val} {u}</b></div>;
        })}
        <div className={nearC > 5 ? "al" : ""}><small>CH₄ nearby (ppm)</small><b className="num">{f(nearC, 1)} ppm</b></div>
        <div className={lk.cur > 0 ? "al" : ""}><small>Est. emission rate</small><b className="num">{f(lk.cur, 1)} kg/h</b><em>{lk.cur > 0 ? "±15%" : "no release"}</em></div>
      </div>
      <div className="sec">Current event</div>
      {ev ? <button className="evl" onClick={() => go.openEvent(ev.id)}><b>{ev.id}</b><span>{ev.severity} · {ev.attribution_confidence != null ? Math.round(ev.attribution_confidence * 100) : "—"}% conf →</span></button> : <div className="muted" style={{ fontSize: 12.5 }}>No active event.</div>}
      <div className="sec">Maintenance status</div>
      {(d?.maintenance ?? []).map((m) => (
        <div className="mt" key={m.task}><div className="t"><b className={m.overdue ? "od" : ""}>{m.task}</b><span>{m.discipline} · due {m.due_at ? new Date(m.due_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—"}</span></div>{m.overdue && <span className="tag s-Overdue">OVERDUE</span>}</div>
      ))}
      {d && !d.maintenance.length && <div className="muted" style={{ fontSize: 12 }}>No maintenance records.</div>}
      <div className="sec">Previous events ({prev.length})</div>
      {prev.map((p) => <div className="pev" key={p.id}><a href="#" className="mono" onClick={(x) => { x.preventDefault(); go.openEvent(p.id); }}>{p.id}</a><span className="num">{f(p.peak_emission_rate_kg_h, 1)} kg/h <span className={`tag t-${p.severity}`}>{p.severity}</span></span></div>)}
      {!prev.length && <div className="muted" style={{ fontSize: 12 }}>None recorded.</div>}
      <div className="sec">Recommended inspection</div>
      {insp ? (<><b style={{ fontSize: 12.5 }}>{insp.title}</b><div className="muted" style={{ fontSize: 11 }}>{insp.discipline}</div><ul className="ck">{insp.steps.map((s) => <li key={s}>{s}</li>)}</ul>{insp.linked_overdue_task && <div style={{ fontSize: 11.5, color: "var(--cr)", marginTop: 6 }}>Linked overdue task: {insp.linked_overdue_task}</div>}</>) : <div className="muted" style={{ fontSize: 12 }}>Loading…</div>}
      {WHERE_TO_CHECK[e.tag] && <div style={{ fontSize: 12, marginTop: 8 }}><b>Where to inspect:</b> {WHERE_TO_CHECK[e.tag]}</div>}
      <div style={{ display: "flex", gap: 6, marginTop: 14, flexWrap: "wrap" }}>
        <button className="btn sm gr" onClick={() => setWo(e.tag)}>Create work order</button>
        <button className="btn sm" onClick={() => go.investigate(e.tag)}>✦ Investigate</button>
        {ev && <button className="btn sm" onClick={() => go.openEvent(ev.id)}>Open event</button>}
      </div>
      <NewWorkOrderModal open={!!wo} onClose={() => setWo(null)} eventId={ev?.id} tag={wo} priority={ev?.priority} onCreated={act.refresh} />
    </div>
  );
}

function ObjCard() {
  const { twin: T, act } = useTwin();
  const go = useGo();
  const o = T.selObj;
  const lk = Object.values(T.leaks);
  const c = o.pt ? conc(o.pt[0], o.pt[2], T.wind, lk) : 2;
  const pe = o.eq && EQ_BY_TAG[o.eq];
  const leakTag = o.leak || o.eq;
  const L = leakTag ? T.leaks[leakTag] : null;
  let rows: [string, string][] = (o.data || []).slice();
  if (o.type === "Windsock") rows = [["Wind", `${f(T.wind.spd, 1)} m/s from ${compass(T.wind.dir)}`], ["Gas drifts toward", compass(T.wind.dir + 180)]];
  if (o.type === "Methane plume" && L) rows = [["Release rate", f(L.cur, 1) + " kg/h"], ["Plume above 5 ppm", (L.reach || 0) + " m"], ["Drift", compass(T.wind.dir + 180) + " at " + f(T.wind.spd, 1) + " m/s"], ["CO₂e", f((L.cur * 24 * T.gwp) / 1000, 2) + " t/day"]];
  const part = pe || (o.leak && EQ_BY_TAG[o.leak]);
  return (
    <div className="card dp rpn">
      <button className="close" onClick={act.clearSel}>✕</button>
      <span className="tag s-Closed">{o.type}</span>
      <h2 style={{ marginTop: 8 }}>{o.type === "Methane plume" ? "Plume from " + o.leak : o.tag || o.type}</h2>
      <div className="sub">{o.type === "Methane plume" ? "Size, density and colour are computed from the release rate and wind." : o.desc || ""}</div>
      {L && L.cur > 0 && <div className="tiles" style={{ marginTop: 12 }}><div className="al" style={{ gridColumn: "1/-1" }}><small>⚠ Alert</small><b>{L.tag} is releasing {f(L.cur, 1)} kg/h CH₄</b></div></div>}
      <div className="sec">At this location</div>
      <div className="tiles"><div className={c >= 5 ? "al" : ""}><small>CH₄ concentration</small><b className="num">{f(c, 1)} ppm</b><em>{c >= 25 ? "Critical" : c >= 5 ? "Elevated" : "Background"}</em></div>{rows.map(([k, v]) => <div key={k}><small>{k}</small><b style={{ fontSize: 13 }}>{v}</b></div>)}</div>
      {part && (<><div className="sec">Part of</div><button className="evl" style={{ background: "#f7f1ea" }} onClick={() => act.selectEq(part.tag)}><b style={{ color: "var(--ink)" }}>{part.tag}</b><span>{part.name} →</span></button></>)}
      {part && WHERE_TO_CHECK[part.tag] && <><div className="sec">Where to inspect</div><div style={{ fontSize: 12.5 }}>{WHERE_TO_CHECK[part.tag]}</div></>}
      {part && <div style={{ display: "flex", gap: 6, marginTop: 14 }}><button className="btn sm" onClick={() => go.investigate(part.tag)}>✦ Investigate</button></div>}
    </div>
  );
}
