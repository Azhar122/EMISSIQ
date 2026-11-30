"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { api, WorkOrder } from "@/lib/api";
import { useDemo } from "@/components/DemoProvider";
import { useTwin, toast } from "@/lib/twin/store";
import { useGo } from "@/lib/twin/nav";
import { Kpi, PageHead, StatusTag } from "@/components/ui";
import { NewWorkOrderModal } from "@/components/NewWorkOrderModal";
import { dFull } from "@/lib/twin/model";

const STATUS_ORDER = ["Open", "Assigned", "In Progress", "Repair Completed", "Verification", "Closed"];
const NEXT_LABEL: Record<string, string> = { Open: "Assign", Assigned: "Start", "In Progress": "Complete repair", "Repair Completed": "Verify", Verification: "Close" };
const PR = (p: string) => (p === "Critical" ? "t-Critical" : p === "High" ? "t-High" : p === "Medium" ? "t-Medium" : "t-Normal");
const COLS = ["Open", "Assigned", "In Progress", "Closed"];

export default function WorkOrdersPage() {
  const t = useTranslations();
  const demo = useDemo();
  const go = useGo();
  const { act, events } = useTwin();
  const [orders, setOrders] = useState<WorkOrder[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [view, setView] = useState<"t" | "k">("t");
  const [nw, setNw] = useState(false);

  const load = () => api.get<WorkOrder[]>("/api/workorders").then((r) => setOrders(r.sort((a, b) => (a.created_at < b.created_at ? 1 : -1)))).catch(() => {});
  useEffect(() => { load(); }, [demo.version]);

  async function advance(wo: WorkOrder) {
    const next = STATUS_ORDER[STATUS_ORDER.indexOf(wo.status) + 1];
    if (!next) return;
    setBusy(wo.id);
    try {
      if (next === "Repair Completed") await api.post(`/api/workorders/${wo.id}/complete-repair`);
      else await api.patch(`/api/workorders/${wo.id}`, { status: next });
      toast(`${wo.id} → ${next === "Repair Completed" ? "Closed after OGI verification" : next}`);
      await load(); act.refresh();
    } catch { toast("Could not update the work order", true); } finally { setBusy(null); }
  }

  const open = orders.filter((o) => o.status !== "Closed");
  const closed = orders.filter((o) => o.status === "Closed");
  const med = closed.length ? [...closed].map((o) => (new Date(o.closed_at || o.updated_at).getTime() - new Date(o.created_at).getTime()) / 36e5).sort((a, b) => a - b)[Math.floor(closed.length / 2)] : 0;
  const od = open.filter((o) => o.priority === "Critical" || o.priority === "High").length;
  const top = events.find((e) => e.status !== "Closed");

  return (
    <div>
      <PageHead title={t("workOrders.title")} sub={t("workOrders.subtitle")}>
        <div className="seg"><button className={view === "t" ? "on" : ""} onClick={() => setView("t")}>Table</button><button className={view === "k" ? "on" : ""} onClick={() => setView("k")}>Board</button></div>
        <button className="btn gr" onClick={() => setNw(true)}>+ New work order</button>
      </PageHead>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Kpi l="Open work orders" v={open.length} d={`${od} high priority`} cls={open.length ? "bad" : ""} />
        <Kpi l="Closed, 2026" v={closed.length} d="All verified by OGI re-scan" cls="good" />
        <Kpi l="Median time to repair" v={(Math.round(med * 10) / 10).toString()} u="h" d="Target 24 h" cls="good" />
        <Kpi l="Linked events" v={new Set(orders.map((o) => o.event_id).filter(Boolean)).size} d="Every work order traces to an event" />
      </div>
      {view === "t" ? (
        <div className="card" style={{ padding: "6px 8px" }}>
          <div className="scroll"><table><thead><tr><th>{t("workOrders.columnId")}</th><th>{t("workOrders.columnEvent")}</th><th className="hide-s">Task</th><th>{t("workOrders.columnAssignee")}</th><th>{t("workOrders.columnPriority")}</th><th>{t("workOrders.columnStatus")}</th><th className="hide-s">Created</th><th /></tr></thead>
            <tbody>{orders.map((w) => (
              <tr key={w.id}>
                <td className="mono">{w.id}</td>
                <td>{w.event_id ? <a href="#" className="num" onClick={(e) => { e.preventDefault(); go.openEvent(w.event_id!); }}>{w.event_id}</a> : "—"}</td>
                <td className="hide-s">{w.title}</td><td>{w.assignee || "Unassigned"}</td>
                <td><span className={`tag ${PR(w.priority)}`}>{w.priority}</span></td><td><StatusTag s={w.status} /></td>
                <td className="hide-s muted num">{dFull(w.created_at)}</td>
                <td>{w.status !== "Closed" && <button className="btn sm" disabled={busy === w.id} onClick={() => advance(w)}>{busy === w.id ? "…" : NEXT_LABEL[w.status]}</button>}</td>
              </tr>))}
              {!orders.length && <tr><td colSpan={8} className="empty">No work orders yet.</td></tr>}</tbody></table></div>
        </div>
      ) : (
        <div className="wo-k">
          {COLS.map((c) => (
            <div className="kc" key={c}><h4>{c} · {orders.filter((o) => (c === "In Progress" ? ["In Progress", "Repair Completed", "Verification"].includes(o.status) : o.status === c)).length}</h4>
              {orders.filter((o) => (c === "In Progress" ? ["In Progress", "Repair Completed", "Verification"].includes(o.status) : o.status === c)).map((w) => (
                <div className="it" key={w.id}><b>{w.id}</b><div>{w.title}</div><div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{w.assignee} · {w.status}</div>{c !== "Closed" && <button className="btn sm" style={{ marginTop: 6 }} disabled={busy === w.id} onClick={() => advance(w)}>{NEXT_LABEL[w.status]} →</button>}</div>))}</div>))}
        </div>
      )}
      <NewWorkOrderModal open={nw} onClose={() => setNw(false)} eventId={top?.id} tag={top?.equipment_tag ?? "C-03"} priority={top?.priority} onCreated={() => { load(); act.refresh(); }} />
    </div>
  );
}
