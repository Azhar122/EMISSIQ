"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { PageHead } from "@/components/ui";
import { Twin3D } from "@/components/twin/Twin3D";
import { AlertFeed, Chips, DetailPanel, KpiStrip, LeftTabs, SimulatorPanel } from "@/components/twin/LivePanels";
import { ReplayScrubber } from "@/components/ReplayScrubber";
import { useDemo } from "@/components/DemoProvider";
import { useEventReplay } from "@/lib/useEventReplay";
import { useTwin } from "@/lib/twin/store";
import { useGo } from "@/lib/twin/nav";
import { api, Candidate, EventSummary } from "@/lib/api";

export default function LiveMonitoringPage() {
  const t = useTranslations();
  const demo = useDemo();
  const go = useGo();
  const { twin: T, act } = useTwin();
  const [source, setSource] = useState<"live" | "replay">("live");
  const [replayEventId, setReplayEventId] = useState<string | null>(null);

  // Replay target: the running demo event, else the latest demo-run event on record.
  useEffect(() => {
    if (demo.eventId) { setReplayEventId(demo.eventId); return; }
    api.get<EventSummary[]>("/api/events?limit=50").then((rows) => setReplayEventId(rows.find((r) => r.run_phase === "demo-event")?.id ?? null)).catch(() => {});
  }, [demo.eventId, demo.version]);

  const replay = useEventReplay(source === "replay" ? replayEventId : null);
  useEffect(() => { if (demo.running) setSource("live"); }, [demo.running]);

  // Feed the stored replay frame into the twin: the plume rate follows the
  // measured sensor excess, so what is drawn is what the detector saw.
  const peakExcess = useMemo(() => {
    let mx = 0.5;
    replay.frames.forEach((fr) => ["S3", "S4"].forEach((tag) => { const v = fr.sensors.get(tag); if (v !== undefined && !Number.isNaN(v)) mx = Math.max(mx, v - 2); }));
    return mx;
  }, [replay.frames]);
  const [evRate, setEvRate] = useState(28.7);
  const [cands, setCands] = useState<[string, number][] | null>(null);
  useEffect(() => {
    if (source !== "replay" || !replayEventId) { setCands(null); return; }
    api.get<{ candidates: Candidate[] }>(`/api/events/${replayEventId}/candidates`).then((r) => setCands(r.candidates.map((c) => [c.tag, Math.round(c.score_pct)] as [string, number]))).catch(() => {});
  }, [source, replayEventId]);
  useEffect(() => {
    if (!replayEventId) return;
    api.get<EventSummary>(`/api/events/${replayEventId}`).then((e) => setEvRate(e.peak_emission_rate_kg_h ?? 28.7)).catch(() => {});
  }, [replayEventId]);

  useEffect(() => {
    if (source !== "replay" || !replay.frame) { if (T.replay) act.setReplay(null); return; }
    const fr = replay.frame;
    const ex = Math.max(...["S3", "S4"].map((tag) => (fr.sensors.get(tag) ?? 2) - 2).filter((v) => !Number.isNaN(v)), 0);
    const stage = replay.milestones.reduce((st, m) => {
      if (fr.elapsed_s < m.elapsed_s) return st;
      const map: Record<string, number> = { pressure: 1, S3: 2, S4: 3, peak: 4, end: 7, attributed: 6 };
      return Math.max(st, map[m.key] ?? st);
    }, 0);
    act.setReplay({ sensors: fr.sensors, windSpd: fr.wind_speed_ms, windDir: fr.wind_dir_deg, pressure: fr.pressure_barg, qFrac: Math.min(1, ex / peakExcess), stage, eventRate: evRate, eventId: replayEventId, cand: stage >= 6 ? cands : null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, replay.frame, peakExcess, evRate, cands]);
  useEffect(() => () => act.setReplay(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div>
      <PageHead title={t("liveMonitoring.title")} sub="Real-time facility twin with sensor, wind, plume, drone and OGI overlays · Fahud Demonstration Facility">
        <div className="seg"><button className={T.vmode === "3d" ? "on" : ""} onClick={() => act.setVmode("3d")}>3D Twin</button><button className={T.vmode === "2d" ? "on" : ""} onClick={() => act.setVmode("2d")}>2D Plan</button></div>
        <div className="seg">
          <button className={source === "live" ? "on" : ""} onClick={() => setSource("live")}>● Live</button>
          <button className={source === "replay" ? "on" : ""} style={{ opacity: replayEventId ? 1 : 0.45 }} onClick={() => replayEventId && setSource("replay")} title={replayEventId ? `Replay ${replayEventId}` : "Run the demo first"}>Replay</button>
        </div>
      </PageHead>
      <Chips />
      <KpiStrip />
      <div className="lv">
        <div className="lp"><LeftTabs /><SimulatorPanel /></div>
        <div className="ctr">
          <Twin3D onInvestigate={go.investigate} />
          {source === "replay" && replayEventId && replay.ready && (
            <div style={{ marginTop: 12 }}>
              <ReplayScrubber eventId={replayEventId} elapsed={replay.frame?.elapsed_s ?? 0} duration={replay.durationS} milestones={replay.milestones} playing={replay.playing} speed={replay.speed} onSeek={replay.seekElapsed} onPlay={replay.play} onPause={replay.pause} onSpeed={replay.setSpeed} />
            </div>
          )}
          {source === "replay" && replayEventId && !replay.ready && <div className="card" style={{ marginTop: 12, fontSize: 12.5 }} >Loading stored event data…</div>}
          <AlertFeed />
        </div>
        <DetailPanel />
      </div>
    </div>
  );
}
