export interface V3 { x: number; y: number; z: number }
export const v3 = (x = 0, y = 0, z = 0): V3 => ({ x, y, z });
export const copy = (a: V3): V3 => ({ x: a.x, y: a.y, z: a.z });
export const add = (a: V3, b: V3): V3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const sub = (a: V3, b: V3): V3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const mul = (a: V3, s: number): V3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const mad = (a: V3, b: V3, s: number): V3 => ({ x: a.x + b.x * s, y: a.y + b.y * s, z: a.z + b.z * s });
export const dot = (a: V3, b: V3) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a: V3, b: V3): V3 => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
export const len = (a: V3) => Math.hypot(a.x, a.y, a.z);
export const norm = (a: V3): V3 => { const l = len(a) || 1; return mul(a, 1 / l); };
export const lerp3 = (a: V3, b: V3, t: number): V3 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t });
export const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const DEG = Math.PI / 180;
export const TAU = Math.PI * 2;

/** Rotate a around unit axis k. */
export function rot(a: V3, k: V3, ang: number): V3 {
  const c = Math.cos(ang), s = Math.sin(ang), d = dot(a, k) * (1 - c), x = cross(k, a);
  return { x: a.x * c + x.x * s + k.x * d, y: a.y * c + x.y * s + k.y * d, z: a.z * c + x.z * s + k.z * d };
}

/** Each player works in a local frame: own end at +z, hitting toward -z. The far side is a half turn about y. */
export const flip = (side: number, a: V3): V3 => (side > 0 ? copy(a) : { x: -a.x, y: a.y, z: -a.z });

/** Small seedable RNG so matches can be replayed in tests. */
export class Rng {
  s: number;
  constructor(seed = 1) { this.s = seed >>> 0 || 1; }
  next() { this.s = (this.s + 0x6d2b79f5) >>> 0; let t = this.s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
  gauss() { return Math.sqrt(-2 * Math.log(this.next() + 1e-12)) * Math.cos(TAU * this.next()); }
  range(a: number, b: number) { return a + (b - a) * this.next(); }
  chance(p: number) { return this.next() < p; }
}
