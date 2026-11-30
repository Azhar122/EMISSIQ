"use client";

/** Live twin state.
 *
 *  One mutable `twin` object is the single source the 3D scene, the 2D plan and
 *  the panels all read. A provider ticks it from three inputs:
 *    - the backend (events, release history, WebSocket sensor/weather ticks and
 *      demo stages), which is authoritative;
 *    - a Gaussian plume model that fills in sensor values and plume geometry
 *      whenever the backend is not streaming;
 *    - an optional local what-if simulator, clearly separate from backend data.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, EventSummary, Candidate } from "@/lib/api";
import { DEMO_STAGES } from "@/lib/demoStages";
import { useDemo } from "@/components/DemoProvider";
import {
  EQ, LEAK_PT, SENSOR_LAYOUT, SENSOR_RADIUS, Wind, conc, plumeReach, rnd, clamp, sensorStatus, SensorStatus, bakeHeat, bakeCoverage, f, hm, fmtDur, EQ_BY_TAG,
} from "./model";

export interface SensorState {
  tag: string; x: number; z: number; rad: number; v: number; on: boolean; h: number[]; bat: number; cal: number;
  ls?: SensorStatus; cn?: number; cand?: SensorStatus;
}
export interface LiveEp { id: string; tag: string; start: number; end: number | null; peak: number; kg: number; det: string }
export interface LeakState {
  tag: string; q: number; cur: number; on: boolean; int: boolean; per: number; duty: number; ph: number; reach: number;
  eventId: string | null; ep: LiveEp | null; offSince: number; whatIf: boolean;
}
export interface AlertItem { id: number; t: number; sev: "crit" | "warn" | "info" | "ok"; msg: string; ref?: { ev?: string; eq?: string; sn?: string } }
export interface Toggles { attr: boolean; cov: boolean; plume: boolean; heat: boolean; drone: boolean; ogi: boolean; labels: boolean; night: boolean; ogiFull: boolean }
export interface ReplayState {
  sensors: Map<string, number>; windSpd: number; windDir: number; pressure: number | null; qFrac: number; stage: number; eventRate: number; eventId: string | null; cand: [string, number][] | null;
}
export interface DroneState { mode: "patrol" | "dispatch" | "hover"; bat: number; alt: number }
export type CamCmd = { type: "cam"; key: string } | { type: "fly"; tag: string } | { type: "flyPt"; x: number; y: number; z: number };

export interface TwinStore {
  wind: Wind; sensors: SensorState[]; leaks: Record<string, LeakState>; tg: Toggles;
  selEq: string | null; selSn: string | null; selObj: any | null; vmode: "3d" | "2d";
  cand: [string, number][] | null; stage: number; demoRun: boolean; pressure: number; qNow: number; qd: boolean;
  replay: ReplayState | null; liveEps: LiveEp[]; alerts: AlertItem[]; unread: number;
  cmds: CamCmd[]; heatDirty: boolean; covPct: number; heatURL: string; covURL: string; price: number; gwp: number;
  drone: DroneState; patterns: Record<string, string>; banner: string | null; tickAt: number; lastBackendTick: number;
}

const mkSensors = (): SensorState[] =>
  SENSOR_LAYOUT.map((s, i) => ({ ...s, rad: SENSOR_RADIUS, v: 2, on: true, h: [], bat: 71 + i * 5, cal: 6 + i * 7 }));
const mkLeaks = (): Record<string, LeakState> =>
  Object.fromEntries(EQ.map((e) => [e.tag, { tag: e.tag, q: 0, cur: 0, on: false, int: false, per: 150, duty: 0.55, ph: 0, reach: 0, eventId: null, ep: null, offSince: Date.now(), whatIf: false }]));

export const twin: TwinStore = {
  wind: { dir: 315, spd: 4.9, live: true }, sensors: mkSensors(), leaks: mkLeaks(),
  tg: { attr: true, cov: false, plume: true, heat: true, drone: true, ogi: true, labels: true, night: false, ogiFull: false },
  selEq: "C-03", selSn: null, selObj: null, vmode: "3d", cand: null, stage: -1, demoRun: false, pressure: 62.13, qNow: 0, qd: false,
  replay: null, liveEps: [], alerts: [], unread: 0, cmds: [], heatDirty: true, covPct: 0, heatURL: "", covURL: "", price: 0.0784, gwp: 29.8,
  drone: { mode: "patrol", bat: 84, alt: 32 }, patterns: {}, banner: null, tickAt: 0, lastBackendTick: 0,
};

export const heatCanvas = typeof document !== "undefined" ? document.createElement("canvas") : (null as unknown as HTMLCanvasElement);
export const covCanvas = typeof document !== "undefined" ? document.createElement("canvas") : (null as unknown as HTMLCanvasElement);

let alertSeq = 0;
export function pushAlert(sev: AlertItem["sev"], msg: string, ref?: AlertItem["ref"], quiet = false, t = Date.now()) {
  twin.alerts.unshift({ id: ++alertSeq, t, sev, msg, ref });
  if (twin.alerts.length > 80) twin.alerts.pop();
  twin.unread++;
  if (!quiet && typeof window !== "undefined") window.dispatchEvent(new CustomEvent("emissiq:toast", { detail: { msg: (sev === "crit" ? "⚠ " : "") + msg, cr: sev === "crit" } }));
  if (sev === "crit" && typeof window !== "undefined") window.dispatchEvent(new Event("emissiq:ring"));
}
export const toast = (msg: string, cr = false) => typeof window !== "undefined" && window.dispatchEvent(new CustomEvent("emissiq:toast", { detail: { msg, cr } }));

interface Actions {
  toggle: (k: keyof Toggles) => void;
  selectEq: (tag: string) => void; selectSn: (tag: string) => void; selectObj: (o: any) => void; clearSel: () => void;
  camera: (key: string) => void; setVmode: (m: "3d" | "2d") => void;
  setWind: (p: Partial<Wind>) => void; setDrone: (m: DroneState["mode"]) => void;
  setReplay: (r: ReplayState | null) => void;
  simStart: (tag: string, q: number, int: boolean) => void; simStop: (tag: string) => void; simRate: (tag: string, q: number) => void;
  markRead: () => void; refresh: () => void;
}
interface Ctx { tick: number; events: EventSummary[]; act: Actions; twin: TwinStore }
const TwinCtx = createContext<Ctx | null>(null);

const sim: Record<string, { on: boolean; q: number; int: boolean }> = {};

export function TwinProvider({ children }: { children: React.ReactNode }) {
  const demo = useDemo();
  const [tick, setTick] = useState(0);
  const [events, setEvents] = useState<EventSummary[]>([]);
  const evRef = useRef<EventSummary[]>([]);
  const demoRef = useRef(demo);
  demoRef.current = demo;
  const lastTickRef = useRef<unknown>(null);
  const candFor = useRef<string | null>(null);
  const lastStageSeen = useRef(-2);

  const loadEvents = useCallback(() => {
    api.get<EventSummary[]>("/api/events?limit=100").then((r) => { evRef.current = r; setEvents(r); }).catch(() => {});
  }, []);
  useEffect(() => { loadEvents(); const i = setInterval(loadEvents, 8000); return () => clearInterval(i); }, [loadEvents]);
  useEffect(() => { loadEvents(); }, [demo.version, loadEvents]);

  // one-time: economics, release patterns, persisted alert feed
  useEffect(() => {
    api.get<{ omr_per_kg_ch4: number; gwp100: number }>("/api/economics").then((e) => { twin.price = e.omr_per_kg_ch4; twin.gwp = e.gwp100; }).catch(() => {});
    const loadPat = () =>
      api.get<{ sources: { tag: string; pattern: string }[] }>("/api/releases?days=30").then((r) => {
        r.sources.forEach((s) => (twin.patterns[s.tag] = s.pattern));
      }).catch(() => {});
    loadPat();
    const i = setInterval(loadPat, 60000);
    api.get<{ t: string; sev: AlertItem["sev"]; msg: string; ref: AlertItem["ref"] | null }[]>("/api/alerts?limit=20").then((rows) => {
      rows.slice().reverse().forEach((a) => {
        if (!twin.alerts.some((x) => x.msg === a.msg)) {
          twin.alerts.unshift({ id: ++alertSeq, t: new Date(a.t).getTime(), sev: a.sev, msg: a.msg, ref: a.ref || undefined });
        }
      });
      twin.alerts.sort((a, b) => b.t - a.t);
      twin.unread = Math.min(twin.alerts.length, 5);
    }).catch(() => {});
    return () => clearInterval(i);
  }, []);

  // stage-driven alerts and camera choreography
  useEffect(() => {
    const idx = demo.currentStageKey ? DEMO_STAGES.findIndex((s) => s.key === demo.currentStageKey) : -1;
    if (idx === lastStageSeen.current) return;
    const prev = lastStageSeen.current;
    lastStageSeen.current = idx;
    if (prev === -2 || idx < 0) return;
    if (!demo.running && idx - prev !== 1) return;
    const stg = demo.lastStage;
    const label = stg?.detail || DEMO_STAGES[idx].label;
    const ev = demo.eventId || undefined;
    if (idx === 1) pushAlert("warn", "Pressure anomaly on C-03: discharge pressure falling", { eq: "C-03" });
    if (idx === 2) pushAlert("crit", "Methane release detected at sensor S3", { sn: "S3" });
    if (idx === 3) pushAlert("crit", "Methane detected at sensor S4, plume moving south-east", { sn: "S4" });
    if (idx === 4) { pushAlert("crit", `${ev ?? "New event"} confirmed: critical release at Compressor C-03`, ev ? { ev } : { eq: "C-03" }); twin.drone.mode = "dispatch"; twin.tg.drone = true; }
    if (idx === 5) { twin.tg.attr = true; twin.cmds.push({ type: "cam", key: "comp" }); }
    if (idx === 6) { twin.selEq = "C-03"; twin.selSn = null; twin.selObj = null; twin.cmds.push({ type: "fly", tag: "C-03" }); twin.tg.ogi = true; pushAlert("crit", "Source attributed: Compressor C-03. Check the dry gas seal, south-east end.", { eq: "C-03" }); }
    if (idx === 7) pushAlert("crit", `Quantified: C-03 releasing ${f(twin.qNow, 1)} kg/h. On-call crew notified by SMS.`, ev ? { ev } : undefined);
    if (idx >= 8) pushAlert(idx >= 14 ? "ok" : "info", label, ev ? { ev } : undefined);
  }, [demo.currentStageKey, demo.running, demo.lastStage, demo.eventId]);

  // attribution candidates for the live event
  useEffect(() => {
    const idx = demo.currentStageKey ? DEMO_STAGES.findIndex((s) => s.key === demo.currentStageKey) : -1;
    if (idx < 5 || !demo.eventId || candFor.current === demo.eventId + ":" + (idx >= 6 ? 1 : 0)) return;
    candFor.current = demo.eventId + ":" + (idx >= 6 ? 1 : 0);
    api.get<{ candidates: Candidate[] }>(`/api/events/${demo.eventId}/candidates`).then(({ candidates }) => {
      twin.cand = candidates.map((x) => [x.tag, Math.round(x.score_pct)] as [string, number]);
    }).catch(() => {});
  }, [demo.currentStageKey, demo.eventId]);
  useEffect(() => { if (!demo.eventId && !twin.replay) { twin.cand = null; candFor.current = null; } }, [demo.eventId]);

  // main tick
  useEffect(() => {
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    let last = performance.now();
    let n = 0;

    const run = () => {
      if (stop) return;
      n++;
      const now = performance.now();
      const d = Math.min((now - last) / 1000, 2);
      last = now;
      const dm = demoRef.current;
      const evs = evRef.current;
      const T = twin;
      T.tickAt = Date.now();

      // backend tick freshness
      if (dm.lastTick !== lastTickRef.current) { lastTickRef.current = dm.lastTick; T.lastBackendTick = Date.now(); }
      const fresh = !!dm.lastTick && Date.now() - T.lastBackendTick < 4000 && dm.running;
      const R = T.replay;

      T.stage = R ? R.stage : dm.currentStageKey ? DEMO_STAGES.findIndex((s) => s.key === dm.currentStageKey) : -1;
      T.demoRun = dm.running;
      if (R) T.cand = R.cand;

      // wind: replay > backend stream > local met-mast drift
      if (R) { T.wind.dir = R.windDir; T.wind.spd = R.windSpd; }
      else if (fresh && dm.lastTick && T.wind.live) { T.wind.dir = dm.lastTick.weather.wind_dir_deg; T.wind.spd = dm.lastTick.weather.wind_speed_ms; }
      else if (T.wind.live) { T.wind.dir = (T.wind.dir + rnd(-0.8, 0.8) + 360) % 360; T.wind.spd = clamp(T.wind.spd + rnd(-0.06, 0.06), 3.2, 6.5); }

      // leaks
      const openEv = (tag: string) => evs.find((e) => e.equipment_tag === tag && e.status !== "Closed");
      const nowS = Date.now() / 1000;
      for (const e of EQ) {
        const L = T.leaks[e.tag];
        const s = sim[e.tag];
        const ev = openEv(e.tag);
        let on = false, target = 0;
        if (e.tag === "C-03" && !s) {
          const st = T.stage;
          if (R) { on = true; target = R.eventRate * R.qFrac; }
          else if (st >= 2 && st <= 11) { on = true; target = ev?.peak_emission_rate_kg_h ?? 28.7; }
          else if (st < 0 && ev && ev.run_phase !== "historical") { on = true; target = ev.peak_emission_rate_kg_h ?? 0; }
        } else if (s) { on = s.on; target = s.q; L.whatIf = true; }
        else if (ev) { on = true; target = ev.peak_emission_rate_kg_h ?? 0; L.whatIf = false; }
        L.eventId = ev?.id ?? null;
        L.on = on; L.q = target;
        L.int = s ? s.int : T.patterns[e.tag] === "Intermittent" && e.tag !== "C-03";
        const pulse = !L.int || (nowS + L.ph) % L.per < L.per * L.duty;
        const goal = on && pulse ? target : 0;
        L.cur = L.cur + (goal - L.cur) * (e.tag === "C-03" ? 0.3 : 0.5);
        if (L.cur < 0.05) L.cur = 0;
        if (!on) L.cur = Math.max(0, L.cur * 0.4);
        if (L.cur < 0.05) L.cur = 0;
      }
      const lk = Object.values(T.leaks);
      lk.forEach((l) => (l.reach = l.cur > 0 ? plumeReach(l.tag, T.wind, lk) : 0));
      T.qNow = T.leaks["C-03"].cur;
      T.qd = R ? R.stage >= 7 : T.stage >= 7;
      if (T.stage >= 7 && !R) { const ev = evs.find((e) => e.id === dm.eventId); if (ev?.peak_emission_rate_kg_h) T.qNow = ev.peak_emission_rate_kg_h; }
      T.pressure = R?.pressure ?? (fresh ? dm.lastTick?.pressure_barg ?? 62.13 : 62.13);

      // episodes log (local live episodes; stored history comes from the API)
      const nowMs = Date.now();
      for (const l of lk) {
        if (l.cur > 0.05) {
          if (!l.ep) {
            l.ep = { id: "LIVE-" + l.tag + "-" + nowMs.toString(36), tag: l.tag, start: nowMs, end: null, peak: l.cur, kg: 0, det: l.tag === "C-03" ? "Fixed sensors S3 + S4" : "Drone D-01 OGI" };
            T.liveEps.push(l.ep);
            if (l.int) pushAlert("info", `${l.tag} vent opened: intermittent release ${f(l.cur, 1)} kg/h`, { eq: l.tag }, true);
          }
          l.ep.kg += (l.cur * d) / 3600; l.ep.peak = Math.max(l.ep.peak, l.cur);
        } else if (l.ep) {
          l.ep.end = nowMs; l.offSince = nowMs;
          if (l.int) pushAlert("info", `${l.tag} vent closed after ${fmtDur(nowMs - l.ep.start)} · ${f(l.ep.kg, 2)} kg released`, { eq: l.tag }, true);
          l.ep = null;
        }
      }
      if (T.liveEps.length > 200) T.liveEps.splice(0, T.liveEps.length - 200);

      // sensors
      for (const s of T.sensors) {
        const rv = R?.sensors.get(s.tag);
        const bv = fresh ? dm.lastTick?.sensors.find((x) => x.tag === s.tag)?.ch4_ppm : undefined;
        if (!s.on) s.v = 0;
        else if (rv !== undefined && !Number.isNaN(rv)) s.v = rv;
        else if (bv !== undefined && !Number.isNaN(bv)) s.v = bv;
        else s.v = Math.max(1.9, conc(s.x, s.z, T.wind, lk) * rnd(0.92, 1.08));
        if (s.on) { s.h.push(s.v); if (s.h.length > 60) s.h.shift(); }
        const st = sensorStatus(s.on, s.v);
        if (s.ls === undefined) { s.ls = st; continue; }
        if (st === s.ls) { s.cn = 0; continue; }
        s.cn = s.cand === st ? (s.cn || 0) + 1 : 1; s.cand = st;
        if (s.cn < 3) continue;
        const pr = s.ls; s.ls = st; s.cn = 0;
        if (st === "c") pushAlert("crit", `Sensor ${s.tag} at ${f(s.v, 1)} ppm: above the 25 ppm alarm`, { sn: s.tag }, true);
        else if (st === "e" && pr === "n") pushAlert("warn", `Sensor ${s.tag} elevated: ${f(s.v, 1)} ppm`, { sn: s.tag }, true);
        else if (st === "n" && pr !== "o") pushAlert("ok", `Sensor ${s.tag} back to normal (${f(s.v, 1)} ppm)`, { sn: s.tag }, true);
        else if (st === "o") pushAlert("warn", `Sensor ${s.tag} went offline`, { sn: s.tag }, true);
      }

      // drone
      T.drone.bat = Math.max(18, T.drone.bat - d * 0.02);

      // overlays
      if (heatCanvas) {
        if (n % 2 === 0 || T.heatDirty) { bakeHeat(heatCanvas, T.wind, lk); T.heatURL = heatCanvas.toDataURL(); }
        if (!T.covURL || n % 20 === 0) { T.covPct = bakeCoverage(covCanvas, T.sensors); T.covURL = covCanvas.toDataURL(); }
      }
      T.heatDirty = true;
      T.banner = dm.running && T.stage >= 1 && T.stage < 7 ? DEMO_STAGES[T.stage].label : null;

      setTick((x) => x + 1);
      timer = setTimeout(run, dm.running || R ? 250 : 1000);
    };
    run();
    return () => { stop = true; clearTimeout(timer); };
  }, []);

  const act = useMemo<Actions>(() => ({
    toggle: (k) => { twin.tg[k] = !twin.tg[k]; twin.heatDirty = true; setTick((x) => x + 1); },
    selectEq: (tag) => { twin.selEq = tag; twin.selSn = null; twin.selObj = null; twin.cmds.push({ type: "fly", tag }); setTick((x) => x + 1); },
    selectSn: (tag) => { twin.selSn = tag; twin.selEq = null; twin.selObj = null; const s = twin.sensors.find((x) => x.tag === tag); if (s) twin.cmds.push({ type: "flyPt", x: s.x, y: 2, z: s.z }); setTick((x) => x + 1); },
    selectObj: (o) => { twin.selObj = o; twin.selEq = null; twin.selSn = null; if (o?.pt && o.type !== "Methane plume") twin.cmds.push({ type: "flyPt", x: o.pt[0], y: o.pt[1], z: o.pt[2] }); setTick((x) => x + 1); },
    clearSel: () => { twin.selEq = "C-03"; twin.selSn = null; twin.selObj = null; setTick((x) => x + 1); },
    camera: (key) => { twin.cmds.push({ type: "cam", key }); },
    setVmode: (m) => { twin.vmode = m; setTick((x) => x + 1); },
    setWind: (p) => { Object.assign(twin.wind, p); if (p.dir !== undefined || p.spd !== undefined) twin.wind.live = p.live ?? false; twin.heatDirty = true; setTick((x) => x + 1); },
    setDrone: (m) => { twin.drone.mode = m; if (m === "dispatch") { twin.tg.drone = true; twin.tg.ogi = true; toast("Drone D-01 dispatched to C-03 for OGI verification"); } setTick((x) => x + 1); },
    setReplay: (r) => { twin.replay = r; if (!r) twin.cand = null; setTick((x) => x + 1); },
    simStart: (tag, q, int) => {
      sim[tag] = { on: true, q, int };
      const ev = evRef.current.find((e) => e.equipment_tag === tag && e.status !== "Closed");
      if (tag === "C-03" && !demoRef.current.running) { demoRef.current.runDemo(); return; }
      pushAlert(q >= 5 ? "crit" : "warn", `What-if release at ${tag} (${EQ_BY_TAG[tag].type}): ${f(q, 1)} kg/h${ev ? " · " + ev.id : ""}`, { eq: tag });
      twin.selEq = tag; twin.selSn = null; twin.selObj = null; twin.cmds.push({ type: "fly", tag });
      setTick((x) => x + 1);
    },
    simStop: (tag) => {
      sim[tag] = { on: false, q: sim[tag]?.q ?? 6, int: sim[tag]?.int ?? false };
      if (tag === "C-03" && demoRef.current.running) demoRef.current.resetDemo();
      pushAlert("ok", `What-if release at ${tag} stopped`, { eq: tag });
      setTick((x) => x + 1);
    },
    simRate: (tag, q) => { sim[tag] = { on: sim[tag]?.on ?? false, q, int: sim[tag]?.int ?? false }; twin.heatDirty = true; },
    markRead: () => { twin.unread = 0; setTick((x) => x + 1); },
    refresh: loadEvents,
  }), [loadEvents]);

  const value = useMemo(() => ({ tick, events, act, twin }), [tick, events, act]);
  return <TwinCtx.Provider value={value}>{children}</TwinCtx.Provider>;
}

export function useTwin(): Ctx {
  const c = useContext(TwinCtx);
  if (!c) throw new Error("useTwin must be used inside TwinProvider");
  return c;
}
export const simState = sim;
export const hmTime = hm;
