import { type V3, v3, copy, cross, dot, len, clamp } from './vec.ts';

// ITTF dimensions, SI units. x across the table, y up, z along it. Net at z = 0.
export const G = 9.81;
export const R = 0.02;            // 40 mm ball
export const MASS = 0.0027;       // 2.7 g
export const TABLE_Y = 0.76;
export const HALF_L = 1.37;
export const HALF_W = 0.7625;
export const NET_H = 0.1525;
export const NET_TOP = TABLE_Y + NET_H;
export const NET_HALF = 0.915;    // net overhangs each side line by 15.25 cm
const TABLE_THICK = 0.03;
const AERO = (0.5 * 1.204 * Math.PI * R * R) / MASS;

export interface Ball { p: V3; v: V3; w: V3 }   // position, velocity, spin (rad/s)
export const cloneBall = (b: Ball): Ball => ({ p: copy(b.p), v: copy(b.v), w: copy(b.w) });

/** Drag plus Magnus lift. Both coefficients depend on the spin ratio S = r*omega/v. */
export function accel(v: V3, w: V3): V3 {
  const s = Math.hypot(v.x, v.y, v.z);
  if (s < 1e-6) return v3(0, -G, 0);
  const cx = w.y * v.z - w.z * v.y, cy = w.z * v.x - w.x * v.z, cz = w.x * v.y - w.y * v.x;
  const c = Math.hypot(cx, cy, cz);
  const S = (R * c) / (s * s);
  const cd = 0.42 + 0.08 * Math.min(S, 1.5);
  const d = -AERO * cd * s;
  let l = 0;
  if (c > 1e-6) l = (AERO * (S / (1.15 + 2.1 * S)) * s * s) / c;
  return { x: d * v.x + l * cx, y: d * v.y + l * cy - G, z: d * v.z + l * cz };
}

export function integrate(b: Ball, dt: number) {
  const a1 = accel(b.v, b.w);
  const vm = { x: b.v.x + a1.x * dt * 0.5, y: b.v.y + a1.y * dt * 0.5, z: b.v.z + a1.z * dt * 0.5 };
  const a2 = accel(vm, b.w);
  b.p.x += vm.x * dt; b.p.y += vm.y * dt; b.p.z += vm.z * dt;
  b.v.x += a2.x * dt; b.v.y += a2.y * dt; b.v.z += a2.z * dt;
  const k = 1 - 0.12 * dt; // spin decays slowly in the air
  b.w.x *= k; b.w.y *= k; b.w.z *= k;
}

/**
 * Impulse collision of a hollow sphere with a surface.
 * tang = 0.4 is pure rolling (table). A grippy rubber stores and returns tangential energy, so tang > 0.4.
 */
export function collide(b: { v: V3; w: V3 }, n: V3, surf: V3, e: number, mu: number, tang: number, soft = 1): number {
  const rx = b.v.x - surf.x, ry = b.v.y - surf.y, rz = b.v.z - surf.z;
  const vn = rx * n.x + ry * n.y + rz * n.z;
  if (vn >= 0) return 0;
  const jn = -(1 + e) * vn * soft;
  const s = cross(b.w, n); // contact point is at -R n
  const ux = rx - vn * n.x - R * s.x, uy = ry - vn * n.y - R * s.y, uz = rz - vn * n.z - R * s.z;
  const u = Math.hypot(ux, uy, uz);
  const a = u > 1e-9 ? Math.min(tang, (mu * jn) / u) : 0;
  const jt = { x: -a * ux, y: -a * uy, z: -a * uz };
  b.v.x += jn * n.x + jt.x; b.v.y += jn * n.y + jt.y; b.v.z += jn * n.z + jt.z;
  const dw = cross(n, jt), k = -1.5 / R;
  b.w.x += k * dw.x; b.w.y += k * dw.y; b.w.z += k * dw.z;
  return -vn;
}

export const tableRestitution = (vn: number) => clamp(0.935 - 0.022 * Math.abs(vn), 0.72, 0.93);
const ZERO = v3();
const UP = v3(0, 1, 0);

export type BallEvent =
  | { type: 'table'; side: 1 | -1; p: V3; vn: number; edge: boolean }
  | { type: 'side'; p: V3 }
  | { type: 'net'; p: V3; cord: boolean; speed: number }
  | { type: 'floor'; p: V3; vn: number };

/** Advance the ball by dt with table, edge, net and floor contact. */
export function stepBall(b: Ball, dt: number, out: BallEvent[], useNet = true) {
  const px = b.p.x, py = b.p.y, pz = b.p.z;
  integrate(b, dt);
  const p = b.p;

  if (useNet && ((pz > 0 && p.z <= 0) || (pz < 0 && p.z >= 0))) {
    const f = pz / (pz - p.z);
    const xc = px + (p.x - px) * f, yc = py + (p.y - py) * f;
    const h = yc - NET_TOP;
    if (Math.abs(xc) < NET_HALF + R && h < R && yc > TABLE_Y - 0.01) {
      const from = pz > 0 ? 1 : -1, sp = len(b.v);
      if (h < -0.006) {
        // Into the mesh: it gives way and swallows nearly all of the pace.
        p.x = xc; p.y = yc; p.z = from * (R + 0.004);
        b.v.z *= -0.09; b.v.x *= 0.35; b.v.y *= 0.35;
        b.w.x *= 0.25; b.w.y *= 0.25; b.w.z *= 0.25;
        out.push({ type: 'net', p: copy(p), cord: false, speed: sp });
      } else {
        const ny = clamp(h / R, 0.05, 1), nz = from * Math.sqrt(1 - ny * ny);
        collide(b, { x: 0, y: ny, z: nz }, ZERO, 0.35, 0.18, 0.4, 0.62); // the cord flexes
        if (b.v.z * from < 0) { p.x = xc; p.y = Math.max(yc, NET_TOP + R * 0.9); p.z = -from * 1e-4; }
        else { p.x = xc; p.y = yc; p.z = from * R * 0.7; }
        out.push({ type: 'net', p: copy(p), cord: true, speed: sp });
      }
    }
  }

  if (p.y < TABLE_Y + R && p.y > TABLE_Y - TABLE_THICK - R) {
    const ax = Math.abs(p.x), az = Math.abs(p.z);
    if (ax <= HALF_W && az <= HALF_L) {
      if (b.v.y < 0 && py >= TABLE_Y + R * 0.2) {
        const f = clamp((py - TABLE_Y - R) / (py - p.y || 1), 0, 1);
        p.x = px + (p.x - px) * f; p.z = pz + (p.z - pz) * f; p.y = TABLE_Y + R;
        const vn = b.v.y;
        collide(b, UP, ZERO, tableRestitution(vn), 0.25, 0.4);
        const rem = (1 - f) * dt;
        p.x += b.v.x * rem; p.y += b.v.y * rem; p.z += b.v.z * rem;
        out.push({ type: 'table', side: pz >= 0 ? 1 : -1, p: v3(p.x, TABLE_Y, p.z), vn: -vn, edge: false });
      } else if (b.v.y > 0 && py < TABLE_Y - TABLE_THICK) {
        p.y = TABLE_Y - TABLE_THICK - R; b.v.y *= -0.5;
        out.push({ type: 'side', p: copy(p) });
      }
    } else if (ax < HALF_W + R && az < HALF_L + R) {
      const c = v3(clamp(p.x, -HALF_W, HALF_W), clamp(p.y, TABLE_Y - TABLE_THICK, TABLE_Y), clamp(p.z, -HALF_L, HALF_L));
      const d = v3(p.x - c.x, p.y - c.y, p.z - c.z), dl = len(d);
      if (dl < R && dl > 1e-9) {
        const n = v3(d.x / dl, d.y / dl, d.z / dl);
        const vn = dot(b.v, n);
        if (vn < 0) {
          const good = p.y >= TABLE_Y; // top edge is in, the side of the table is not
          collide(b, n, ZERO, 0.8, 0.25, 0.4);
          p.x = c.x + n.x * R; p.y = c.y + n.y * R; p.z = c.z + n.z * R;
          out.push(good ? { type: 'table', side: p.z >= 0 ? 1 : -1, p: c, vn: -vn, edge: true } : { type: 'side', p: copy(p) });
        }
      }
    }
  }

  if (p.y < R && b.v.y < 0) {
    const vn = b.v.y;
    p.y = R;
    collide(b, UP, ZERO, -vn < 0.3 ? 0 : 0.72, 0.35, 0.4);
    out.push({ type: 'floor', p: copy(p), vn: -vn });
  }
}

export interface Rubber {
  id: string; name: string; note: string;
  e0: number;    // speed: restitution at low impact
  mu: number;    // grip limit
  et: number;    // how much tangential energy the sponge gives back, -1..1
}
/** Impact softens as the sponge bottoms out and the blade recoils. */
export const rubberE = (r: Rubber, vn: number) => clamp(r.e0 - 0.0085 * Math.abs(vn), 0.45, 0.9);

export function racketHit(b: Ball, n: V3, V: V3, r: Rubber): number {
  const vn = (b.v.x - V.x) * n.x + (b.v.y - V.y) * n.y + (b.v.z - V.z) * n.z;
  return collide(b, n, V, rubberE(r, vn), r.mu, 0.4 * (1 + r.et));
}

export interface Sample { t: number; p: V3; v: V3; w: V3 }
export interface Path { t0: number; samples: Sample[]; bounce: number; bouncePos: V3 | null; bounceSide: number; second: boolean }

/** Forward-simulate the flight. bounce is the sample index of the first table contact, -1 if none. */
export function predict(b: Ball, t0: number, maxT = 2.2, useNet = false, skipOwn = 0): Path {
  const s = cloneBall(b), dt = 1 / 1000, ev: BallEvent[] = [];
  const path: Path = { t0, samples: [{ t: t0, p: copy(s.p), v: copy(s.v), w: copy(s.w) }], bounce: -1, bouncePos: null, bounceSide: 0, second: false };
  const N = Math.round(maxT / dt);
  for (let i = 1; i <= N; i++) {
    ev.length = 0;
    stepBall(s, dt, ev, useNet);
    let stop = false;
    for (const e of ev) {
      if (e.type === 'table') {
        if (skipOwn && path.bounce < 0 && e.side === skipOwn) continue; // first bounce of a serve
        if (path.bounce < 0) { path.bounce = path.samples.length; path.bouncePos = e.p; path.bounceSide = e.side; }
        else { path.second = true; stop = true; }
      } else if (e.type === 'floor' || e.type === 'side') stop = true;
    }
    if (i % 4 === 0 || stop) path.samples.push({ t: t0 + i * dt, p: copy(s.p), v: copy(s.v), w: copy(s.w) });
    if (stop) break;
  }
  return path;
}
