import * as T from 'three';
import { META, BLOB } from './people.data.ts';
let raw: ArrayBuffer | null = null;
export const unpack = (s: string) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u.buffer; };
const data = () => (raw ??= unpack(BLOB));
export interface Person { joints: Record<string, number[]>; grip: number[]; u: number[]; f: number[]; palmN: number[]; palmY: number[]; palmC: number[]; skin: string; hair: string; brow: string; k: number; race: number[]; pos: Record<string, number> }
export const person = (id: string): Person => META.people[id];
/** Average colour of each hair style, sRGB 0 to 1. */
export const HAIR_TONE: Record<string, number[]> = META.tint;
export const RIG: string[] = META.rig;
export const FACES: string[] = META.faces.names;
const texs = new Map<string, T.Texture>();
/** Textures are embedded, so this works from a double-clicked file with no server. */
export function tex(name: string, srgb = true) {
  let t = texs.get(name); if (t) return t;
  t = new T.TextureLoader().load(META.tex[name]); t.colorSpace = srgb ? T.SRGBColorSpace : T.NoColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = T.RepeatWrapping; texs.set(name, t); return t;
}
/** Every texture decoded up front, so nobody walks on as a silhouette. */
export const loadPeople = (each: (t: T.Texture) => void) => Promise.all(Object.keys(META.tex).map(async (n) => { const t = tex(n, !/N$/.test(n)); for (let i = 0; i < 600 && !(t.image && (t.image as HTMLImageElement).complete !== false && (t.image as HTMLImageElement).width); i++) await new Promise((r) => setTimeout(r, 10)); each(t); }));
/** Shared topology plus this person's own fitted vertex positions. */
export function piece(p: Person, name: string, skip?: (bone: string) => boolean): T.BufferGeometry {
  const a = META.assets[name], B = data(), P = new Int16Array(B, p.pos[name], a.o * 3), src = new Uint16Array(B, a.src, a.n), uv = new Int16Array(B, a.uv, a.n * 2), all = new Uint16Array(B, a.idx, a.i), bi = new Uint8Array(B, a.bi, a.o * 4), bw = new Uint8Array(B, a.bw, a.o * 4);
  const idx = skip ? all.filter((_, i) => { const t = i - (i % 3); return ![0, 1, 2].every((c) => skip(RIG[bi[src[all[t + c]] * 4]])); }) : all;
  const smooth = (P: ArrayLike<number>) => {
  const N = new Float32Array(a.o * 3); // smooth across texture seams
  for (let i = 0; i < idx.length; i += 3) { const [q, r, s] = [src[idx[i]] * 3, src[idx[i + 1]] * 3, src[idx[i + 2]] * 3], ax = P[r] - P[q], ay = P[r + 1] - P[q + 1], az = P[r + 2] - P[q + 2], bx = P[s] - P[q], by = P[s + 1] - P[q + 1], bz = P[s + 2] - P[q + 2], x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx; for (const k of [q, r, s]) { N[k] += x; N[k + 1] += y; N[k + 2] += z; } }
  for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  return N; };
  const N = smooth(P);
  const pos = new Float32Array(a.n * 3), nor = new Float32Array(a.n * 3), UV = new Float32Array(a.n * 2), si = new Uint8Array(a.n * 4), sw = new Float32Array(a.n * 4);
  for (let i = 0; i < a.n; i++) { const s = src[i]; for (let c = 0; c < 3; c++) { pos[i * 3 + c] = P[s * 3 + c] / 16000; nor[i * 3 + c] = N[s * 3 + c]; } for (let c = 0; c < 4; c++) { si[i * 4 + c] = bi[s * 4 + c]; sw[i * 4 + c] = bw[s * 4 + c] / 255; } UV[i * 2] = uv[i * 2] / 16384; UV[i * 2 + 1] = uv[i * 2 + 1] / 16384; }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.setAttribute('uv', new T.BufferAttribute(UV, 2)); g.setAttribute('skinIndex', new T.BufferAttribute(si, 4)); g.setAttribute('skinWeight', new T.BufferAttribute(sw, 4)); g.setIndex(new T.BufferAttribute(idx, 1));
  const f = META.faces.parts[name]; if (!f) return g;
  // Expressions: shared shape changes, mixed by ancestry and scaled to this head.
  const ids = new Uint16Array(B, f.ids, f.n), D = new Int8Array(B, f.d, 3 * FACES.length * f.n * 3), W = p.race; g.morphTargetsRelative = true; const mp: T.BufferAttribute[] = [], mn: T.BufferAttribute[] = [];
  FACES.forEach((_, m) => {
    const d = new Float32Array(a.o * 3), sc = META.faces.scale[m] * p.k; for (let r = 0; r < 3; r++) if (W[r]) for (let i = 0; i < f.n; i++) for (let c = 0; c < 3; c++) d[ids[i] * 3 + c] += D[((r * FACES.length + m) * f.n + i) * 3 + c] * sc * W[r];
    const Q = Float32Array.from(P, (v, i) => v + d[i] * 16000), M = smooth(Q), dp = new Float32Array(a.n * 3), dn = new Float32Array(a.n * 3);
    for (let i = 0; i < a.n; i++) for (let c = 0; c < 3; c++) { const s = src[i] * 3 + c; dp[i * 3 + c] = d[s]; dn[i * 3 + c] = M[s] - N[s]; } mp.push(new T.BufferAttribute(dp, 3)); mn.push(new T.BufferAttribute(dn, 3));
  });
  g.morphAttributes.position = mp; g.morphAttributes.normal = mn; return g;
}
/** Shirt print: a planar front/back projection in uv, with the garment's own unwrap kept in uv1 for its normal map. */
export function printUV(g: T.BufferGeometry): T.BufferGeometry {
  const idx = g.index!.array, p = g.attributes.position as T.BufferAttribute, nr = g.attributes.normal as T.BufferAttribute; g.computeBoundingBox(); const bb = g.boundingBox!, y0 = bb.min.y, yh = bb.max.y - y0, map = new Map<number, number>(), src: number[] = [], out: number[] = [], uv: number[] = [];
  const add = (i: number, b: number) => { const k = i * 2 + b; let j = map.get(k); if (j === undefined) { j = src.length; map.set(k, j); src.push(i); const x = p.getX(i); uv.push(b ? 0.5 + (x / 1.0 + 0.5) * 0.5 : (-x / 1.0 + 0.5) * 0.5, (p.getY(i) - y0) / yh); } return j; };
  for (let i = 0; i < idx.length; i += 3) { const b = nr.getZ(idx[i]) + nr.getZ(idx[i + 1]) + nr.getZ(idx[i + 2]) > 0 ? 1 : 0; out.push(add(idx[i], b), add(idx[i + 1], b), add(idx[i + 2], b)); }
  const r = new T.BufferGeometry(); for (const [k, a] of Object.entries(g.attributes)) { const A = a as T.BufferAttribute, s = A.itemSize, d = new (A.array.constructor as any)(src.length * s); src.forEach((q, j) => { for (let c = 0; c < s; c++) d[j * s + c] = A.array[q * s + c]; }); r.setAttribute(k === 'uv' ? 'uv1' : k, new T.BufferAttribute(d, s, A.normalized)); }
  r.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); r.setIndex(out); return r;
}
