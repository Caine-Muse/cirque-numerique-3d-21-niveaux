import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { LEVELS, SWITCH_COLORS, SWITCH_ORDERS, type LevelDef } from "./levels";

export type GraphicsQuality = "auto" | "high" | "medium" | "low";

export interface ControlSettings {
  joySens: number;   // 0.5 (doux) .. 1.6 (vif)
  camSens: number;   // 0.4 .. 2
  camAutoCenter: boolean;
}
export const DEFAULT_CONTROLS: ControlSettings = { joySens: 1, camSens: 1, camAutoCenter: true };
export const QUALITY_LABELS: Record<GraphicsQuality, string> = {
  auto: "Auto (recommandé)", high: "Élevée", medium: "Moyenne", low: "Faible",
};

export interface HudState {
  progress: number;
  total: number;
  hearts: number;
  timeSec: number;
  timeLeft: number | null;
  message: string;
  carrying: boolean;
  zone: string;
  fps: number;
  qualityTier: string;
}

interface Platform {
  mesh: THREE.Mesh;
  x: number; y: number; z: number; w: number; d: number;
  baseX: number; baseY: number; baseZ: number;
  moveAxis?: "x" | "y" | "z"; moveRange?: number; moveSpeed?: number; phase?: number;
  glitch?: boolean; solid: boolean; dx: number; dy: number; dz: number;
}
interface Collectible { group: THREE.Group; taken: boolean; baseY: number; kind: string }
interface Enemy { group: THREE.Group; speed: number; wanderA: number; seed: number }
interface Animal { group: THREE.Group; taken: boolean; a: number; seed: number }
interface SwitchPad { group: THREE.Group; colorIdx: number; ring: THREE.Mesh; lit: boolean }
interface Target { group: THREE.Group; hit: boolean }
interface Projectile { mesh: THREE.Mesh; vel: THREE.Vector3; life: number }

function seeded(seed: number) {
  let s = seed * 9301 + 49297;
  return () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
}

const matCache = new Map<string, THREE.MeshStandardMaterial>();
function mat(color: number, rough = 0.65, emissive = 0) {
  const key = `${color}-${rough}-${emissive}`;
  let m = matCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: emissive ? 0.25 : 0.06, emissive: emissive || color, emissiveIntensity: emissive ? 0.95 : 0, envMapIntensity: 0.55 });
    matCache.set(key, m);
  }
  return m;
}
function box(w: number, h: number, d: number, color: number, x = 0, y = 0, z = 0, rough = 0.65) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, rough));
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}
function cyl(rt: number, rb: number, h: number, color: number, x = 0, y = 0, z = 0, seg = 14) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, Math.max(seg, 20)), mat(color));
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}
function sph(r: number, color: number, x = 0, y = 0, z = 0, emissive = 0) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(r, 24, 17), mat(color, 0.55, emissive));
  m.position.set(x, y, z); m.castShadow = true;
  return m;
}
function cone(r: number, h: number, color: number, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 24), mat(color));
  m.position.set(x, y, z); m.castShadow = true;
  return m;
}

function stripesTexture(a: string, b: string) {
  const c = document.createElement("canvas"); c.width = 256; c.height = 64;
  const g = c.getContext("2d")!;
  for (let i = 0; i < 16; i++) { g.fillStyle = i % 2 ? a : b; g.fillRect(i * 16, 0, 16, 64); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}


// ---------- procedural textures & sprites ----------
let _glowTex: THREE.Texture | null = null;
function glowTexture() {
  if (_glowTex) return _glowTex;
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.55)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad; g.fillRect(0, 0, 128, 128);
  _glowTex = new THREE.CanvasTexture(c);
  return _glowTex;
}
function halo(color: number, scale: number, opacity = 0.55) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTexture(), color, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  sp.scale.setScalar(scale);
  return sp;
}
function noiseOver(g: CanvasRenderingContext2D, n: number, alpha: number, rnd: () => number) {
  for (let i = 0; i < n; i++) {
    g.fillStyle = rnd() > 0.5 ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})`;
    g.fillRect(rnd() * 512, rnd() * 512, 2 + rnd() * 5, 2 + rnd() * 5);
  }
}
function groundTexture(theme: string, a: string, b: string, dark: boolean) {
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const g = c.getContext("2d")!;
  const rnd = seeded(theme.length * 131 + a.length * 17 + 7);
  const grass = ["school", "softball", "paradise"].includes(theme);
  const stone = ["manor", "cave", "president", "office"].includes(theme);
  const candy = theme === "candy" || theme === "shrimp";
  const sand = theme === "lake" || theme === "slide";
  if (grass) {
    g.fillStyle = a; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 5200; i++) {
      g.strokeStyle = rnd() > 0.45 ? b : "rgba(20,90,40,0.55)";
      g.lineWidth = 1.6;
      const x = rnd() * 512, y = rnd() * 512;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 5, y - 5 - rnd() * 7); g.stroke();
    }
    noiseOver(g, 500, 0.05, rnd);
  } else if (stone) {
    g.fillStyle = b; g.fillRect(0, 0, 512, 512);
    const bh = 64, bw = 128;
    for (let row = 0; row < 512 / bh; row++) {
      for (let col = -1; col < 512 / bw + 1; col++) {
        const x = col * bw + (row % 2 ? bw / 2 : 0), y = row * bh;
        g.fillStyle = a; g.fillRect(x + 3, y + 3, bw - 6, bh - 6);
        const grad = g.createLinearGradient(x, y, x, y + bh);
        grad.addColorStop(0, "rgba(255,255,255,0.20)"); grad.addColorStop(1, "rgba(0,0,0,0.28)");
        g.fillStyle = grad; g.fillRect(x + 3, y + 3, bw - 6, bh - 6);
      }
    }
    noiseOver(g, 1600, 0.07, rnd);
  } else if (candy) {
    const n = 6, s2 = 512 / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      g.fillStyle = (i + j) % 2 ? a : b; g.fillRect(i * s2, j * s2, s2, s2);
      g.fillStyle = "rgba(255,255,255,0.35)";
      g.beginPath(); g.ellipse(i * s2 + s2 * 0.32, j * s2 + s2 * 0.26, s2 * 0.2, s2 * 0.1, -0.5, 0, Math.PI * 2); g.fill();
    }
    for (let i = 0; i < 260; i++) {
      g.fillStyle = ["#ec4899", "#22d3ee", "#facc15", "#ffffff"][i % 4]!;
      g.save(); g.translate(rnd() * 512, rnd() * 512); g.rotate(rnd() * 3);
      g.fillRect(-7, -2, 14, 4); g.restore();
    }
  } else if (sand) {
    g.fillStyle = a; g.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 26) {
      g.strokeStyle = b; g.lineWidth = 7; g.globalAlpha = 0.5;
      g.beginPath();
      for (let x = 0; x <= 512; x += 16) g.lineTo(x, y + Math.sin(x / 42 + y) * 6);
      g.stroke(); g.globalAlpha = 1;
    }
    noiseOver(g, 2600, 0.06, rnd);
  } else {
    // glossy checker (tent / bar / spudsy / final / rp / void)
    const n = theme === "void" ? 8 : 8, s2 = 512 / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      g.fillStyle = (i + j) % 2 ? a : b; g.fillRect(i * s2, j * s2, s2, s2);
      const grad = g.createLinearGradient(i * s2, j * s2, (i + 1) * s2, (j + 1) * s2);
      grad.addColorStop(0, dark ? "rgba(120,160,255,0.10)" : "rgba(255,255,255,0.20)");
      grad.addColorStop(0.5, "rgba(255,255,255,0)");
      grad.addColorStop(1, "rgba(0,0,0,0.16)");
      g.fillStyle = grad; g.fillRect(i * s2, j * s2, s2, s2);
      g.strokeStyle = "rgba(0,0,0,0.28)"; g.lineWidth = 3;
      g.strokeRect(i * s2 + 1.5, j * s2 + 1.5, s2 - 3, s2 - 3);
    }
    noiseOver(g, 700, 0.035, rnd);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function woodTexture() {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d")!;
  const rnd = seeded(4242);
  for (let p = 0; p < 4; p++) {
    g.fillStyle = ["#8a4b21", "#7c3f1a", "#96552a", "#81461f"][p]!;
    g.fillRect(0, p * 64, 256, 64);
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = `rgba(50,24,6,${0.12 + rnd() * 0.22})`;
      g.lineWidth = 1 + rnd() * 2;
      const y = p * 64 + rnd() * 64;
      g.beginPath(); g.moveTo(0, y);
      g.bezierCurveTo(80, y + (rnd() - 0.5) * 9, 170, y + (rnd() - 0.5) * 9, 256, y);
      g.stroke();
    }
    g.fillStyle = "rgba(0,0,0,0.45)"; g.fillRect(0, p * 64, 256, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}
function letterTexture(letter: string, bg: string) {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d")!;
  g.fillStyle = bg; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = "rgba(255,255,255,0.9)"; g.lineWidth = 12;
  g.strokeRect(20, 20, 216, 216);
  g.fillStyle = "#ffffff";
  g.font = "900 150px system-ui, sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.shadowColor = "rgba(0,0,0,0.35)"; g.shadowBlur = 6; g.shadowOffsetY = 5;
  g.fillText(letter, 128, 138);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
const GRADE_SHADER = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, uVignette: { value: 0.32 }, uSaturation: { value: 1.14 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uVignette; uniform float uSaturation; varying vec2 vUv;
    void main(){
      vec4 col = texture2D(tDiffuse, vUv);
      float luma = dot(col.rgb, vec3(0.2126, 0.7152, 0.0722));
      col.rgb = mix(vec3(luma), col.rgb, uSaturation);
      col.rgb = (col.rgb - 0.5) * 1.05 + 0.5;
      float d = distance(vUv, vec2(0.5, 0.46));
      col.rgb *= 1.0 - uVignette * smoothstep(0.42, 0.92, d);
      gl_FragColor = col;
    }`,
};
function waterMaterial(deep: number, shallow: number) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(deep) },
      uShallow: { value: new THREE.Color(shallow) },
    },
    vertexShader: `
      varying vec2 vUv; varying vec3 vWorld;
      void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position,1.0); vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `
      uniform float uTime; uniform vec3 uDeep; uniform vec3 uShallow;
      varying vec2 vUv; varying vec3 vWorld;
      void main(){
        vec2 p = vWorld.xz;
        float w1 = sin(p.x * 1.35 + uTime * 1.7) * sin(p.y * 1.1 - uTime * 1.3);
        float w2 = sin((p.x + p.y) * 2.6 - uTime * 2.4);
        float sparkle = pow(max(0.0, w1 * 0.6 + w2 * 0.4), 6.0);
        vec3 col = mix(uDeep, uShallow, 0.35 + 0.3 * w1);
        col += vec3(1.0, 0.98, 0.9) * sparkle * 0.85;
        gl_FragColor = vec4(col, 0.88);
      }`,
  });
}

// ---------- Characters ----------
export function buildCaine() {
  const g = new THREE.Group();
  const body = new THREE.Group(); g.add(body);
  // suit
  const jacket = cyl(0.34, 0.48, 1.0, 0xd7263d, 0, 1.05, 0); body.add(jacket);
  body.add(box(0.34, 0.8, 0.1, 0xffffff, 0, 1.1, 0.36));
  body.add(sph(0.09, 0x111318, 0, 1.32, 0.44)); // bowtie knot
  const bowL = cone(0.13, 0.3, 0x111318, -0.2, 1.32, 0.44); bowL.rotation.z = Math.PI / 2; body.add(bowL);
  const bowR = cone(0.13, 0.3, 0x111318, 0.2, 1.32, 0.44); bowR.rotation.z = -Math.PI / 2; body.add(bowR);
  for (let i = 0; i < 3; i++) body.add(sph(0.045, 0xffc93c, 0, 1.12 - i * 0.22, 0.42, 0xffc93c)); // gold buttons
  // tailcoat tails
  const tailL = box(0.3, 0.95, 0.07, 0xb91c2e, -0.2, 0.52, -0.42); tailL.rotation.x = 0.22; tailL.rotation.z = 0.1; body.add(tailL);
  const tailR = box(0.3, 0.95, 0.07, 0xb91c2e, 0.2, 0.52, -0.42); tailR.rotation.x = 0.22; tailR.rotation.z = -0.1; body.add(tailR);
  body.add(cyl(0.37, 0.4, 0.16, 0x111318, 0, 1.52, 0)); // collar
  const legL = cyl(0.11, 0.11, 0.62, 0x1b1e2e, -0.18, 0.32, 0);
  const legR = cyl(0.11, 0.11, 0.62, 0x1b1e2e, 0.18, 0.32, 0);
  body.add(legL, legR);
  body.add(box(0.22, 0.12, 0.4, 0x111318, -0.18, 0.06, 0.08));
  body.add(box(0.22, 0.12, 0.4, 0x111318, 0.18, 0.06, 0.08));
  const armL = cyl(0.09, 0.09, 0.85, 0xd7263d, -0.52, 1.15, 0); armL.rotation.z = 0.5;
  const armR = cyl(0.09, 0.09, 0.85, 0xd7263d, 0.52, 1.15, 0); armR.rotation.z = -0.9;
  body.add(armL, armR);
  body.add(sph(0.13, 0xffffff, -0.72, 0.82, 0));
  body.add(sph(0.13, 0xffffff, 0.86, 0.92, 0));
  // cane
  const cane = cyl(0.035, 0.035, 1.5, 0x111318, 0.92, 0.75, 0.1); cane.rotation.z = 0.12; body.add(cane);
  body.add(sph(0.09, 0xffc93c, 0.83, 1.52, 0.1, 0xffc93c));
  const caneHook = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.035, 10, 22, Math.PI * 1.25), mat(0xffc93c, 0.25, 0xffc93c));
  caneHook.position.set(0.72, 1.58, 0.1); caneHook.rotation.z = 2.4; body.add(caneHook);
  const caneGlow = halo(0xffc93c, 0.6, 0.45); caneGlow.position.set(0.83, 1.52, 0.1); body.add(caneGlow);
  // head: floating dentures
  const head = new THREE.Group(); head.position.y = 2.15; g.add(head);
  const upper = new THREE.Group(); head.add(upper);
  const lower = new THREE.Group(); lower.position.y = -0.28; head.add(lower);
  for (const [grp, flip] of [[upper, 1], [lower, -1]] as const) {
    const gum = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.13, 10, 20, Math.PI), mat(0xe11d48, 0.4));
    gum.rotation.set(Math.PI / 2, 0, flip > 0 ? 0 : Math.PI);
    gum.position.y = flip > 0 ? 0.22 : -0.05;
    grp.add(gum);
    for (let i = 0; i < 9; i++) {
      const a = (i / 8 - 0.5) * Math.PI * 0.95;
      const th = 0.24 + Math.cos(a * 2) * 0.05 + (i % 2) * 0.035;
      const tooth = box(0.125, th, 0.13, i % 3 === 0 ? 0xfff7e0 : 0xffffff, Math.sin(a) * 0.42, (flip > 0 ? 0.16 - th / 2 : -0.02 + th / 2), Math.cos(a) * 0.42);
      tooth.rotation.y = a;
      grp.add(tooth);
    }
  }
  // mismatched eyes inside the mouth
  head.add(sph(0.165, 0xffffff, -0.17, 0.12, 0.13));
  head.add(sph(0.165, 0xffffff, 0.17, 0.12, 0.13));
  const eyeB = sph(0.105, 0x2563eb, -0.17, 0.12, 0.24, 0x2563eb);
  const eyeG = sph(0.105, 0x22c55e, 0.17, 0.12, 0.24, 0x22c55e);
  head.add(eyeB, eyeG);
  head.add(sph(0.05, 0x111318, -0.17, 0.13, 0.33));
  head.add(sph(0.05, 0x111318, 0.17, 0.13, 0.33));
  head.add(sph(0.028, 0xffffff, -0.2, 0.19, 0.36, 0xffffff));
  head.add(sph(0.028, 0xffffff, 0.14, 0.19, 0.36, 0xffffff));
  const eyeGlow = halo(0x93c5fd, 0.85, 0.22); eyeGlow.position.set(0, 0.12, 0.3); head.add(eyeGlow);
  // top hat
  const hat = new THREE.Group(); hat.position.set(0.08, 0.62, 0); hat.rotation.z = -0.1; head.add(hat);
  hat.add(cyl(0.52, 0.52, 0.07, 0x111318, 0, 0, 0, 24));
  hat.add(cyl(0.34, 0.36, 0.62, 0x1b1e2e, 0, 0.34, 0, 24));
  hat.add(cyl(0.37, 0.37, 0.14, 0xd7263d, 0, 0.1, 0, 24));
  hat.add(sph(0.07, 0xffc93c, 0.3, 0.1, 0.2, 0xffc93c));
  return { group: g, head, lower, armL, armR, body };
}

function buildPlayer() {
  const g = new THREE.Group();
  const body = cone(0.42, 1.0, 0x7c3aed, 0, 0.85, 0); g.add(body);
  g.add(sph(0.34, 0xffd9b3, 0, 1.62, 0));
  g.add(sph(0.07, 0x111318, -0.12, 1.68, 0.3));
  g.add(sph(0.07, 0x111318, 0.12, 1.68, 0.3));
  g.add(sph(0.09, 0xef4444, 0, 1.56, 0.33));
  g.add(sph(0.028, 0xffffff, -0.15, 1.72, 0.35, 0xffffff));
  g.add(sph(0.028, 0xffffff, 0.09, 1.72, 0.35, 0xffffff));
  const cheekL = sph(0.085, 0xfda4af, -0.21, 1.52, 0.26); cheekL.scale.z = 0.45; g.add(cheekL);
  const cheekR = sph(0.085, 0xfda4af, 0.21, 1.52, 0.26); cheekR.scale.z = 0.45; g.add(cheekR);
  const smile = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.028, 8, 20, Math.PI), mat(0x7c2d12, 0.5));
  smile.position.set(0, 1.47, 0.31); smile.rotation.z = Math.PI; g.add(smile);
  // ruff collar + buttons + belt
  const ruff = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.13, 12, 26), mat(0xffc93c, 0.7));
  ruff.rotation.x = Math.PI / 2; ruff.position.y = 1.34; ruff.castShadow = true; g.add(ruff);
  for (let i = 0; i < 3; i++) g.add(sph(0.06, 0xffc93c, 0, 1.12 - i * 0.24, 0.34 - i * 0.05, 0xffc93c));
  g.add(cyl(0.4, 0.44, 0.14, 0x111318, 0, 0.52, 0));
  // jester hat
  const cols = [0xd7263d, 0xffc93c, 0x22d3ee];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    const p = cone(0.14, 0.5, cols[i]!, Math.sin(a) * 0.24, 2.05, Math.cos(a) * 0.24);
    p.rotation.set(Math.cos(a) * 0.7, 0, -Math.sin(a) * 0.7);
    g.add(p);
    g.add(sph(0.08, 0xffc93c, Math.sin(a) * 0.42, 2.18, Math.cos(a) * 0.42, 0xffc93c));
  }
  const armL = cyl(0.08, 0.08, 0.7, 0xec4899, -0.45, 1.05, 0);
  const armR = cyl(0.08, 0.08, 0.7, 0x22d3ee, 0.45, 1.05, 0);
  const legL = cyl(0.1, 0.1, 0.5, 0xd7263d, -0.18, 0.25, 0);
  const legR = cyl(0.1, 0.1, 0.5, 0xffc93c, 0.18, 0.25, 0);
  g.add(armL, armR, legL, legR);
  g.add(box(0.2, 0.12, 0.38, 0x111318, -0.18, 0.05, 0.07));
  g.add(box(0.2, 0.12, 0.38, 0x111318, 0.18, 0.05, 0.07));
  const curlL = cone(0.09, 0.34, 0xd7263d, -0.18, 0.16, 0.34); curlL.rotation.x = -0.9; g.add(curlL);
  const curlR = cone(0.09, 0.34, 0x22d3ee, 0.18, 0.16, 0.34); curlR.rotation.x = -0.9; g.add(curlR);
  g.add(sph(0.06, 0xffc93c, -0.18, 0.28, 0.42, 0xffc93c));
  g.add(sph(0.06, 0xffc93c, 0.18, 0.28, 0.42, 0xffc93c));
  const pGlow = halo(0xa78bfa, 1.15, 0.08); pGlow.position.y = 1.2; g.add(pGlow);
  return { group: g, armL, armR, legL, legR };
}

function buildCollectible(kind: string, accent: number) {
  const g = new THREE.Group();
  if (kind === "barrel") {
    g.add(cyl(0.34, 0.34, 0.7, 0xb45309, 0, 0, 0));
    g.add(cyl(0.36, 0.36, 0.1, 0x92400e, 0, 0.2, 0));
    g.add(cyl(0.36, 0.36, 0.1, 0x92400e, 0, -0.2, 0));
  } else if (kind === "key") {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.07, 8, 18), mat(0xffc93c, 0.3, 0xffc93c));
    ring.position.y = 0.25; g.add(ring);
    g.add(box(0.1, 0.55, 0.1, 0xffc93c, 0, -0.15, 0));
    g.add(box(0.24, 0.1, 0.1, 0xffc93c, 0.1, -0.38, 0));
  } else if (kind === "book") {
    g.add(box(0.55, 0.75, 0.14, accent));
    g.add(box(0.48, 0.68, 0.16, 0xffffff, 0.03, 0, 0));
  } else if (kind === "note") {
    g.add(sph(0.2, 0xffffff, 0, -0.25, 0, 0xffffff));
    g.add(box(0.08, 0.7, 0.08, 0xffffff, 0.18, 0.1, 0));
    g.add(box(0.3, 0.18, 0.08, 0xffffff, 0.3, 0.42, 0));
  } else if (kind === "object") {
    const cols = [0xec4899, 0x22d3ee, 0xfacc15, 0x22c55e];
    g.add(box(0.55, 0.55, 0.55, cols[Math.floor(Math.random() * 4)]!));
    g.add(sph(0.16, 0xffffff, 0, 0.42, 0));
  } else {
    // star: two tetra-ish octahedrons
    const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.42), mat(0xffc93c, 0.25, 0xffc93c));
    s.scale.y = 1.35; s.castShadow = true; g.add(s);
    const s2 = new THREE.Mesh(new THREE.OctahedronGeometry(0.3), mat(0xffe08a, 0.25, 0xffc93c));
    s2.rotation.y = Math.PI / 4; g.add(s2);
  }
  const glowCol = kind === "key" || kind === "star" ? 0xffc93c : accent;
  const h = halo(glowCol, 2.1, 0.5); g.add(h);
  const n = 16, sp = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    sp[i * 3] = Math.sin(a) * (0.55 + (i % 3) * 0.16);
    sp[i * 3 + 1] = Math.sin(i * 2.4) * 0.55;
    sp[i * 3 + 2] = Math.cos(a) * (0.55 + (i % 3) * 0.16);
  }
  const sgeo = new THREE.BufferGeometry();
  sgeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
  const sparkles = new THREE.Points(sgeo, new THREE.PointsMaterial({
    map: glowTexture(), color: 0xffe9a8, size: 0.17, transparent: true, opacity: 0.95,
    blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  g.add(sparkles);
  return g;
}

function buildEnemy(kind: string, i: number) {
  const g = new THREE.Group();
  if (kind === "gloink") {
    const cols = [0xec4899, 0x22c55e, 0x3b82f6, 0xf97316, 0xa855f7, 0xfacc15];
    const c = cols[i % cols.length]!;
    g.add(sph(0.55, c, 0, 0.55, 0));
    g.add(sph(0.16, 0xffffff, -0.2, 0.78, 0.44));
    g.add(sph(0.16, 0xffffff, 0.2, 0.78, 0.44));
    g.add(sph(0.07, 0x111318, -0.2, 0.78, 0.58));
    g.add(sph(0.07, 0x111318, 0.2, 0.78, 0.58));
    g.add(cone(0.16, 0.4, c, 0, 1.25, 0));
  } else if (kind === "monster") {
    g.add(sph(0.85, 0x1f2937, 0, 1.1, 0));
    g.add(sph(0.22, 0xef4444, -0.3, 1.45, 0.68, 0xef4444));
    g.add(sph(0.22, 0xef4444, 0.3, 1.45, 0.68, 0xef4444));
    for (let t = 0; t < 5; t++) g.add(cone(0.09, 0.34, 0xffffff, -0.36 + t * 0.18, 0.82, 0.74));
    const aL = cyl(0.13, 0.09, 1.3, 0x1f2937, -0.95, 1.0, 0); aL.rotation.z = 0.6; g.add(aL);
    const aR = cyl(0.13, 0.09, 1.3, 0x1f2937, 0.95, 1.0, 0); aR.rotation.z = -0.6; g.add(aR);
  } else if (kind === "abstract") {
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.8, 0), mat(0x0a0a14, 0.9));
    core.position.y = 1.2; g.add(core);
    for (let e = 0; e < 6; e++) {
      const a = (e / 6) * Math.PI * 2;
      g.add(sph(0.13, 0xffffff, Math.sin(a) * 0.62, 1.2 + Math.cos(a * 2) * 0.4, Math.cos(a) * 0.62, 0xffffff));
    }
    for (let s = 0; s < 7; s++) {
      const a = (s / 7) * Math.PI * 2;
      const spike = cone(0.12, 0.8, 0x16162a, Math.sin(a) * 0.8, 1.2, Math.cos(a) * 0.8);
      spike.rotation.set(Math.cos(a) * 1.2, 0, -Math.sin(a) * 1.2);
      g.add(spike);
    }
  } else {
    // guard / supervisor
    g.add(cyl(0.36, 0.46, 1.05, 0x1e3a5f, 0, 0.95, 0));
    g.add(sph(0.33, 0xffd9b3, 0, 1.78, 0));
    g.add(cyl(0.36, 0.36, 0.16, 0x111318, 0, 2.05, 0));
    g.add(box(0.5, 0.08, 0.3, 0x111318, 0, 1.98, 0.32));
    g.add(sph(0.06, 0x111318, -0.11, 1.82, 0.3));
    g.add(sph(0.06, 0x111318, 0.11, 1.82, 0.3));
    g.add(box(0.44, 0.1, 0.06, 0xffc93c, 0, 1.25, 0.42));
  }
  return g;
}

function buildAnimal(i: number) {
  const g = new THREE.Group();
  const kinds = ["bunny", "shrimp", "cat", "frog", "bird", "fox"];
  const kind = kinds[i % kinds.length]!;
  if (kind === "shrimp") {
    for (let s = 0; s < 4; s++) g.add(sph(0.3 - s * 0.04, 0xfb923c, s * 0.32, 0.45 + Math.sin(s) * 0.12, 0));
    g.add(sph(0.08, 0x111318, -0.2, 0.62, 0.18));
    g.add(cone(0.2, 0.45, 0xf97316, 1.15, 0.55, 0));
  } else if (kind === "bunny") {
    g.add(sph(0.42, 0xfbcfe8, 0, 0.45, 0));
    g.add(sph(0.3, 0xfbcfe8, 0, 0.95, 0.15));
    const e1 = cyl(0.09, 0.11, 0.65, 0xfbcfe8, -0.14, 1.5, 0.1); e1.rotation.z = 0.15; g.add(e1);
    const e2 = cyl(0.09, 0.11, 0.65, 0xfbcfe8, 0.14, 1.5, 0.1); e2.rotation.z = -0.15; g.add(e2);
    g.add(sph(0.06, 0x111318, -0.1, 1.0, 0.42));
    g.add(sph(0.06, 0x111318, 0.1, 1.0, 0.42));
  } else if (kind === "frog") {
    g.add(sph(0.45, 0x22c55e, 0, 0.4, 0));
    g.add(sph(0.14, 0xffffff, -0.2, 0.82, 0.2));
    g.add(sph(0.14, 0xffffff, 0.2, 0.82, 0.2));
    g.add(sph(0.06, 0x111318, -0.2, 0.86, 0.32));
    g.add(sph(0.06, 0x111318, 0.2, 0.86, 0.32));
  } else if (kind === "bird") {
    g.add(sph(0.4, 0x38bdf8, 0, 0.55, 0));
    g.add(cone(0.14, 0.4, 0xfacc15, 0, 0.62, 0.45));
    g.add(sph(0.07, 0x111318, -0.16, 0.72, 0.32));
    g.add(sph(0.07, 0x111318, 0.16, 0.72, 0.32));
  } else {
    const c = kind === "fox" ? 0xf97316 : 0xa855f7;
    g.add(sph(0.44, c, 0, 0.5, 0));
    g.add(sph(0.32, c, 0, 1.0, 0.18));
    g.add(cone(0.13, 0.36, c, -0.18, 1.38, 0.12));
    g.add(cone(0.13, 0.36, c, 0.18, 1.38, 0.12));
    g.add(sph(0.06, 0x111318, -0.11, 1.05, 0.46));
    g.add(sph(0.06, 0x111318, 0.11, 1.05, 0.46));
    const tail = cyl(0.1, 0.16, 0.8, c, 0, 0.6, -0.55); tail.rotation.x = 0.9; g.add(tail);
  }
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.05, 8, 28), mat(0xfacc15, 0.4, 0xfacc15));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.08; g.add(ring);
  return g;
}

export interface GameCallbacks {
  onHud: (h: HudState) => void;
  onFinish: (stars: number, timeSec: number) => void;
  onFail: (reason: string) => void;
}

export class CircusGame {
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private qualitySetting: GraphicsQuality;
  private tier = 2; // 2 high, 1 medium, 0 low
  private fpsEma = 30;
  private fpsDisplay = 30;
  private qualityTimer = 0;
  private upStreak = 0;
  private skyUniforms: { topColor: { value: THREE.Color }; horizonColor: { value: THREE.Color }; sunDir: { value: THREE.Vector3 } } | null = null;
  private starsMat: THREE.PointsMaterial | null = null;
  private dust: THREE.Points | null = null;
  private dustVel: Float32Array | null = null;
  private waterMats: THREE.ShaderMaterial[] = [];
  private fxGroup = new THREE.Group();
  private rimLight: THREE.DirectionalLight;
  private squash = 0;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private level: LevelDef;
  private cb: GameCallbacks;
  private container: HTMLElement;
  private raf = 0;
  private last = performance.now();
  private time = 0;
  private elapsed = 0;
  running = false;
  paused = true;
  private finished = false;

  private player = buildPlayer();
  private caine = buildCaine();
  private pos = new THREE.Vector3(0, 0, 14);
  private vel = new THREE.Vector3();
  private facing = Math.PI;
  private onGround = true;
  private groundPlat: Platform | null = null;
  private spawn = new THREE.Vector3(0, 0, 14);
  private checkpoint = new THREE.Vector3(0, 0, 14);

  private camYaw = Math.PI;
  private camPitch = 0.42;
  joyX = 0; joyY = 0;
  keys = new Set<string>();
  // --- déplacement v2 ---
  controls: ControlSettings = { ...DEFAULT_CONTROLS };
  sprintHeld = false;
  private moveVel = new THREE.Vector2(); // vitesse horizontale réelle (x, z)
  private coyote = 0;
  private jumpBuffer = 0;
  private jumpHeld = false;
  private jumpCutDone = true;
  private fallSpeed = 0;
  private turnVel = 0;
  private leanF = 0;
  private leanS = 0;
  private sprinting = false;
  private moveTime = 0;
  private lastCamInput = -10;
  private camDist = 0; // 0 = distance par défaut du niveau
  private camPos = new THREE.Vector3(0, 6, 24);
  private camLook = new THREE.Vector3(0, 2, 14);
  private camSnap = true;
  private fov = 58;

  private platforms: Platform[] = [];
  private colliders: { x: number; z: number; r: number }[] = [];
  private collectibles: Collectible[] = [];
  private enemies: Enemy[] = [];
  private animals: Animal[] = [];
  private switches: SwitchPad[] = [];
  private switchStep = 0;
  private targets: Target[] = [];
  private projectiles: Projectile[] = [];
  private animated: { obj: THREE.Object3D; fn: (t: number) => void }[] = [];

  private progress = 0;
  private hearts = 3;
  private hits = 0;
  private invuln = 0;
  private carrying = false;
  private hasBall = false;
  private deliveryTargets: THREE.Vector3[] = [];
  private deliveryIdx = 0;
  private pickupPos = new THREE.Vector3();
  private pickupMesh: THREE.Group | null = null;
  private targetMarker: THREE.Mesh | null = null;
  private portal: THREE.Group | null = null;
  private portalPos = new THREE.Vector3(0, 0, -20);
  private portalActive = false;
  private message = "";
  private messageUntil = 0;
  private hudTimer = 0;
  private speakingUntil = 0;
  private danceUntil = 0;
  private night = false;
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private confetti: THREE.Points | null = null;
  private confettiVel: Float32Array | null = null;
  private confettiUntil = 0;
  private walkCycle = 0;
  private zone = "le Chapiteau";
  private flashMesh: THREE.Mesh | null = null;
  soundOn = true;
  private audio: AudioContext | null = null;

  constructor(container: HTMLElement, levelId: number, cb: GameCallbacks, quality: GraphicsQuality = "auto", controls: ControlSettings = DEFAULT_CONTROLS) {
    this.controls = { ...controls };
    this.player.group.rotation.order = "YXZ";
    this.container = container;
    this.level = LEVELS[levelId - 1] ?? LEVELS[0]!;
    this.cb = cb;
    this.qualitySetting = quality;
    this.tier = quality === "low" ? 0 : quality === "medium" ? 1 : 2;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", stencil: false });
    this.renderer.setPixelRatio(this.pixelRatioFor(this.tier));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = this.level.dark ? 1.18 : 1.04;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.cssText = "position:absolute;inset:0;width:100%;height:100%;touch-action:none;display:block";
    this.camera = new THREE.PerspectiveCamera(58, 1, 0.1, 520);
    this.scene.background = new THREE.Color(this.level.sky);
    this.scene.fog = new THREE.Fog(this.level.fog, this.level.dark ? 34 : 58, this.level.goal === "rp" ? 230 : 185);
    // image-based lighting for glossy PBR reflections
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = this.level.dark ? 0.2 : 0.3;
    pmrem.dispose();
    this.buildSky();
    this.scene.add(this.fxGroup);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x334466, this.level.dark ? 0.5 : 0.68);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xfff2d9, this.level.dark ? 0.75 : 1.65);
    this.sun.position.set(30, 45, 20);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(this.shadowSizeFor(this.tier), this.shadowSizeFor(this.tier));
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.035;
    this.sun.shadow.radius = 4;
    this.rimLight = new THREE.DirectionalLight(this.level.accent, this.level.dark ? 0.9 : 0.55);
    this.rimLight.position.set(-34, 22, -30);
    this.scene.add(this.rimLight);
    // post-processing: MSAA target + bloom + colour grade / vignette
    const rt = new THREE.WebGLRenderTarget(2, 2, { type: THREE.HalfFloatType, samples: this.tier === 2 ? 4 : this.tier === 1 ? 2 : 0 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(2, 2), this.tier === 2 ? 0.42 : 0.3, 0.55, 0.82);
    this.bloomPass.enabled = this.tier > 0;
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new ShaderPass(GRADE_SHADER));
    this.composer.addPass(new OutputPass());
    if (this.tier === 0) this.fxGroup.visible = false;
    const sc = this.level.size + 18;
    this.sun.shadow.camera.left = -sc; this.sun.shadow.camera.right = sc;
    this.sun.shadow.camera.top = sc; this.sun.shadow.camera.bottom = -sc;
    this.sun.shadow.camera.far = 140;
    this.scene.add(this.sun);
    if (this.level.dark || this.level.id === 6) {
      const torch = new THREE.PointLight(0xffd9a0, 60, 26, 1.6);
      torch.position.set(0, 3.2, 0);
      this.player.group.add(torch);
    }
    this.buildWorld();
    this.scene.add(this.player.group);
    this.scene.add(this.caine.group);
    this.resetPlayer(this.spawn);
    this.resize();
    window.addEventListener("resize", this.resize);
    this.attachPointer();
    this.loop();
    this.pushHud();
  }


  private pixelRatioFor(tier: number) {
    const dpr = window.devicePixelRatio || 1;
    return tier === 2 ? Math.min(dpr, 1.85) : tier === 1 ? Math.min(dpr, 1.4) : 1;
  }
  private shadowSizeFor(tier: number) { return tier === 2 ? 2048 : tier === 1 ? 1024 : 512; }
  tierLabel() { return this.tier === 2 ? "Élevée" : this.tier === 1 ? "Moyenne" : "Faible"; }

  private applyTier(tier: number) {
    if (tier === this.tier) return;
    this.tier = tier;
    const pr = this.pixelRatioFor(tier);
    this.renderer.setPixelRatio(pr);
    this.composer.setPixelRatio(pr);
    const ss = this.shadowSizeFor(tier);
    this.sun.shadow.mapSize.set(ss, ss);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    this.bloomPass.enabled = tier > 0;
    this.bloomPass.strength = tier === 2 ? 0.42 : 0.3;
    this.fxGroup.visible = tier > 0;
    if (this.dust) this.dust.visible = tier > 0;
    this.scene.environmentIntensity = (this.level.dark || this.night ? 0.2 : 0.3) * (tier === 0 ? 0.5 : 1);
    this.resize();
    this.pushHud();
  }
  private autoQuality(dt: number) {
    if (this.qualitySetting !== "auto") return;
    this.qualityTimer += dt;
    if (this.qualityTimer < 2.5) return;
    this.qualityTimer = 0;
    if (this.fpsEma < 40 && this.tier > 0) { this.upStreak = 0; this.applyTier(this.tier - 1); }
    else if (this.fpsEma > 57 && this.tier < 2) {
      this.upStreak++;
      if (this.upStreak >= 3) { this.upStreak = 0; this.applyTier(this.tier + 1); }
    } else this.upStreak = 0;
  }

  private buildSky() {
    const L = this.level;
    const top = new THREE.Color(L.sky);
    const horizon = new THREE.Color(L.fog).lerp(new THREE.Color(0xffffff), L.dark ? 0.04 : 0.38);
    this.skyUniforms = {
      topColor: { value: top },
      horizonColor: { value: horizon },
      sunDir: { value: new THREE.Vector3(0.5, 0.62, 0.35).normalize() },
    };
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: this.skyUniforms,
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position);
        vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_Position.z = gl_Position.w; }`,
      fragmentShader: `
        uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 sunDir; varying vec3 vDir;
        void main(){
          float h = clamp(vDir.y, -0.12, 1.0);
          vec3 col = mix(horizonColor, topColor, pow(max(h, 0.0), 0.55));
          float sun = pow(max(dot(normalize(vDir), sunDir), 0.0), 220.0);
          float glow = pow(max(dot(normalize(vDir), sunDir), 0.0), 7.0);
          col += vec3(1.0, 0.9, 0.7) * (sun * 1.5 + glow * 0.22);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(430, 32, 18), skyMat);
    sky.renderOrder = -10;
    sky.frustumCulled = false;
    this.scene.add(sky);
    // stars / digital sparkles in the sky (bright at night, faint by day)
    const rnd = seeded(L.id * 31 + 5);
    const n = 900, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, e = 0.12 + rnd() * 1.35, r = 400;
      pos[i * 3] = Math.cos(a) * Math.cos(e) * r;
      pos[i * 3 + 1] = Math.sin(e) * r;
      pos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.starsMat = new THREE.PointsMaterial({
      map: glowTexture(), color: 0xffffff, size: 2.6, sizeAttenuation: true,
      transparent: true, opacity: L.dark ? 0.95 : 0.16,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    });
    const stars = new THREE.Points(geo, this.starsMat);
    stars.frustumCulled = false;
    this.scene.add(stars);
    // drifting clouds (day levels)
    if (!L.dark) {
      const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: true, opacity: 0.88, emissive: 0xffffff, emissiveIntensity: 0.24 });
      for (let i = 0; i < 11; i++) {
        const cloud = new THREE.Group();
        const puffs = 4 + Math.floor(rnd() * 3);
        for (let k = 0; k < puffs; k++) {
          const puff = new THREE.Mesh(new THREE.SphereGeometry(2.6 + rnd() * 3.4, 18, 12), cloudMat);
          puff.position.set(k * 3.4 - puffs * 1.6, rnd() * 1.2, (rnd() - 0.5) * 3.6);
          puff.scale.y = 0.48;
          cloud.add(puff);
        }
        cloud.position.set((rnd() - 0.5) * 300, 42 + rnd() * 26, (rnd() - 0.5) * 300);
        this.scene.add(cloud);
        const speed = 0.5 + rnd() * 0.7;
        this.animated.push({ obj: cloud, fn: (t) => { cloud.position.x = ((cloud.position.x + speed * 0.016 + 170) % 340) - 170; void t; } });
      }
    }
    // magic dust drifting around the arena
    const dn = 650, dpos = new Float32Array(dn * 3);
    this.dustVel = new Float32Array(dn * 3);
    const R = Math.max(L.size, 30);
    for (let i = 0; i < dn; i++) {
      dpos[i * 3] = (rnd() - 0.5) * R * 2;
      dpos[i * 3 + 1] = 0.4 + rnd() * 9;
      dpos[i * 3 + 2] = (rnd() - 0.5) * R * 2;
      this.dustVel[i * 3] = (rnd() - 0.5) * 0.35;
      this.dustVel[i * 3 + 1] = 0.12 + rnd() * 0.3;
      this.dustVel[i * 3 + 2] = (rnd() - 0.5) * 0.35;
    }
    const dgeo = new THREE.BufferGeometry();
    dgeo.setAttribute("position", new THREE.BufferAttribute(dpos, 3));
    this.dust = new THREE.Points(dgeo, new THREE.PointsMaterial({
      map: glowTexture(), color: L.dark ? 0x93c5fd : 0xffe9a8, size: 0.16,
      transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.dust.frustumCulled = false;
    this.fxGroup.add(this.dust);
  }
  private updateDust(dt: number) {
    if (!this.dust || !this.dustVel || this.tier === 0) return;
    const attr = this.dust.geometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    const R = Math.max(this.level.size, 30);
    for (let i = 0; i < arr.length / 3; i++) {
      arr[i * 3]! += this.dustVel[i * 3]! * dt + Math.sin(this.time * 0.8 + i) * dt * 0.12;
      arr[i * 3 + 1]! += this.dustVel[i * 3 + 1]! * dt;
      arr[i * 3 + 2]! += this.dustVel[i * 3 + 2]! * dt;
      if (arr[i * 3 + 1]! > 11) arr[i * 3 + 1] = 0.3;
      if (arr[i * 3]! > R) arr[i * 3] = -R; else if (arr[i * 3]! < -R) arr[i * 3] = R;
      if (arr[i * 3 + 2]! > R) arr[i * 3 + 2] = -R; else if (arr[i * 3 + 2]! < -R) arr[i * 3 + 2] = R;
    }
    attr.needsUpdate = true;
  }

  private resize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.resize);
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }

  // ---------- audio ----------
  private beep(freq: number, dur = 0.12, type: OscillatorType = "sine", vol = 0.12, delay = 0) {
    if (!this.soundOn) return;
    try {
      if (!this.audio) this.audio = new AudioContext();
      if (this.audio.state === "suspended") void this.audio.resume();
      const t = this.audio.currentTime + delay;
      const o = this.audio.createOscillator();
      const g = this.audio.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(this.audio.destination);
      o.start(t); o.stop(t + dur);
    } catch { /* no audio */ }
  }
  sfx(name: string) {
    if (name === "jump") this.beep(420, 0.14, "sine", 0.08);
    else if (name === "collect") { this.beep(880, 0.1, "triangle", 0.12); this.beep(1320, 0.16, "triangle", 0.12, 0.07); }
    else if (name === "hurt") this.beep(160, 0.25, "sawtooth", 0.1);
    else if (name === "switch") { this.beep(660, 0.1, "square", 0.06); this.beep(990, 0.14, "square", 0.06, 0.08); }
    else if (name === "throw") this.beep(520, 0.12, "sine", 0.08);
    else if (name === "win") [523, 659, 784, 1046].forEach((f, i) => this.beep(f, 0.28, "triangle", 0.13, i * 0.13));
    else if (name === "click") this.beep(700, 0.06, "triangle", 0.07);
  }

  // ---------- world building ----------
  private addPlatform(x: number, y: number, z: number, w: number, d: number, color: number, opts: Partial<Platform> = {}) {
    const mesh = box(w, 0.55, d, color, x, y - 0.27, z);
    // bright top trim
    const trim = box(w + 0.12, 0.12, d + 0.12, 0xffffff, x, y - 0.06, z);
    trim.material = new THREE.MeshStandardMaterial({
      color: 0xffffff, roughness: 0.35, emissive: this.level.accent, emissiveIntensity: 0.28, envMapIntensity: 0.7,
    });
    trim.castShadow = false;
    const grp = new THREE.Group();
    grp.add(mesh); grp.add(trim);
    this.scene.add(grp);
    const p: Platform = {
      mesh: grp as unknown as THREE.Mesh, x, y, z, w, d,
      baseX: x, baseY: y, baseZ: z, solid: true, dx: 0, dy: 0, dz: 0, ...opts,
    };
    this.platforms.push(p);
    return p;
  }

  private propCollider(x: number, z: number, r: number) { this.colliders.push({ x, z, r }); }

  private toyBlock(x: number, z: number, color: number, s = 1.6, y = 0) {
    const b = box(s, s, s, color, x, y + s / 2, z);
    const letters = "ABC★XYZ123";
    const letter = letters[Math.floor(Math.abs(Math.sin(x * 12.9 + z * 7.7)) * letters.length)] ?? "A";
    const hex = `#${color.toString(16).padStart(6, "0")}`;
    b.material = new THREE.MeshStandardMaterial({ map: letterTexture(letter, hex), roughness: 0.5, envMapIntensity: 0.5 });
    b.rotation.y = Math.random() * 0.6;
    this.scene.add(b);
    this.propCollider(x, z, s * 0.62);
    return b;
  }
  private couch(x: number, z: number, color: number, ry = 0) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry;
    g.add(box(3.2, 0.7, 1.4, color, 0, 0.45, 0));
    g.add(box(3.2, 1.1, 0.4, color, 0, 1.0, -0.55));
    g.add(box(0.45, 0.9, 1.4, color, -1.5, 0.8, 0));
    g.add(box(0.45, 0.9, 1.4, color, 1.5, 0.8, 0));
    const cush = box(1.35, 0.28, 1.15, 0xffffff, -0.72, 0.92, 0.05); cush.rotation.z = 0.04; g.add(cush);
    const cush2 = box(1.35, 0.28, 1.15, 0xffc93c, 0.72, 0.92, 0.05); cush2.rotation.z = -0.04; g.add(cush2);
    this.scene.add(g);
    this.propCollider(x, z, 1.7);
  }
  private slide(x: number, z: number, ry: number, color: number, h = 5) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry;
    const ramp = box(1.8, 0.25, h * 1.7, color, 0, h / 2, 0);
    ramp.rotation.x = Math.atan2(h, h * 1.55);
    g.add(ramp);
    g.add(box(2.2, 0.4, 2.2, 0xffc93c, 0, h, -h * 0.72));
    for (let i = 0; i < 4; i++) g.add(cyl(0.12, 0.12, h, 0x94a3b8, i % 2 ? 0.9 : -0.9, h / 2, i < 2 ? -h * 0.72 : h * 0.4));
    this.scene.add(g);
    this.propCollider(x, z, 1.6);
  }
  private tree(x: number, z: number, trunk: number, leaf: number, s = 1) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.scale.setScalar(s);
    g.add(cyl(0.22, 0.32, 1.8, trunk, 0, 0.9, 0));
    g.add(sph(1.25, leaf, 0, 2.7, 0));
    g.add(sph(0.85, leaf, 0.8, 2.1, 0.3));
    g.add(sph(0.8, leaf, -0.8, 2.2, -0.2));
    for (let i = 0; i < 7; i++) {
      const a = i * 0.9 + x;
      g.add(sph(0.11, i % 2 ? 0xef4444 : 0xffc93c, Math.sin(a) * 1.05, 2.35 + Math.cos(a * 2) * 0.55, Math.cos(a) * 1.05, i % 2 ? 0xef4444 : 0xffc93c));
    }
    this.scene.add(g);
    this.propCollider(x, z, 0.7 * s);
  }
  private table(x: number, z: number, color = 0xffffff) {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    g.add(cyl(1.15, 1.15, 0.14, color, 0, 1.0, 0, 20));
    g.add(cyl(0.12, 0.12, 1.0, 0x94a3b8, 0, 0.5, 0));
    g.add(box(0.5, 0.35, 0.5, 0xffc93c, 0.3, 1.25, 0.2));
    this.scene.add(g);
    this.propCollider(x, z, 1.25);
  }
  private house(x: number, z: number, wall: number, roof: number, ry = 0, s = 1) {
    const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = ry; g.scale.setScalar(s);
    g.add(box(4.4, 3.0, 4.0, wall, 0, 1.5, 0));
    const r = cone(3.6, 2.0, roof, 0, 4.0, 0); r.rotation.y = Math.PI / 4; g.add(r);
    g.add(box(1.0, 1.9, 0.15, 0x7c2d12, 0, 0.95, 2.03));
    g.add(box(0.9, 0.9, 0.12, 0xfef08a, -1.3, 1.9, 2.03));
    g.add(box(0.9, 0.9, 0.12, 0xfef08a, 1.3, 1.9, 2.03));
    for (const wx of [-1.3, 1.3]) {
      g.add(box(1.06, 0.1, 0.16, 0xffffff, wx, 2.4, 2.04));
      g.add(box(1.06, 0.1, 0.16, 0xffffff, wx, 1.4, 2.04));
      g.add(box(0.08, 0.9, 0.16, 0xffffff, wx, 1.9, 2.05));
      const winGlow = halo(0xfde68a, 1.7, 0.4); winGlow.position.set(wx, 1.9, 2.3); g.add(winGlow);
    }
    g.add(box(0.55, 1.3, 0.55, 0x9a3412, 1.5, 4.5, -0.6));
    g.add(sph(0.09, 0xffc93c, 0.34, 0.95, 2.14, 0xffc93c));
    this.scene.add(g);
    this.propCollider(x, z, 2.9 * s);
    return g;
  }
  private lamp(x: number, z: number, color = 0xffc93c) {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    g.add(cyl(0.08, 0.1, 3.0, 0x1b1e2e, 0, 1.5, 0));
    g.add(sph(0.3, color, 0, 3.15, 0, color));
    const lh = halo(color, 2.4, 0.5); lh.position.y = 3.15; g.add(lh);
    if (this.level.dark) { const l = new THREE.PointLight(color, 10, 13, 1.8); l.position.y = 3.15; g.add(l); }
    this.scene.add(g);
    this.propCollider(x, z, 0.4);
  }
  private pillar(x: number, z: number, color: number, h = 6) {
    const g = new THREE.Group(); g.position.set(x, 0, z);
    g.add(cyl(0.55, 0.65, h, color, 0, h / 2, 0, 12));
    g.add(box(1.5, 0.4, 1.5, color, 0, h + 0.2, 0));
    g.add(box(1.5, 0.4, 1.5, color, 0, 0.2, 0));
    this.scene.add(g);
    this.propCollider(x, z, 0.85);
  }


  /** Guirlande lumineuse entre deux points (ampoules instanciées + halos). */
  private stringLights(from: THREE.Vector3, to: THREE.Vector3, sag = 1.6) {
    const cols = [0xffc93c, 0xec4899, 0x22d3ee, 0x22c55e, 0xef4444];
    const dist = from.distanceTo(to);
    const n = Math.max(6, Math.floor(dist / 1.35));
    const bulbs = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.11, 12, 10),
      new THREE.MeshStandardMaterial({ roughness: 0.3, emissive: 0xffffff, emissiveIntensity: 1.15 }),
      n,
    );
    const m4 = new THREE.Matrix4();
    const linePts: THREE.Vector3[] = [];
    for (let i = 0; i < n; i++) {
      const f = i / (n - 1);
      const pos = from.clone().lerp(to, f);
      pos.y -= Math.sin(f * Math.PI) * sag;
      linePts.push(pos.clone());
      m4.makeTranslation(pos.x, pos.y - 0.16, pos.z);
      bulbs.setMatrixAt(i, m4);
      bulbs.setColorAt(i, new THREE.Color(cols[i % cols.length]!));
      if (i % 3 === 0) {
        const h = halo(cols[i % cols.length]!, 0.8, 0.34);
        h.position.set(pos.x, pos.y - 0.16, pos.z);
        this.fxGroup.add(h);
      }
    }
    bulbs.instanceMatrix.needsUpdate = true;
    if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;
    this.fxGroup.add(bulbs);
    const line = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(linePts),
      new THREE.LineBasicMaterial({ color: 0x1b1e2e, transparent: true, opacity: 0.75 }),
    );
    this.fxGroup.add(line);
  }
  private perimeterLights(cx: number, cz: number, radius: number, height: number, segments = 8) {
    for (let i = 0; i < segments; i++) {
      const a1 = (i / segments) * Math.PI * 2, a2 = ((i + 1) / segments) * Math.PI * 2;
      this.stringLights(
        new THREE.Vector3(cx + Math.sin(a1) * radius, height, cz + Math.cos(a1) * radius),
        new THREE.Vector3(cx + Math.sin(a2) * radius, height, cz + Math.cos(a2) * radius),
        1.1,
      );
    }
  }
  /** Fanions triangulaires qui ondulent. */
  private bunting(from: THREE.Vector3, to: THREE.Vector3) {
    const cols = [0xd7263d, 0xffc93c, 0x22d3ee, 0xec4899, 0x22c55e, 0x2563eb];
    const n = Math.max(8, Math.floor(from.distanceTo(to) / 1.5));
    const shape = new THREE.Shape();
    shape.moveTo(-0.42, 0); shape.lineTo(0.42, 0); shape.lineTo(0, -0.95); shape.closePath();
    const geo = new THREE.ShapeGeometry(shape);
    for (let i = 0; i < n; i++) {
      const f = (i + 0.5) / n;
      const pos = from.clone().lerp(to, f);
      pos.y -= Math.sin(f * Math.PI) * 1.2;
      const flag = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: cols[i % cols.length]!, roughness: 0.75, side: THREE.DoubleSide }));
      flag.position.copy(pos);
      flag.rotation.y = Math.atan2(to.x - from.x, to.z - from.z) + Math.PI / 2;
      flag.castShadow = true;
      this.scene.add(flag);
      const ph = i * 0.7;
      this.animated.push({ obj: flag, fn: (t) => { flag.rotation.x = Math.sin(t * 2.6 + ph) * 0.32; } });
    }
  }
  private balloons(cx: number, cz: number, n: number, rnd: () => number, spread = 16) {
    const cols = [0xd7263d, 0xffc93c, 0x22d3ee, 0xec4899, 0xa855f7, 0x22c55e];
    for (let i = 0; i < n; i++) {
      const g = new THREE.Group();
      const bx = cx + (rnd() - 0.5) * spread * 2, bz = cz + (rnd() - 0.5) * spread * 2;
      const by = 6.5 + rnd() * 5;
      g.position.set(bx, by, bz);
      const bodyB = sph(0.72, cols[i % cols.length]!, 0, 0, 0);
      bodyB.scale.y = 1.18;
      (bodyB.material as THREE.MeshStandardMaterial) = new THREE.MeshStandardMaterial({
        color: cols[i % cols.length]!, roughness: 0.22, metalness: 0.05, envMapIntensity: 1.1,
      });
      g.add(bodyB);
      g.add(cone(0.13, 0.24, cols[i % cols.length]!, 0, -0.92, 0));
      const string = cyl(0.012, 0.012, 2.6, 0xffffff, 0, -2.3, 0, 6);
      string.castShadow = false;
      g.add(string);
      const h = halo(cols[i % cols.length]!, 2.2, 0.2); g.add(h);
      this.scene.add(g);
      const ph = rnd() * 6.28;
      this.animated.push({ obj: g, fn: (t) => {
        g.position.y = by + Math.sin(t * 0.7 + ph) * 0.65;
        g.position.x = bx + Math.sin(t * 0.34 + ph) * 0.9;
        g.rotation.z = Math.sin(t * 0.9 + ph) * 0.1;
      } });
    }
  }
  /** Projecteurs de scène colorés avec cônes volumétriques simulés. */
  private stageSpotlights(x: number, z: number) {
    const defs: [number, number, number][] = [[-9, 0xec4899, -3], [9, 0x22d3ee, 3], [0, 0xffc93c, 0]];
    for (const [off, col, tx] of defs) {
      const spot = new THREE.SpotLight(col, 38, 42, 0.34, 0.8, 1.7);
      spot.position.set(x + off, 11.5, z + 13);
      spot.target.position.set(x + tx, 1, z);
      this.scene.add(spot); this.scene.add(spot.target);
      const src = halo(col, 2.6, 0.65);
      src.position.set(x + off, 11.5, z + 13);
      this.fxGroup.add(src);
    }
  }
  private woodTop(w: number, d: number, x: number, y: number, z: number) {
    const tex = woodTexture();
    tex.repeat.set(w / 4, d / 4);
    const top = new THREE.Mesh(new THREE.PlaneGeometry(w, d),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, envMapIntensity: 0.6 }));
    top.rotation.x = -Math.PI / 2;
    top.position.set(x, y, z);
    top.receiveShadow = true;
    this.scene.add(top);
  }

  private buildWorld() {
    const L = this.level;
    const rnd = seeded(L.id * 77 + 13);
    const S = L.size;
    const isRP = L.goal === "rp";

    // ground
    const groundTex = groundTexture(L.theme, L.groundA, L.groundB, !!L.dark);
    groundTex.repeat.set(isRP ? 16 : 4, isRP ? 16 : 4);
    const glossy = ["tent", "bar", "final", "rp", "spudsy"].includes(L.theme);
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(S * 2 + 30, S * 2 + 30),
      new THREE.MeshStandardMaterial({ map: groundTex, roughness: glossy ? 0.32 : 0.92, metalness: glossy ? 0.08 : 0.0, envMapIntensity: glossy ? 0.9 : 0.35 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = L.hazard === "void" ? -14 : -0.02;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // hazard surfaces
    if (L.hazard === "syrup" || L.hazard === "water") {
      const wm = L.hazard === "syrup" ? waterMaterial(0x92400e, 0xf59e0b) : waterMaterial(0x075985, 0x38bdf8);
      this.waterMats.push(wm);
      const surf = new THREE.Mesh(new THREE.PlaneGeometry(S * 2, S * 1.15), wm);
      surf.rotation.x = -Math.PI / 2; surf.position.set(0, 0.06, -S * 0.18);
      surf.renderOrder = 2;
      this.scene.add(surf);
      this.animated.push({ obj: surf, fn: (t) => { surf.position.y = 0.06 + Math.sin(t * 1.6) * 0.05; } });
    }
    if (L.hazard === "void") {
      for (let i = 0; i < 46; i++) {
        const c = box(0.6 + rnd() * 1.8, 0.6 + rnd() * 1.8, 0.6 + rnd() * 1.8,
          [0x22d3ee, 0xec4899, 0x7c3aed, 0x111128][i % 4]!,
          (rnd() - 0.5) * S * 2.4, -4 + rnd() * 14, (rnd() - 0.5) * S * 2.4);
        c.rotation.set(rnd() * 3, rnd() * 3, 0);
        this.scene.add(c);
        const y0 = c.position.y, ph = rnd() * 6;
        this.animated.push({ obj: c, fn: (t) => { c.position.y = y0 + Math.sin(t * 0.7 + ph) * 0.8; c.rotation.y += 0.003; } });
      }
    }
    // stars in dark sky
    if (L.dark) {
      const n = 500, pos = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        pos[i * 3] = (rnd() - 0.5) * 320; pos[i * 3 + 1] = 25 + rnd() * 90; pos[i * 3 + 2] = (rnd() - 0.5) * 320;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      this.scene.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.7 })));
      const moon = sph(4, 0xfef9c3, -60, 55, -90, 0xfef9c3); moon.castShadow = false;
      this.scene.add(moon);
    }

    // border walls (tent stripes / fence)
    if (!isRP && L.hazard !== "void") {
      const tex = stripesTexture("#d7263d", "#f7f3e8");
      tex.repeat.set(10, 1);
      const wallMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, side: THREE.DoubleSide });
      const mkWall = (w: number, x: number, z: number, ry: number) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, 7), wallMat);
        m.position.set(x, 3.5, z); m.rotation.y = ry; this.scene.add(m);
      };
      mkWall(S * 2 + 4, 0, -S - 2, 0);
      mkWall(S * 2 + 4, 0, S + 2, Math.PI);
      mkWall(S * 2 + 4, -S - 2, 0, Math.PI / 2);
      mkWall(S * 2 + 4, S + 2, 0, -Math.PI / 2);
    }

    this.spawn.set(0, 0, S - 11);
    this.checkpoint.copy(this.spawn);
    this.portalPos.set(0, 0, -S + 6);

    if (isRP) { this.buildRPWorld(rnd); return; }

    // ---- themed props ----
    const scattered = (n: number, fn: (x: number, z: number, i: number) => void, margin = 4) => {
      for (let i = 0; i < n; i++) {
        const x = (rnd() - 0.5) * 2 * (S - margin);
        const z = (rnd() - 0.5) * 2 * (S - margin);
        if (Math.hypot(x - this.spawn.x, z - this.spawn.z) < 6) continue;
        if (Math.hypot(x - this.portalPos.x, z - this.portalPos.z) < 6) continue;
        fn(x, z, i);
      }
    };
    const blockCols = [0xd7263d, 0x2563eb, 0xffc93c, 0x22c55e, 0xec4899, 0x22d3ee];
    switch (L.theme) {
      case "tent": case "final": {
        // stage
        const stage = box(16, 1.0, 8, 0x7c2d12, 0, 0.5, -S + 8); this.scene.add(stage);
        this.addPlatform(0, 1.0, -S + 8, 16, 8, 0x92400e);
        this.couch(-S + 6, 4, 0xd7263d, 0.5); this.couch(S - 6, 2, 0x2563eb, -0.5);
        this.couch(-S + 7, -10, 0xffc93c, 1.2);
        this.slide(S - 7, -12, -0.6, 0xec4899, 5.5);
        this.slide(-S + 7, 12, 2.4, 0x22d3ee, 4.5);
        scattered(10, (x, z, i) => this.toyBlock(x, z, blockCols[i % 6]!, 1.4 + rnd()));
        scattered(5, (x, z) => this.lamp(x, z));
        break;
      }
      case "slide": {
        this.slide(0, -S + 10, 0, 0xec4899, 9);
        scattered(8, (x, z, i) => this.toyBlock(x, z, blockCols[i % 6]!, 1.5));
        scattered(6, (x, z) => this.tree(x, z, 0x92400e, 0x22c55e));
        break;
      }
      case "candy": {
        scattered(9, (x, z) => this.tree(x, z, 0xffffff, [0xec4899, 0x22d3ee, 0xfacc15][Math.floor(rnd() * 3)]!, 1.15));
        scattered(7, (x, z) => {
          const rock = sph(1 + rnd() * 1.4, 0xf9a8d4, x, 0.5, z); rock.scale.y = 0.75; this.scene.add(rock);
          this.propCollider(x, z, 1.4);
        });
        scattered(5, (x, z) => {
          const lol = new THREE.Group(); lol.position.set(x, 0, z);
          lol.add(cyl(0.07, 0.07, 2.6, 0xffffff, 0, 1.3, 0));
          const disc = cyl(0.85, 0.85, 0.16, 0xec4899, 0, 3.0, 0, 24); disc.rotation.x = Math.PI / 2.4; lol.add(disc);
          this.scene.add(lol); this.propCollider(x, z, 0.4);
        });
        break;
      }
      case "manor": case "cave": {
        this.house(0, -S + 2, 0x3b3355, 0x1b1e2e, 0, 1.7);
        scattered(8, (x, z) => this.pillar(x, z, 0x4a4368, 6.5));
        scattered(6, (x, z) => this.lamp(x, z, 0xf59e0b));
        scattered(6, (x, z) => this.tree(x, z, 0x1f2937, 0x14532d, 1.2));
        break;
      }
      case "spudsy": {
        // counter
        const counter = box(12, 1.3, 2, 0xd7263d, 0, 0.65, S - 12); this.scene.add(counter);
        this.propCollider(-3, S - 12, 2.4); this.propCollider(3, S - 12, 2.4);
        const sign = box(10, 1.6, 0.4, 0xffc93c, 0, 4.4, S - 12); this.scene.add(sign);
        this.scene.add(cyl(0.15, 0.15, 3.6, 0x94a3b8, -4.5, 2.4, S - 12));
        this.scene.add(cyl(0.15, 0.15, 3.6, 0x94a3b8, 4.5, 2.4, S - 12));
        break;
      }
      case "school": {
        this.house(0, -S + 3, 0xfde68a, 0xd7263d, 0, 1.8);
        scattered(7, (x, z) => this.tree(x, z, 0x92400e, 0x22c55e));
        scattered(6, (x, z, i) => this.toyBlock(x, z, blockCols[i % 6]!, 1.3));
        break;
      }
      case "bar": {
        const counter = box(13, 1.4, 2.2, 0x171717, 0, 0.7, -S + 9); this.scene.add(counter);
        this.propCollider(0, -S + 9, 3);
        scattered(6, (x, z) => this.table(x, z, 0xe5e5e5));
        scattered(5, (x, z) => this.lamp(x, z, 0xffffff));
        // piano
        const piano = new THREE.Group(); piano.position.set(S - 8, 0, -S + 10); piano.rotation.y = -0.5;
        piano.add(box(3.4, 0.5, 1.8, 0x0a0a0a, 0, 1.0, 0));
        piano.add(box(3.4, 0.18, 0.5, 0xffffff, 0, 1.05, 0.95));
        piano.add(box(0.25, 1.0, 0.25, 0x0a0a0a, -1.4, 0.5, 0.6));
        piano.add(box(0.25, 1.0, 0.25, 0x0a0a0a, 1.4, 0.5, 0.6));
        this.scene.add(piano); this.propCollider(S - 8, -S + 10, 2.0);
        break;
      }
      case "softball": {
        const mound = cyl(2.2, 2.8, 0.5, 0xd6a35c, 0, 0.25, 6, 20); this.scene.add(mound);
        scattered(6, (x, z) => this.tree(x, z, 0x92400e, 0x16a34a));
        break;
      }
      case "paradise": {
        scattered(12, (x, z) => this.tree(x, z, 0x7c4a21, [0x16a34a, 0x22c55e, 0x65a30d][Math.floor(rnd() * 3)]!, 1.1 + rnd() * 0.5));
        scattered(6, (x, z) => {
          const rock = sph(0.9 + rnd(), 0x9ca3af, x, 0.4, z); rock.scale.y = 0.7; this.scene.add(rock);
          this.propCollider(x, z, 1.1);
        });
        break;
      }
      case "president": case "office": {
        const desk = box(7, 1.4, 2.6, 0x7c2d12, 0, 0.7, -S + 10); this.scene.add(desk);
        this.propCollider(0, -S + 10, 3.2);
        this.pillar(-S + 5, -S + 6, 0xe7e5e4, 8); this.pillar(S - 5, -S + 6, 0xe7e5e4, 8);
        this.pillar(-S + 5, S - 6, 0xe7e5e4, 8); this.pillar(S - 5, S - 6, 0xe7e5e4, 8);
        scattered(5, (x, z) => this.lamp(x, z, 0x93c5fd));
        if (L.theme === "office") {
          const door = box(2.2, 4.2, 0.3, 0xd7263d, S - 6, 2.1, -S + 5); this.scene.add(door);
          const door2 = box(2.2, 4.2, 0.3, 0x2563eb, -S + 6, 2.1, -S + 5); this.scene.add(door2);
        }
        break;
      }
      case "lake": {
        scattered(6, (x, z) => this.tree(x, z, 0x92400e, 0x22c55e));
        for (let i = 0; i < 7; i++) {
          const bx = (rnd() - 0.5) * S * 1.5, bz = -S * 0.5 + rnd() * S * 0.7;
          const buoy = new THREE.Group(); buoy.position.set(bx, 0.15, bz);
          buoy.add(cyl(0.7, 0.7, 0.35, i % 2 ? 0xffffff : 0xef4444, 0, 0, 0, 16));
          this.scene.add(buoy);
          const ph = rnd() * 6;
          this.animated.push({ obj: buoy, fn: (t) => { buoy.position.y = 0.15 + Math.sin(t * 2 + ph) * 0.12; } });
        }
        break;
      }
      case "shrimp": {
        break; // houses placed as delivery targets below + a few extra
      }
      case "void": {
        this.addPlatform(0, 0, S - 9, 11, 11, 0x1e1e3f);
        break;
      }
    }

    // ---- festive dressing per theme ----
    if (L.theme === "tent" || L.theme === "final") {
      this.perimeterLights(0, 0, S - 3.5, 7.6, 8);
      this.bunting(new THREE.Vector3(-S + 4, 7.2, -S + 6), new THREE.Vector3(S - 4, 7.2, -S + 6));
      this.bunting(new THREE.Vector3(-S + 5, 7.2, -S + 8), new THREE.Vector3(-S + 5, 7.2, S - 12));
      this.bunting(new THREE.Vector3(S - 5, 7.2, -S + 8), new THREE.Vector3(S - 5, 7.2, S - 12));
      this.balloons(0, -4, L.theme === "final" ? 16 : 10, rnd, S - 7);
      this.stageSpotlights(0, -S + 8);
      this.woodTop(16, 8, 0, 1.02, -S + 8);
    } else if (L.theme === "candy" || L.theme === "shrimp" || L.theme === "school") {
      this.balloons(0, 0, 8, rnd, S - 8);
      this.perimeterLights(0, 0, S - 4, 6.8, 6);
    } else if (L.theme === "spudsy" || L.theme === "bar") {
      this.stringLights(new THREE.Vector3(-S + 4, 6.4, -6), new THREE.Vector3(S - 4, 6.4, -6), 1.8);
      this.stringLights(new THREE.Vector3(-S + 4, 6.4, 8), new THREE.Vector3(S - 4, 6.4, 8), 1.8);
    } else if (L.theme === "lake" || L.theme === "softball" || L.theme === "paradise" || L.theme === "slide") {
      this.bunting(new THREE.Vector3(-S + 4, 6.6, -S + 7), new THREE.Vector3(S - 4, 6.6, -S + 7));
      this.balloons(0, S - 12, 6, rnd, S - 9);
    } else if (L.theme === "manor" || L.theme === "cave") {
      this.stringLights(new THREE.Vector3(-S + 5, 5.6, -S + 12), new THREE.Vector3(S - 5, 5.6, -S + 12), 2.0);
    }

    // ---- platforms & collectible placement ----
    const itemKind = L.id === 4 ? "barrel" : L.id === 6 ? "key" : L.id === 10 ? "book" : L.id === 11 ? "note"
      : L.id === 2 ? "object" : "star";
    const tall = L.tall ?? 1;
    const platSpots: THREE.Vector3[] = [];

    if (L.goal === "reach" || L.hazard === "void" || L.hazard === "syrup" || L.hazard === "water") {
      // winding path of platforms from spawn to portal, rising for parkour
      const steps = L.id === 3 ? 16 : 13;
      let px = 0, pz = S - 12;
      for (let i = 0; i < steps; i++) {
        const f = i / (steps - 1);
        const nx = Math.sin(i * 1.15 + L.id) * (S * 0.55) * (i === steps - 1 ? 0 : 1);
        const nz = (S - 12) + f * (-S + 6 - (S - 12));
        const ny = L.id === 3 ? 0.9 + f * 8.5 : 0.8 + Math.sin(f * Math.PI) * 2.2 * tall;
        const glitch = L.hazard === "void";
        const moving = (L.id === 15 || L.id === 5 || L.id === 18) && i % 4 === 2;
        this.addPlatform(nx, ny, nz, 3.4, 3.4, glitch ? [0x22d3ee, 0xec4899, 0x7c3aed][i % 3]! : L.platform, {
          glitch, phase: i * 0.85,
          moveAxis: moving ? "x" : undefined, moveRange: moving ? 2.4 : 0, moveSpeed: 0.9,
        });
        platSpots.push(new THREE.Vector3(nx, ny, nz));
        px = nx; pz = nz;
      }
      void px; void pz;
      if (L.id === 3) this.portalPos.set(0, 9.4, -S + 6);
      else if (L.hazard === "void") this.portalPos.set(0, platSpots[platSpots.length - 1]!.y, -S + 6);
      else this.portalPos.set(0, 0, -S + 6);
      // checkpoint flag midway
      const mid = platSpots[Math.floor(steps / 2)]!;
      const flag = new THREE.Group(); flag.position.set(mid.x, mid.y, mid.z);
      flag.add(cyl(0.06, 0.06, 2.6, 0xffffff, 0, 1.3, 0));
      flag.add(box(1.1, 0.65, 0.06, 0x22c55e, 0.55, 2.25, 0));
      this.scene.add(flag);
      this.animated.push({ obj: flag, fn: (t) => { flag.rotation.y = Math.sin(t * 2) * 0.25; } });
      (this as unknown as { _midCheckpoint: THREE.Vector3 })._midCheckpoint = mid.clone();
    } else {
      // scattered platform towers for collect levels
      const towers = 6;
      for (let i = 0; i < towers; i++) {
        const a = (i / towers) * Math.PI * 2 + rnd() * 0.7;
        const r = S * (0.35 + rnd() * 0.45);
        const tx = Math.sin(a) * r, tz = Math.cos(a) * r * 0.9;
        const levelsUp = 2 + Math.floor(rnd() * 3);
        for (let k = 0; k < levelsUp; k++) {
          const off = k * 1.6;
          this.addPlatform(tx + Math.sin(a + 1.2) * off, 1.05 * (k + 1), tz + Math.cos(a + 1.2) * off,
            3.2 - k * 0.25, 3.2 - k * 0.25, [L.platform, L.accent, 0x2563eb, 0xec4899][(i + k) % 4]!);
        }
        platSpots.push(new THREE.Vector3(tx + Math.sin(a + 1.2) * (levelsUp - 1) * 1.6, 1.05 * levelsUp, tz + Math.cos(a + 1.2) * (levelsUp - 1) * 1.6));
      }
      // a couple of moving platforms for spice in later levels
      if (L.id >= 13) {
        this.addPlatform(0, 2.2, 0, 3.4, 3.4, L.accent, { moveAxis: "x", moveRange: 6, moveSpeed: 0.55, phase: 0 });
        platSpots.push(new THREE.Vector3(0, 2.2, 0));
      }
    }

    // ---- goal setup ----
    if (L.goal === "collect" || L.goal === "reach" || L.goal === "escape") {
      const n = L.count;
      for (let i = 0; i < n; i++) {
        let p: THREE.Vector3;
        if (i % 2 === 0 && platSpots.length) {
          const s = platSpots[i % platSpots.length]!;
          p = new THREE.Vector3(s.x, s.y + 1.1, s.z);
        } else {
          const a = rnd() * Math.PI * 2, r = 5 + rnd() * (S - 9);
          p = new THREE.Vector3(Math.sin(a) * r, 1.1, Math.cos(a) * r * 0.92);
          if (L.hazard === "void" || L.hazard === "syrup" || L.hazard === "water") {
            const s = platSpots[Math.floor(rnd() * platSpots.length)]!;
            p = new THREE.Vector3(s.x + (rnd() - 0.5), s.y + 1.1, s.z + (rnd() - 0.5));
          }
        }
        const g = buildCollectible(itemKind, L.accent);
        g.position.copy(p);
        this.scene.add(g);
        this.collectibles.push({ group: g, taken: false, baseY: p.y, kind: itemKind });
      }
      this.portalActive = L.goal !== "collect";
    } else if (L.goal === "delivery") {
      this.pickupPos.set(0, 0, L.theme === "spudsy" ? S - 15.5 : S - 10);
      if (L.theme === "shrimp") {
        const stall = box(6, 1.3, 2.4, 0xf97316, 0, 0.65, S - 8); this.scene.add(stall);
        this.propCollider(0, S - 8, 2.6);
        this.pickupPos.set(0, 0, S - 13);
        for (let i = 0; i < 7; i++) {
          const a = (i / 7) * Math.PI * 1.5 - Math.PI * 0.75;
          const hx = Math.sin(a) * (S - 7), hz = -Math.cos(a) * (S - 9) - 2;
          this.house(hx, hz, [0xffe4e6, 0xffedd5, 0xfce7f3][i % 3]!, 0xf97316, Math.atan2(-hx, -hz), 0.92);
          this.deliveryTargets.push(new THREE.Vector3(hx * 0.82, 0, hz * 0.82 + 1));
        }
        scattered(6, (x, z) => this.tree(x, z, 0x92400e, 0xf9a8d4));
      } else {
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * Math.PI * 2 + 0.4;
          const tx = Math.sin(a) * (S - 8), tz = Math.cos(a) * (S - 11) - 3;
          this.table(tx, tz);
          this.deliveryTargets.push(new THREE.Vector3(tx, 0, tz));
        }
        scattered(4, (x, z) => this.lamp(x, z));
      }
      this.spawnPickup();
      this.portalActive = false;
    } else if (L.goal === "switch") {
      const order = SWITCH_ORDERS[L.id] ?? [0, 1, 2, 3, 4];
      const placed: { x: number; z: number; c: number }[] = [];
      // one pad per distinct color needed, duplicated colors get two pads
      const counts = new Map<number, number>();
      order.forEach((c) => counts.set(c, (counts.get(c) ?? 0) + 1));
      let idx = 0;
      counts.forEach((cnt, colorIdx) => {
        for (let k = 0; k < cnt; k++) {
          const a = (idx / order.length) * Math.PI * 2 + rnd() * 0.5;
          const r = S * (0.42 + rnd() * 0.35);
          const x = Math.sin(a) * r, z = Math.cos(a) * r * 0.9;
          placed.push({ x, z, c: colorIdx });
          idx++;
        }
      });
      for (const p of placed) {
        const col = SWITCH_COLORS[p.c]!;
        const g = new THREE.Group(); g.position.set(p.x, 0, p.z);
        g.add(cyl(0.85, 1.0, 0.5, 0x1b1e2e, 0, 0.25, 0, 18));
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85, 0.11, 10, 28), mat(col.hex, 0.35, col.hex));
        ring.rotation.x = Math.PI / 2; ring.position.y = 0.55; g.add(ring);
        const orb = sph(0.34, col.hex, 0, 1.35, 0, col.hex); g.add(orb);
        const beam = new THREE.PointLight(col.hex, 6, 9, 1.8); beam.position.y = 1.4; g.add(beam);
        this.scene.add(g);
        this.animated.push({ obj: orb, fn: (t) => { orb.position.y = 1.35 + Math.sin(t * 2.4 + p.x) * 0.16; } });
        this.switches.push({ group: g, colorIdx: p.c, ring, lit: false });
      }
      this.portalActive = false;
    } else if (L.goal === "target") {
      this.pickupPos.set(0, 0, 9);
      this.spawnPickup("ball");
      for (let i = 0; i < L.count; i++) {
        const a = -0.9 + (i / (L.count - 1)) * 1.8;
        const tx = Math.sin(a) * (S - 7), tz = -Math.cos(a) * (S - 8);
        const g = new THREE.Group(); g.position.set(tx, 0, tz);
        g.add(cyl(0.14, 0.18, 2.2, 0x7c2d12, 0, 1.1, 0));
        const ring1 = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.17, 10, 30), mat(0xef4444, 0.4, 0xef4444));
        ring1.position.y = 2.9; g.add(ring1);
        const ring2 = new THREE.Mesh(new THREE.TorusGeometry(0.55, 0.14, 10, 26), mat(0xffffff, 0.4));
        ring2.position.y = 2.9; g.add(ring2);
        g.add(sph(0.24, 0xffc93c, 0, 2.9, 0, 0xffc93c));
        g.lookAt(0, 0, 9);
        this.scene.add(g);
        this.targets.push({ group: g, hit: false });
      }
      this.portalActive = false;
    } else if (L.goal === "photo") {
      for (let i = 0; i < L.count; i++) {
        const a = rnd() * Math.PI * 2, r = 7 + rnd() * (S - 12);
        const g = buildAnimal(i);
        g.position.set(Math.sin(a) * r, 0, Math.cos(a) * r * 0.9);
        this.scene.add(g);
        this.animals.push({ group: g, taken: false, a: rnd() * 6.28, seed: rnd() * 10 });
      }
      this.portalActive = false;
    }

    // portal
    this.buildPortal(this.portalPos);
    // enemies
    for (let i = 0; i < L.enemies; i++) {
      const g = buildEnemy(L.enemyKind, i);
      const a = (i / Math.max(1, L.enemies)) * Math.PI * 2 + 1;
      g.position.set(Math.sin(a) * (S * 0.55), 0, Math.cos(a) * (S * 0.5) - 4);
      this.scene.add(g);
      this.enemies.push({ group: g, speed: L.enemySpeed * (0.9 + rnd() * 0.25), wanderA: rnd() * 6.28, seed: rnd() * 10 });
    }
    // Caine stands near spawn in campaign levels
    this.caine.group.position.set(3.2, 0.25, this.spawn.z - 3);
    this.caine.group.rotation.y = Math.PI + 0.4;
  }

  private buildPortal(p: THREE.Vector3) {
    const g = new THREE.Group(); g.position.copy(p);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.9, 0.22, 12, 36), mat(0xffc93c, 0.3, 0xffc93c));
    ring.position.y = 2.1; g.add(ring);
    const inner = new THREE.Mesh(new THREE.CircleGeometry(1.75, 32),
      new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.45, side: THREE.DoubleSide }));
    inner.position.y = 2.1; g.add(inner);
    g.add(box(0.4, 0.5, 0.4, 0xd7263d, -1.9, 0.25, 0));
    g.add(box(0.4, 0.5, 0.4, 0xd7263d, 1.9, 0.25, 0));
    const light = new THREE.PointLight(0xffc93c, 22, 16, 1.7); light.position.y = 2.2; g.add(light);
    const ph = halo(0xffc93c, 6.4, 0.4); ph.position.y = 2.1; g.add(ph);
    const pn = 90, ppos = new Float32Array(pn * 3);
    for (let i = 0; i < pn; i++) {
      const a = (i / pn) * Math.PI * 6;
      const r = 0.35 + (i / pn) * 1.65;
      ppos[i * 3] = Math.cos(a) * r;
      ppos[i * 3 + 1] = 2.1 + Math.sin(a) * r;
      ppos[i * 3 + 2] = (Math.sin(i * 3.7)) * 0.22;
    }
    const pgeo = new THREE.BufferGeometry();
    pgeo.setAttribute("position", new THREE.BufferAttribute(ppos, 3));
    const spiral = new THREE.Points(pgeo, new THREE.PointsMaterial({
      map: glowTexture(), color: 0x7dd3fc, size: 0.2, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    g.add(spiral);
    this.scene.add(g);
    this.animated.push({ obj: spiral, fn: (t) => { spiral.rotation.z = -t * 1.7; } });
    this.portal = g;
    this.animated.push({ obj: g, fn: (t) => {
      ring.rotation.z = t * 0.8;
      inner.material.opacity = this.portalActive ? 0.5 + Math.sin(t * 4) * 0.2 : 0.12;
      (ring.material as THREE.MeshStandardMaterial).emissiveIntensity = this.portalActive ? 0.9 : 0.15;
      g.position.y = p.y + Math.sin(t * 1.8) * 0.12;
    } });
  }

  private spawnPickup(kind = "box") {
    if (this.pickupMesh) { this.scene.remove(this.pickupMesh); this.pickupMesh = null; }
    const g = new THREE.Group();
    g.position.set(this.pickupPos.x, 1.0, this.pickupPos.z);
    if (kind === "ball") {
      g.add(sph(0.42, 0xffffff, 0, 0, 0));
      const seam = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.045, 8, 24), mat(0xef4444, 0.5));
      g.add(seam);
    } else {
      g.add(box(0.75, 0.6, 0.75, 0xffc93c));
      g.add(box(0.8, 0.16, 0.8, 0xd7263d, 0, 0.36, 0));
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.07, 8, 28), mat(0x22c55e, 0.4, 0x22c55e));
    ring.rotation.x = Math.PI / 2; ring.position.y = -0.85; g.add(ring);
    const l = new THREE.PointLight(0x22c55e, 7, 9, 1.8); g.add(l);
    this.scene.add(g);
    this.pickupMesh = g;
    const baseY = 1.0;
    this.animated.push({ obj: g, fn: (t) => { if (g.parent) { g.position.y = baseY + Math.sin(t * 3) * 0.14; g.rotation.y = t * 1.6; } } });
  }

  private markDeliveryTarget() {
    if (this.targetMarker) { this.scene.remove(this.targetMarker); this.targetMarker = null; }
    const t = this.deliveryTargets[this.deliveryIdx % this.deliveryTargets.length];
    if (!t) return;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.7, 0.13, 10, 34), mat(0x22c55e, 0.35, 0x22c55e));
    ring.rotation.x = Math.PI / 2;
    ring.position.set(t.x, 0.25, t.z);
    this.scene.add(ring);
    this.targetMarker = ring;
    this.animated.push({ obj: ring, fn: (time) => { if (ring.parent) { ring.position.y = 0.25 + Math.sin(time * 3.4) * 0.15; ring.rotation.z = time * 1.4; } } });
  }

  // ---------- RP open world (level 21) ----------
  static ZONES: Record<string, { x: number; z: number; label: string }> = {
    chapiteau: { x: 0, z: 16, label: "le Chapiteau" },
    lac: { x: -42, z: 38, label: "le Lac Numérique" },
    candy: { x: 46, z: 34, label: "Candy Canyon" },
    manoir: { x: -46, z: -34, label: "Mildenhall Manor" },
    spudsy: { x: 0, z: -48, label: "Spudsy's" },
    crevettes: { x: 46, z: -36, label: "Shrimp Town" },
    roue: { x: 30, z: 52, label: "la grande roue" },
    bureau: { x: -30, z: -52, label: "le bureau de Caine" },
    vide: { x: -52, z: 4, label: "le Vide" },
  };

  private buildRPWorld(rnd: () => number) {
    const S = this.level.size;
    this.spawn.set(0, 0, 19);
    this.checkpoint.copy(this.spawn);
    // paths
    const pathMat = new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 0.95 });
    const mkPath = (w: number, d: number, x: number, z: number) => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), pathMat);
      p.rotation.x = -Math.PI / 2; p.position.set(x, 0.03, z); p.receiveShadow = true;
      this.scene.add(p);
    };
    mkPath(7, S * 2, 0, 0); mkPath(S * 2, 7, 0, 0);
    mkPath(6, 60, -42, 10); mkPath(6, 60, 46, 0);

    // --- Chapiteau (center) ---
    const tentTex = stripesTexture("#d7263d", "#f7f3e8"); tentTex.repeat.set(18, 1);
    const tent = new THREE.Mesh(new THREE.CylinderGeometry(17, 17, 9, 36, 1, true, 0.42, Math.PI * 2 - 0.84),
      new THREE.MeshStandardMaterial({ map: tentTex, roughness: 0.85, side: THREE.DoubleSide, transparent: true, opacity: 0.96 }));
    tent.position.set(0, 4.5, -2); this.scene.add(tent);
    const roof = cone(18.5, 7, 0xd7263d, 0, 12.5, -2); roof.castShadow = false; this.scene.add(roof);
    this.scene.add(sph(1.1, 0xffc93c, 0, 16.6, -2, 0xffc93c));
    const stage = box(15, 1.0, 7, 0x7c2d12, 0, 0.5, -10); this.scene.add(stage);
    this.addPlatform(0, 1.0, -10, 15, 7, 0x92400e);
    this.couch(-9, 4, 0xd7263d, 0.6); this.couch(9, 3, 0x2563eb, -0.6); this.couch(-10, -6, 0xffc93c, 1.3);
    this.slide(11, -8, -0.7, 0xec4899, 6);
    this.slide(-12, 10, 2.2, 0x22d3ee, 5);
    const blockCols = [0xd7263d, 0x2563eb, 0xffc93c, 0x22c55e, 0xec4899, 0x22d3ee];
    for (let i = 0; i < 10; i++) {
      const a = rnd() * Math.PI * 2, r = 6 + rnd() * 9;
      this.toyBlock(Math.sin(a) * r, -2 + Math.cos(a) * r, blockCols[i % 6]!, 1.4 + rnd());
    }
    // platform spiral in tent
    for (let i = 0; i < 7; i++) {
      const a = i * 0.85;
      this.addPlatform(Math.sin(a) * 12.5, 1.1 + i * 1.05, -2 + Math.cos(a) * 12.5, 3.2, 3.2, blockCols[i % 6]!);
    }

    // --- Lake (southwest) ---
    const lakeMat = waterMaterial(0x075985, 0x38bdf8);
    this.waterMats.push(lakeMat);
    const lake = new THREE.Mesh(new THREE.CircleGeometry(15, 48), lakeMat);
    lake.rotation.x = -Math.PI / 2; lake.position.set(-42, 0.07, 42); lake.renderOrder = 2; this.scene.add(lake);
    const sand = new THREE.Mesh(new THREE.RingGeometry(14.6, 18.5, 36),
      new THREE.MeshStandardMaterial({ color: 0xfde68a, roughness: 1 }));
    sand.rotation.x = -Math.PI / 2; sand.position.set(-42, 0.04, 42); this.scene.add(sand);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const bx = -42 + Math.sin(a) * 9, bz = 42 + Math.cos(a) * 9;
      const buoy = cyl(0.75, 0.75, 0.4, i % 2 ? 0xffffff : 0xef4444, bx, 0.25, bz, 16);
      this.scene.add(buoy);
      this.animated.push({ obj: buoy, fn: (t) => { buoy.position.y = 0.25 + Math.sin(t * 2 + i) * 0.13; } });
      this.addPlatform(bx, 0.55, bz, 1.9, 1.9, 0x0ea5e9);
    }
    this.tree(-56, 30, 0x92400e, 0x22c55e, 1.3); this.tree(-28, 52, 0x92400e, 0x16a34a, 1.2);
    // beach umbrella
    const umb = new THREE.Group(); umb.position.set(-30, 0, 34);
    umb.add(cyl(0.07, 0.07, 3, 0xffffff, 0, 1.5, 0));
    umb.add(cone(2.4, 1.0, 0xec4899, 0, 3.2, 0));
    this.scene.add(umb);

    // --- Candy Canyon (southeast) ---
    for (let i = 0; i < 9; i++) {
      this.tree(36 + rnd() * 22, 24 + rnd() * 26, 0xffffff, [0xec4899, 0x22d3ee, 0xfacc15][i % 3]!, 1.2);
    }
    for (let i = 0; i < 6; i++) {
      const cliff = box(4 + rnd() * 3, 3 + rnd() * 5, 4 + rnd() * 3, 0xf9a8d4, 38 + rnd() * 24, 1.8, 26 + rnd() * 26);
      this.scene.add(cliff); this.propCollider(cliff.position.x, cliff.position.z, 3);
      this.addPlatform(cliff.position.x, cliff.position.y + (cliff.geometry.parameters.height as number) / 2 + 0.01, cliff.position.z, 4, 4, 0xf472b6);
    }
    const syrupMat = waterMaterial(0x92400e, 0xf59e0b);
    this.waterMats.push(syrupMat);
    const syrup = new THREE.Mesh(new THREE.CircleGeometry(8, 36), syrupMat);
    syrup.rotation.x = -Math.PI / 2; syrup.position.set(48, 0.06, 44); syrup.renderOrder = 2; this.scene.add(syrup);

    // --- Manor (northwest) ---
    this.house(-46, -40, 0x3b3355, 0x1b1e2e, 0.4, 2.1);
    this.pillar(-38, -30, 0x4a4368, 7); this.pillar(-54, -30, 0x4a4368, 7);
    for (let i = 0; i < 6; i++) this.tree(-58 + rnd() * 24, -24 - rnd() * 8, 0x1f2937, 0x14532d, 1.25);
    this.lamp(-40, -28, 0xf59e0b); this.lamp(-52, -28, 0xf59e0b);

    // --- Spudsy's (north) ---
    const sp = this.house(0, -54, 0xffffff, 0xd7263d, 0, 1.9);
    void sp;
    const sign = box(11, 1.8, 0.5, 0xffc93c, 0, 7.6, -49.5); this.scene.add(sign);
    for (let i = 0; i < 5; i++) this.table(-10 + i * 5, -44);
    this.lamp(-8, -42); this.lamp(8, -42);

    // --- Shrimp Town (northeast) ---
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 1.6 - 0.6;
      const hx = 46 + Math.sin(a) * 13, hz = -36 + Math.cos(a) * 11;
      this.house(hx, hz, [0xffe4e6, 0xffedd5, 0xfce7f3][i % 3]!, 0xf97316, Math.atan2(46 - hx, -36 - hz), 0.95);
    }
    const shrimpStatue = buildAnimal(1); shrimpStatue.scale.setScalar(2.6);
    shrimpStatue.position.set(46, 0.4, -36); this.scene.add(shrimpStatue);
    this.propCollider(46, -36, 2.2);

    // --- Ferris wheel (south) ---
    const wheel = new THREE.Group(); wheel.position.set(30, 0, 56);
    const legL = cyl(0.3, 0.4, 13, 0x475569, -4, 6, 0); legL.rotation.z = 0.32; wheel.add(legL);
    const legR = cyl(0.3, 0.4, 13, 0x475569, 4, 6, 0); legR.rotation.z = -0.32; wheel.add(legR);
    const rim = new THREE.Group(); rim.position.y = 12.5; wheel.add(rim);
    const torus = new THREE.Mesh(new THREE.TorusGeometry(9.5, 0.28, 10, 44), mat(0xec4899, 0.4, 0xec4899));
    rim.add(torus);
    const torus2 = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.18, 8, 36), mat(0x22d3ee, 0.4, 0x22d3ee));
    rim.add(torus2);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const cab = box(1.7, 1.5, 1.7, blockCols[i % 6]!, Math.cos(a) * 9.5, Math.sin(a) * 9.5, 0);
      rim.add(cab);
      const spoke = cyl(0.07, 0.07, 9.5, 0xe2e8f0, Math.cos(a) * 4.75, Math.sin(a) * 4.75, 0);
      spoke.rotation.z = a - Math.PI / 2; rim.add(spoke);
    }
    this.scene.add(wheel);
    this.propCollider(30, 56, 3.4);
    this.animated.push({ obj: rim, fn: (t) => { rim.rotation.z = t * 0.14; } });

    // --- Caine's office (northwest-ish) ---
    this.house(-30, -56, 0xc7d2fe, 0x4338ca, 0.3, 1.6);
    const desk = box(6, 1.3, 2.4, 0x7c2d12, -30, 0.65, -48); this.scene.add(desk);
    this.propCollider(-30, -48, 3);
    const redDoor = box(2.2, 4.4, 0.3, 0xd7263d, -24, 2.2, -52); this.scene.add(redDoor);
    const blueDoor = box(2.2, 4.4, 0.3, 0x2563eb, -36, 2.2, -52); this.scene.add(blueDoor);

    // --- The Void (west) ---
    const voidFloor = new THREE.Mesh(new THREE.CircleGeometry(13, 32),
      new THREE.MeshStandardMaterial({ color: 0x0a0a1e, roughness: 1, emissive: 0x1e1b4b, emissiveIntensity: 0.5 }));
    voidFloor.rotation.x = -Math.PI / 2; voidFloor.position.set(-54, 0.05, 4); this.scene.add(voidFloor);
    for (let i = 0; i < 26; i++) {
      const c = box(0.6 + rnd() * 1.7, 0.6 + rnd() * 1.7, 0.6 + rnd() * 1.7,
        [0x22d3ee, 0xec4899, 0x7c3aed, 0x111128][i % 4]!,
        -54 + (rnd() - 0.5) * 24, 1 + rnd() * 11, 4 + (rnd() - 0.5) * 24);
      c.rotation.set(rnd() * 3, rnd() * 3, 0);
      this.scene.add(c);
      const y0 = c.position.y, ph = rnd() * 6;
      this.animated.push({ obj: c, fn: (t) => { c.position.y = y0 + Math.sin(t * 0.8 + ph) * 0.7; c.rotation.y += 0.004; } });
    }
    for (let i = 0; i < 5; i++) {
      this.addPlatform(-46 - i * 3.4, 0.9 + i * 0.95, 4 + Math.sin(i * 1.4) * 4, 3, 3,
        [0x22d3ee, 0xec4899, 0x7c3aed][i % 3]!, { glitch: true, phase: i * 0.9 });
    }

    // --- festive dressing (RP showcase) ---
    this.perimeterLights(0, -2, 16.5, 8.6, 10);
    this.bunting(new THREE.Vector3(-15, 8.2, 13), new THREE.Vector3(15, 8.2, 13));
    this.bunting(new THREE.Vector3(-20, 7.6, -14), new THREE.Vector3(-20, 7.6, 16));
    this.bunting(new THREE.Vector3(20, 7.6, -14), new THREE.Vector3(20, 7.6, 16));
    this.stringLights(new THREE.Vector3(-42, 6.2, 26), new THREE.Vector3(-42, 6.2, 58), 1.6);
    this.stringLights(new THREE.Vector3(34, 6.4, -46), new THREE.Vector3(58, 6.4, -46), 1.6);
    this.stringLights(new THREE.Vector3(-14, 6.6, -42), new THREE.Vector3(14, 6.6, -42), 1.6);
    this.balloons(0, 6, 18, rnd, 30);
    this.balloons(-42, 42, 7, rnd, 13);
    this.balloons(46, -36, 7, rnd, 12);
    this.stageSpotlights(0, -10);
    this.woodTop(15, 7, 0, 1.02, -10);
    // ferris wheel bulbs
    {
      const n = 40;
      const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.17, 10, 8),
        new THREE.MeshStandardMaterial({ emissive: 0xffffff, emissiveIntensity: 1.3, roughness: 0.3 }), n);
      const m4 = new THREE.Matrix4();
      const cols = [0xffc93c, 0xec4899, 0x22d3ee, 0x22c55e];
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        m4.makeTranslation(30 + Math.cos(a) * 9.5, 12.5 + Math.sin(a) * 9.5, 56.45);
        bulbs.setMatrixAt(i, m4);
        bulbs.setColorAt(i, new THREE.Color(cols[i % 4]!));
      }
      bulbs.instanceMatrix.needsUpdate = true;
      if (bulbs.instanceColor) bulbs.instanceColor.needsUpdate = true;
      this.fxGroup.add(bulbs);
    }

    // --- scattered life: gloinks, animals, lamps, trees ---
    for (let i = 0; i < 6; i++) {
      const g = buildEnemy("gloink", i);
      const a = rnd() * Math.PI * 2, r = 14 + rnd() * 30;
      g.position.set(Math.sin(a) * r, 0, Math.cos(a) * r);
      this.scene.add(g);
      this.animals.push({ group: g, taken: false, a: rnd() * 6.28, seed: rnd() * 10 });
    }
    for (let i = 0; i < 5; i++) {
      const g = buildAnimal(i);
      g.position.set((rnd() - 0.5) * 90, 0, (rnd() - 0.5) * 90);
      this.scene.add(g);
      this.animals.push({ group: g, taken: false, a: rnd() * 6.28, seed: rnd() * 10 });
    }
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.31;
      this.lamp(Math.sin(a) * 27, Math.cos(a) * 27);
    }
    for (let i = 0; i < 16; i++) {
      const x = (rnd() - 0.5) * 2 * (S - 6), z = (rnd() - 0.5) * 2 * (S - 6);
      if (Math.hypot(x, z) < 22) continue;
      this.tree(x, z, 0x92400e, [0x22c55e, 0xec4899, 0x16a34a][i % 3]!, 1 + rnd() * 0.4);
    }
    // collectible stars sprinkled for fun
    for (let i = 0; i < 14; i++) {
      const g = buildCollectible("star", 0xffc93c);
      const x = (rnd() - 0.5) * 110, z = (rnd() - 0.5) * 110;
      g.position.set(x, 1.2, z);
      this.scene.add(g);
      this.collectibles.push({ group: g, taken: false, baseY: 1.2, kind: "star" });
    }
    this.portalActive = false;
    this.caine.group.position.set(3.4, 0.3, 15);
  }

  // ---------- public controls ----------
  start() { this.paused = false; this.running = true; this.sfx("click"); }
  pause(v: boolean) {
    this.paused = v;
    if (v) { this.jumpHeld = false; this.sprintHeld = false; }
  }
  setControls(c: ControlSettings) { this.controls = { ...c }; }
  /** Appui sur SAUT : mémorisé brièvement (jump buffering) même en l'air. */
  jump() { this.jumpPress(); }
  jumpPress() {
    if (this.paused || this.finished) return;
    this.jumpHeld = true;
    this.jumpBuffer = 0.15;
  }
  /** Relâchement de SAUT : saut plus court si on relâche tôt. */
  jumpRelease() {
    this.jumpHeld = false;
    if (!this.jumpCutDone && this.vel.y > 3.4) {
      this.vel.y = 3.4;
      this.jumpCutDone = true;
    }
  }
  private doJump() {
    this.vel.y = 9.6;
    this.onGround = false;
    this.groundPlat = null;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.jumpCutDone = !this.jumpHeld;
    this.squash = -0.2;
    this.sfx("jump");
  }
  action() {
    if (this.paused || this.finished) return;
    if (this.level.goal === "target" && this.hasBall) {
      this.hasBall = false;
      const ball = sph(0.34, 0xffffff, this.pos.x, this.pos.y + 1.6, this.pos.z);
      this.scene.add(ball);
      const dir = new THREE.Vector3(Math.sin(this.facing), 0.32, Math.cos(this.facing)).normalize();
      this.projectiles.push({ mesh: ball, vel: dir.multiplyScalar(19), life: 2.2 });
      this.sfx("throw");
      this.say("Et le lancer part... !");
    } else if (this.level.goal === "rp") {
      this.confettiBurst();
      this.sfx("collect");
    }
    this.pushHud();
  }
  teleport(zoneKey: string) {
    const z = CircusGame.ZONES[zoneKey];
    if (!z) return;
    this.pos.set(z.x, 0.2, z.z);
    this.vel.set(0, 0, 0);
    this.moveVel.set(0, 0);
    this.camSnap = true;
    this.checkpoint.copy(this.pos);
    this.caine.group.position.set(z.x + 3, 0.3, z.z - 2);
    this.say(`Nous voici : ${z.label} !`);
    this.confettiBurst();
    this.pushHud();
  }
  dance() { this.danceUntil = this.time + 4.5; this.sfx("win"); }
  setSpeaking(v: boolean) { this.speakingUntil = v ? this.time + 6 : this.time; }
  setNight(v: boolean) {
    this.night = v;
    const sky = v ? 0x0b1026 : this.level.sky;
    this.scene.background = new THREE.Color(sky);
    this.scene.fog = new THREE.Fog(v ? 0x101736 : this.level.fog, 42, 210);
    this.hemi.intensity = v ? 0.46 : 0.68;
    this.sun.intensity = v ? 0.55 : 1.65;
    this.sun.color.set(v ? 0x93c5fd : 0xfff2d9);
    this.rimLight.intensity = v ? 1.2 : 0.55;
    this.scene.environmentIntensity = v ? 0.18 : 0.3;
    this.renderer.toneMappingExposure = v ? 1.2 : 1.04;
    if (this.skyUniforms) {
      this.skyUniforms.topColor.value.set(sky);
      this.skyUniforms.horizonColor.value.set(v ? 0x2a2a5e : this.level.fog).lerp(new THREE.Color(0xffffff), v ? 0.05 : 0.38);
    }
    if (this.starsMat) this.starsMat.opacity = v ? 0.95 : this.level.dark ? 0.95 : 0.16;
  }
  confettiBurst() {
    const n = 420;
    if (this.confetti) { this.scene.remove(this.confetti); this.confetti.geometry.dispose(); }
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    this.confettiVel = new Float32Array(n * 3);
    const cols = [[0.85, 0.15, 0.24], [1, 0.79, 0.24], [0.13, 0.83, 0.93], [0.93, 0.28, 0.6], [0.13, 0.77, 0.37]];
    for (let i = 0; i < n; i++) {
      pos[i * 3] = this.pos.x + (Math.random() - 0.5) * 3;
      pos[i * 3 + 1] = this.pos.y + 3.4 + Math.random() * 2;
      pos[i * 3 + 2] = this.pos.z + (Math.random() - 0.5) * 3;
      const c = cols[i % cols.length]!;
      col[i * 3] = c[0]!; col[i * 3 + 1] = c[1]!; col[i * 3 + 2] = c[2]!;
      this.confettiVel[i * 3] = (Math.random() - 0.5) * 4;
      this.confettiVel[i * 3 + 1] = 1.5 + Math.random() * 3.5;
      this.confettiVel[i * 3 + 2] = (Math.random() - 0.5) * 4;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    this.confetti = new THREE.Points(geo, new THREE.PointsMaterial({ map: glowTexture(), size: 0.3, vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false }));
    this.scene.add(this.confetti);
    this.confettiUntil = this.time + 3.4;
  }
  say(msg: string) { this.message = msg; this.messageUntil = this.time + 3.6; this.pushHud(); }

  private attachPointer() {
    const el = this.renderer.domElement;
    // Multi-touch : chaque doigt a son pointerId. 1 doigt = rotation caméra,
    // 2 doigts = zoom pincé. Le joystick et les boutons sont d'autres éléments,
    // donc aucun contrôle n'en annule un autre.
    const pointers = new Map<number, { x: number; y: number }>();
    let pinchDist = 0;
    const defaultDist = () => (this.level.goal === "rp" ? 11.5 : 9.5);
    el.addEventListener("pointerdown", (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try { el.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchDist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
      }
    });
    el.addEventListener("pointermove", (e) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const dx = e.clientX - prev.x, dy = e.clientY - prev.y;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (pinchDist > 0 && d > 0) {
          const cur = this.camDist > 0 ? this.camDist : defaultDist();
          this.camDist = THREE.MathUtils.clamp(cur * (pinchDist / d), 5.5, 17);
        }
        pinchDist = d;
        this.lastCamInput = this.time;
        return;
      }
      if (pointers.size !== 1) return;
      // sensibilité réglable + micro-zone morte anti-tremblement
      if (Math.abs(dx) + Math.abs(dy) < 0.4) return;
      const s = 0.0052 * this.controls.camSens;
      this.camYaw -= dx * s;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch + dy * s * 0.72, 0.06, 1.18);
      this.lastCamInput = this.time;
    });
    const end = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2) pinchDist = 0;
    };
    el.addEventListener("pointerup", end);
    el.addEventListener("pointercancel", end);
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      const cur = this.camDist > 0 ? this.camDist : defaultDist();
      this.camDist = THREE.MathUtils.clamp(cur + Math.sign(e.deltaY) * 1.1, 5.5, 17);
      this.lastCamInput = this.time;
    }, { passive: false });
  }

  private resetPlayer(p: THREE.Vector3) {
    this.pos.copy(p);
    this.vel.set(0, 0, 0);
    this.moveVel.set(0, 0);
    this.jumpBuffer = 0;
    this.coyote = 0;
    this.camSnap = true;
    this.player.group.position.copy(p);
  }

  private respawn(reason: string) {
    this.sfx("hurt");
    this.resetPlayer(this.checkpoint);
    this.invuln = 1.6;
    this.say(reason);
  }

  private pushHud() {
    const L = this.level;
    this.cb.onHud({
      progress: this.progress,
      total: L.count,
      hearts: this.hearts,
      timeSec: Math.floor(this.elapsed),
      timeLeft: L.timeLimit ? Math.max(0, Math.ceil(L.timeLimit - this.elapsed)) : null,
      message: this.time < this.messageUntil ? this.message : "",
      carrying: this.carrying || this.hasBall,
      zone: this.zone,
      fps: this.fpsDisplay,
      qualityTier: this.tierLabel(),
    });
  }

  private completeObjective() {
    if (!this.portalActive) {
      this.portalActive = true;
      this.say("Objectif atteint ! Rejoins le portail doré !");
      this.sfx("win");
      this.confettiBurst();
    }
  }

  private finish() {
    if (this.finished) return;
    this.finished = true;
    this.sfx("win");
    this.confettiBurst();
    const L = this.level;
    let stars = 1;
    if (this.elapsed <= L.parTime * 1.7) stars = 2;
    if (this.elapsed <= L.parTime && this.hits === 0) stars = 3;
    else if (this.elapsed <= L.parTime * 1.25 && this.hits <= 1) stars = Math.max(stars, 2);
    if (L.goal === "reach") {
      const bonus = this.collectibles.filter((c) => c.taken).length;
      if (bonus >= Math.ceil(L.count * 0.66) && stars < 3) stars = Math.min(3, stars + 1);
    }
    this.cb.onFinish(stars, Math.floor(this.elapsed));
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    try {
      const now = performance.now();
      const rawDt = (now - this.last) / 1000;
      const dt = Math.min(0.05, rawDt);
      this.last = now;
      if (rawDt > 0.001 && rawDt < 0.5) {
        this.fpsEma = this.fpsEma * 0.95 + (1 / rawDt) * 0.05;
        this.fpsDisplay = Math.round(this.fpsEma);
      }
      this.time += dt;
      for (const wm of this.waterMats) wm.uniforms.uTime!.value = this.time;
      this.updateDust(dt);
      this.autoQuality(dt);
      if (!this.paused && !this.finished) this.update(dt);
      else this.idleUpdate(dt);
      this.updateCamera(dt);
      this.composer.render();
    } catch (err) {
      console.error(err);
    }
  };

  private idleUpdate(dt: number) {
    for (const a of this.animated) a.fn(this.time);
    this.animateCharacters(dt, false);
    this.updateConfetti(dt);
  }

  private animateCharacters(dt: number, moving: boolean, speed = 0) {
    const t = this.time;
    this.squash *= Math.pow(0.0018, dt);
    if (Math.abs(this.squash) < 0.002) this.squash = 0;
    const stretch = 1 - this.squash;
    this.player.group.scale.set(1 + this.squash * 0.55, stretch, 1 + this.squash * 0.55);
    // animation synchronisée avec la vitesse réelle : foulée et amplitude
    // grandissent de la marche lente au sprint
    const speedF = THREE.MathUtils.clamp(speed / 10.4, 0, 1);
    if (moving && this.onGround) this.walkCycle += dt * (4.5 + speed * 1.45);
    const amp = 0.3 + speedF * 0.65;
    const sw = moving && this.onGround ? Math.sin(this.walkCycle) * amp : 0;
    const dampLimb = 1 - Math.exp(-dt * 18);
    this.player.armL.rotation.x += (sw - this.player.armL.rotation.x) * dampLimb;
    this.player.armR.rotation.x += (-sw - this.player.armR.rotation.x) * dampLimb;
    this.player.legL.rotation.x += (-sw * 0.95 - this.player.legL.rotation.x) * dampLimb;
    this.player.legR.rotation.x += (sw * 0.95 - this.player.legR.rotation.x) * dampLimb;
    if (!this.onGround) {
      // pose aérienne : bras écartés, jambes légèrement pliées en chute
      const air = 1 - Math.exp(-dt * 9);
      this.player.armL.rotation.z += (0.95 - this.player.armL.rotation.z) * air;
      this.player.armR.rotation.z += (-0.95 - this.player.armR.rotation.z) * air;
      const legPose = this.vel.y > 1 ? -0.35 : 0.3;
      this.player.legL.rotation.x += (legPose - this.player.legL.rotation.x) * air;
      this.player.legR.rotation.x += (-legPose * 0.7 - this.player.legR.rotation.x) * air;
    } else {
      this.player.armL.rotation.z += (0.15 + speedF * 0.12 - this.player.armL.rotation.z) * dampLimb;
      this.player.armR.rotation.z += (-0.15 - speedF * 0.12 - this.player.armR.rotation.z) * dampLimb;
    }
    // inclinaison du corps : penché en avant selon la vitesse,
    // penché dans les virages selon la vitesse de rotation
    const leanDamp = 1 - Math.exp(-dt * 7);
    const targetF = this.onGround ? speedF * 0.22 : THREE.MathUtils.clamp(this.vel.y * 0.012, -0.1, 0.16);
    const targetS = THREE.MathUtils.clamp(-this.turnVel * 0.055 * (0.35 + speedF), -0.3, 0.3);
    this.leanF += (targetF - this.leanF) * leanDamp;
    this.leanS += (targetS - this.leanS) * leanDamp;
    if (this.time >= this.danceUntil) {
      this.player.group.rotation.x = this.leanF;
      this.player.group.rotation.z = this.leanS;
    }
    if (this.time < this.danceUntil) {
      this.player.group.rotation.y += dt * 7;
      this.player.group.position.y = this.pos.y + Math.abs(Math.sin(t * 7)) * 0.45;
      this.caine.group.rotation.y += dt * 5;
      this.caine.group.position.y = 0.3 + Math.abs(Math.sin(t * 7 + 1)) * 0.6;
    }
    // caine float + jaw
    const speaking = this.time < this.speakingUntil;
    this.caine.lower.position.y = -0.28 - (speaking ? Math.abs(Math.sin(t * 13)) * 0.17 : Math.sin(t * 2) * 0.02);
    this.caine.head.rotation.z = Math.sin(t * 1.3) * 0.06;
    this.caine.armL.rotation.x = Math.sin(t * 1.8) * 0.35;
    this.caine.armR.rotation.x = Math.cos(t * 1.6) * 0.3;
    if (this.level.goal !== "rp" && this.time >= this.danceUntil) {
      this.caine.group.position.y = 0.25 + Math.sin(t * 1.7) * 0.16;
      const look = new THREE.Vector3(this.pos.x, 1.4, this.pos.z);
      this.caine.head.lookAt(this.caine.group.worldToLocal(look.clone()));
    }
  }

  private updateCamera(dt: number) {
    const baseDist = this.level.goal === "rp" ? 11.5 : 9.5;
    const dist = this.camDist > 0 ? this.camDist : baseDist;
    // recentrage doux derrière le personnage en course prolongée
    // (désactivable dans les réglages, interrompu dès qu'on touche la caméra)
    const speed = this.moveVel.length();
    if (this.controls.camAutoCenter && !this.paused && speed > 4.5
      && this.time - this.lastCamInput > 2.8 && this.moveTime > 1.6) {
      let diff = this.facing - this.camYaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.camYaw += diff * (1 - Math.exp(-dt * 0.85));
    }
    // champ de vision légèrement élargi en sprint (sensation de vitesse)
    const targetFov = this.sprinting && speed > 7.6 ? 65 : 58;
    if (Math.abs(targetFov - this.fov) > 0.02) {
      this.fov += (targetFov - this.fov) * (1 - Math.exp(-dt * 5));
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }
    const lim = this.level.size + 0.5;
    // cible caméra, contenue dans l'arène pour ne pas traverser les murs
    const desired = new THREE.Vector3(
      THREE.MathUtils.clamp(this.pos.x - Math.sin(this.camYaw) * Math.cos(this.camPitch) * dist, -lim, lim),
      Math.max(this.pos.y + 2.2 + Math.sin(this.camPitch) * dist, 1.35),
      THREE.MathUtils.clamp(this.pos.z - Math.cos(this.camYaw) * Math.cos(this.camPitch) * dist, -lim, lim),
    );
    // rapproche la caméra si un gros obstacle est entre elle et le joueur
    const head = new THREE.Vector3(this.pos.x, this.pos.y + 1.9, this.pos.z);
    for (const c of this.colliders) {
      if (c.r < 1.4) continue;
      const ax = desired.x - head.x, az = desired.z - head.z;
      const len2 = ax * ax + az * az;
      if (len2 < 0.01) continue;
      const tt = THREE.MathUtils.clamp(((c.x - head.x) * ax + (c.z - head.z) * az) / len2, 0, 1);
      const px = head.x + ax * tt, pz = head.z + az * tt;
      if (Math.hypot(c.x - px, c.z - pz) < c.r + 0.4 && tt > 0.15) {
        const pull = Math.max(0.22, tt - 0.12);
        desired.x = head.x + ax * pull;
        desired.z = head.z + az * pull;
        desired.y = Math.max(desired.y, head.y + 1.6);
      }
    }
    if (this.camSnap) {
      this.camPos.copy(desired);
      this.camLook.copy(head);
      this.camSnap = false;
    } else {
      // suivi amorti indépendant du framerate
      const k = 1 - Math.exp(-dt * 8.5);
      this.camPos.lerp(desired, k);
      this.camLook.lerp(head, 1 - Math.exp(-dt * 14));
    }
    this.camera.position.copy(this.camPos);
    this.camera.lookAt(this.camLook);
    // sun follows for shadows in RP
    this.sun.position.set(this.pos.x + 30, 45, this.pos.z + 20);
    this.sun.target.position.copy(this.pos);
    this.sun.target.updateMatrixWorld();
  }

  private updateConfetti(dt: number) {
    if (!this.confetti || !this.confettiVel) return;
    if (this.time > this.confettiUntil) {
      this.scene.remove(this.confetti);
      this.confetti.geometry.dispose();
      this.confetti = null;
      return;
    }
    const attr = this.confetti.geometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < arr.length / 3; i++) {
      this.confettiVel[i * 3 + 1]! -= 5.5 * dt;
      arr[i * 3]! += this.confettiVel[i * 3]! * dt;
      arr[i * 3 + 1]! += this.confettiVel[i * 3 + 1]! * dt;
      arr[i * 3 + 2]! += this.confettiVel[i * 3 + 2]! * dt;
    }
    attr.needsUpdate = true;
  }

  private update(dt: number) {
    const L = this.level;
    this.elapsed += dt;
    if (L.timeLimit && this.elapsed > L.timeLimit && L.goal !== "rp") {
      this.finished = true;
      this.cb.onFail("Temps écoulé ! Caine rembobine le spectacle...");
      return;
    }
    for (const a of this.animated) a.fn(this.time);
    this.updateConfetti(dt);
    if (this.invuln > 0) this.invuln -= dt;

    // platforms movement / glitch
    for (const p of this.platforms) {
      const ox = p.x, oy = p.y, oz = p.z;
      if (p.moveAxis) {
        const off = Math.sin(this.time * (p.moveSpeed ?? 0.8) + (p.phase ?? 0)) * (p.moveRange ?? 2);
        if (p.moveAxis === "x") p.x = p.baseX + off;
        if (p.moveAxis === "y") p.y = p.baseY + off;
        if (p.moveAxis === "z") p.z = p.baseZ + off;
      }
      if (p.glitch) {
        const cyc = (this.time * 0.55 + (p.phase ?? 0)) % 2;
        p.solid = cyc < 1.35;
        const grp = p.mesh as unknown as THREE.Group;
        grp.visible = p.solid || cyc > 1.8;
        grp.traverse((o) => {
          const m = o as THREE.Mesh;
          if (m.material && "transparent" in m.material) {
            (m.material as THREE.MeshStandardMaterial).transparent = !p.solid;
            (m.material as THREE.MeshStandardMaterial).opacity = p.solid ? 1 : 0.35;
          }
        });
      }
      p.dx = p.x - ox; p.dy = p.y - oy; p.dz = p.z - oz;
      (p.mesh as unknown as THREE.Group).position.set(p.x - p.baseX, p.y - p.baseY, p.z - p.baseZ);
    }
    if (this.groundPlat && this.onGround) {
      this.pos.x += this.groundPlat.dx;
      this.pos.y += this.groundPlat.dy;
      this.pos.z += this.groundPlat.dz;
    }

    // ----- entrée : joystick analogique + clavier -----
    let ix = this.joyX * this.controls.joySens, iz = this.joyY * this.controls.joySens;
    let kx = 0, kz = 0;
    if (this.keys.has("z") || this.keys.has("w") || this.keys.has("arrowup")) kz -= 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) kz += 1;
    if (this.keys.has("q") || this.keys.has("a") || this.keys.has("arrowleft")) kx -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) kx += 1;
    if (kx !== 0 || kz !== 0) {
      const kl = Math.hypot(kx, kz); // diagonales normalisées
      ix = kx / kl; iz = kz / kl;
    }
    const rawMag = Math.hypot(ix, iz);
    // zone morte réduite, puis amplitude proportionnelle : petite poussée =
    // marche lente, pleine poussée = course, au-delà = sprint
    const DEAD = 0.09;
    let mag = 0;
    if (rawMag > DEAD) mag = Math.min(1, (rawMag - DEAD) / (1 - DEAD));
    const dirX = rawMag > 0.001 ? ix / rawMag : 0;
    const dirZ = rawMag > 0.001 ? iz / rawMag : 0;
    const shiftSprint = this.keys.has("shift");
    const joyRawMag = Math.hypot(this.joyX, this.joyY);
    const wantSprint = mag > 0.05 && (this.sprintHeld || shiftSprint || (kx === 0 && kz === 0 && joyRawMag >= 0.96));
    this.sprinting = wantSprint;
    const WALK_MAX = 7.4, SPRINT_MAX = 10.6;
    const curve = Math.pow(mag, 1.12); // finesse à basse vitesse
    const targetSpeed = wantSprint
      ? THREE.MathUtils.lerp(WALK_MAX * 0.72, SPRINT_MAX, Math.max(curve, 0.55))
      : curve * WALK_MAX;
    // direction relative à la caméra
    const sin = Math.sin(this.camYaw), cos = Math.cos(this.camYaw);
    const desiredVx = (sin * -dirZ + cos * dirX) * targetSpeed;
    const desiredVz = (cos * -dirZ - sin * dirX) * targetSpeed;
    // accélération / décélération progressives (contrôle aérien réduit mais réel)
    const curSpeed = this.moveVel.length();
    const accelerating = targetSpeed > curSpeed + 0.05;
    const accel = this.onGround ? (accelerating ? 34 : 44) : 17;
    const dvx = desiredVx - this.moveVel.x, dvz = desiredVz - this.moveVel.y;
    const dvLen = Math.hypot(dvx, dvz);
    const maxDv = accel * dt;
    if (dvLen > maxDv && dvLen > 0.001) {
      this.moveVel.x += (dvx / dvLen) * maxDv;
      this.moveVel.y += (dvz / dvLen) * maxDv;
    } else {
      this.moveVel.x = desiredVx;
      this.moveVel.y = desiredVz;
    }
    if (mag > 0.05) this.moveTime += dt; else this.moveTime = 0;
    this.pos.x += this.moveVel.x * dt;
    this.pos.z += this.moveVel.y * dt;
    const speedNow = this.moveVel.length();
    const moving = speedNow > 0.35;
    // rotation douce vers la direction de déplacement
    this.turnVel *= Math.exp(-dt * 6);
    if (mag > 0.12 && speedNow > 0.6) {
      const target = Math.atan2(desiredVx, desiredVz);
      let diff = target - this.facing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const turn = diff * (1 - Math.exp(-dt * 11));
      this.facing += turn;
      if (dt > 0) this.turnVel = turn / dt;
    }

    // ----- saut : coyote time + jump buffering -----
    if (this.jumpBuffer > 0) this.jumpBuffer -= dt;
    if (this.coyote > 0) this.coyote -= dt;
    if (this.jumpBuffer > 0 && (this.onGround || this.coyote > 0)) this.doJump();

    // gravité : montée un peu flottante au sommet, chute plus franche
    const grav = this.vel.y > 0 ? (this.jumpHeld ? 22.5 : 30) : 31;
    this.vel.y = Math.max(this.vel.y - grav * dt, -26);
    const prevY = this.pos.y;
    const wasGround = this.onGround;
    this.fallSpeed = this.vel.y;
    this.pos.y += this.vel.y * dt;
    this.onGround = false;
    this.groundPlat = null;
    // atterrissage sur plateformes + montée automatique des petites marches
    for (const p of this.platforms) {
      if (!p.solid) continue;
      if (Math.abs(this.pos.x - p.x) <= p.w / 2 + 0.32 && Math.abs(this.pos.z - p.z) <= p.d / 2 + 0.32) {
        const stepUp = wasGround && this.vel.y <= 0.5 && p.y > prevY && p.y - prevY <= 0.58;
        if ((this.vel.y <= 0 && prevY >= p.y - 0.35 && this.pos.y <= p.y) || stepUp) {
          if (!this.onGround || p.y > this.pos.y) {
            this.pos.y = p.y; this.vel.y = 0; this.onGround = true; this.groundPlat = p;
          }
        }
      }
    }
    const hazardGround = L.hazard === "void" || ((L.hazard === "syrup" || L.hazard === "water") && this.pos.z < L.size * 0.42 && this.pos.z > -L.size + 3.5);
    if (!this.onGround && this.pos.y <= 0) {
      if (hazardGround && L.goal !== "rp") {
        this.hits++;
        this.hearts = Math.max(1, this.hearts - 1);
        this.respawn(L.hazard === "void" ? "Le Vide t'a recraché au checkpoint !" : L.hazard === "syrup" ? "Plouf dans le sirop ! Retour au checkpoint." : "Plouf ! Retour au checkpoint.");
      } else {
        this.pos.y = 0; this.vel.y = 0; this.onGround = true;
      }
    }
    if (this.pos.y < -9) {
      this.hits++;
      this.respawn("Le Vide t'a recraché au checkpoint !");
    }

    // atterrissage amorti : écrasement proportionnel à la chute
    if (this.onGround && !wasGround) {
      const impact = THREE.MathUtils.clamp(-this.fallSpeed / 16, 0, 1);
      if (impact > 0.12) this.squash = 0.1 + impact * 0.22;
      // saut bufferisé : repart aussitôt si on a appuyé juste avant de toucher
      if (this.jumpBuffer > 0) this.doJump();
    }
    if (this.onGround) this.coyote = 0.12;
    // limites de l'arène : on glisse le long des murs
    const S = L.size;
    if (this.pos.x < -S - 1) { this.pos.x = -S - 1; if (this.moveVel.x < 0) this.moveVel.x = 0; }
    if (this.pos.x > S + 1) { this.pos.x = S + 1; if (this.moveVel.x > 0) this.moveVel.x = 0; }
    if (this.pos.z < -S - 1) { this.pos.z = -S - 1; if (this.moveVel.y < 0) this.moveVel.y = 0; }
    if (this.pos.z > S + 1) { this.pos.z = S + 1; if (this.moveVel.y > 0) this.moveVel.y = 0; }
    // obstacles : repoussé hors du cercle + composante entrante de la vitesse
    // annulée, donc on glisse le long au lieu de rester collé (2 passes pour
    // les coins entre deux obstacles)
    if (this.pos.y < 2.6) {
      for (let pass = 0; pass < 2; pass++) {
        for (const c of this.colliders) {
          let dx = this.pos.x - c.x, dz = this.pos.z - c.z;
          let d = Math.hypot(dx, dz);
          const minD = c.r + 0.42;
          if (d >= minD) continue;
          if (d < 0.001) { dx = -this.moveVel.x; dz = -this.moveVel.y; d = Math.hypot(dx, dz); if (d < 0.001) { dx = 1; dz = 0; d = 1; } }
          const nx = dx / d, nz = dz / d;
          this.pos.x = c.x + nx * minD;
          this.pos.z = c.z + nz * minD;
          const vn = this.moveVel.x * nx + this.moveVel.y * nz;
          if (vn < 0) { this.moveVel.x -= vn * nx; this.moveVel.y -= vn * nz; }
        }
      }
    }

    this.player.group.position.copy(this.pos);
    if (this.time >= this.danceUntil) this.player.group.rotation.y = this.facing;
    this.player.group.visible = this.invuln <= 0 || Math.floor(this.time * 10) % 2 === 0;
    this.animateCharacters(dt, moving, speedNow);

    // checkpoint midway
    const mid = (this as unknown as { _midCheckpoint?: THREE.Vector3 })._midCheckpoint;
    if (mid && this.pos.distanceTo(mid) < 2.4 && this.checkpoint.distanceTo(mid) > 1) {
      this.checkpoint.copy(mid).y += 0.2;
      this.say("Checkpoint atteint !");
      this.sfx("switch");
    }

    // collectibles
    for (const c of this.collectibles) {
      if (c.taken) continue;
      c.group.rotation.y += dt * 2.6;
      c.group.position.y = c.baseY + Math.sin(this.time * 3 + c.group.position.x) * 0.16;
      const d = Math.hypot(this.pos.x - c.group.position.x, (this.pos.y + 1) - c.group.position.y, this.pos.z - c.group.position.z);
      if (d < 1.45) {
        c.taken = true;
        this.scene.remove(c.group);
        this.sfx("collect");
        if (L.goal === "collect") {
          this.progress++;
          this.say(`${this.progress} / ${L.count} ${L.itemLabel} !`);
          if (this.progress >= L.count) this.completeObjective();
        } else {
          this.say("Bonus ramassé !");
          if (L.goal === "rp") this.confettiBurst();
        }
        this.pushHud();
      }
    }

    // delivery
    if (L.goal === "delivery") {
      if (!this.carrying) {
        const d = Math.hypot(this.pos.x - this.pickupPos.x, this.pos.z - this.pickupPos.z);
        if (d < 2.1) {
          this.carrying = true;
          if (this.pickupMesh) { this.scene.remove(this.pickupMesh); this.pickupMesh = null; }
          this.markDeliveryTarget();
          this.say("Commande en main ! Livre-la à la table qui brille en vert.");
          this.sfx("collect");
          this.pushHud();
        }
      } else {
        const t = this.deliveryTargets[this.deliveryIdx % this.deliveryTargets.length]!;
        const d = Math.hypot(this.pos.x - t.x, this.pos.z - t.z);
        if (d < 2.6) {
          this.carrying = false;
          this.progress++;
          this.deliveryIdx++;
          this.sfx("switch");
          if (this.targetMarker) { this.scene.remove(this.targetMarker); this.targetMarker = null; }
          if (this.progress >= L.count) { this.completeObjective(); }
          else { this.say(`Livraison ${this.progress} / ${L.count} ! Retour au comptoir.`); this.spawnPickup(); }
          this.pushHud();
        }
      }
    }

    // switches
    if (L.goal === "switch") {
      const order = SWITCH_ORDERS[L.id] ?? [];
      for (const sw of this.switches) {
        const d = Math.hypot(this.pos.x - sw.group.position.x, this.pos.z - sw.group.position.z);
        if (d < 1.5 && this.pos.y < 1.6 && !sw.lit) {
          const expected = order[this.switchStep];
          if (sw.colorIdx === expected) {
            sw.lit = true;
            sw.group.position.y = -0.28;
            (sw.ring.material as THREE.MeshStandardMaterial).emissiveIntensity = 1.6;
            this.switchStep++;
            this.progress = this.switchStep;
            this.sfx("switch");
            const next = order[this.switchStep];
            this.say(next !== undefined
              ? `Bien ! Suivant : ${SWITCH_COLORS[next]!.name.toUpperCase()} (${this.switchStep}/${order.length})`
              : "Séquence complète !");
            if (this.switchStep >= order.length) this.completeObjective();
          } else {
            // wrong: reset all
            for (const s2 of this.switches) { s2.lit = false; s2.group.position.y = 0; }
            this.switchStep = 0; this.progress = 0;
            this.hits++;
            this.sfx("hurt");
            this.say(`Mauvais interrupteur ! On recommence : d'abord ${SWITCH_COLORS[order[0]!]!.name.toUpperCase()}.`);
          }
          this.pushHud();
          break;
        }
      }
    }

    // target / softball
    if (L.goal === "target") {
      if (!this.hasBall && this.pickupMesh) {
        const d = Math.hypot(this.pos.x - this.pickupPos.x, this.pos.z - this.pickupPos.z);
        if (d < 2.0) {
          this.hasBall = true;
          this.scene.remove(this.pickupMesh); this.pickupMesh = null;
          this.say("Balle en main ! Vise une cible et appuie sur ACTION.");
          this.sfx("collect");
          this.pushHud();
        }
      }
      for (const pr of [...this.projectiles]) {
        pr.life -= dt;
        pr.vel.y -= 9 * dt;
        pr.mesh.position.addScaledVector(pr.vel, dt);
        let dead = pr.life <= 0 || pr.mesh.position.y < 0.2;
        for (const tg of this.targets) {
          if (tg.hit) continue;
          const center = tg.group.position.clone(); center.y = 2.9;
          if (pr.mesh.position.distanceTo(center) < 1.35) {
            tg.hit = true;
            tg.group.rotation.x = -1.2;
            this.progress++;
            this.sfx("win");
            this.confettiBurst();
            this.say(`Cible touchée ! ${this.progress} / ${L.count}`);
            if (this.progress >= L.count) this.completeObjective();
            dead = true;
            this.pushHud();
            break;
          }
        }
        if (dead) {
          this.scene.remove(pr.mesh);
          this.projectiles = this.projectiles.filter((p) => p !== pr);
          if (!this.hasBall && this.progress < L.count) this.spawnPickup("ball");
        }
      }
    }

    // animals (photo + RP wander)
    for (const an of this.animals) {
      if (an.taken) continue;
      an.a += (Math.sin(this.time * 0.4 + an.seed) * 0.7) * dt;
      const sp = L.goal === "photo" ? 1.5 : 1.1;
      an.group.position.x += Math.sin(an.a) * sp * dt;
      an.group.position.z += Math.cos(an.a) * sp * dt;
      an.group.position.x = THREE.MathUtils.clamp(an.group.position.x, -S + 2, S - 2);
      an.group.position.z = THREE.MathUtils.clamp(an.group.position.z, -S + 2, S - 2);
      an.group.rotation.y = an.a;
      an.group.position.y = Math.abs(Math.sin(this.time * 5 + an.seed)) * 0.14;
      if (L.goal === "photo") {
        const d = Math.hypot(this.pos.x - an.group.position.x, this.pos.z - an.group.position.z);
        if (d < 1.7) {
          an.taken = true;
          this.scene.remove(an.group);
          this.progress++;
          this.sfx("collect");
          this.say(`Photo réussie ! ${this.progress} / ${L.count} animaux.`);
          if (this.progress >= L.count) this.completeObjective();
          this.pushHud();
        }
      }
    }

    // enemies chase
    for (const en of this.enemies) {
      const gp = en.group.position;
      const dx = this.pos.x - gp.x, dz = this.pos.z - gp.z;
      const dist = Math.hypot(dx, dz);
      const aggro = L.enemyKind === "monster" || L.enemyKind === "abstract" ? 60 : 17;
      let mvx = 0, mvz = 0;
      if (dist < aggro && dist > 0.1) {
        mvx = (dx / dist) * en.speed; mvz = (dz / dist) * en.speed;
        en.group.rotation.y = Math.atan2(dx, dz);
      } else {
        en.wanderA += Math.sin(this.time * 0.5 + en.seed) * dt * 1.4;
        mvx = Math.sin(en.wanderA) * en.speed * 0.35;
        mvz = Math.cos(en.wanderA) * en.speed * 0.35;
        en.group.rotation.y = en.wanderA;
      }
      gp.x = THREE.MathUtils.clamp(gp.x + mvx * dt, -S + 1, S - 1);
      gp.z = THREE.MathUtils.clamp(gp.z + mvz * dt, -S + 1, S - 1);
      gp.y = Math.abs(Math.sin(this.time * 6 + en.seed)) * 0.22;
      if (dist < 1.25 && this.invuln <= 0 && Math.abs(this.pos.y - gp.y) < 1.8) {
        this.hearts--;
        this.hits++;
        if (this.hearts <= 0) {
          this.hearts = 3;
          this.elapsed += 10;
          this.respawn("Attrapé ! Caine te renvoie au checkpoint (+10 s).");
        } else {
          this.respawn(L.enemyKind === "gloink" ? "Un Gloink t'a attrapé !" : L.enemyKind === "guard" ? "Le surveillant t'a repéré !" : "Attrapé ! Fuis !");
        }
        this.pushHud();
      }
    }

    // portal
    if (L.goal !== "rp" && this.portal) {
      const d = Math.hypot(this.pos.x - this.portalPos.x, this.pos.z - this.portalPos.z);
      const dy = Math.abs(this.pos.y - this.portalPos.y);
      if (d < 2.1 && dy < 2.6) {
        if (this.portalActive) this.finish();
        else if (this.time > this.messageUntil) this.say("Le portail est éteint : termine d'abord l'objectif !");
      }
    }

    // RP: Caine follows + zone detection
    if (L.goal === "rp") {
      const target = new THREE.Vector3(
        this.pos.x - Math.sin(this.facing) * 3.4 + 1.6,
        0.3 + Math.sin(this.time * 1.7) * 0.18,
        this.pos.z - Math.cos(this.facing) * 3.4,
      );
      if (this.time >= this.danceUntil) {
        this.caine.group.position.lerp(target, Math.min(1, dt * 2.2));
        const look = new THREE.Vector3(this.pos.x, 1.3, this.pos.z);
        const m = new THREE.Matrix4().lookAt(this.caine.group.position, look, new THREE.Vector3(0, 1, 0));
        const q = new THREE.Quaternion().setFromRotationMatrix(m);
        // lookAt matrix faces -Z toward target; rotate PI so teeth face player
        q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
        this.caine.group.quaternion.slerp(q, Math.min(1, dt * 4));
      }
      let best = "le Chapiteau", bestD = 1e9;
      for (const z of Object.values(CircusGame.ZONES)) {
        const d = Math.hypot(this.pos.x - z.x, this.pos.z - z.z);
        if (d < bestD) { bestD = d; best = z.label; }
      }
      if (best !== this.zone) { this.zone = best; this.pushHud(); }
    }

    this.hudTimer += dt;
    if (this.hudTimer > 0.25) { this.hudTimer = 0; this.pushHud(); }
  }
}
