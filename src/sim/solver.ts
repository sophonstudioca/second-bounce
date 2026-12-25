import { type V3, v3, copy, add, sub, mul, mad, dot, cross, len, norm, clamp, lerp, lerp3, DEG, TAU } from './vec.ts';
import { type Ball, type Rubber, R, TABLE_Y, HALF_L, NET_TOP, integrate, racketHit, rubberE, stepBall, type BallEvent } from './physics.ts';

// Everything here is in the hitter's local frame: own end +z, hitting toward -z.

export interface Landing { x: number; z: number; t: number; clear: number; ok: boolean }

/** Free flight to table height. clear is the gap between ball and net cord. */
export function fly(p: V3, v: V3, w: V3, dt = 1 / 220): Landing {
  const b: Ball = { p: copy(p), v: copy(v), w: copy(w) };
  let clear = p.z > 0 ? -9 : 9, t = 0;
  const level = TABLE_Y + R;
  for (; t < 3; t += dt) {
    const { x, y, z } = b.p;
    integrate(b, dt);
    if (z > 0 && b.p.z <= 0) { const f = z / (z - b.p.z); clear = y + (b.p.y - y) * f - R - NET_TOP; }
    if (b.v.y < 0 && b.p.y <= level) {
      const f = y > level ? (y - level) / (y - b.p.y) : 0;
      return { x: x + (b.p.x - x) * f, z: z + (b.p.z - z) * f, t: t + f * dt, clear, ok: y > level };
    }
  }
  return { x: b.p.x, z: b.p.z, t, clear, ok: false };
}

const dirOf = (elev: number, head: number): V3 => ({ x: Math.sin(head) * Math.cos(elev), y: Math.sin(elev), z: -Math.cos(head) * Math.cos(elev) });

/** Spin vector for a shot travelling along heading: top > 0 is topspin, side > 0 curves left, both in rad/s. */
export const spinVec = (head: number, top: number, side: number): V3 => ({ x: -top * Math.cos(head), y: side, z: -top * Math.sin(head) });
export const headingTo = (p: V3, tx: number, tz: number) => Math.atan2(tx - p.x, p.z - tz);
/** Components of a spin vector relative to the horizontal direction of travel. */
export function readSpin(v: V3, w: V3) {
  const h = Math.hypot(v.x, v.z) || 1;
  return { top: (w.x * v.z - w.z * v.x) / h / TAU, side: w.y / TAU };
}

export interface Flight { v: V3; land: Landing; speed: number }

/** Launch angle that lands on target at a given speed, taking the lower arc. */
function atSpeed(p: V3, w: V3, tx: number, tz: number, s: number, head0: number): Flight | null {
  const D = Math.hypot(tx - p.x, tz - p.z), ux = (tx - p.x) / D, uz = (tz - p.z) / D;
  const reach = (l: Landing) => (l.ok ? (l.x - p.x) * ux + (l.z - p.z) * uz : -1);
  let head = head0, best: Flight | null = null;
  for (let k = 0; k < 3; k++) {
    let lo = -50 * DEG, hi = NaN;
    for (let e = -45; e <= 55; e += 6) {
      if (reach(fly(p, mul(dirOf(e * DEG, head), s), w)) >= D) { hi = e * DEG; break; }
      lo = e * DEG;
    }
    if (Number.isNaN(hi)) return best;
    for (let i = 0; i < 9; i++) { const m = (lo + hi) / 2; if (reach(fly(p, mul(dirOf(m, head), s), w)) >= D) hi = m; else lo = m; }
    const v = mul(dirOf(hi, head), s), land = fly(p, v, w);
    best = { v, land, speed: s };
    const off = (land.x - p.x) * -uz + (land.z - p.z) * ux; // signed miss, positive to the right
    if (Math.abs(off) < 0.006) break;
    head -= off / D;
  }
  return best;
}

/** Fastest shot up to sMax that lands on target with at least `clear` over the net. Low balls force slower or spinnier shots. */
export function solveFlight(p: V3, w: V3, tx: number, tz: number, sMax: number, clear: number): Flight | null {
  const h = headingTo(p, tx, tz);
  let f = atSpeed(p, w, tx, tz, sMax, h);
  if (f && f.land.clear >= clear) return f;
  let lo = 1.8, hi = sMax, best: Flight | null = null, fall = f;
  for (let i = 0; i < 9; i++) {
    const m = (lo + hi) / 2;
    f = atSpeed(p, w, tx, tz, m, h);
    if (!f) lo = m;
    else { if (!fall || f.land.clear > fall.land.clear) fall = f; if (f.land.clear >= clear) { best = f; lo = m; } else hi = m; }
  }
  return best ?? fall;
}

/** High ball: fixed launch angle, solve for speed. */
export function solveLob(p: V3, w: V3, tx: number, tz: number, elev: number): Flight | null {
  const D = Math.hypot(tx - p.x, tz - p.z), h = headingTo(p, tx, tz);
  let lo = 2, hi = 16;
  for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2, l = fly(p, mul(dirOf(elev, h), m), w); if (Math.hypot(l.x - p.x, l.z - p.z) >= D && l.ok) hi = m; else lo = m; }
  const v = mul(dirOf(elev, h), hi);
  return { v, land: fly(p, v, w), speed: hi };
}

export interface Racket { n: V3; V: V3 }

/** Exact inverse of the racket collision: which face angle and swing turn (v,w) into (v2,w2)? */
export function invertRacket(v: V3, w: V3, v2: V3, w2: V3, r: Rubber): Racket {
  const dv = sub(v2, v), L = len(dv) || 1e-6, d = mul(dv, 1 / L);
  let q = mul(sub(w2, w), -R / 1.5);
  q = mad(q, d, -dot(q, d));
  const Q = len(q), th = Math.min(Math.asin(clamp(Q / L, 0, 0.98)), Math.atan(r.mu * 0.92));
  const a = Q > 1e-9 ? cross(d, mul(q, 1 / Q)) : v3();
  const n = norm(add(mul(d, Math.cos(th)), mul(a, Math.sin(th))));
  const jn = dot(dv, n);
  let e = 0.7;
  for (let i = 0; i < 4; i++) e = rubberE(r, jn / (1 + e));
  const jt = mad(dv, n, -jn), vIn = dot(v, n);
  const vt = add(add(mad(v, n, -vIn), mul(cross(w, n), -R)), mul(jt, 1 / (0.4 * (1 + r.et))));
  return { n, V: add(vt, mul(n, vIn + jn / (1 + e))) };
}

export interface ShotSpec {
  speed: number;          // desired ball speed, m/s
  top: number; side: number; // desired spin, rad/s
  clear: number;          // desired net clearance, m
  passive: number;        // 0 = brush for the desired spin, 1 = let the rubber decide
  lob?: number;           // launch angle for high balls, rad
  swing: [number, number]; // allowed swing elevation, deg
  face: [number, number];  // allowed face elevation, deg
}
export interface Plan extends Racket { v: V3; w: V3; clear: number; speed: number; strain: number; clamped: boolean }

const elevOf = (a: V3) => Math.asin(clamp(a.y / (len(a) || 1), -1, 1)) / DEG;
function setElev(a: V3, deg: number): V3 {
  const L = len(a), h = Math.hypot(a.x, a.z) || 1e-6, c = Math.cos(deg * DEG) * L;
  // A swing whose forward part vanished still travels toward the table.
  const fx = h > 1e-3 ? a.x / h : 0, fz = h > 1e-3 ? a.z / h : -1;
  return { x: fx * c, y: Math.sin(deg * DEG) * L, z: fz * c };
}

/** Choose racket angle and velocity for a stroke, given the incoming ball as the player reads it. */
export function planShot(b: Ball, tx: number, tz: number, s: ShotSpec, vmax: number, r: Rubber): Plan | null {
  const head = headingTo(b.p, tx, tz);
  const want = spinVec(head, s.top, s.side);
  const blend = (q: number, pas: V3) => lerp3(pas, want, q);
  let q = 1 - s.passive, sp = s.speed, n = dirOf(5 * DEG, head), vn = 3, res: Plan | null = null;
  for (let i = 0; i < 12; i++) {
    const t: Ball = { p: b.p, v: copy(b.v), w: copy(b.w) };
    racketHit(t, n, mul(n, Math.max(vn, -2)), r); // what the rubber gives with no brushing
    const w2 = blend(q, t.w);
    const f = s.lob ? solveLob(b.p, w2, tx, tz, s.lob) : solveFlight(b.p, w2, tx, tz, sp, s.clear);
    if (!f) { sp = Math.min(sp * 1.12, 30); continue; }
    const k = invertRacket(b.v, b.w, f.v, w2, r), V = len(k.V);
    n = k.n; vn = dot(k.V, k.n);
    res = { ...k, v: f.v, w: w2, clear: f.land.clear, speed: f.speed, strain: V / vmax, clamped: false };
    if (V <= vmax && (s.passive === 0 || i >= 3)) break;
    if (V > vmax) { q *= 0.86; sp = Math.max(f.speed * 0.95, 3); }
  }
  if (!res) return null;
  if (res.strain > 1) { res.V = mul(res.V, 1 / res.strain); res.clamped = true; }
  // Technique limits: a drive cannot swing straight up, a push cannot close the face.
  const se = elevOf(res.V), ce = clamp(se, s.swing[0], s.swing[1]);
  if (len(res.V) > 1.2 && (Math.abs(ce - se) > 0.5 || res.V.z > 0)) { res.V = setElev(res.V.z > 0 ? v3(res.V.x * 0.3, res.V.y, -0.2) : res.V, ce); res.clamped = true; }
  const fe = elevOf(res.n), cf = clamp(fe, s.face[0], s.face[1]);
  if (Math.abs(cf - fe) > 0.5) { res.n = setElev(res.n, cf); res.clamped = true; }
  return res;
}

/** Serve: own side first, then over the net to the target. Newton on the launch velocity. */
export function solveServe(p: V3, w: V3, z1: number, tx: number, tz: number): { v: V3; clear: number; err: number } | null {
  const run = (v: V3) => {
    const b: Ball = { p: copy(p), v: copy(v), w: copy(w) }, ev: BallEvent[] = [];
    let n = 0, a = 0, clear = -9;
    const dt = 1 / 400;
    for (let t = 0; t < 1.8; t += dt) {
      const { y, z } = b.p; ev.length = 0;
      stepBall(b, dt, ev, false);
      if (z > 0 && b.p.z <= 0) clear = y + (b.p.y - y) * (z / (z - b.p.z)) - R - NET_TOP;
      for (const e of ev) if (e.type === 'table') { n++; if (n === 1) a = e.p.z; else return { a, x: e.p.x, z: e.p.z, clear }; }
      if (b.p.y < TABLE_Y - 0.1) return { a: n ? a : b.p.z, x: b.p.x, z: b.p.z, clear };
    }
    return { a, x: b.p.x, z: b.p.z, clear };
  };
  // Start from a drag-free two-bounce guess.
  const drop = p.y - TABLE_Y - R, vy0 = -0.4;
  const t1 = (vy0 + Math.sqrt(vy0 * vy0 + 19.62 * drop)) / 9.81, up = 0.88 * Math.sqrt(vy0 * vy0 + 19.62 * drop), t2 = (2 * up) / 9.81;
  const vz = Math.min((z1 - p.z) / t1, -2), T = t1 + t2;
  let v = v3((tx - p.x) / T, vy0, Math.max(vz, (tz - p.z) / T * 1.3)), last = run(v), err = 9;
  for (let i = 0; i < 14; i++) {
    const f = [last.a - z1, last.x - tx, last.z - tz];
    err = Math.hypot(f[0], f[1], f[2]);
    if (err < 0.012) break;
    const h = 0.03, J: number[][] = [];
    for (const ax of ['x', 'y', 'z'] as const) { const u = copy(v); u[ax] += h; const g = run(u); J.push([(g.a - last.a) / h, (g.x - last.x) / h, (g.z - last.z) / h]); }
    const det3 = (m: number[][]) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[1][0] * (m[0][1] * m[2][2] - m[0][2] * m[2][1]) + m[2][0] * (m[0][1] * m[1][2] - m[0][2] * m[1][1]);
    const D = det3(J); if (Math.abs(D) < 1e-7) return null;
    const c = (k: number) => { const m = J.map((r) => r.slice()); m[k] = f; return -det3(m) / D; };
    let st = v3(c(0), c(1), c(2)); const L = len(st); if (L > 1.6) st = mul(st, 1.6 / L);
    let k = 1, nx = last, nv = v;
    for (let j = 0; j < 4; j++, k *= 0.5) { nv = mad(v, st, k); nx = run(nv); if (Math.hypot(nx.a - z1, nx.x - tx, nx.z - tz) < err) break; }
    v = nv; last = nx;
  }
  return { v, clear: last.clear, err };
}

export interface ServeSpec { top: number; side: number; long: number; pace?: number } // rad/s, 0 short .. 1 long; pace 0..1 asks for the slowest to the fastest ball that still lands there
export function planServe(b: Ball, tx: number, tz: number, s: ServeSpec, r: Rubber): Plan | null {
  const w = spinVec(headingTo(b.p, tx, tz), s.top, s.side);
  let best: { v: V3; clear: number } | null = null, score = -9;
  if (s.pace !== undefined) {
    const fits: { v: V3; clear: number }[] = []; for (const z1 of [1.27, 1.2, 1.1, 1, 0.88, 0.75, 0.6, 0.48, 0.38, 0.3, 0.24]) { const f = solveServe(b.p, w, z1, tx, tz); if (f && f.err <= 0.05) fits.push(f); }
    const ok = fits.filter((f) => f.clear >= 0.018 && f.clear < 0.32); ok.sort((a, c) => len(a.v) - len(c.v));
    if (ok.length) { const lo = len(ok[0].v), hi = len(ok[ok.length - 1].v), want = lo + (hi - lo) * s.pace; best = ok.reduce((a, c) => (Math.abs(len(c.v) - want) < Math.abs(len(a.v) - want) ? c : a)); } else for (const f of fits) if (!best || f.clear > best.clear) best = f;
  }
  const opts = s.long > 0.5 ? [1.2, 1.1, 1.0, 0.85, 0.7] : [1.1, 0.95, 0.5, 0.38, 0.32, 0.27, 0.22];
  if (s.pace === undefined) for (const z1 of opts) {
    const f = solveServe(b.p, w, z1, tx, tz);
    if (!f || f.err > 0.05) continue;
    const sc = f.clear < 0.022 ? f.clear - 1 : s.long > 0.5 ? len(f.v) * 0.05 - f.clear * 0.3 : -Math.abs(f.clear - 0.035) * 1.5 - len(f.v) * 0.03;
    if (sc > score) { score = sc; best = f; }
  }
  if (!best) return null;
  const k = invertRacket(b.v, b.w, best.v, w, r);
  return { ...k, v: best.v, w, clear: best.clear, speed: len(best.v), strain: len(k.V) / 14, clamped: false };
}
export { HALF_L, lerp };
