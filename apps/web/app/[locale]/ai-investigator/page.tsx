"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { api, WorkOrder } from "@/lib/api";
import { EQ } from "@/lib/twin/model";
import { toast, useTwin } from "@/lib/twin/store";
import { PageHead } from "@/components/ui";

interface Report {
  headline: string; confidence: number; summary: string;
  evidence: { source: string; finding: string }[]; hypotheses: { cause: string; confidence: number; why: string }[];
  ruled_out: string[]; actions: { when: string; action: string }[]; checks: { where: string; what: string }[];
  work_order?: { task: string; priority: string; role: string; hours: number };
}
interface Result { tag: string; provider: string; model: string; trace: { tool: string; detail: string }[]; report: Report; duration_ms: number; authority_note: string }

const cl = (n: unknown) => Math.max(0, Math.min(100, Number(n) || 0));
const A = <T,>(a: T[] | undefined): T[] => (Array.isArray(a) ? a : []);

function Investigator() {
  const t = useTranslations();
  const params = useSearchParams();
  const { events, act } = useTwin();
  const [tag, setTag] = useState(params.get("tag") || "");
  const [busy, setBusy] = useState(false);
  const [trace, setTrace] = useState<string[]>([]);
  const [res, setRes] = useState<Result | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [woDone, setWoDone] = useState(false);
  const started = useRef(false);

  useEffect(() => { if (!tag) setTag(events.find((e) => e.status !== "Closed")?.equipment_tag ?? "C-03"); }, [events, tag]);

  async function run(target = tag) {
    if (busy || !target) return;
    setBusy(true); setRes(null); setErr(null); setWoDone(false);
    setTrace([`Opened case for ${target}`, "Gathering equipment, release history, work orders, wind and sensor data…"]);
    try {
      const r = await api.post<Result>(`/api/investigate/equipment/${target}`);
      for (const s of r.trace) { setTrace((x) => [...x, `${s.tool}: ${s.detail}`]); await new Promise((ok) => setTimeout(ok, 140)); }
      setRes(r);
    } catch (e) {
      setErr("Could not reach the investigation service. Check that the API is running.");
    } finally { setBusy(false); }
  }
  // auto-run when arriving from "Investigate with AI"
  useEffect(() => { const q = params.get("tag"); if (q && !started.current) { started.current = true; setTag(q); run(q); } /* eslint-disable-next-line */ }, []);

  async function makeWo() {
    const w = res?.report.work_order; if (!w) return;
    const ev = events.find((e) => e.equipment_tag === res!.tag && e.status !== "Closed") ?? events.find((e) => e.equipment_tag === res!.tag);
    const pr = ["Critical", "High", "Medium", "Low"].includes(w.priority) ? w.priority : "Medium";
    try {
      const wo = await api.post<WorkOrder>("/api/workorders", { event_id: ev?.id ?? null, facility_id: "FAC-FAHUD-DEMO", equipment_id: `EQ-${res!.tag}`, title: `${w.task} — ${res!.tag}`, description: res!.report.summary, discipline: "Mechanical", priority: pr, assignee: null, ai_drafted: true });
      setWoDone(true); toast(`${wo.id} created from the AI investigation`); act.refresh();
    } catch { toast("Could not create the work order", true); }
  }

  const r = res?.report;
  return (
    <div>
      <PageHead title={t("investigator.title")} sub={t("investigator.subtitle")}>
        <select value={tag} onChange={(e) => setTag(e.target.value)} aria-label="Equipment">{EQ.map((e) => <option key={e.tag} value={e.tag}>{e.tag} · {e.name}</option>)}</select>
        <button className="btn gr" disabled={busy} onClick={() => run()}>{busy ? "Investigating…" : res ? "Investigate again" : "Investigate"}</button>
      </PageHead>
      <div className="grid" style={{ gridTemplateColumns: "minmax(0,300px) minmax(0,1fr)", gap: 14, alignItems: "start" }}>
        <div className="card"><h3>Investigation trace</h3>
          <div className="aitr">{trace.length ? trace.map((x, i) => <div className="trc" key={i}><i />{x}</div>) : <span className="muted" style={{ fontSize: 12.5 }}>Each data lookup the investigator makes appears here.</span>}</div></div>
        <div>
          {err && <div className="card"><b style={{ color: "var(--cr)" }}>{err}</b></div>}
          {!r && !err && <div className="card aiv"><h2>Pick a source and press Investigate</h2><p className="muted" style={{ marginTop: 6 }}>The investigator reads release history, maintenance, work orders, wind and sensors from the platform, then ranks likely root causes and drafts a work order.</p></div>}
          {r && res && (
            <>
              <div className="card aiv">
                <div className="aih"><span className={`aib ${res.provider === "scripted" ? "off" : ""}`}>{res.provider === "scripted" ? "Rule engine (no model reachable)" : `✦ ${res.provider}${res.model ? " · " + res.model : ""}`}</span><span className="muted" style={{ fontSize: 12 }}>{res.tag} · {res.duration_ms} ms</span></div>
                <h2>{r.headline}</h2><p style={{ margin: "6px 0 10px" }}>{r.summary}</p>
                <div className="cf"><span>Confidence</span><div className="bar"><i style={{ width: `${cl(r.confidence)}%` }} /></div><b className="num">{cl(r.confidence)}%</b></div>
              </div>
              <div className="grid g2" style={{ marginTop: 14 }}>
                <div className="card"><h3>Evidence</h3>{A(r.evidence).map((x, i) => <div className="ev" key={i}><b>{x.source}</b><span>{x.finding}</span></div>)}
                  {A(r.ruled_out).length > 0 && <><h3 style={{ marginTop: 14 }}>Ruled out</h3>{A(r.ruled_out).map((x, i) => <div className="ev" key={i}><span>✓ {x}</span></div>)}</>}</div>
                <div className="card"><h3>Likely root cause</h3>{A(r.hypotheses).map((h, i) => <div className="hy" key={i}><div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b>{h.cause}</b><span className="num">{cl(h.confidence)}%</span></div><div className="bar"><i style={{ width: `${cl(h.confidence)}%` }} /></div><div className="muted" style={{ fontSize: 12.5, marginTop: 4 }}>{h.why}</div></div>)}</div>
              </div>
              <div className="grid g2" style={{ marginTop: 14 }}>
                <div className="card"><h3>Recommended actions</h3>{A(r.actions).map((a, i) => <div className="ev" key={i}><b className={`wn ${String(a.when).toLowerCase().replace(/\W/g, "")}`}>{a.when}</b><span>{a.action}</span></div>)}
                  <h3 style={{ marginTop: 14 }}>Where to check on site</h3>{A(r.checks).map((a, i) => <div className="ev" key={i}><b>{a.where}</b><span>{a.what}</span></div>)}</div>
                <div className="card"><h3>Draft work order</h3>
                  {r.work_order ? <><div className="ev"><b>Task</b><span>{r.work_order.task}</span></div><div className="ev"><b>Priority</b><span>{r.work_order.priority}</span></div><div className="ev"><b>Crew</b><span>{r.work_order.role} · about {r.work_order.hours} h</span></div><button className="btn gr" style={{ marginTop: 12 }} disabled={woDone} onClick={makeWo}>{woDone ? "Work order created" : "Create this work order"}</button></> : <span className="muted">None proposed</span>}
                  <p className="foot" style={{ marginTop: 12 }}>{res.authority_note} Verify on site before acting. Simulated demonstration data.</p></div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function AiInvestigatorPage() {
  return <Suspense fallback={null}><Investigator /></Suspense>;
}
