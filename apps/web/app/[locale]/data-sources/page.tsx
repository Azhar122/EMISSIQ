"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { api, DataSource } from "@/lib/api";
import { useDemo } from "@/components/DemoProvider";
import { useTwin, toast } from "@/lib/twin/store";
import { PageHead, Spark } from "@/components/ui";
import { dFull, hms } from "@/lib/twin/model";

const STATUS: Record<string, string> = { Connected: "t-Normal", Degraded: "t-Medium", Disconnected: "s-Closed" };

/** Connector health from the API, with the live WebSocket and twin sensors shown
 *  alongside so you can see the stream, not just a status label. */
export default function DataSourcesPage() {
  const t = useTranslations();
  const demo = useDemo();
  const { twin: T } = useTwin();
  const [src, setSrc] = useState<DataSource[]>([]);
  const [paused, setPaused] = useState<Record<string, boolean>>({});
  const hist = useRef<Record<string, number[]>>({});
  useEffect(() => { api.get<DataSource[]>("/api/datasources").then(setSrc).catch(() => {}); const i = setInterval(() => api.get<DataSource[]>("/api/datasources").then(setSrc).catch(() => {}), 10000); return () => clearInterval(i); }, [demo.version]);
  src.forEach((s) => { const h = (hist.current[s.id] ||= []); h.push((s.latency_s ?? 1) + Math.random() * 0.2); if (h.length > 30) h.shift(); });
  const sensorsOnline = T.sensors.filter((s) => s.on).length;

  return (
    <div>
      <PageHead title={t("dataSources.title")} sub={t("dataSources.subtitle")} />
      <div className="card" style={{ marginBottom: 12 }}>
        <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
          <b>Live stream</b>
          <span className={`tag ${demo.connected ? "t-Normal" : "s-Closed"}`}>{demo.connected ? "WebSocket connected" : "WebSocket offline"}</span>
          <span className="muted" style={{ fontSize: 12.5 }}>{demo.lastTick ? `Last frame ${hms(demo.lastTick.ts)} · ${demo.lastTick.run_phase}` : "No frame yet: frames stream while a demo run is active"}</span>
          <span className="muted" style={{ fontSize: 12.5, marginInlineStart: "auto" }}>{sensorsOnline}/6 twin sensors online</span>
        </div>
      </div>
      <div className="grid" style={{ gap: 12 }}>
        {src.map((s) => {
          const off = paused[s.id] || s.status === "Disconnected";
          return (
            <div key={s.id} className="card ds">
              <div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><b>{s.name}</b><span className={`tag ${off ? STATUS.Disconnected : STATUS[s.status] || "s-Closed"}`}>{off ? "Paused" : s.status}</span></div>
                <small>{s.note || s.type}</small><span className="simt" style={{ marginTop: 6 }}>{s.label || "DEMO CONNECTOR — SIMULATED"}</span>
              </div>
              <div><small>{t("dataSources.lastPacket")}</small><b className="num" style={{ fontSize: 12.5 }}>{s.last_packet ? dFull(s.last_packet) : s.last_sync ? dFull(s.last_sync) : "—"}</b></div>
              <div><small>{t("dataSources.latency")}</small><b className="num">{s.latency_s != null ? `${s.latency_s.toFixed(0)}s` : "—"}</b></div>
              <div><small>{t("dataSources.dataQuality")}</small><b className="num">{Math.round((s.data_quality || 0) * 100)}%</b></div>
              <div style={{ height: 28 }}><Spark d={hist.current[s.id] ?? []} h={28} /></div>
              <div><button className="btn sm" onClick={() => { setPaused((p) => ({ ...p, [s.id]: !p[s.id] })); toast(paused[s.id] ? `${s.name} resumed` : `${s.name} paused in this view`); }}>{paused[s.id] ? "Resume view" : "Pause view"}</button></div>
            </div>
          );
        })}
        {!src.length && <div className="card empty">No data sources reported by the API.</div>}
      </div>
    </div>
  );
}
