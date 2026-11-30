"use client";

import { useEffect, useRef, useState } from "react";
import { api, EventSummary } from "@/lib/api";
import { useTwin } from "@/lib/twin/store";
import { compass, dFull, f } from "@/lib/twin/model";

const PRESETS: [string, string][] = [["sum", "Summarise today"], ["first", "What should we fix first?"], ["plume", "Explain the C-03 plume"], ["loss", "How much are we losing in OMR?"], ["rep", "Draft a note to the regulator"]];
const SEV = ["Critical", "High", "Medium", "Normal", "Low"];

interface Msg { role: "u" | "b"; text: string; src?: string }

/** Global "Ask EmissIQ" assistant. Preset answers are computed from live twin and
 *  backend state; free-text questions go to the event copilot API (model or
 *  scripted) when there is an active event to ground them. */
export function Assistant() {
  const { twin: T, events } = useTwin();
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const evRef = useRef(events); evRef.current = events;

  useEffect(() => { if (box.current) box.current.scrollTop = 1e6; }, [msgs, busy]);

  const active = () => events.filter((e) => e.status !== "Closed").sort((a, b) => SEV.indexOf(a.severity) - SEV.indexOf(b.severity) || (b.peak_emission_rate_kg_h ?? 0) - (a.peak_emission_rate_kg_h ?? 0));
  const totalQ = () => Object.values(T.leaks).reduce((s, l) => s + l.cur, 0);

  function local(k: string): string {
    const A = active(), tq = totalQ(), c3 = T.leaks["C-03"];
    if (k === "sum") {
      const crit = T.sensors.filter((s) => s.v >= 25).map((s) => s.tag).join(", ") || "none", el = T.sensors.filter((s) => s.v >= 5 && s.v < 25).map((s) => s.tag).join(", ") || "none";
      return `Fahud is releasing ${f(tq, 1)} kg/h of methane across ${A.length} active event${A.length === 1 ? "" : "s"}.\n\n${A.map((e) => `• ${e.id} · ${e.equipment_tag ?? e.facility_name} · ${f(e.peak_emission_rate_kg_h, 1)} kg/h · ${e.status}`).join("\n") || "• none open"}\n\nSensors: ${crit} critical, ${el} elevated. Wind ${f(T.wind.spd, 1)} m/s from ${compass(T.wind.dir)}.`;
    }
    if (k === "first") {
      if (!A.length) return "Nothing is open. All sources are within normal range.";
      const a = A[0], b = A[1];
      return `Fix ${a.id} on ${a.equipment_tag ?? "the attributed asset"} first (${a.severity}, ${f(a.peak_emission_rate_kg_h, 1)} kg/h${a.priority ? ", priority " + a.priority : ""}).\n\n${b ? `Then ${b.id} on ${b.equipment_tag ?? "its asset"}. ` : ""}Sensor blind spots (T-02, KOD-01) are only covered by the drone: add fixed sensors there after the repair.`;
    }
    if (k === "plume") {
      const s3 = T.sensors[2], s4 = T.sensors[3];
      return c3.cur > 0
        ? `Gas leaves the C-03 dry gas seal at about ${f(c3.cur, 1)} kg/h. Methane is lighter than air, so it lifts as it leaves, then the ${f(T.wind.spd, 1)} m/s wind from the ${compass(T.wind.dir)} bends it toward the ${compass(T.wind.dir + 180)}.\n\nIt crosses S3 first (${f(s3.v, 0)} ppm) and then S4 (${f(s4.v, 0)} ppm), which is why S3 alarmed first. It stays above 5 ppm for about ${c3.reach} m. Red in the twin is the dense core; yellow is the diluted edge.`
        : `C-03 is not releasing right now. When it does, the plume leaves the dry gas seal and the wind (now ${f(T.wind.spd, 1)} m/s from ${compass(T.wind.dir)}) carries it toward the ${compass(T.wind.dir + 180)}, past S3 then S4. Press "Run Demo Event" to watch it.`;
    }
    if (k === "loss") {
      const closed = events.filter((e) => e.status === "Closed");
      const avoided = closed.reduce((s, e) => s + (e.peak_emission_rate_kg_h ?? 0), 0) * 8760 * 0.6 * T.price;
      return `Right now: ${f(tq * T.price, 2)} OMR per hour, ${f(tq * T.price * 24, 1)} OMR per day at ${f(T.price, 3)} OMR/kg.\nIf C-03 ran a year unrepaired at 28.1 kg/h: ${f(28.1 * 8760 * T.price, 0)} OMR and ${f((28.1 * 8.76 * T.gwp), 0)} t CO₂e.\nRepairs closed this year are projected to recover ${f(avoided, 0)} OMR a year.`;
    }
    const e = events.find((x) => x.run_phase === "demo-event") ?? A[0];
    return `Subject: Methane release notification, Fahud Demonstration Facility\n\nOn ${dFull(e?.started_at ?? Date.now())} our continuous monitoring network detected a methane release${e?.equipment_tag ? " at " + e.equipment_tag : ""}. Fixed sensors S3 and S4 confirmed the plume and drone D-01 verified it by OGI.\n\nQuantified rate: ${f(e?.peak_emission_rate_kg_h ?? c3.cur, 1)} kg/h (±15%). Status: ${e?.status ?? "n/a"}. A work order has been raised; repair and OGI verification are expected within 24 hours.\n\nWe will submit final quantification and root cause within 5 working days.\n\nHSE Lead, Fahud Demonstration Facility`;
  }

  async function ask(k: string | null, q: string) {
    setMsgs((m) => [...m, { role: "u", text: q }]);
    setBusy(true);
    let reply: Msg;
    if (k) reply = { role: "b", text: local(k) };
    else {
      const ev: EventSummary | undefined = active()[0] ?? evRef.current[0];
      try {
        if (!ev) throw new Error("no event");
        const r = await api.post<{ answer: string; provider: string }>(`/api/events/${ev.id}/copilot`, { question: q });
        reply = { role: "b", text: r.answer, src: `${r.provider} · ${ev.id}` };
      } catch { reply = { role: "b", text: local("sum") }; }
    }
    setBusy(false);
    setMsgs((m) => [...m, reply]);
  }

  const route = (v: string) => (/first|priorit|fix/.test(v) ? "first" : /plume|wind|spread/.test(v) ? "plume" : /omr|cost|los|money/.test(v) ? "loss" : /regulat|letter|note/.test(v) ? "rep" : /summar|today|status/.test(v) ? "sum" : null);

  return (
    <>
      <button className="fab" onClick={() => { setOpen(true); if (!msgs.length) setMsgs([{ role: "b", text: `Marhaba Ahmed. I can see ${active().length} active events and ${T.sensors.filter((s) => s.on).length} sensors streaming at Fahud. What do you need?` }]); }}>
        <svg viewBox="0 0 24 24"><path d="M12 3l2 5 5 2-5 2-2 5-2-5-5-2 5-2z" /></svg>Ask EmissIQ
      </button>
      <aside className={`aipanel ${open ? "on" : ""}`} aria-label="EmissIQ assistant">
        <header>
          <svg width="30" height="30" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="#1f4b39" /><path d="M12 6l1.5 3.8L17 11l-3.5 1.4L12 16l-1.5-3.6L7 11l3.5-1.2z" fill="#7be0a8" /></svg>
          <div style={{ flex: 1 }}><b>EmissIQ Assistant</b><div className="muted" style={{ fontSize: 12 }}>Answers from live sensors, wind, events and work orders</div></div>
          <button className="close" style={{ position: "static" }} aria-label="Close" onClick={() => setOpen(false)}>✕</button>
        </header>
        <div className="msgs" ref={box}>
          {msgs.map((m, i) => <div key={i} className={`msg ${m.role}`}>{m.text}{m.src && <div className="muted" style={{ fontSize: 10.5, marginTop: 6 }}>via {m.src}</div>}</div>)}
          {busy && <div className="msg b muted">Thinking…</div>}
        </div>
        <div className="pre">{PRESETS.map(([k, n]) => <button key={k} onClick={() => ask(k, n)}>{n}</button>)}</div>
        <form onSubmit={(e) => { e.preventDefault(); const v = text.trim(); if (!v || busy) return; setText(""); ask(route(v.toLowerCase()), v); }}>
          <input type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask about leaks, priorities, OMR losses…" aria-label="Message" />
          <button className="btn gr">Send</button>
        </form>
      </aside>
    </>
  );
}
