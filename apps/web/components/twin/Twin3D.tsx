"use client";

import { Fragment, useEffect, useRef, useState } from "react";
import { useTwin } from "@/lib/twin/store";
import { EQ_BY_TAG, SENSOR_STATUS_LABEL, compass, conc, f, hms, sensorStatus } from "@/lib/twin/model";
import { Plan } from "./Plan";

const CAMS: [string, string][] = [["site", "Site"], ["comp", "Compressors"], ["tank", "Tank T-02"], ["flare", "Flare"], ["top", "Top-down"], ["drone", "Follow drone"], ["rot", "Auto-orbit"]];

/** The live twin viewport: WebGL scene + DOM overlays (legend, banner, camera
 *  presets, OGI picture-in-picture, inspect popover). */
export function Twin3D({ onInvestigate }: { onInvestigate: (tag: string) => void }) {
  const { twin: T, tick, events, act } = useTwin();
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const pip = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<{ resize(): void; dispose(): void } | null>(null);
  const evRef = useRef(events); evRef.current = events;
  const [err, setErr] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [insp, setInsp] = useState<{ o: any; x: number; y: number } | null>(null);
  const [hover, setHover] = useState<{ o: any; x: number; y: number } | null>(null);
  const [orbit, setOrbit] = useState(false);
  const inspT = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const { createScene } = await import("./scene");
        if (dead || !host.current || !labels.current || !pip.current) return;
        sceneRef.current = createScene(host.current, labels.current, pip.current, {
          onSelectEq: act.selectEq, onSelectSn: act.selectSn, onSelectObj: act.selectObj,
          onInspect: (o, x, y) => { clearTimeout(inspT.current); setInsp(o ? { o, x, y } : null); if (o) inspT.current = setTimeout(() => setInsp(null), 12000); },
          onHover: (o, x, y) => setHover(o ? { o, x, y } : null),
          eventFor: (tag) => { const e = evRef.current.find((x) => x.equipment_tag === tag && x.status !== "Closed"); return e ? { id: e.id, sev: e.severity } : null; },
          inView: () => true,
        });
        setReady(true);
      } catch (e: any) { console.error(e); setErr(e?.message || "WebGL failed to start"); }
    })();
    return () => { dead = true; clearTimeout(inspT.current); sceneRef.current?.dispose(); sceneRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const TG = T.tg;
  const dr = T.drone;
  const leakOn = T.leaks["C-03"].cur > 0;
  return (
    <div className={`view ${T.vmode === "2d" ? "p2" : ""} ${TG.ogiFull ? "ogi" : ""}`} ref={host}>
      {!ready && !err && <div className="load">Loading 3D facility…</div>}
      {err && <div className="load" style={{ padding: 20, textAlign: "center" }}>3D view could not start ({err}). The 2D plan still works.</div>}
      <div id="labels" ref={labels} />
      <div id="plan2d">{T.vmode === "2d" && <Plan />}</div>
      <span className="wchip">Wind <b className="num">{f(T.wind.spd, 1)} m/s @ {Math.round(T.wind.dir)}°</b></span>
      <div className="ov leg">
        <div><span className="dot d-n" />Normal</div><div><span className="dot d-e" />Elevated</div><div><span className="dot d-c" />Critical</div>
        <div style={{ marginTop: 3 }}>CH₄ plume</div><div><span className="pl" /></div>
        <div style={{ justifyContent: "space-between", fontSize: 10, color: "#6c7a72" }}><span>5</span><span>50</span><span>500+ ppm</span></div>
      </div>
      <div className={`ov banner ${T.banner ? "on" : ""}`}><i /><span>{T.banner}</span></div>
      <div className="ov ogihud">OGI FULL VIEW · CH₄ 3.2–3.4 µm</div>
      <div className="ov cams v3">
        {CAMS.map(([k, n]) => (
          <button key={k} className={k === "rot" && orbit ? "on" : ""} onClick={() => { if (k === "rot") setOrbit((v) => !v); act.camera(k); }}>{n}</button>
        ))}
      </div>
      <div className="ov hint v3">Click anything: equipment, valves, pipes, sensors or the plume · drag to orbit</div>
      {insp && <InspectCard o={insp.o} x={insp.x} y={insp.y} host={host.current} onClose={() => setInsp(null)} onInvestigate={onInvestigate} />}
      {hover && !insp && (
        <div className="htip" style={{ display: "block", left: hover.x, top: hover.y }}>
          <b>{hover.o.type}</b>
          {hover.o.type === "Sensor" ? hover.o.sn : hover.o.type === "Methane plume" ? hover.o.leak + " release" : hover.o.main ? EQ_BY_TAG[hover.o.eq]?.name : hover.o.tag || ""}
        </div>
      )}
      <div className={`pip ${TG.ogi && TG.drone ? "on" : ""}`} ref={pip}>
        <div className="hud">
          <div className="tl"><span className="rec">● REC</span> OGI · D-01 GIMBAL<br />{T.tickAt ? hms(T.tickAt) : "--:--:--"}</div>
          <div className="trr">CH₄ 3.3 µm<br />ALT {Math.round(dr.alt)} m · BAT {Math.round(dr.bat)}%</div>
          <div className="ch" /><div className="cb" />
          <div className="bl">{leakOn ? "Plume in frame · C-03" : "Scanning · no plume"}</div>
        </div>
        <div className="btns"><button onClick={() => act.toggle("ogiFull")}>{TG.ogiFull ? "Exit full view" : "Full view"}</button></div>
      </div>
      <span style={{ display: "none" }}>{tick}</span>
    </div>
  );
}

function InspectCard({ o, x, y, host, onClose, onInvestigate }: { o: any; x: number; y: number; host: HTMLElement | null; onClose: () => void; onInvestigate: (tag: string) => void }) {
  const { twin: T } = useTwin();
  const lk = Object.values(T.leaks);
  const c = o.pt ? conc(o.pt[0], o.pt[2], T.wind, lk) : null;
  let title: string, sub: string, rows: [string, string][] = [], alert = "";
  if (o.type === "Sensor") {
    const s = T.sensors.find((q) => q.tag === o.sn)!, st = sensorStatus(s.on, s.v);
    title = "Sensor " + s.tag; sub = "Fixed point CH₄ detector (TDLAS laser)";
    rows = [["Reading", s.on ? f(s.v, 1) + " ppm" : "offline"], ["Status", SENSOR_STATUS_LABEL[st]], ["Covers", s.rad + " m radius"]];
    if (st === "c" || st === "e") alert = `⚠ ${SENSOR_STATUS_LABEL[st]}: methane above ${st === "c" ? 25 : 5} ppm`;
  } else if (o.type === "Methane plume") {
    const l = T.leaks[o.leak];
    title = "Methane plume from " + o.leak; sub = EQ_BY_TAG[o.leak].name;
    rows = [["Release rate", f(l.cur, 1) + " kg/h"], ["Drifting", compass(T.wind.dir + 180) + " at " + f(T.wind.spd, 1) + " m/s"], ["Above 5 ppm for", (l.reach || 0) + " m"], ["CH₄ at this point", c != null ? f(c, 1) + " ppm" : "—"]];
    alert = `⚠ Active release · ${f((l.cur * 24 * T.gwp) / 1000, 2)} t CO₂e per day`;
  } else {
    const e = o.eq && EQ_BY_TAG[o.eq];
    title = o.main ? e.name : o.tag || o.type; sub = o.main ? `${e.type} · criticality ${e.crit}%` : o.desc || "";
    rows = (o.data || []).slice(0, 2);
    if (o.type === "Windsock") rows = [["Wind", `${f(T.wind.spd, 1)} m/s from ${compass(T.wind.dir)}`], ["Gas drifts toward", compass(T.wind.dir + 180)]];
    if (c != null) rows.push(["CH₄ at this point", f(c, 1) + " ppm"]);
    const l = o.eq && T.leaks[o.eq];
    if (l && l.cur > 0) alert = `⚠ ${o.eq} is leaking ${f(l.cur, 1)} kg/h`;
    else if (c != null && c >= 5) alert = `⚠ Methane ${f(c, 0)} ppm at this point`;
  }
  const aq = o.leak || o.eq;
  const w = 280, vw = host?.clientWidth ?? 800, vh = host?.clientHeight ?? 600;
  return (
    <div className="insp on" style={{ left: Math.min(Math.max(8, x + 16), vw - w - 8), top: Math.min(Math.max(8, y - 30), vh - 260) }}>
      <button className="close" aria-label="Close" onClick={onClose}>✕</button>
      <span className="ty">{o.type}</span>
      <b className="t">{title}</b>
      <div className="muted" style={{ fontSize: 12 }}>{sub}</div>
      <dl className="dr" style={{ marginTop: 8 }}>{rows.map(([k, v]) => (<Fragment key={k}><dt>{k}</dt><dd>{v}</dd></Fragment>))}</dl>
      {alert ? <div className="al">{alert}</div> : <div className="okk">✓ No methane detected here</div>}
      {aq && EQ_BY_TAG[aq] && <button className="btn gr" style={{ marginTop: 8, width: "100%" }} onClick={() => onInvestigate(aq)}>✦ Investigate with AI</button>}
    </div>
  );
}
