"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useTwin } from "@/lib/twin/store";
import { EQ, LEAK_PT, PAD, PIPES, SENSOR_COLORS, f, sensorStatus, windVec } from "@/lib/twin/model";

const FOOT: Record<string, (e: any) => ["r", number, number] | ["c", number]> = {
  hsep: (e) => ["r", e.len, e.r * 2], vsep: (e) => ["c", e.r], comp: () => ["r", 15, 7.5], kod: (e) => ["r", e.len, e.r * 2], tank: (e) => ["c", e.r], pig: () => ["r", 11, 2.2],
};

/** Top-down SVG plan of the pad: assets, pipes, sensors, plume heat and coverage.
 *  `mini` is the compact dashboard version. */
export function Plan({ mini, onEq }: { mini?: boolean; onEq?: (tag: string) => void }) {
  const { twin: T, tick, act } = useTwin();
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el); setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const html = useMemo(() => {
    const W = size.w, H = size.h;
    if (!W || !H) return "";
    const id = mini ? 1 : 0;
    const m = mini ? 10 : 28, sc = Math.min((W - m * 2) / (PAD.x1 - PAD.x0), (H - m * 2) / (PAD.z1 - PAD.z0));
    const ox = (W - (PAD.x1 - PAD.x0) * sc) / 2, oz = (H - (PAD.z1 - PAD.z0) * sc) / 2;
    const X = (x: number) => ox + (x - PAD.x0) * sc, Z = (z: number) => oz + (z - PAD.z0) * sc;
    const pw = (PAD.x1 - PAD.x0) * sc, ph = (PAD.z1 - PAD.z0) * sc;
    const TG = T.tg, lk = Object.values(T.leaks);
    let o = `<defs><pattern id="gp${id}" width="${10 * sc}" height="${10 * sc}" patternUnits="userSpaceOnUse"><path d="M${10 * sc} 0H0V${10 * sc}" fill="none" stroke="#e4d8c9" stroke-width="1"/></pattern><marker id="ar${id}" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="#5c7cad"/></marker></defs>`;
    o += `<rect x="${X(PAD.x0)}" y="${Z(PAD.z0)}" width="${pw}" height="${ph}" rx="8" fill="#ece2d5"/><rect x="${X(PAD.x0)}" y="${Z(PAD.z0)}" width="${pw}" height="${ph}" rx="8" fill="url(#gp${id})"/>`;
    if (!mini && TG.cov && T.covURL) o += `<image href="${T.covURL}" x="${X(PAD.x0)}" y="${Z(PAD.z0)}" width="${pw}" height="${ph}" preserveAspectRatio="none" opacity=".9"/>`;
    PIPES.forEach((p) => { o += `<polyline points="${p.map((q) => X(q[0]) + "," + Z(q[2])).join(" ")}" fill="none" stroke="#c9b9a5" stroke-width="${Math.max(1.5, 0.6 * sc)}" stroke-linecap="round" stroke-linejoin="round"/>`; });
    if (TG.plume && T.heatURL) o += `<image href="${T.heatURL}" x="${X(PAD.x0)}" y="${Z(PAD.z0)}" width="${pw}" height="${ph}" preserveAspectRatio="none"/>`;
    const [wx, wz] = windVec(T.wind);
    if (!mini && TG.attr && T.cand) {
      const s3 = T.sensors[2], a = Math.atan2(-wz, -wx), L = 34;
      const p1 = [s3.x + Math.cos(a - 0.38) * L, s3.z + Math.sin(a - 0.38) * L], p2 = [s3.x + Math.cos(a + 0.38) * L, s3.z + Math.sin(a + 0.38) * L];
      o += `<path d="M${X(s3.x)} ${Z(s3.z)}L${X(p1[0])} ${Z(p1[1])}A${L * sc} ${L * sc} 0 0 1 ${X(p2[0])} ${Z(p2[1])}Z" fill="#c62828" opacity=".1" stroke="#c62828" stroke-opacity=".35" stroke-dasharray="4 4"/>`;
    }
    o += `<circle cx="${X(60)}" cy="${Z(-40)}" r="${1.6 * sc}" fill="#8c7b6a"/><rect x="${X(-58)}" y="${Z(-40)}" width="${12 * sc}" height="${6 * sc}" rx="2" fill="#d6cabb"/>`;
    EQ.forEach((e) => {
      const fp = FOOT[e.k](e), L = T.leaks[e.tag], act2 = L && L.cur > 0, sel = T.selEq === e.tag, top = T.cand && T.cand[0][0] === e.tag && TG.attr;
      const fill = act2 ? "#7b2a22" : "#5b4a3e", str = sel ? "#2a6049" : top ? "#c62828" : "#fff";
      if (fp[0] === "c") o += `<circle data-eq="${e.tag}" cx="${X(e.x)}" cy="${Z(e.z)}" r="${Math.max(fp[1] * sc, 5)}" fill="${fill}" stroke="${str}" stroke-width="${sel || top ? 3 : 1.5}" style="cursor:pointer"/>`;
      else o += `<rect data-eq="${e.tag}" x="${X(e.x - fp[1] / 2)}" y="${Z(e.z - fp[2] / 2)}" width="${fp[1] * sc}" height="${Math.max(fp[2] * sc, 5)}" rx="${Math.min((fp[2] * sc) / 2, 6)}" fill="${fill}" stroke="${str}" stroke-width="${sel || top ? 3 : 1.5}" style="cursor:pointer"/>`;
      if (act2 && !mini) o += `<circle cx="${X(LEAK_PT[e.tag][0])}" cy="${Z(LEAK_PT[e.tag][2])}" r="6" fill="none" stroke="#c62828" stroke-width="2"><animate attributeName="r" values="4;16;4" dur="1.8s" repeatCount="indefinite"/><animate attributeName="opacity" values="1;0;1" dur="1.8s" repeatCount="indefinite"/></circle>`;
      if (!mini || sc > 2.2) {
        const c = T.cand && TG.attr && !mini ? T.cand.find((x) => x[0] === e.tag) : null;
        o += `<text x="${X(e.x)}" y="${Z(e.z) - (fp[0] === "c" ? fp[1] : fp[2] / 2) * sc - 6}" font-size="${mini ? 9.5 : 11.5}" font-weight="700" fill="${top ? "#c62828" : "#3b2f26"}" text-anchor="middle" paint-order="stroke" stroke="#f3ebe1" stroke-width="3">${e.tag}${c ? " " + c[1] + "%" : ""}</text>`;
      }
    });
    T.sensors.forEach((s) => {
      const st = sensorStatus(s.on, s.v), c = SENSOR_COLORS[st];
      if (!mini && TG.cov) o += `<circle cx="${X(s.x)}" cy="${Z(s.z)}" r="${s.rad * sc}" fill="none" stroke="${c}" stroke-opacity=".5" stroke-dasharray="3 4"/>`;
      o += `<rect data-sn="${s.tag}" x="${X(s.x) - 5}" y="${Z(s.z) - 5}" width="10" height="10" rx="2" fill="${c}" stroke="#fff" stroke-width="1.5" style="cursor:pointer"/>`;
      o += mini
        ? `<text x="${X(s.x)}" y="${Z(s.z) + 15}" font-size="9" fill="#6c7a72" text-anchor="middle">${s.tag}</text>`
        : `<text x="${X(s.x) + 9}" y="${Z(s.z) + 4}" font-size="11" font-weight="700" fill="#3b2f26" paint-order="stroke" stroke="#f3ebe1" stroke-width="3">${s.tag} <tspan fill="${c}">${s.on ? f(s.v, 1) + " ppm" : "offline"}</tspan></text>`;
    });
    const cx = mini ? W * 0.5 : X(PAD.x0) + 40, cy = mini ? H * 0.5 : Z(PAD.z1) - 40;
    if (!mini) o += `<g><circle cx="${cx}" cy="${cy}" r="26" fill="#fff" opacity=".9"/><line x1="${cx - wx * 16}" y1="${cy - wz * 16}" x2="${cx + wx * 14}" y2="${cy + wz * 14}" stroke="#5c7cad" stroke-width="3" marker-end="url(#ar0)"/><text x="${cx}" y="${cy - 30}" font-size="10" fill="#6c7a72" text-anchor="middle">N ↑</text></g>`;
    else o += `<line x1="${X(-50)}" y1="${Z(-38)}" x2="${X(-50) + wx * 28}" y2="${Z(-38) + wz * 28}" stroke="#5c7cad" stroke-width="2.5" marker-end="url(#ar1)"/>`;
    if (!mini && TG.cov) o += `<text x="${X(PAD.x1) - 8}" y="${Z(PAD.z1) - 10}" font-size="11.5" text-anchor="end" fill="#3b2f26" font-weight="600">Coverage ${f(T.covPct, 0)}% · blind spots hatched red</text>`;
    return `<svg width="${W}" height="${H}" style="display:block">${o}</svg>`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, size, mini]);

  return (
    <div
      ref={ref}
      style={{ position: "absolute", inset: 0 }}
      dangerouslySetInnerHTML={{ __html: html }}
      onClick={(e) => {
        const t = e.target as HTMLElement;
        const q = t.closest("[data-eq]") as HTMLElement | null;
        if (q) { (onEq ?? act.selectEq)(q.dataset.eq!); return; }
        const s = t.closest("[data-sn]") as HTMLElement | null;
        if (s && !mini) act.selectSn(s.dataset.sn!);
      }}
    />
  );
}
