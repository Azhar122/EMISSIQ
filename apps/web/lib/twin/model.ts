/** Digital-twin geometry and physics shared by the 3D scene, the 2D plan and the
 *  live panels. Coordinates are scene metres (x east, z south, y up) in the
 *  visual layout of the Fahud demonstration pad. Equipment and sensor TAGS match
 *  the backend, so every record from the API maps onto a drawn asset. */

export const PAD = { x0: -62, x1: 70, z0: -48, z1: 36 };

export type EqKind = "hsep" | "vsep" | "comp" | "kod" | "tank" | "pig";

export interface TwinEq {
  tag: string;
  name: string;
  type: string;
  k: EqKind;
  x: number;
  z: number;
  crit: number;
  len?: number;
  r?: number;
  h?: number;
  drv?: number;
  /** [label, nominal value, unit, jitter]; demonstration process values. */
  proc: [string, number | string, string, number][];
}

export const EQ: TwinEq[] = [
  { tag: "SEP-01", name: "Inlet Separator SEP-01", type: "Separator", k: "hsep", x: -34, z: -14, crit: 70, len: 13, r: 1.9, proc: [["Operating pressure", 68.4, "barg", 0.3], ["Gas flow", 2310, "kg/h", 20], ["Liquid level", 46, "%", 1], ["Temperature", 41, "°C", 0.3]] },
  { tag: "V-14", name: "Suction Scrubber V-14", type: "Scrubber", k: "vsep", x: -12, z: -13, crit: 62, r: 1.6, h: 11, proc: [["Operating pressure", 66.9, "barg", 0.3], ["Gas flow", 2290, "kg/h", 20], ["Differential pressure", 0.42, "bar", 0.02], ["Temperature", 39, "°C", 0.3]] },
  { tag: "C-02", name: "Compressor C-02", type: "Compressor", k: "comp", x: 10, z: -19, crit: 80, drv: 0x3d6b57, proc: [["Discharge pressure", 61.8, "barg", 0.4], ["Flow", 1798, "kg/h", 18], ["Vibration", 3.1, "mm/s", 0.2], ["Seal vent flow", 0.8, "Nm³/h", 0.05]] },
  { tag: "C-03", name: "Compressor C-03", type: "Compressor", k: "comp", x: 10, z: 5, crit: 85, drv: 0x9b2d24, proc: [["Discharge pressure", 62.13, "barg", 0.4], ["Flow", 1841, "kg/h", 18], ["Vibration", 4.6, "mm/s", 0.2], ["Seal vent flow", 3.9, "Nm³/h", 0.1]] },
  { tag: "KOD-01", name: "Flare Knock-out Drum KOD-01", type: "Knock-out drum", k: "kod", x: 40, z: -22, crit: 55, len: 10, r: 2.1, proc: [["Operating pressure", 1.2, "barg", 0.05], ["Liquid level", 22, "%", 1], ["Flare header flow", 140, "kg/h", 8], ["Temperature", 36, "°C", 0.3]] },
  { tag: "T-02", name: "Tank Vent T-02", type: "Storage tank", k: "tank", x: -36, z: 20, crit: 48, r: 6, h: 9, proc: [["Tank level", 61, "%", 0.3], ["Vapour pressure", 18, "mbar", 0.6], ["Vent flow", 4.1, "Nm³/h", 0.2], ["Temperature", 47, "°C", 0.3]] },
  { tag: "PIG-01", name: "Pig Launcher PIG-01", type: "Pig launcher", k: "pig", x: 40, z: 18, crit: 40, proc: [["Barrel pressure", 0, "barg", 0], ["Export flow", 1820, "kg/h", 18], ["Door interlock", "Closed", "", 0], ["Temperature", 43, "°C", 0.3]] },
];
export const EQ_BY_TAG: Record<string, TwinEq> = Object.fromEntries(EQ.map((e) => [e.tag, e]));

/** Release point [x, height, z] on each asset. */
export const LEAK_PT: Record<string, [number, number, number]> = {
  "C-03": [10.9, 2.5, 8.6],
  "T-02": [-33, 12.2, 18.5],
  "C-02": [10.9, 2.5, -15.4],
  "SEP-01": [-28, 4.2, -14],
  "V-14": [-10.6, 6, -13],
  "KOD-01": [44, 4.6, -22],
  "PIG-01": [36, 1.6, 18],
};

export const SENSOR_LAYOUT: { tag: string; x: number; z: number }[] = [
  { tag: "S1", x: 19, z: -27 }, { tag: "S2", x: -3, z: -4 }, { tag: "S3", x: 17, z: 12 },
  { tag: "S4", x: 25, z: 20 }, { tag: "S5", x: -44, z: -3 }, { tag: "S6", x: 49, z: 27 },
];
export const SENSOR_RADIUS = 16;

export const PIPES: [number, number, number][][] = [
  [[-80, 1.2, -16], [-41, 1.2, -16]], [[-30, 3.8, -14], [-30, 5.8, -14], [-30, 5.8, -4]], [[-12, 5.8, -11.4], [-12, 5.8, -4]],
  [[5, 3.2, -16], [5, 5.8, -16], [5, 5.8, -4]], [[15, 3.2, -16], [15, 5.8, -16], [15, 5.8, -4]], [[5, 3.2, 2], [5, 5.8, 2], [5, 5.8, -4]],
  [[15, 3.2, 2], [15, 5.8, 2], [15, 5.8, -4]], [[40, 4.3, -19.8], [40, 5.8, -19.8], [40, 5.8, -4]], [[45, 2.6, -22], [58, 2.6, -22], [58, 2.6, -37]],
  [[34, 1.4, 18], [30, 1.4, 18], [30, 5.8, 18], [30, 5.8, -4]], [[46, 1.4, 18], [95, 1.4, 18]], [[-36, 1.4, 13.6], [-36, 1.4, 8], [-36, 5.8, 8], [-36, 5.8, -4]],
  [[-45, 5.8, -4], [48, 5.8, -4]],
];
export const PIPE_INFO: [string, string, string, string][] = [
  ["Inlet gas header", '12" NPS from the wellpad gathering system', "Wet gas", "68 barg"],
  ["SEP-01 gas outlet", '8" NPS to the rack', "Separated gas", "68 barg"],
  ["V-14 gas outlet", '8" NPS to compressor suction', "Scrubbed gas", "67 barg"],
  ["C-02 suction line", '8" NPS', "Suction gas", "66 barg"],
  ["C-02 discharge line", '6" NPS', "Compressed gas", "62 barg"],
  ["C-03 suction line", '8" NPS', "Suction gas", "66 barg"],
  ["C-03 discharge line", '6" NPS', "Compressed gas", "62 barg"],
  ["KOD-01 inlet", '10" NPS flare header', "Relief gas", "1.2 barg"],
  ["Flare line to FL-01", '10" NPS', "Relief gas", "1.0 barg"],
  ["PIG-01 launcher feed", '10" NPS', "Export gas", "61 barg"],
  ["Export pipeline", '10" NPS to the Fahud trunkline', "Export gas", "61 barg"],
  ["T-02 vapour line", '4" NPS from tank roof', "Tank vapour", "0.02 barg"],
  ["Main process header", '12" NPS on rack PR-01', "Process gas", "62 barg"],
];

/** Exact spot on each asset a crew should inspect. */
export const WHERE_TO_CHECK: Record<string, string> = {
  "C-03": "Dry gas seal housing, south-east (non-drive) end, 2.5 m above the skid",
  "T-02": "Tank roof: PV vent valve and thief hatch, north-east quadrant",
  "KOD-01": "Drain valve and level bridle, south side at grade",
  "C-02": "Cylinder 2 rod packing vent, north side",
  "SEP-01": "PSV-0102 on top of the vessel, east end",
  "PIG-01": "Closure door seal, west end",
  "V-14": "Instrument tubing fittings, east face",
};

export const SRC_COLOR: Record<string, string> = {
  "C-03": "#c62828", "C-02": "#e8590c", "T-02": "#e0a100", "PIG-01": "#2a6049", "KOD-01": "#5c7cad", "SEP-01": "#8c6d5a", "V-14": "#9aa59f",
};
export const SOURCE_ORDER = ["C-03", "C-02", "T-02", "PIG-01", "KOD-01", "SEP-01", "V-14"];

export const SENSOR_COLORS = { n: "#2e7d5b", e: "#e0a100", c: "#c62828", o: "#a9a29a" } as const;
export type SensorStatus = "n" | "e" | "c" | "o";
export const SENSOR_STATUS_LABEL: Record<SensorStatus, string> = { n: "Normal", e: "Elevated", c: "Critical", o: "Offline" };

export interface Wind { dir: number; spd: number; live: boolean }
export interface LeakLite { tag: string; cur: number }

export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** Unit vector the plume travels along (wind blows FROM dir). */
export function windVec(w: Wind): [number, number] {
  const t = ((w.dir + 180) * Math.PI) / 180;
  return [Math.sin(t), -Math.cos(t)];
}
export const compass = (d: number) => ["N", "NE", "E", "SE", "S", "SW", "W", "NW"][Math.round((((d % 360) + 360) % 360) / 45) % 8];

/** Gaussian-style plume concentration (ppm) at (x, z). */
export function conc(x: number, z: number, w: Wind, leaks: LeakLite[]): number {
  let c = 2.0;
  const u = Math.max(w.spd, 0.6);
  const [wx, wz] = windVec(w);
  for (const l of leaks) {
    if (l.cur <= 0) continue;
    const p = LEAK_PT[l.tag];
    if (!p) continue;
    const dx = x - p[0], dz = z - p[2];
    const d = dx * wx + dz * wz, cr = -dx * wz + dz * wx;
    if (d < -6) continue;
    const s = 1.6 + 0.2 * Math.max(d, 0);
    c += (l.cur * 60 * Math.exp((-cr * cr) / (2 * s * s)) * Math.exp(-Math.max(-d, 0) / 1.5)) / (s * s * u * 0.6);
  }
  return c;
}

/** Distance (m) along the wind from the leak until CH4 falls below 5 ppm. */
export function plumeReach(tag: string, w: Wind, leaks: LeakLite[]): number {
  const p = LEAK_PT[tag];
  if (!p) return 0;
  const [wx, wz] = windVec(w);
  for (let d = 0; d < 200; d++) if (conc(p[0] + wx * d, p[2] + wz * d, w, leaks) < 5) return d;
  return 200;
}

export const ppmT = (v: number) => clamp(Math.log(Math.max(v - 2, 0) + 1) / Math.log(400), 0, 1);
export function ramp(t: number): [number, number, number] {
  t = clamp(t, 0, 1);
  const s = [[1, 0.88, 0.4], [1, 0.62, 0.11], [0.9, 0.22, 0.27], [0.55, 0, 0]];
  const k = t * 3, i = Math.min(2, Math.floor(k)), u = k - i;
  return [0, 1, 2].map((j) => s[i][j] + (s[i + 1][j] - s[i][j]) * u) as [number, number, number];
}
/** Colour for a release by its peak rate, red-yellow heat scale. */
export function rateColor(r: number): string {
  const t = clamp(Math.log(r + 1) / Math.log(60), 0, 1);
  const [a, b, c] = ramp(0.05 + t * 0.95);
  return `rgb(${(a * 255) | 0},${(b * 255) | 0},${(c * 255) | 0})`;
}

export function sensorStatus(on: boolean, v: number): SensorStatus {
  return !on ? "o" : v >= 25 ? "c" : v >= 5 ? "e" : "n";
}

const HW = 132, HH = 84;
export function bakeHeat(cv: HTMLCanvasElement, w: Wind, leaks: LeakLite[]) {
  cv.width = HW; cv.height = HH;
  const ctx = cv.getContext("2d")!;
  const im = ctx.createImageData(HW, HH), d = im.data;
  for (let j = 0; j < HH; j++) for (let i = 0; i < HW; i++) {
    const c = conc(PAD.x0 + i + 0.5, PAD.z0 + j + 0.5, w, leaks), k = (j * HW + i) * 4;
    if (c < 4.5) { d[k + 3] = 0; continue; }
    const t = ppmT(c), [r, g, b] = ramp(t);
    d[k] = r * 255; d[k + 1] = g * 255; d[k + 2] = b * 255; d[k + 3] = clamp(0.25 + t * 0.9, 0, 0.85) * 255;
  }
  ctx.putImageData(im, 0, 0);
}
/** Paints sensor coverage; returns % of pad covered. */
export function bakeCoverage(cv: HTMLCanvasElement, sensors: { x: number; z: number; rad: number; on: boolean }[]): number {
  cv.width = HW; cv.height = HH;
  const ctx = cv.getContext("2d")!;
  const im = ctx.createImageData(HW, HH), d = im.data;
  let blind = 0;
  for (let j = 0; j < HH; j++) for (let i = 0; i < HW; i++) {
    const x = PAD.x0 + i + 0.5, z = PAD.z0 + j + 0.5, k = (j * HW + i) * 4;
    if (sensors.some((s) => s.on && Math.hypot(s.x - x, s.z - z) < s.rad)) { d[k] = 46; d[k + 1] = 160; d[k + 2] = 100; d[k + 3] = 60; }
    else { blind++; const hatch = (i + j) % 6 < 2; d[k] = 200; d[k + 1] = 40; d[k + 2] = 40; d[k + 3] = hatch ? 120 : 40; }
  }
  ctx.putImageData(im, 0, 0);
  return 100 - (blind / (HW * HH)) * 100;
}

/* ---- formatting ---- */
export const f = (v: number | null | undefined, d = 1) =>
  v === null || v === undefined || Number.isNaN(v) ? "—" : Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
export const TZ = "Asia/Muscat";
export const dt = (t: number | string | Date, o: Intl.DateTimeFormatOptions) => new Date(t).toLocaleString("en-US", { timeZone: TZ, ...o });
export const dFull = (t: number | string | Date) => dt(t, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
export const hm = (t: number | string | Date) => dt(t, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
export const hms = (t: number | string | Date) => dt(t, { hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
export const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((v) => String(v).padStart(2, "0")).join(":");
};
export const fmtDur = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h} h ${m} min` : m ? `${m} min ${m < 10 ? x + " s" : ""}` : `${x} s`;
};
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
