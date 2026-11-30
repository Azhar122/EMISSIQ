"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { api, AnalyticsSummary, EventDetail, EventSummary } from "@/lib/api";
import { useTwin } from "@/lib/twin/store";
import { useGo } from "@/lib/twin/nav";
import { AreaLine, Kpi, PageHead, SevTag, Spark, StatusTag } from "@/components/ui";
import { Plan } from "@/components/twin/Plan";
import { SENSOR_COLORS, SENSOR_STATUS_LABEL, dFull, dt, f, sensorStatus } from "@/lib/twin/model";

const SEV = ["Critical", "High", "Medium", "Normal", "Low"];
const locName = (e: EventSummary) => (e.equipment_name ? `${e.equipment_name}, ${e.facility_name}` : e.facility_name);

interface Rel { episodes: { started_at: string; ended_at: string | null; mass_kg: number }[] }

export default function DashboardPage() {
  const t = useTranslations();
  const locale = useLocale();
  const go = useGo();
  const { twin: T, events, tick } = useTwin();
  const [summary, setSummary] = useState<AnalyticsSummary | null>(null);
  const [rel, setRel] = useState<Rel | null>(null);
  const [top, setTop] = useState<EventDetail | null>(null);

  const active = useMemo(() => events.filter((e) => e.status !== "Closed").sort((a, b) => SEV.indexOf(a.severity) - SEV.indexOf(b.severity) || (b.peak_emission_rate_kg_h ?? 0) - (a.peak_emission_rate_kg_h ?? 0)), [events]);
  const topId = active[0]?.id;
  useEffect(() => { api.get<AnalyticsSummary>("/api/analytics/summary?days=90").then(setSummary).catch(() => {}); }, [events.length]);
  useEffect(() => { const l = () => api.get<Rel>("/api/releases?days=1").then(setRel).catch(() => {}); l(); const i = setInterval(l, 30000); return () => clearInterval(i); }, []);
  useEffect(() => { if (!topId) { setTop(null); return; } api.get<EventDetail>(`/api/events/${topId}`).then(setTop).catch(() => {}); }, [topId]);

  // hourly methane (kg) over the last 24 h, bucketed from the stored release episodes
  const hourly = useMemo(() => {
    const now = Date.now(), b = Array(24).fill(0) as number[];
    (rel?.episodes ?? []).forEach((e) => { const k = 23 - Math.floor((now - new Date(e.started_at).getTime()) / 36e5); if (k >= 0 && k < 24) b[k] += e.mass_kg; });
    b[23] += Object.values(T.leaks).reduce((s, l) => s + l.cur, 0) / 3600 * 60; // live minute of release
    return b;
  }, [rel, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const detToday = hourly.reduce((s, v) => s + v, 0);
  const tq = Object.values(T.leaks).reduce((s, l) => s + l.cur, 0);
  // computed after mount: the server's clock must not decide the greeting
  const [greet, setGreet] = useState(locale === "ar" ? "مرحباً، أحمد" : "Welcome, Ahmed");
  useEffect(() => {
    const h = +dt(Date.now(), { hour: "numeric", hourCycle: "h23" });
    setGreet(locale === "ar" ? (h < 12 ? "صباح الخير، أحمد" : "مساء الخير، أحمد") : `${h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"}, Ahmed`);
  }, [locale]);

  return (
    <div>
      <PageHead title={greet} sub={t("dashboard.subtitle")}><Link className="btn gr" href={`/${locale}/live-monitoring`}>Open live twin</Link></PageHead>
      <div className="grid g4">
        <Kpi l={t("dashboard.statMethaneDetected")} v={f(detToday, 1)} u="kg" d="Simulated demonstration data" sp={hourly} c="#c62828" />
        <Kpi l={t("dashboard.statActiveEvents")} v={active.length} d={active.length ? "Requires attention" : "All clear"} cls={active.length ? "bad" : "good"} />
        <Kpi l={t("dashboard.statGasValueLost")} v={f(detToday * T.price, 2)} u="OMR" d={`Now losing ${f(tq * T.price, 2)} OMR per hour`} />
        <Kpi l={t("dashboard.statAvgResolution")} v={f(summary?.average_resolution_time_hours ?? 0, 1)} u="h" d={`${summary?.verified_repair_count ?? 0} repairs verified`} cls="good" />
      </div>
      <div className="grid" style={{ gridTemplateColumns: "minmax(0,.85fr) minmax(0,1.15fr)", marginTop: 16 }}>
        <div className="card">
          <h3>{t("dashboard.topPriority")}</h3>
          {active[0] ? (
            <div className="prio">
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}><SevTag s={active[0].severity} /><span className="muted" style={{ fontSize: 11.5 }}>{dFull(active[0].started_at)}</span></div>
              <div style={{ fontSize: 20, fontWeight: 800, marginTop: 10 }}>{active[0].id}</div>
              <div className="muted" style={{ fontSize: 12.5 }}>{locName(active[0])}</div>
              <div className="row2">
                <div><small>Peak rate</small><b className="num">{f(active[0].peak_emission_rate_kg_h, 1)} kg/h</b></div>
                <div><small>Gas value lost</small><b className="num">{f(active[0].gas_value_lost_omr, 2)} OMR</b></div>
                <div><small>Priority score</small><b className="num">{top?.priority_score != null ? Math.round(top.priority_score * 100) : "—"}</b></div>
                <div><small>Attribution confidence</small><b className="num">{active[0].attribution_confidence != null ? Math.round(active[0].attribution_confidence * 100) : "—"}%</b></div>
              </div>
              <button className="btn red" style={{ width: "100%" }} onClick={() => go.openEvent(active[0].id)}>{t("common.takeAction")}</button>
            </div>
          ) : <div className="empty">No active events. All sources are within normal range.</div>}
        </div>
        <div className="card">
          <h3><span>{t("dashboard.liveMonitoring")}</span><span className="r"><Link href={`/${locale}/live-monitoring`}>View details →</Link></span></h3>
          <div className="mini"><span className="wchip">Wind <b className="num">{f(T.wind.spd, 1)} m/s @ {Math.round(T.wind.dir)}°</b></span><Plan mini onEq={(tag) => go.openLive(tag)} /></div>
        </div>
      </div>
      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card"><h3>Methane released, last 24 hours<span className="r">kg per hour</span></h3>
          <AreaLine id="dtr" data={hourly} labels={hourly.map((_, i) => dt(Date.now() - (23 - i) * 36e5, { hour: "numeric" }))} color="#c62828" fmt={(v) => f(v, 1)} /></div>
        <div className="card"><h3>Sensor network<span className="r">{T.sensors.filter((s) => s.on).length}/6 online</span></h3>
          <div className="grid" style={{ gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 10 }}>
            {T.sensors.map((s) => { const st = sensorStatus(s.on, s.v); return (
              <div key={s.tag} style={{ background: "#f7f1ea", borderRadius: 10, padding: 10, cursor: "pointer" }} onClick={() => go.openLive(undefined, s.tag)}>
                <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 12, fontWeight: 700 }}><span className={`dot d-${st}`} />{s.tag}<span className="muted" style={{ marginInlineStart: "auto", fontWeight: 500 }}>{SENSOR_STATUS_LABEL[st]}</span></div>
                <div className="num" style={{ fontSize: 18, fontWeight: 700, marginTop: 4 }}>{s.on ? f(s.v, 1) : "—"}<small className="muted" style={{ fontSize: 11 }}> ppm</small></div>
                <div style={{ height: 22 }}><Spark d={s.h} c={SENSOR_COLORS[st]} h={22} /></div>
              </div>); })}
          </div>
        </div>
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h3><span>{t("dashboard.recentEvents")}</span><span className="r"><Link href={`/${locale}/events`}>View details →</Link></span></h3>
        <div className="scroll"><table><thead><tr><th>Event ID</th><th>Location</th><th className="n">Emission Rate</th><th>Severity</th><th>Status</th><th className="hide-s">Detected</th></tr></thead>
          <tbody>{events.slice(0, 8).map((e) => (
            <tr key={e.id} className="clk" onClick={() => go.openEvent(e.id)}><td className="mono">{e.id}</td><td>{locName(e)}</td><td className="n num">{f(e.peak_emission_rate_kg_h, 1)} kg/hr</td><td><SevTag s={e.severity} /></td><td><StatusTag s={e.status} /></td><td className="hide-s muted num">{dFull(e.started_at)}</td></tr>))}
            {!events.length && <tr><td colSpan={6} className="empty">No events yet. Is the API running?</td></tr>}</tbody></table></div>
      </div>
    </div>
  );
}
