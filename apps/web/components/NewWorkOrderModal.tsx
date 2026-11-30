"use client";

import { useEffect, useState } from "react";
import { api, WorkOrder } from "@/lib/api";
import { EQ_BY_TAG } from "@/lib/twin/model";
import { toast } from "@/lib/twin/store";
import { Modal } from "./ui";

export const TECHNICIANS = ["Salim Al-Balushi", "Fatma Al-Habsi", "Hamed Al-Rashdi", "Yusra Al-Kindi", "Nasser Al-Amri"];

const TASK: Record<string, string> = {
  comp: "Dry gas seal and seal-gas system inspection",
  tank: "Vent and hatch tightness survey, PV valve reseat",
};

/** Creates a real work order through the API (POST /api/workorders). */
export function NewWorkOrderModal({ open, onClose, eventId, tag, priority, onCreated }: {
  open: boolean; onClose: () => void; eventId?: string | null; tag?: string | null; priority?: string | null; onCreated?: (w: WorkOrder) => void;
}) {
  const eq = tag ? EQ_BY_TAG[tag] : null;
  const [task, setTask] = useState("");
  const [who, setWho] = useState(TECHNICIANS[0]);
  const [pr, setPr] = useState("High");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTask(eq ? TASK[eq.k] || "LDAR survey and repair" : "LDAR survey and repair");
    setPr(priority && ["Critical", "High", "Medium", "Low"].includes(priority) ? priority : "High");
    setDue(new Date(Date.now() + 864e5).toISOString().slice(0, 10));
  }, [open, eq, priority]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const wo = await api.post<WorkOrder>("/api/workorders", {
        event_id: eventId || null,
        facility_id: "FAC-FAHUD-DEMO",
        equipment_id: tag ? `EQ-${tag}` : null,
        title: tag ? `${task} — ${tag}` : task,
        description: `Raised by an operator from the EMISSIQ console. Due ${due}.`,
        discipline: "Mechanical",
        priority: pr,
        assignee: who,
        ai_drafted: false,
      });
      toast(`${wo.id} created and sent to ${who} by SMS`);
      onCreated?.(wo);
      onClose();
    } catch {
      toast("Could not create the work order. Is the API reachable?", true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} small>
      <h2 style={{ margin: "0 0 4px", fontSize: 20 }}>New work order</h2>
      <div className="muted" style={{ marginBottom: 16 }}>{eq ? eq.name : "Facility-wide"}{eventId ? " · " + eventId : ""}</div>
      <form className="form" onSubmit={submit}>
        <label>Task<input type="text" value={task} onChange={(e) => setTask(e.target.value)} required /></label>
        <div className="grid g2" style={{ gap: 12 }}>
          <label>Assignee<select value={who} onChange={(e) => setWho(e.target.value)}>{TECHNICIANS.map((p) => <option key={p}>{p}</option>)}</select></label>
          <label>Priority<select value={pr} onChange={(e) => setPr(e.target.value)}>{["Critical", "High", "Medium", "Low"].map((p) => <option key={p}>{p}</option>)}</select></label>
        </div>
        <label>Due date<input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></label>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button className="btn gr" disabled={busy}>{busy ? "Creating…" : "Create and notify"}</button>
        </div>
      </form>
    </Modal>
  );
}
