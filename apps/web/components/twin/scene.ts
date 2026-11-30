// @ts-nocheck
/* eslint-disable */
/** Imperative three.js scene for the Fahud digital twin.
 *
 *  Ported from the EmissIQ prototype to three 0.169. The scene never owns data:
 *  every frame it reads the shared `twin` store (sensors, leaks, wind, toggles,
 *  camera commands) and draws it. Colour management is switched off and lights
 *  are scaled by PI so the look matches the original legacy-lighting render. */

import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { twin, heatCanvas, covCanvas, type CamCmd } from "@/lib/twin/store";
import {
  PAD, EQ, EQ_BY_TAG, LEAK_PT, PIPES, PIPE_INFO, SENSOR_COLORS, conc, windVec, ppmT, clamp, lerp, rnd, sensorStatus, compass, f, WHERE_TO_CHECK,
} from "@/lib/twin/model";

export interface SceneCallbacks {
  onSelectEq(tag: string): void;
  onSelectSn(tag: string): void;
  onSelectObj(o: any): void;
  onInspect(o: any | null, x: number, y: number): void;
  onHover(o: any | null, x: number, y: number): void;
  eventFor(tag: string): { id: string; sev: string } | null;
  inView(): boolean;
}

export function createScene(host: HTMLElement, lblL: HTMLElement, pipEl: HTMLElement, cb: SceneCallbacks) {
  THREE.ColorManagement.enabled = false;
  const PI = Math.PI;
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.prepend(renderer.domElement);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0xe9dcc6, 160, 620);
  const cam = new THREE.PerspectiveCamera(42, 1, 0.3, 3000);
  cam.position.set(72, 52, 82);
  const ctr = new OrbitControls(cam, renderer.domElement);
  ctr.enableDamping = true; ctr.dampingFactor = 0.08; ctr.maxPolarAngle = 1.45; ctr.minDistance = 8; ctr.maxDistance = 320;
  ctr.target.set(4, 2, 0); ctr.autoRotateSpeed = 0.4;

  const hemi = new THREE.HemisphereLight(0xdde9ff, 0xc9a77a, 0.75 * PI); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.1 * PI);
  sun.position.set(-55, 95, 45); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -90, right: 90, top: 70, bottom: -70, near: 10, far: 300 });
  sun.shadow.bias = -0.0008; sun.shadow.normalBias = 0.5; scene.add(sun);
  const amb = new THREE.AmbientLight(0x8a7a66, 0.25 * PI); scene.add(amb);

  const skyU = { top: { value: new THREE.Color(0x4f8fd0) }, bot: { value: new THREE.Color(0xf1e3c8) }, ogi: { value: 0 } };
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(1400, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
      vertexShader: "varying vec3 vP;void main(){vP=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
      fragmentShader: "uniform vec3 top,bot;uniform float ogi;varying vec3 vP;void main(){float h=clamp(vP.y*1.6+.05,0.,1.);vec3 c=mix(bot,top,pow(h,.7));c=mix(c,vec3(.1),ogi);gl_FragColor=vec4(c,1.);}",
    }),
  );
  scene.add(sky);

  const MATS: any[] = [];
  const mat = (c: number, m = 0.3, r = 0.6, o: any = {}) => { const x = new THREE.MeshStandardMaterial({ color: c, metalness: m, roughness: r, ...o }); x.userData.c = x.color.clone(); MATS.push(x); return x; };
  const tex = (w: number, h: number, fn: any, rep?: number) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h; fn(c.getContext("2d"), w, h);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (rep) t.repeat.set(rep, rep); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
  };
  const sandT = tex(512, 512, (g: any, w: number, h: number) => {
    g.fillStyle = "#d8b98c"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 26000; i++) { const v = Math.random(); g.fillStyle = v < 0.5 ? `rgba(120,84,40,${Math.random() * 0.1})` : `rgba(255,240,210,${Math.random() * 0.12})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); }
    g.strokeStyle = "rgba(150,110,60,.08)";
    for (let y = 0; y < h; y += 9) { g.beginPath(); for (let x = 0; x <= w; x += 8) g.lineTo(x, y + Math.sin(x * 0.05 + y) * 3); g.stroke(); }
  }, 70);
  const gravT = tex(512, 512, (g: any, w: number, h: number) => {
    g.fillStyle = "#b9ab95"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 40000; i++) { const v = Math.random() * 90 + 100; g.fillStyle = `rgba(${v},${v - 6},${v - 18},${Math.random() * 0.5})`; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); }
  }, 10);
  const M: any = {
    white: mat(0xe9e6df, 0.25, 0.5), grey: mat(0xa7adb3, 0.6, 0.4), steel: mat(0x8e959c, 0.75, 0.35), dark: mat(0x3e444b, 0.55, 0.55), frame: mat(0x51575e, 0.6, 0.5),
    yellow: mat(0xe0b12c, 0.35, 0.45), red: mat(0xb3261e, 0.35, 0.45), green: mat(0x3d7a55, 0.35, 0.5), conc: mat(0xc4bcb0, 0, 0.95), pad: mat(0xffffff, 0, 0.95, { map: gravT }),
    sand: mat(0xffffff, 0, 1, { map: sandT }), asph: mat(0x3a3936, 0, 0.9), grate: mat(0x6b7178, 0.7, 0.5), tan: mat(0xcdbfa8, 0.1, 0.7), glass: mat(0x24405c, 0.3, 0.15, { emissive: 0x0, emissiveIntensity: 0 }), blue: mat(0x3a5d84, 0.4, 0.5),
  };
  const G = new THREE.Group(); scene.add(G);
  const mesh = (geo: any, m: any, x = 0, y = 0, z = 0, p: any = G) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; p.add(o); return o; };
  const cyl = (a: number, b: number, h: number, s = 24) => new THREE.CylinderGeometry(a, b, h, s), box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  const between = (a: number[], b: number[], r: number, m: any, p: any = G, seg = 12) => {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), o = mesh(cyl(r, r, d.length(), seg), m, 0, 0, 0, p);
    o.position.copy(A).add(B).multiplyScalar(0.5); o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()); return o;
  };

  // terrain with dunes
  const tg = new THREE.PlaneGeometry(1800, 1800, 140, 140); tg.rotateX(-PI / 2);
  const tp = tg.attributes.position;
  for (let i = 0; i < tp.count; i++) { const x = tp.getX(i), z = tp.getZ(i), r = Math.hypot(x, z), k = clamp((r - 150) / 220, 0, 1); tp.setY(i, (Math.sin(x * 0.018) * Math.cos(z * 0.014) * 7 + Math.sin((x + z) * 0.009) * 9 + Math.sin(x * 0.05 + z * 0.03) * 1.5) * k * k - 0.05); }
  tg.computeVertexNormals();
  const terr = new THREE.Mesh(tg, M.sand); terr.receiveShadow = true; scene.add(terr);
  const pad = mesh(box(PAD.x1 - PAD.x0, 0.3, PAD.z1 - PAD.z0), M.pad, (PAD.x0 + PAD.x1) / 2, 0.15, (PAD.z0 + PAD.z1) / 2); pad.castShadow = false;
  [[PAD.x0 - 1, (PAD.z0 + PAD.z1) / 2, 1, PAD.z1 - PAD.z0 + 2], [PAD.x1 + 1, (PAD.z0 + PAD.z1) / 2, 1, PAD.z1 - PAD.z0 + 2], [(PAD.x0 + PAD.x1) / 2, PAD.z0 - 1, PAD.x1 - PAD.x0 + 2, 1], [(PAD.x0 + PAD.x1) / 2, PAD.z1 + 1, PAD.x1 - PAD.x0 + 2, 1]].forEach(([x, z, w, d]) => (mesh(box(w, 0.6, d), M.tan, x, 0.3, z).castShadow = false));
  mesh(box(400, 0.12, 7), M.asph, -262, 0.06, -44).castShadow = false; mesh(box(7, 0.12, 120), M.asph, -66, 0.06, 10).castShadow = false;
  for (let x = -450; x < -66; x += 9) mesh(box(4, 0.14, 0.25), M.white, x, 0.08, -44).castShadow = false;
  {
    const pts = [[PAD.x0 - 3, PAD.z0 - 3], [PAD.x1 + 3, PAD.z0 - 3], [PAD.x1 + 3, PAD.z1 + 3], [PAD.x0 - 3, PAD.z1 + 3]];
    for (let i = 0; i < 4; i++) {
      const a = pts[i], b = pts[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.floor(L / 4);
      for (let k = 0; k < n; k++) { const t = k / n; mesh(cyl(0.06, 0.06, 2.2, 5), M.steel, lerp(a[0], b[0], t), 1.1, lerp(a[1], b[1], t)).userData.info = { type: "Fence", tag: "Perimeter fence", desc: "2.2 m chain-link security fence around the pad", data: [] }; }
      [0.7, 1.4, 2.1].forEach((y) => scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(a[0], y, a[1]), new THREE.Vector3(b[0], y, b[1])]), new THREE.LineBasicMaterial({ color: 0x8a8f94 }))));
    }
  }
  const anim: any[] = [], EG: any = {}, fans: any[] = [];
  const reg = (e: any, g: any) => { g.traverse((o: any) => { if (o.isMesh) o.userData.eq = e.tag; }); G.add(g); EG[e.tag] = g; };
  const ladder = (g: any, x: number, z: number, h: number, ry = 0) => {
    const L = new THREE.Group(); L.position.set(x, 0, z); L.rotation.y = ry; g.add(L);
    mesh(box(0.08, h, 0.08), M.yellow, -0.3, h / 2, 0, L); mesh(box(0.08, h, 0.08), M.yellow, 0.3, h / 2, 0, L);
    for (let y = 0.4; y < h; y += 0.4) mesh(box(0.6, 0.05, 0.05), M.yellow, 0, y, 0, L);
    for (let y = 2.4; y < h; y += 0.9) mesh(new THREE.TorusGeometry(0.45, 0.03, 4, 12, PI), M.yellow, 0, y, -0.1, L).rotation.y = PI;
  };
  const nozzle = (g: any, x: number, y: number, z: number, r = 0.25, h = 0.8) => { mesh(cyl(r, r, h, 10), M.white, x, y + h / 2, z, g); mesh(cyl(r * 1.6, r * 1.6, 0.12, 12), M.steel, x, y + h, z, g); };
  let VN = 100;
  const valve = (g: any, x: number, y: number, z: number, ry = 0) => {
    const v = new THREE.Group(); v.position.set(x, y, z); v.rotation.y = ry; g.add(v); const vt = "HV-" + ++VN;
    v.userData.info = { type: "Valve", tag: vt, desc: "Manual ball isolation valve with red handwheel", data: [["Position", "Open 100%"], ["Type", "Ball valve · ANSI 600"], ["Last LDAR check", (VN % 40) + 3 + " days ago"]] };
    mesh(box(0.5, 0.5, 0.4), M.red, 0, 0, 0, v); mesh(cyl(0.05, 0.05, 0.6, 6), M.steel, 0, 0.4, 0, v); mesh(new THREE.TorusGeometry(0.28, 0.04, 6, 16), M.red, 0, 0.72, 0, v).rotation.x = PI / 2;
  };
  function hsep(e: any) {
    const g = new THREE.Group(); g.position.set(e.x, 0, e.z); mesh(box(e.len + 1, 0.4, e.r * 2 + 1.5), M.conc, 0, 0.2, 0, g);
    const y = e.r + 1.4; const b = mesh(cyl(e.r, e.r, e.len, 40), M.white, 0, y, 0, g); b.rotation.z = PI / 2;
    [-1, 1].forEach((s) => { const h = mesh(new THREE.SphereGeometry(e.r, 32, 16), M.white, s * e.len / 2, y, 0, g); h.scale.x = 0.42; mesh(box(0.6, y - 0.2, e.r * 1.7), M.conc, s * e.len * 0.3, (y - 0.2) / 2 + 0.3, 0, g); });
    for (let i = 0; i < 4; i++) mesh(new THREE.TorusGeometry(e.r + 0.02, 0.06, 6, 40), M.steel, -e.len * 0.38 + i * e.len * 0.25, y, 0, g).rotation.y = PI / 2;
    nozzle(g, -e.len * 0.3, y + e.r - 0.2, 0, 0.35); nozzle(g, e.len * 0.15, y + e.r - 0.2, 0, 0.25); nozzle(g, e.len * 0.35, y + e.r - 0.2, 0, 0.3, 1.2); valve(g, e.len * 0.35, y + e.r + 1.4, 0);
    mesh(cyl(0.12, 0.12, y, 8), M.white, -e.len * 0.2, y / 2, e.r + 0.3, g); mesh(box(0.3, 1.6, 0.2), M.dark, -e.len * 0.2, y, e.r + 0.45, g).userData.part = "Level transmitter";
    mesh(box(e.len * 0.6, 0.1, 1.4), M.grate, 0, y + e.r + 0.1, -e.r - 0.6, g); ladder(g, -e.len * 0.3, -e.r - 1.4, y + e.r + 0.1); reg(e, g);
  }
  function vsep(e: any) {
    const g = new THREE.Group(); g.position.set(e.x, 0, e.z); mesh(cyl(e.r + 0.8, e.r + 0.9, 0.5, 24), M.conc, 0, 0.25, 0, g); mesh(cyl(e.r * 0.95, e.r * 0.95, 2, 24), M.grey, 0, 1.5, 0, g);
    mesh(cyl(e.r, e.r, e.h - 2.5, 32), M.white, 0, 1.5 + (e.h - 2.5) / 2 + 1, 0, g);
    const t = mesh(new THREE.SphereGeometry(e.r, 32, 12, 0, PI * 2, 0, PI / 2), M.white, 0, e.h, 0, g); t.scale.y = 0.5;
    nozzle(g, 0, e.h + e.r * 0.4, 0, 0.3, 1); valve(g, 0, e.h + e.r * 0.4 + 1.4, 0);
    mesh(new THREE.RingGeometry(e.r, e.r + 1.1, 32, 1, 0, PI * 1.4), M.grate, 0, e.h - 1, 0, g).rotation.x = -PI / 2;
    mesh(new THREE.TorusGeometry(e.r + 1.1, 0.05, 4, 32, PI * 1.4), M.yellow, 0, e.h, 0, g).rotation.x = -PI / 2;
    ladder(g, e.r + 0.35, 0, e.h - 1, PI / 2); mesh(cyl(0.3, 0.3, 1.6, 10), M.white, 0, e.h * 0.5, e.r + 0.6, g).rotation.x = PI / 2; mesh(box(0.25, 1.5, 0.2), M.dark, -e.r - 0.2, e.h * 0.4, 0, g); reg(e, g);
  }
  function comp(e: any) {
    const g = new THREE.Group(); g.position.set(e.x, 0, e.z); const drv = mat(e.drv, 0.4, 0.45);
    mesh(box(16, 0.5, 8.5), M.conc, 0, 0.25, 0, g); mesh(box(15, 0.55, 7), M.frame, 0, 0.78, 0, g);
    mesh(box(3.6, 1.8, 2.6), M.grey, 1, 2, 0, g); mesh(box(3.8, 0.25, 2.8), M.steel, 1, 3, 0, g);
    [-1, 1].forEach((s) => { [-0.2, 2.2].forEach((dx) => { mesh(box(0.9, 0.9, 1.2), M.steel, dx, 2, s * 1.9, g); const c = mesh(cyl(0.78, 0.78, 1.9, 24), M.grey, dx, 2.1, s * 3.3, g); c.rotation.x = PI / 2; c.userData.part = "Compressor cylinder"; mesh(cyl(0.9, 0.9, 0.2, 24), M.dark, dx, 2.1, s * 4.3, g).rotation.x = PI / 2; nozzle(g, dx, 2.8, s * 3.3, 0.22, 0.8); }); });
    const mot = mesh(box(5, 2.4, 2.7), drv, -4.6, 2.3, 0, g); mot.userData.part = "Electric motor driver"; for (let i = 0; i < 9; i++) mesh(box(0.06, 2.2, 2.75), M.dark, -6.8 + i * 0.5, 2.3, 0, g);
    mesh(cyl(1.1, 1.1, 0.35, 32), M.dark, -1.7, 2.1, 0, g).rotation.z = PI / 2;
    [-1, 1].forEach((s) => { const b = mesh(cyl(0.6, 0.6, 5.2, 24), M.white, 1, 4.3, s * 2.6, g); b.rotation.z = PI / 2; b.userData.part = "Pulsation dampener bottle"; [-1, 1].forEach((q) => { const c = mesh(new THREE.SphereGeometry(0.6, 16, 10), M.white, 1 + q * 2.6, 4.3, s * 2.6, g); c.scale.x = 0.5; }); [-0.2, 2.2].forEach((dx) => mesh(cyl(0.18, 0.18, 0.8, 8), M.steel, dx, 3.6, s * 3.1, g)); });
    mesh(cyl(0.9, 0.9, 3.6, 24), M.white, 6, 2.8, -2, g).userData.part = "Suction scrubber bottle"; const sc = mesh(new THREE.SphereGeometry(0.9, 16, 10), M.white, 6, 4.6, -2, g); sc.scale.y = 0.5;
    mesh(box(1.1, 1.4, 0.5), M.dark, 1, 2.1, 4.1, g).userData.part = "Dry gas seal panel"; mesh(box(0.9, 0.5, 0.06), M.glass, 1, 2.4, 4.36, g); mesh(cyl(0.08, 0.08, 2.6, 6), M.steel, 1.9, 3.2, 4.1, g);
    const cl = new THREE.Group(); cl.position.set(5.2, 0, 2.2); g.add(cl); cl.userData.part = "Fin-fan gas cooler";
    [[-1.9, -1.4], [1.9, -1.4], [-1.9, 1.4], [1.9, 1.4]].forEach(([x, z]) => mesh(box(0.22, 5, 0.22), M.frame, x, 3, z, cl)); mesh(box(4.4, 0.7, 3.2), M.grate, 0, 5.6, 0, cl); mesh(box(4.4, 0.15, 3.2), M.steel, 0, 5.95, 0, cl);
    [-1, 1].forEach((x) => { mesh(cyl(1.25, 1.25, 0.5, 28), M.dark, x, 6.2, 0, cl); const fan = new THREE.Group(); fan.position.set(x, 6.45, 0); cl.add(fan); for (let b = 0; b < 5; b++) { const bl = mesh(box(2.2, 0.04, 0.32), M.grey, 0, 0, 0, fan); bl.rotation.y = b * PI / 5; bl.rotation.x = 0.2; } fans.push(fan); });
    mesh(cyl(0.32, 0.32, 6, 10), M.dark, -6, 3.8, -2.2, g).userData.part = "Vent stack"; mesh(cyl(0.42, 0.32, 0.6, 10), M.dark, -6, 7, -2.2, g); reg(e, g);
  }
  function kod(e: any) {
    const g = new THREE.Group(); g.position.set(e.x, 0, e.z); mesh(box(e.len + 1.5, 0.4, e.r * 2 + 1.4), M.conc, 0, 0.2, 0, g);
    const y = e.r + 0.9; const b = mesh(cyl(e.r, e.r, e.len, 36), M.grey, 0, y, 0, g); b.rotation.z = PI / 2;
    [-1, 1].forEach((s) => { const h = mesh(new THREE.SphereGeometry(e.r, 28, 14), M.grey, s * e.len / 2, y, 0, g); h.scale.x = 0.4; mesh(box(0.6, y, e.r * 1.6), M.conc, s * e.len * 0.3, y / 2, 0, g); });
    mesh(cyl(0.7, 0.7, 1.2, 16), M.grey, e.len * 0.2, 0.9, 0, g); nozzle(g, -e.len * 0.2, y + e.r - 0.2, 0, 0.4, 1); nozzle(g, e.len * 0.32, y + e.r - 0.2, 0, 0.45, 1); mesh(box(0.3, 1.6, 0.2), M.dark, 0, y, e.r + 0.2, g); reg(e, g);
  }
  function tank(e: any) {
    const g = new THREE.Group(); g.position.set(e.x, 0, e.z); mesh(cyl(e.r + 0.8, e.r + 1, 0.5, 40), M.conc, 0, 0.25, 0, g); mesh(cyl(e.r, e.r, e.h, 48), M.white, 0, e.h / 2 + 0.5, 0, g);
    for (let i = 1; i < e.h / 2.2; i++) mesh(new THREE.TorusGeometry(e.r + 0.02, 0.06, 4, 48), M.steel, 0, i * 2.2 + 0.5, 0, g).rotation.x = PI / 2;
    mesh(new THREE.ConeGeometry(e.r + 0.15, 1.4, 48), M.white, 0, e.h + 0.5 + 0.7, 0, g);
    for (let i = 0; i < 14; i++) { const a = (i / 14) * PI * 0.95, y = 0.6 + (i / 14) * e.h; const s = mesh(box(1.2, 0.12, 0.6), M.grate, Math.cos(a) * (e.r + 0.6), y, Math.sin(a) * (e.r + 0.6), g); s.rotation.y = -a; }
    mesh(new THREE.TorusGeometry(e.r, 0.05, 4, 48, PI * 0.6), M.yellow, 0, e.h + 1.6, 0, g).rotation.x = -PI / 2;
    mesh(cyl(0.25, 0.25, 1.6, 10), M.grey, 3, e.h + 1.8, -1.5, g).userData.part = "Pressure-vacuum vent valve"; mesh(cyl(0.5, 0.5, 0.6, 12), M.dark, 3, e.h + 2.8, -1.5, g).userData.part = "Pressure-vacuum vent valve";
    mesh(box(0.7, 0.25, 0.7), M.grey, -1.5, e.h + 1.4, -1, g).userData.part = "Thief hatch"; mesh(box(0.5, 0.5, 0.5), M.grey, 0, e.h + 1.6, 0, g); mesh(cyl(0.3, 0.3, 2, 10), M.white, 0, 1.2, e.r + 0.6, g).rotation.x = PI / 2; reg(e, g);
  }
  function pig(e: any) {
    const g = new THREE.Group(); g.position.set(e.x, 0, e.z); mesh(box(12, 0.4, 3.6), M.conc, 0, 0.2, 0, g);
    const br = new THREE.Group(); br.position.set(0, 1.6, 0); br.rotation.z = -0.08; g.add(br);
    mesh(cyl(0.65, 0.65, 5, 24), M.dark, -2.5, 0, 0, br).rotation.z = PI / 2; mesh(cyl(0.45, 0.45, 4.5, 20), M.dark, 2.2, 0, 0, br).rotation.z = PI / 2; mesh(cyl(0.65, 0.45, 0.8, 20), M.dark, -0.1, 0, 0, br).rotation.z = PI / 2;
    ((m: any) => { m.rotation.z = PI / 2; m.userData.part = "Closure door (quick-opening)"; })(mesh(cyl(0.85, 0.85, 0.45, 24), M.steel, -5.1, 0, 0, br)); mesh(cyl(0.55, 0.55, 0.2, 20), M.red, -5.4, 0, 0, br).rotation.z = PI / 2;
    [-3, 1.5].forEach((x) => mesh(box(0.5, 1.3, 1.1), M.frame, x, 0.95, 0, g)); valve(g, 1, 2.5, 0); valve(g, 3.6, 2.3, 0); mesh(cyl(0.2, 0.2, 1.5, 8), M.dark, -3.5, 2.6, 0, g); mesh(box(0.6, 0.6, 0.6), M.yellow, -3.5, 3.5, 0, g); reg(e, g);
  }
  const B: any = { hsep, vsep, comp, kod, tank, pig };
  EQ.forEach((e) => B[e.k](e));
  const PM = [M.yellow, M.grey, M.yellow, M.yellow, M.grey, M.yellow, M.grey, M.grey, M.grey, M.yellow, M.yellow, M.grey, M.yellow];
  PIPES.forEach((p, i) => {
    const m = PM[i] || M.grey, r = i === 12 ? 0.35 : 0.28, pi = PIPE_INFO[i];
    const inf = { type: "Pipeline", tag: pi[0], desc: pi[1], data: [["Service", pi[2]], ["Pressure", pi[3]], ["Colour code", m === M.yellow ? "Yellow · hydrocarbon gas" : "Grey · process line"]] };
    for (let k = 0; k < p.length - 1; k++) between(p[k], p[k + 1], r, m).userData.info = inf;
    p.slice(1, -1).forEach((q) => (mesh(new THREE.SphereGeometry(r * 1.2, 12, 8), m, ...q).userData.info = inf));
  });
  between([-45, 5.8, -5], [48, 5.8, -5], 0.3, M.grey).userData.info = { type: "Pipeline", tag: "Fuel gas header", desc: '6" NPS on rack PR-01, feeds the compressor drivers and flare pilot', data: [["Service", "Fuel gas"], ["Pressure", "8 barg"]] };
  between([-45, 5.8, -3], [48, 5.8, -3], 0.22, M.green).userData.info = { type: "Pipeline", tag: "Utility water line", desc: '3" NPS on rack PR-01', data: [["Service", "Utility water"], ["Colour code", "Green · water"]] };
  const RACK = { type: "Pipe rack", tag: "PR-01 main pipe rack", desc: "93 m steel rack carrying the process, fuel gas and utility headers", data: [["Height", "5.5 m"], ["Bents", "every 7.5 m"]] };
  for (let x = -45; x <= 48; x += 7.5) { [-5.8, -2.2].forEach((z) => (mesh(box(0.3, 5.5, 0.3), M.frame, x, 2.75, z).userData.info = RACK)); mesh(box(0.35, 0.35, 4), M.frame, x, 5.45, -4).userData.info = RACK; mesh(box(0.35, 0.3, 4), M.frame, x, 3.2, -4).userData.info = RACK; }
  for (let x = -40; x < 48; x += 7.5) [-5.8, -2.2].forEach((z) => mesh(box(0.5, 0.2, 0.5), M.conc, x, 0.1, z));

  // flare
  let flame: any, flareL: any;
  {
    const fx = 60, fz = -40, h = 34, g = new THREE.Group(); g.position.set(fx, 0, fz); G.add(g);
    g.userData.info = { type: "Flare stack", tag: "FL-01 elevated flare", desc: "34 m stack burning relief gas from KOD-01. Pilot lit.", data: [["Height", "34 m"], ["Pilot", "Lit · 98% combustion"], ["Flow", "140 kg/h"]] };
    mesh(box(5, 0.6, 5), M.conc, 0, 0.3, 0, g); mesh(cyl(0.55, 0.75, h, 16), M.grey, 0, h / 2, 0, g);
    for (let y = 6; y < h; y += 7) mesh(new THREE.TorusGeometry(0.75, 0.08, 6, 16), M.red, 0, y, 0, g).rotation.x = PI / 2;
    mesh(cyl(0.9, 0.6, 1.4, 16), M.dark, 0, h + 0.7, 0, g); mesh(new THREE.RingGeometry(0.8, 1.6, 20), M.grate, 0, h - 2, 0, g).rotation.x = -PI / 2;
    [[14, 0], [-14, 0], [0, 14], [0, -14]].forEach(([x, z]) => scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(fx, h * 0.8, fz), new THREE.Vector3(fx + x, 0, fz + z)]), new THREE.LineBasicMaterial({ color: 0x9a958e }))));
    const fm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 } },
      vertexShader: "uniform float t;varying vec2 vU;void main(){vU=uv;vec3 p=position;float k=uv.y;p.x+=sin(t*7.+p.y*1.4)*.45*k;p.z+=cos(t*6.+p.y)*.35*k;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}",
      fragmentShader: "uniform float t;varying vec2 vU;void main(){float k=vU.y;vec3 c=mix(vec3(1.,.95,.7),vec3(1.,.4,.05),k+sin(vU.x*30.+t*9.)*.08);float a=(1.-k)*.9;gl_FragColor=vec4(c*a*1.4,a);}",
    });
    flame = new THREE.Group(); flame.position.y = h + 1.4; g.add(flame);
    const f1 = new THREE.Mesh(new THREE.ConeGeometry(1.2, 6.5, 16, 6, true), fm); f1.position.y = 3.2; flame.add(f1);
    const f2 = new THREE.Mesh(new THREE.ConeGeometry(0.6, 4, 12, 4, true), fm); f2.position.y = 2; flame.add(f2);
    flame.userData.m = fm; flareL = new THREE.PointLight(0xff8a3c, 900, 0, 2); flareL.position.y = h + 4; g.add(flareL);
  }
  let wmMat: any; const lamps: any[] = []; let sockG: any;
  {
    const g = new THREE.Group(); g.position.set(-52, 0, -37); G.add(g);
    g.userData.info = { type: "Building", tag: "CR-01 control room and E-house", desc: "Operator room, DCS cabinets and the EmissIQ edge server", data: [["Occupancy", "2 operators"], ["Gas detection", "Inlet HVAC CH₄ detector"]] };
    mesh(box(13, 0.4, 7), M.conc, 0, 0.2, 0, g); mesh(box(12, 4.2, 6), M.tan, 0, 2.5, 0, g); mesh(box(12.4, 0.3, 6.4), M.white, 0, 4.75, 0, g);
    wmMat = mat(0x203a52, 0.2, 0.2, { emissive: 0xffd28a, emissiveIntensity: 0 });
    for (let i = 0; i < 4; i++) mesh(box(1.6, 1, 0.08), wmMat, -4.2 + i * 2.8, 2.8, 3.02, g); mesh(box(1.1, 2.2, 0.08), M.blue, 4.8, 1.5, 3.02, g);
    [-3, 1].forEach((x) => mesh(box(1.6, 0.9, 1.2), M.grey, x, 5.35, -1, g)); mesh(cyl(0.06, 0.1, 9, 6), M.steel, 5, 9, -2, g);
    const gen = new THREE.Group(); gen.position.set(-52, 0, -26); G.add(gen);
    gen.userData.info = { type: "Generator", tag: "G-01 standby generator", desc: "Containerised diesel generator for emergency power", data: [["Rating", "1.2 MW"], ["Status", "Standby"]] };
    mesh(box(7, 0.4, 3.4), M.conc, 0, 0.2, 0, gen); mesh(box(6.1, 2.6, 2.5), M.green, 0, 1.7, 0, gen); mesh(cyl(0.2, 0.2, 2, 8), M.dark, 2.3, 3.8, 0, gen);
    const tr = new THREE.Group(); tr.position.set(-44, 0, -44); tr.rotation.y = 0.2; G.add(tr);
    tr.userData.info = { type: "Vehicle", tag: "LDAR crew pickup", desc: "Leak detection and repair crew 2, carrying a handheld OGI camera", data: [["Crew", "Salim Al-Balushi + 1"], ["Status", "On site"]] };
    mesh(box(5.2, 0.9, 2), M.white, 0, 0.95, 0, tr); mesh(box(2.3, 0.9, 1.9), M.white, 0.7, 1.85, 0, tr); mesh(box(2.2, 0.6, 1.95), M.glass, 0.75, 1.95, 0, tr);
    [-1.6, 1.6].forEach((x) => [-0.95, 0.95].forEach((z) => (mesh(cyl(0.42, 0.42, 0.3, 14), M.dark, x, 0.42, z, tr).rotation.x = PI / 2)));
    [[-60, -46], [68, -46], [68, 34], [-60, 34]].forEach(([x, z]) => { mesh(cyl(0.12, 0.2, 14, 8), M.steel, x, 7, z).userData.info = { type: "Light mast", tag: "Area lighting mast", desc: "14 m LED floodlight mast", data: [["Height", "14 m"]] }; const lm = new THREE.MeshBasicMaterial({ color: 0x777777 }); mesh(box(1.2, 0.3, 0.6), lm, x, 14, z); lamps.push(lm); });
    const ws = new THREE.Group(); ws.position.set(-20, 0, 28); G.add(ws);
    ws.userData.info = { type: "Windsock", tag: "WS-01 windsock", desc: "Shows crews which way gas will drift. Always approach a leak from upwind.", data: [] };
    mesh(cyl(0.08, 0.1, 7, 6), M.steel, 0, 3.5, 0, ws); sockG = new THREE.Group(); sockG.position.y = 6.8; ws.add(sockG);
    const sm = new THREE.MeshStandardMaterial({ color: 0xff6b1a, roughness: 0.8, side: THREE.DoubleSide });
    const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.42, 2.6, 12, 4, true), sm); sock.rotation.z = PI / 2; sock.position.x = 1.3; sock.castShadow = true; sockG.add(sock);
    for (let i = 0; i < 120; i++) { const a = Math.random() * PI * 2, r = rnd(80, 260), x = Math.cos(a) * r, z = Math.sin(a) * r; if (x > PAD.x0 - 8 && x < PAD.x1 + 8 && z > PAD.z0 - 8 && z < PAD.z1 + 8) continue; const s = mesh(new THREE.DodecahedronGeometry(rnd(0.3, 1.1), 0), i % 3 ? M.tan : mat(0x7c7a4a, 0, 1), x, 0.2, z); s.scale.y = 0.6; }
    [[-260, -180], [300, -220], [220, 260]].forEach(([x, z]) => { mesh(cyl(4, 4, 8, 16), M.white, x, 4, z); mesh(cyl(4, 4, 8, 16), M.white, x + 11, 4, z); mesh(cyl(0.6, 0.6, 26, 8), M.grey, x + 24, 13, z); });
  }

  // sensors
  const SM = twin.sensors.map((s) => {
    const g = new THREE.Group(); g.position.set(s.x, 0, s.z); G.add(g); g.userData.info = { type: "Sensor", sn: s.tag };
    mesh(box(0.8, 0.3, 0.8), M.conc, 0, 0.15, 0, g); mesh(cyl(0.07, 0.07, 3.2, 8), mat(0x2e7d5b, 0.3, 0.5), 0, 1.7, 0, g);
    const hm = new THREE.MeshStandardMaterial({ color: 0x2e7d5b, emissive: 0x2e7d5b, emissiveIntensity: 0.5, roughness: 0.4 });
    mesh(box(0.55, 0.7, 0.4), hm, 0, 3.3, 0, g); mesh(box(0.5, 0.04, 0.6), M.grey, 0, 3.7, 0, g); mesh(box(0.7, 0.04, 0.5), mat(0x1f2a3a, 0.4, 0.3), 0.1, 3.85, 0, g).rotation.z = 0.4;
    const rm = new THREE.MeshBasicMaterial({ color: 0x2e7d5b, transparent: true, opacity: 0.5, side: THREE.DoubleSide, depthWrite: false });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.95, 40), rm); ring.rotation.x = -PI / 2; ring.position.y = 0.35; g.add(ring);
    const cm = new THREE.MeshBasicMaterial({ color: 0x2e9d6b, transparent: true, opacity: 0.1, depthWrite: false, side: THREE.DoubleSide });
    const cov = new THREE.Mesh(new THREE.CircleGeometry(s.rad, 48), cm); cov.rotation.x = -PI / 2; cov.position.y = 0.34; g.add(cov);
    const ce = new THREE.Mesh(new THREE.RingGeometry(s.rad - 0.15, s.rad, 64), new THREE.MeshBasicMaterial({ color: 0x2e9d6b, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide })); ce.rotation.x = -PI / 2; ce.position.y = 0.36; g.add(ce);
    return { g, hm, rm, ring, cov, ce, cm, ph: Math.random() };
  });
  heatCanvas.width = 132; heatCanvas.height = 84; covCanvas.width = 132; covCanvas.height = 84;
  const ovl = (img: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(img); t.minFilter = THREE.LinearFilter; const m = new THREE.Mesh(new THREE.PlaneGeometry(PAD.x1 - PAD.x0, PAD.z1 - PAD.z0), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false })); m.rotation.x = -PI / 2; m.position.set((PAD.x0 + PAD.x1) / 2, 0.33, (PAD.z0 + PAD.z1) / 2); scene.add(m); return m; };
  const heat = ovl(heatCanvas); heat.position.y = 0.37; heat.renderOrder = 2; const covM = ovl(covCanvas); covM.material.opacity = 0.8;
  const wedge = new THREE.Mesh(new THREE.CircleGeometry(36, 32, 0, 0.76), new THREE.MeshBasicMaterial({ color: 0xc62828, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide })); wedge.rotation.x = -PI / 2; wedge.position.y = 0.4; scene.add(wedge);
  const rings = [0, 1, 2].map((i) => { const m = new THREE.Mesh(new THREE.RingGeometry(1, 1.18, 64), new THREE.MeshBasicMaterial({ color: i === 1 ? 0x3b6fd8 : 0xc62828, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide })); m.rotation.x = -PI / 2; m.position.y = 0.42; scene.add(m); return m; });
  const selBox = new THREE.BoxHelper(new THREE.Object3D(), 0x2a6049); selBox.visible = false; scene.add(selBox);

  /* ---- plume ---- */
  const puff = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d")!;
    for (let i = 0; i < 46; i++) { const a = Math.random() * PI * 2, r = Math.random() * 30, x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r, rr = rnd(14, 34); const gr = g.createRadialGradient(x, y, 0, x, y, rr); const k = rnd(0.75, 1); gr.addColorStop(0, `rgba(${(255 * k) | 0},${(255 * k) | 0},${(255 * k) | 0},.16)`); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, PI * 2); g.fill(); }
    return new THREE.CanvasTexture(c);
  })();
  const pMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { map: { value: puff }, ogi: { value: 0 }, px: { value: 1 } },
    vertexShader: "attribute float size;attribute float alpha;attribute float heat;attribute float rot;varying float vA;varying float vH;varying float vR;uniform float px;void main(){vA=alpha;vH=heat;vR=rot;vec4 mv=modelViewMatrix*vec4(position,1.);gl_PointSize=min(size*px*(560./-mv.z),900.);gl_Position=projectionMatrix*mv;}",
    fragmentShader: "uniform sampler2D map;uniform float ogi;varying float vA;varying float vH;varying float vR;void main(){vec2 p=gl_PointCoord-.5;float c=cos(vR),s=sin(vR);p=mat2(c,-s,s,c)*p+.5;vec4 t=texture2D(map,p);float a=t.a*vA*2.4;if(a<.004)discard;vec3 yel=vec3(1.,.86,.25),ora=vec3(1.,.5,.08),red=vec3(.82,.06,.04);vec3 col=vH>.5?mix(ora,red,(vH-.5)*2.):mix(yel,ora,vH*2.);col*=.78+.32*t.r;col=mix(col,col*1.25+.08,ogi);gl_FragColor=vec4(col,clamp(a*(1.+ogi*.5),0.,.92));}",
  });
  let LK: any[] = [];
  const PL: any[] = [];
  function spawn(P: any, i: number) {
    const p = LEAK_PT[P.l.tag];
    P.pos[i * 3] = p[0] + rnd(-0.15, 0.15); P.pos[i * 3 + 1] = p[1] + rnd(-0.1, 0.1); P.pos[i * 3 + 2] = p[2] + rnd(-0.15, 0.15);
    const j = P.l.tag === "C-03" ? [0, 0.35, 1] : [0, 1, 0]; const js = 0.5 + Math.sqrt((P.l.cur || P.l.q || 1) / 28);
    P.vel[i * 3] = j[0] * 3 * js + rnd(-0.8, 0.8); P.vel[i * 3 + 1] = j[1] * 2 * js + rnd(0.4, 1.2); P.vel[i * 3 + 2] = j[2] * 3 * js + rnd(-0.8, 0.8);
    P.age[i] = 0; P.life[i] = rnd(5, 9) * clamp(5 / Math.max(twin.wind.spd, 1), 0.7, 1.6); P.spin[i] = rnd(-0.6, 0.6); P.rt[i] = Math.random() * 6.28;
  }
  function adv(P: any, i: number, d: number) {
    const [wx, wz] = windVec(twin.wind), a = P.age[i], u = Math.max(twin.wind.spd, 0.4) * (0.35 + Math.min(a * 0.25, 0.85)), jet = Math.exp(-a * 2.2), tb = 0.3 + a * 0.45, t = performance.now() * 0.001 + i;
    P.pos[i * 3] += (wx * u + P.vel[i * 3] * jet + Math.sin(t * 0.9 + i) * tb * 0.5) * d; P.pos[i * 3 + 1] += (P.vel[i * 3 + 1] * (0.35 + jet) + 0.28) * d; P.pos[i * 3 + 2] += (wz * u + P.vel[i * 3 + 2] * jet + Math.cos(t * 0.8 + i * 1.3) * tb * 0.5) * d; P.rt[i] += P.spin[i] * d;
  }
  function addPlume(l: any, N: number) {
    const geo = new THREE.BufferGeometry(); const pos = new Float32Array(N * 3), al = new Float32Array(N), sz = new Float32Array(N), ht = new Float32Array(N), rt = new Float32Array(N);
    [["position", pos, 3], ["alpha", al, 1], ["size", sz, 1], ["heat", ht, 1], ["rot", rt, 1]].forEach(([n, a, k]: any) => geo.setAttribute(n, new THREE.BufferAttribute(a, k)));
    const pts = new THREE.Points(geo, pMat); pts.frustumCulled = false; pts.renderOrder = 5; scene.add(pts);
    const P: any = { l, N, pts, pos, al, sz, ht, rt, age: new Float32Array(N).fill(1e9), life: new Float32Array(N).fill(1), vel: new Float32Array(N * 3), spin: new Float32Array(N), dead: true };
    PL.push(P);
  }
  Object.values(twin.leaks).forEach((l: any) => addPlume(l, l.tag === "C-03" ? 2600 : 1700));
  function updPl(d: number) {
    for (const P of PL) {
      const l = P.l, q = l.cur, sc = Math.sqrt(clamp(q, 0, 80) / 28), n = Math.min(P.N, Math.round(q * 42));
      if (q <= 0 && P.dead) continue;
      let alive = 0;
      for (let i = 0; i < P.N; i++) {
        if (i >= n && P.al[i] === 0 && P.age[i] > P.life[i]) continue;
        P.age[i] += d;
        if (P.age[i] > P.life[i]) { if (i < n) spawn(P, i); else { P.al[i] = 0; continue; } }
        adv(P, i, d); alive++;
        const r = P.age[i] / P.life[i], c = conc(P.pos[i * 3], P.pos[i * 3 + 2], twin.wind, LK), h = ppmT(c);
        P.ht[i] = clamp(h * 1.2, 0, 1); P.sz[i] = (0.8 + P.age[i] * 1.3) * (0.5 + 0.65 * sc);
        P.al[i] = (r < 0.08 ? r / 0.08 : 1) * Math.pow(1 - r, 1.1) * (0.3 + 0.5 * clamp(h * 1.5, 0, 1)) * (i < n ? 1 : 1 - r);
      }
      P.dead = alive === 0;
      const A = P.pts.geometry.attributes; A.position.needsUpdate = true; A.alpha.needsUpdate = true; A.size.needsUpdate = true; A.heat.needsUpdate = true; A.rot.needsUpdate = true;
    }
  }
  const srcGlow = EQ.map((e) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.35, 16, 12), new THREE.MeshBasicMaterial({ color: 0xff3b1f, transparent: true, opacity: 0.9 })); m.position.set(...LEAK_PT[e.tag]); m.visible = false; scene.add(m); return m; });
  const hitM = new THREE.MeshBasicMaterial({ visible: false });
  const PH = EQ.map((e) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 10), hitM); m.userData.info = { type: "Methane plume", leak: e.tag }; m.position.set(0, -999, 0); scene.add(m); return m; });

  /* ---- drone ---- */
  const drone = new THREE.Group(); scene.add(drone);
  drone.userData.info = { type: "Drone", tag: "D-01 inspection drone", desc: "Quadcopter with OGI camera (3.3 µm) and TDLAS laser", data: [["Payload", "OGI + TDLAS"], ["Endurance", "42 min"]] };
  {
    mesh(box(1, 0.35, 1), M.dark, 0, 0, 0, drone); mesh(new THREE.SphereGeometry(0.42, 16, 10), M.white, 0, 0.15, 0, drone).scale.y = 0.5;
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([x, z]) => { between([0, 0, 0], [x * 1.1, 0.05, z * 1.1], 0.06, M.dark, drone); mesh(cyl(0.12, 0.12, 0.25, 10), M.dark, x * 1.1, 0.15, z * 1.1, drone); const r = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.02, 20), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.35 })); r.position.set(x * 1.1, 0.3, z * 1.1); drone.add(r); anim.push((dd: number) => (r.rotation.y += dd * 50)); });
    mesh(cyl(0.05, 0.05, 0.4, 6), M.dark, 0, -0.35, 0, drone); mesh(new THREE.SphereGeometry(0.2, 12, 10), M.dark, 0, -0.55, 0.05, drone);
    const nl = [[0.55, 0x00ff55], [-0.55, 0xff2222]].map(([x, c]: any) => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshBasicMaterial({ color: c })); m.position.set(x, 0, 0.55); drone.add(m); return m; });
    anim.push((dd: number, t: number) => nl.forEach((m) => (m.visible = Math.sin(t * 6) > 0)));
  }
  const dBeam = new THREE.Mesh(new THREE.ConeGeometry(4, 14, 24, 1, true), new THREE.MeshBasicMaterial({ color: 0x7fd1ff, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide })); scene.add(dBeam);
  const dPath = new THREE.CatmullRomCurve3([[-50, 30, -40], [0, 32, -44], [55, 30, -34], [62, 28, 10], [45, 30, 32], [0, 32, 34], [-50, 30, 28], [-60, 30, -6]].map((p) => new THREE.Vector3(...p)), true);
  const dPos = new THREE.Vector3(-50, 30, -40), dLook = new THREE.Vector3(); let dU = 0;
  const ogiCam = new THREE.PerspectiveCamera(38, 1.6, 0.3, 600);

  /* ---- labels (DOM) ---- */
  const LB: any[] = [];
  const mk = (cls: string, html: string, v: any, click?: any) => { const e = document.createElement("div"); e.className = "lb " + cls; e.innerHTML = html; lblL.appendChild(e); if (click) e.addEventListener("click", click); const o = { e, v, show: true }; LB.push(o); return o; };
  const eqL = EQ.map((e) => { const h = { hsep: e.r * 2 + 3.5, vsep: e.h + 2.5, comp: 7.5, kod: e.r * 2 + 3, tank: e.h + 3.6, pig: 4 }[e.k]; return { tag: e.tag, o: mk("eqt", `${e.tag}<em></em>`, new THREE.Vector3(e.x, h, e.z), () => cb.onSelectEq(e.tag)) }; });
  const snL = twin.sensors.map((s) => ({ s, o: mk("snt", `<b>${s.tag}<small></small></b>`, new THREE.Vector3(s.x, 4.4, s.z), () => cb.onSelectSn(s.tag)) }));
  const alL = EQ.map((e) => ({ tag: e.tag, o: mk("alp", '<div class="bx"><span class="ic">!</span><div><b></b><small></small></div></div><div class="st"></div>', new THREE.Vector3(LEAK_PT[e.tag][0], LEAK_PT[e.tag][1] + 9, LEAK_PT[e.tag][2]), () => cb.onSelectEq(e.tag)) }));
  const drL = mk("eqt", "Drone D-01 · OGI", new THREE.Vector3()); drL.e.style.background = "#17261f"; drL.e.style.color = "#fff";
  const pv = new THREE.Vector3(); let sw = 1, sh = 1;
  function place(o: any) {
    if (!o.show) { o.e.style.display = "none"; return; }
    pv.copy(o.v).project(cam);
    if (pv.z > 1 || Math.abs(pv.x) > 1.05 || Math.abs(pv.y) > 1.05) { o.e.style.display = "none"; return; }
    o.e.style.display = ""; o.e.style.transform = `translate(${((pv.x + 1) / 2) * sw}px,${((1 - pv.y) / 2) * sh}px) translate(-50%,-100%)`;
  }

  /* ---- camera ---- */
  let flight: any = null, follow = false;
  const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  function goTo(p: number[], t: number[], d = 1500) { follow = false; flight = { p0: cam.position.clone(), t0: ctr.target.clone(), p1: new THREE.Vector3(...p), t1: new THREE.Vector3(...t), s: performance.now(), d }; }
  function fly(tag: string) {
    const e = EQ_BY_TAG[tag]; if (!e || !EG[tag]) return; selBox.setFromObject(EG[tag]); selBox.visible = true;
    if (e.k === "comp") { goTo([e.x - 18, 17, e.z + 30], [e.x + 6, 3, e.z + 7]); return; }
    const r = e.k === "tank" ? 30 : 20; goTo([e.x + r * 0.85, r * 0.75, e.z + r], [e.x, 2.5, e.z]);
  }
  function flyPt(x: number, y: number, z: number) { selBox.visible = false; goTo([x + 14, 12, z + 16], [x, y, z]); }
  const CAMS: any = { site: [[72, 52, 82], [4, 2, 0]], comp: [[34, 22, 36], [10, 3, -4]], tank: [[-12, 20, 46], [-36, 4, 18]], flare: [[86, 30, -8], [56, 14, -36]], top: [[4, 140, 1], [4, 0, 0]] };
  function camP(k: string) { if (k === "drone") { follow = true; flight = null; return; } if (k === "rot") { ctr.autoRotate = !ctr.autoRotate; return; } const c = CAMS[k]; if (c) { goTo(c[0], c[1]); if (k === "site") selBox.visible = false; } }
  function runCmd(c: CamCmd) { if (c.type === "cam") camP(c.key); else if (c.type === "fly") fly(c.tag); else flyPt(c.x, c.y, c.z); }

  // picking
  const ray = new THREE.Raycaster(), mv = new THREE.Vector2(); let down: number[] | null = null;
  renderer.domElement.addEventListener("pointerdown", (e) => { down = [e.clientX, e.clientY]; ctr.autoRotate = false; follow = false; });
  const PICK = [G, drone, ...PH];
  function resolve(o: any) {
    let part = null, info = null, eq = null;
    for (let p = o; p; p = p.parent) { if (!info && p.userData.info) info = p.userData.info; if (!part && p.userData.part) part = p.userData.part; if (!eq && p.userData.eq) eq = p.userData.eq; }
    if (info) return { ...info, eq: info.eq || eq };
    if (part && eq) return { type: part, tag: eq + " · " + part, desc: "Part of " + EQ_BY_TAG[eq].name, eq, part: true };
    if (eq) return { type: EQ_BY_TAG[eq].type, tag: eq, eq, main: true };
    return null;
  }
  function hitAt(cx: number, cy: number) {
    const r = renderer.domElement.getBoundingClientRect(); mv.x = ((cx - r.left) / r.width) * 2 - 1; mv.y = -((cy - r.top) / r.height) * 2 + 1; ray.setFromCamera(mv, cam);
    const hs = ray.intersectObjects(PICK, true); let first: any = null;
    for (const h of hs) {
      const inf: any = resolve(h.object); if (!inf) { if (!first) return null; continue; }
      inf.pt = [h.point.x, h.point.y, h.point.z];
      if (inf.type === "Methane plume" && conc(h.point.x, h.point.z, twin.wind, LK) < 4) continue;
      if (!first) { first = { inf, d: h.distance }; if (inf.type !== "Methane plume") return inf; continue; }
      if (inf.type !== "Methane plume" && h.distance - first.d < 10) return inf;
    }
    return first && first.inf;
  }
  renderer.domElement.addEventListener("pointerup", (e) => {
    if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
    const inf = hitAt(e.clientX, e.clientY); const hr = host.getBoundingClientRect();
    if (!inf) { cb.onInspect(null, 0, 0); return; }
    cb.onInspect(inf, e.clientX - hr.left, e.clientY - hr.top);
    if (inf.main) cb.onSelectEq(inf.eq); else if (inf.type === "Sensor") cb.onSelectSn(inf.sn); else cb.onSelectObj(inf);
  });
  let hvT = 0;
  renderer.domElement.addEventListener("pointermove", (e) => {
    const n = performance.now(); if (n - hvT < 90 || e.buttons) return; hvT = n;
    const inf = hitAt(e.clientX, e.clientY), hr = host.getBoundingClientRect();
    cb.onHover(inf, e.clientX - hr.left + 14, e.clientY - hr.top + 14); renderer.domElement.style.cursor = inf ? "pointer" : "";
  });
  renderer.domElement.addEventListener("pointerleave", () => cb.onHover(null, 0, 0));

  const gray = (on: boolean) => {
    MATS.forEach((m) => { const c = m.userData.c; if (on) { const l = (c.r * 0.3 + c.g * 0.55 + c.b * 0.15) * 0.8; m.color.setRGB(l, l, l); if (m.map) m.color.setRGB(0.45, 0.45, 0.45); } else m.color.copy(c); });
    skyU.ogi.value = on ? 1 : 0; pMat.uniforms.ogi.value = on ? 1 : 0; scene.fog.color.set(on ? 0x1c1c1c : twin.tg.night ? 0x0b1220 : 0xe9dcc6);
    heat.visible = !on && twin.tg.heat; covM.visible = !on && twin.tg.cov;
  };
  let tgSig = "";
  function toggles() {
    const T = twin.tg;
    PL.forEach((P) => (P.pts.visible = T.plume)); heat.visible = T.heat; covM.visible = T.cov;
    SM.forEach((m) => { m.cov.visible = T.cov; m.ce.visible = T.cov; });
    drone.visible = dBeam.visible = T.drone; drL.show = T.drone && T.labels;
    const n = T.night; sun.intensity = n ? 0.05 * PI : 2.1 * PI; hemi.intensity = n ? 0.07 * PI : 0.75 * PI; amb.intensity = n ? 0.1 * PI : 0.25 * PI;
    skyU.top.value.set(n ? 0x040814 : 0x4f8fd0); skyU.bot.value.set(n ? 0x1b2438 : 0xf1e3c8); scene.fog.color.set(n ? 0x0b1220 : 0xe9dcc6); renderer.toneMappingExposure = n ? 0.95 : 1;
    wmMat.emissiveIntensity = n ? 1.2 : 0; lamps.forEach((m) => m.color.set(n ? 0xfff1c2 : 0x777777)); flareL.intensity = n ? 2800 : 900;
  }
  function resize() {
    sw = host.clientWidth; sh = host.clientHeight; if (!sw || !sh) return;
    renderer.setSize(sw, sh, false); cam.aspect = sw / sh; cam.updateProjectionMatrix(); pMat.uniforms.px.value = (renderer.getPixelRatio() * sh) / 700;
  }
  const ro = new ResizeObserver(resize); ro.observe(host);

  /* ---- loop ---- */
  let last = performance.now(); const t0 = performance.now(); let raf = 0, lastSel: string | null = "__";
  function frame(now: number) {
    raf = requestAnimationFrame(frame);
    const d = clamp((now - last) / 1000, 0, 0.05); last = now; const t = Math.max(0, (now - t0) / 1000);
    if (!sw || !cb.inView() || twin.vmode === "2d" || document.hidden) return;
    LK = Object.values(twin.leaks);
    while (twin.cmds.length) runCmd(twin.cmds.shift());
    const sig = JSON.stringify(twin.tg); if (sig !== tgSig) { tgSig = sig; toggles(); }
    if (twin.selEq !== lastSel) { lastSel = twin.selEq; if (twin.selEq && EG[twin.selEq]) { selBox.setFromObject(EG[twin.selEq]); selBox.visible = true; } else selBox.visible = false; }
    if (flight) { const k = Math.min((now - flight.s) / flight.d, 1), e = ease(k); cam.position.lerpVectors(flight.p0, flight.p1, e); ctr.target.lerpVectors(flight.t0, flight.t1, e); if (k >= 1) flight = null; }
    const DR = twin.drone, TG = twin.tg;
    if (TG.drone) {
      let tgt: any;
      if (DR.mode === "patrol") { dU = (dU + d * 0.012) % 1; tgt = dPath.getPointAt(dU); dLook.copy(dPath.getPointAt((dU + 0.02) % 1)); dLook.y = 0; DR.alt = tgt.y; }
      else { const p = LEAK_PT["C-03"]; tgt = new THREE.Vector3(p[0] - 7, 16, p[2] - 6); dLook.set(p[0] + 4, 1, p[2] + 4); const near = dPos.distanceTo(tgt) < 1.5; if (DR.mode === "dispatch" && near) DR.mode = "hover"; DR.alt = dPos.y; }
      dPos.lerp(tgt, DR.mode === "patrol" ? 1 : clamp(d * 0.9, 0, 1)); drone.position.copy(dPos); drone.position.y += Math.sin(t * 2) * 0.15;
      drone.lookAt(new THREE.Vector3(dLook.x, drone.position.y, dLook.z));
      dBeam.position.copy(drone.position); const dir = dLook.clone().sub(drone.position).normalize(); dBeam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir); dBeam.position.addScaledVector(dir, 7);
      drL.v.copy(drone.position).add(new THREE.Vector3(0, 1.6, 0));
      if (follow) { const back = drone.position.clone().add(new THREE.Vector3(-dir.x * 12, 6, -dir.z * 12)); cam.position.lerp(back, 0.06); ctr.target.lerp(dLook, 0.08); }
    }
    ctr.update(); updPl(d);
    EQ.forEach((e, i) => {
      const l = twin.leaks[e.tag], m = PH[i], on = l.cur > 0;
      if (!on) { m.position.set(0, -999, 0); return; }
      const p = LEAK_PT[e.tag], [wx, wz] = windVec(twin.wind), L = Math.max(l.reach || 0, 6), dir = new THREE.Vector3(wx, 0.12, wz).normalize();
      m.position.set(p[0] + (dir.x * L) / 2, p[1] + (dir.y * L) / 2 + 1, p[2] + (dir.z * L) / 2); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); const rr = 1 + L * 0.07; m.scale.set(rr, L, rr);
      srcGlow[i].visible = true; srcGlow[i].scale.setScalar(1 + Math.sin(t * 8) * 0.25);
    });
    srcGlow.forEach((g, i) => { if (twin.leaks[EQ[i].tag].cur <= 0) g.visible = false; });
    anim.forEach((fn) => fn(d, t)); fans.forEach((fn) => (fn.rotation.y += d * 9));
    if (flame) { flame.userData.m.uniforms.t.value = t; const s = 1 + Math.sin(t * 9) * 0.06 + Math.sin(t * 23) * 0.04; flame.scale.set(s, s * (1 + Math.sin(t * 5) * 0.08), s); }
    if (sockG) { const a = Math.atan2(-windVec(twin.wind)[1], windVec(twin.wind)[0]); sockG.rotation.y = a; sockG.rotation.z = -(1 - clamp(twin.wind.spd / 9, 0, 1)) * 0.9 + Math.sin(t * 3) * 0.05; }
    SM.forEach((m, i) => {
      const s = twin.sensors[i], st = sensorStatus(s.on, s.v), c = parseInt(SENSOR_COLORS[st].slice(1), 16);
      m.hm.color.setHex(c); m.hm.emissive.setHex(c); m.rm.color.setHex(c);
      const sp = st === "c" ? 2.4 : st === "e" ? 1.5 : 0.6, ph = (t * sp + m.ph) % 1; m.ring.scale.setScalar(1 + ph * (st === "n" ? 1.6 : 4)); m.rm.opacity = (1 - ph) * (st === "o" ? 0.08 : 0.65);
    });
    const ac = TG.attr && twin.cand; wedge.visible = !!ac;
    if (ac) { const s3 = twin.sensors[2], [wx, wz] = windVec(twin.wind); wedge.position.set(s3.x, 0.4, s3.z); wedge.rotation.z = Math.atan2(wz, -wx) - 0.38; }
    const top = twin.cand && twin.cand[0] ? EQ_BY_TAG[twin.cand[0][0]] : EQ_BY_TAG["C-03"];
    rings.forEach((r, i) => { r.visible = !!ac; const ph = (t * 0.6 + i / 3) % 1; r.position.set(top.x + 1, 0.42, top.z); r.scale.setScalar(3 + ph * 7); r.material.opacity = (1 - ph) * 0.7; });
    if (twin.heatDirty) { heat.material.map.needsUpdate = true; covM.material.map.needsUpdate = true; twin.heatDirty = false; }
    // labels
    eqL.forEach(({ tag, o }) => { const c = twin.cand && TG.attr ? twin.cand.find((x) => x[0] === tag) : null; o.e.classList.toggle("top", !!(c && twin.cand[0][0] === tag)); o.e.classList.toggle("sel", twin.selEq === tag); o.e.querySelector("em").textContent = c ? c[1] + "%" : ""; o.show = TG.labels; place(o); });
    snL.forEach(({ s, o }, i) => { const st = sensorStatus(s.on, s.v); o.e.className = "lb snt " + st; o.e.querySelector("small").textContent = s.on ? f(s.v, 1) : "off"; o.show = TG.labels; place(o); });
    alL.forEach(({ tag, o }) => {
      const l = twin.leaks[tag], on = l.cur > 0.5; o.show = on;
      if (on) { const ev = cb.eventFor(tag); o.e.className = "lb alp " + (ev ? ev.sev : "High"); o.e.querySelector("b").textContent = (ev ? ev.id + " · " + ev.sev : tag + (l.whatIf ? " · what-if" : " · release")); o.e.querySelector("small").textContent = f(l.cur, 1) + " kg/h · plume " + (l.reach || 0) + " m"; }
      place(o);
    });
    place(drL);
    // render
    const og = !!TG.ogiFull; if (og) gray(true);
    renderer.setScissorTest(false); renderer.setViewport(0, 0, sw, sh); renderer.render(scene, cam); if (og) gray(false);
    if (TG.ogi && TG.drone) {
      const hr = host.getBoundingClientRect(), pr = pipEl.getBoundingClientRect(), x = pr.left - hr.left, y = hr.bottom - pr.bottom, w = pr.width, h = pr.height;
      if (w > 0) {
        ogiCam.aspect = w / h; ogiCam.updateProjectionMatrix(); ogiCam.position.copy(drone.position).add(new THREE.Vector3(0, -0.6, 0)); ogiCam.lookAt(dLook);
        const vis = [drone.visible, dBeam.visible, selBox.visible, wedge.visible]; drone.visible = dBeam.visible = selBox.visible = wedge.visible = false; rings.forEach((r) => (r.visible = false));
        gray(true); renderer.setScissorTest(true); renderer.setScissor(x, y, w, h); renderer.setViewport(x, y, w, h); renderer.render(scene, ogiCam); renderer.setScissorTest(false); gray(false);
        [drone.visible, dBeam.visible, selBox.visible, wedge.visible] = vis; rings.forEach((r) => (r.visible = !!ac)); renderer.setViewport(0, 0, sw, sh);
      }
    }
  }
  resize(); toggles(); raf = requestAnimationFrame(frame);

  return {
    resize, camera: camP,
    project: (x: number, y: number, z: number) => { const v = new THREE.Vector3(x, y, z).project(cam), r = renderer.domElement.getBoundingClientRect(); return [r.left + ((v.x + 1) / 2) * r.width, r.top + ((1 - v.y) / 2) * r.height]; },
    dispose() {
      cancelAnimationFrame(raf); ro.disconnect(); ctr.dispose(); LB.forEach((o) => o.e.remove());
      scene.traverse((o: any) => { if (o.geometry) o.geometry.dispose(); if (o.material) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m: any) => { if (m.map) m.map.dispose(); m.dispose(); }); } });
      renderer.dispose(); renderer.domElement.remove();
    },
  };
}
