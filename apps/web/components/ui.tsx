"use client";

import { useEffect, useRef, useState } from "react";
import { f } from "@/lib/twin/model";

export function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  const [h, setH] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(() => { setW(el.clientWidth); setH(el.clientHeight); });
    ro.observe(el); setW(el.clientWidth); setH(el.clientHeight);
    return () => ro.disconnect();
  }, []);
  return { ref, w, h };
}

export function Spark({ d, c = "#2a6049", w = 100, h = 28 }: { d: number[]; c?: string; w?: number; h?: number }) {
  const data = d.length > 1 ? d : [1, 1];
  const mx = Math.max(...data), mn = Math.min(...data), r = mx - mn || 1;
  const p = data.map((v, i) => (i ? "L" : "M") + ((i / (data.length - 1)) * w).toFixed(1) + " " + (h - 2 - ((v - mn) / r) * (h - 4)).toFixed(1)).join("");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" style={{ width: "100%", height: "100%", display: "block" }}>
      <path d={`${p}L${w} ${h}L0 ${h}Z`} fill={c} opacity=".12" />
      <path d={p} fill="none" stroke={c} strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Kpi({ l, v, u, d, cls, sp, c }: { l: string; v: React.ReactNode; u?: string; d?: React.ReactNode; cls?: "bad" | "good" | ""; sp?: number[]; c?: string }) {
  return (
    <div className="card kpi">
      <div className="l">{l}</div>
      <div className="v num">{v}{u ? <small>{u}</small> : null}</div>
      <div className={`d ${cls || ""}`}>{d}</div>
      {sp && sp.length > 1 && <div className="sp" style={{ position: "absolute", insetInlineEnd: 16, top: 18, width: 86, height: 32 }}><Spark d={sp} c={c} /></div>}
    </div>
  );
}

export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="ph">
      <div><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
      {children && <div className="r">{children}</div>}
    </div>
  );
}

export const SevTag = ({ s }: { s: string | null | undefined }) => <span className={`tag t-${s || "Normal"}`}>{s || "—"}</span>;
export const StatusTag = ({ s }: { s: string | null | undefined }) => <span className={`tag s-${(s || "Open").replace(/\s/g, "")}`}>{s || "—"}</span>;

export function AreaLine({ data, labels, color = "#2a6049", fmt = (v: number) => f(v, 1), marks = [], height = 200, id }: { data: number[]; labels: string[]; color?: string; fmt?: (v: number) => string; marks?: number[]; height?: number; id: string }) {
  const { ref, w } = useWidth<HTMLDivElement>();
  const H = height;
  let body: React.ReactNode = null;
  if (w && data.length > 1) {
    const mx = Math.max(...data) * 1.15 || 1, L = 38, R = 10, T = 10, B = 24, iw = w - L - R, ih = H - T - B, n = data.length;
    const X = (i: number) => L + (i / (n - 1)) * iw, Y = (v: number) => T + ih - (v / mx) * ih;
    let p = "";
    for (let i = 0; i < n; i++) { const x = X(i), y = Y(data[i]); if (!i) p += `M${x} ${y}`; else { const x0 = X(i - 1), y0 = Y(data[i - 1]), cx = (x0 + x) / 2; p += `C${cx} ${y0} ${cx} ${y} ${x} ${y}`; } }
    const st = Math.ceil(n / (w < 500 ? 4 : 7));
    body = (
      <svg width={w} height={H} style={{ display: "block" }}>
        <defs><linearGradient id={id + "g"} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={color} stopOpacity=".22" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs>
        {[0, 1, 2, 3, 4].map((k) => { const y = Y((mx * k) / 4); return <g key={k}><line x1={L} x2={w - R} y1={y} y2={y} stroke="#efe7de" /><text x={L - 6} y={y + 4} fontSize="10.5" fill="#9aa59f" textAnchor="end">{fmt((mx * k) / 4)}</text></g>; })}
        {labels.map((l, i) => (i % st === 0 ? <text key={i} x={X(i)} y={H - 6} fontSize="10.5" fill="#9aa59f" textAnchor="middle">{l}</text> : null))}
        <path d={`${p}L${X(n - 1)} ${T + ih}L${L} ${T + ih}Z`} fill={`url(#${id}g)`} />
        <path d={p} fill="none" stroke={color} strokeWidth="2.2" />
        {marks.map((i) => <circle key={i} cx={X(i)} cy={Y(data[i])} r="4" fill="#c62828" stroke="#fff" strokeWidth="2" />)}
      </svg>
    );
  }
  return <div ref={ref} style={{ height: H, position: "relative" }}>{body}</div>;
}

export function Donut({ parts, colors, label, unit }: { parts: [string, number][]; colors: Record<string, string>; label: string; unit: string }) {
  const tot = parts.reduce((s, x) => s + x[1], 0) || 1;
  let a0 = -Math.PI / 2;
  const arcs = parts.filter((x) => x[1] > 0).map(([k, v]) => {
    const a1 = a0 + (v / tot) * Math.PI * 2 - 0.0001, r = 70, ri = 44, lg = a1 - a0 > Math.PI ? 1 : 0;
    const d = `M${Math.cos(a0) * r} ${Math.sin(a0) * r}A${r} ${r} 0 ${lg} 1 ${Math.cos(a1) * r} ${Math.sin(a1) * r}L${Math.cos(a1) * ri} ${Math.sin(a1) * ri}A${ri} ${ri} 0 ${lg} 0 ${Math.cos(a0) * ri} ${Math.sin(a0) * ri}Z`;
    a0 = a1;
    return <path key={k} d={d} fill={colors[k]} stroke="#fff" strokeWidth="2" />;
  });
  return (
    <>
      <svg viewBox="-80 -80 160 160" style={{ width: "100%", maxHeight: 190, display: "block" }}>
        {arcs}
        <text y="-1" textAnchor="middle" fontSize="18" fontWeight="800" fill="#17261f">{label}</text>
        <text y="15" textAnchor="middle" fontSize="9.5" fill="#6c7a72">{unit}</text>
      </svg>
      <div className="lgd" style={{ justifyContent: "center" }}>
        {parts.map(([k, v]) => <span key={k}><i style={{ background: colors[k] }} />{k} {f((v / tot) * 100, 0)}%</span>)}
      </div>
    </>
  );
}

export function Bars({ rows, color = "var(--gr2)" }: { rows: { k: string; v: number; right?: string; color?: string }[]; color?: string }) {
  const mx = Math.max(...rows.map((r) => r.v), 1e-9);
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {rows.map((r) => (
        <div key={r.k}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, marginBottom: 5 }}><span>{r.k}</span><b className="num">{r.right ?? f(r.v, 1)}</b></div>
          <div className="bar" style={{ height: 12 }}><i style={{ width: `${(r.v / mx) * 100}%`, background: r.color || color }} /></div>
        </div>
      ))}
    </div>
  );
}

export function Modal({ open, onClose, small, children }: { open: boolean; onClose: () => void; small?: boolean; children: React.ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  return (
    <div className={`mod ${open ? "on" : ""}`} role="dialog" aria-modal="true" onClick={(e) => e.target === e.currentTarget && onClose()}>
      {open && <div className={`box ${small ? "s" : ""}`}><button className="close" aria-label="Close" onClick={onClose}>✕</button>{children}</div>}
    </div>
  );
}
