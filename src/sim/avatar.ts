import { type V3, v3, copy, add, sub, mul, mad, dot, cross, len, norm, clamp, lerp, flip, rot, DEG, TAU, type Rng } from './vec.ts';
import { type Ball, type Path, type Rubber, TABLE_Y, HALF_L, HALF_W, racketHit } from './physics.ts';
import { planShot, readSpin, type Plan } from './solver.ts';
import { STROKES, specFor, type Key, type Stroke } from './strokes.ts';
import { RUBBERS } from './gear.ts';
import type { Profile } from './players.ts';
import { judge, keep, spoil, clean, smooth, type Lift } from './tactics.ts';

/** A swing made by hand: how hard, how much brush, and which way. */
export interface FreeSwing { pace: number; spin: number; side: number; over: number; early: boolean; amount: number; settled: boolean; full?: boolean; lift?: Lift }

/** What a controller (human or AI) asks of a player each tick, in the player's local frame. */
export interface Intent {
  mx: number; mz: number;       // footwork, -1..1
  key: Key | null;              // stroke being prepared
  aimX: number; aimZ: number;   // target on the far half
  side: number;                 // -1..1 sidespin
  now: boolean;                 // strike as early as possible
  effort: number | null;        // null: derived from preparation time
  auto: number;                 // footwork help 0..1
  readAdd: number;              // extra topspin the player wrongly believes in, rev/s
  read: number;                 // share of incoming spin the body adjusts for by itself
  steady: number;               // execution error multiplier
  free: FreeSwing | null;       // mouse swing, read live until contact
  stance: 'F' | 'B' | null;     // the side the player insists on, or null to let the body choose
  sting: number;                // what the ball that came asks on top of the stroke: placement, change of spin, pace
  beaten: string;               // which part of it was the worst
  guard: number;                // how hard an easy ball gets punished, 1 is in full. Less when the controls leave fewer choices
  mercy: number | null;         // a person: the most a hopeless choice can cost, 0..1. null: a computer player
  help: number;                 // with manual footwork: how far the body may step by itself to finish the job, m per ball
}
export const freshIntent = (): Intent => ({ mx: 0, mz: 0, key: null, aimX: 0, aimZ: -0.95, side: 0, now: false, effort: null, auto: 1, readAdd: 0, read: 1, steady: 1, free: null, stance: null, sting: 0, beaten: '', guard: 1, mercy: null, help: 0 });

export interface Contact { t: number; p: V3; v: V3; w: V3; stance: 'F' | 'B'; bx: number; bz: number; q: number; bounceT: number }
export interface ShotInfo {
  by: 1 | -1; stroke: Stroke; stance: 'F' | 'B'; label: string; speed: number; top: number; side: number;
  inTop: number; inSide: number; q: number; charge: number; strain: number; clamped: boolean; timing: string;
  target: V3; p: V3; n: V3; V: V3; t: number; serve: boolean; read: number; height: number; free?: FreeSwing; load?: number; clean?: number; note?: string; good?: boolean;
}
export interface Swing { stroke: Stroke; stance: 'F' | 'B'; t0: number; tc: number; p: V3; n: V3; V: V3; done: boolean; tEnd: number; back: number; fwd: number }

const OFF = { F: { x: 0.52, z: -0.32 }, B: { x: -0.12, z: -0.46 } };
export const MIN_Z = HALF_L + 0.12;

export class Avatar {
  side: 1 | -1; prof: Profile;
  x = 0; z = 2; vx = 0; vz = 0;       // local frame
  stamina = 1;
  intent = freshIntent();
  prepT = -1;                          // when the current stroke was pressed
  plan: Contact | null = null;
  swing: Swing | null = null;
  homeX = -0.25; homeZ = 2.0;
  lastPlanT = -1; seenT = 0;           // the ball is only tracked after seenT
  helpLeft = 0;                        // what is left of that last step for this ball
  weakBall = 1; // how clean the ball coming was hit
  stale = false; // the last ball this player hit was much like the one before
  surprise = 0.35; lastBall: { top: number; x: number; z: number } | null = null; // how unlike the last one the ball coming is, and this player's own last ball
  disguise = 1;                        // how hard the last serve was to read, 1 is usual
  constructor(side: 1 | -1, prof: Profile) { this.side = side; this.prof = prof; this.reset(); }
  get hand() { return this.prof.hand; }
  rubber(st: 'F' | 'B'): Rubber { return RUBBERS[st === 'F' ? this.prof.fhRubber : this.prof.bhRubber]; }
  get baseZ() { return this.prof.style === 'chopper' ? 2.4 : this.prof.style === 'blocker' || this.prof.style === 'hitter' ? 1.8 : 2.0; }
  get vmax() { return (2.5 + 1.9 * this.prof.speed / 100) * (0.85 + 0.15 * this.stamina); }
  reset() { this.homeX = -0.25 * this.hand; this.homeZ = this.baseZ; this.plan = null; this.swing = null; this.prepT = -1; this.lastBall = null; }

  resolve(key: Key, p: V3, w: V3, v: V3): Stroke {
    if (this.intent.free?.full && this.intent.free.lift === 1 && p.z > 2.5 && key !== 'push') return 'lob';
    const short = p.z < 1.28 && p.y < 1.12, top = readSpin(v, w).top;
    if (key === 'drive' && short) return 'flick';
    if (key === 'loop' && p.z < 1.12 && p.y < 1.08) return 'flick';
    if (key === 'push' && (p.z > 2.05 || (p.y < TABLE_Y && p.z > 1.5))) return 'chop';
    if (key === 'block' && (len(v) < 4.4 || top < -8) && p.z < 1.75) return 'drop';
    return key;
  }

  /** Name the stroke a hand-made swing amounts to at this contact point. */
  freeKey(f: FreeSwing, p: V3): Key {
    if (f.full) return f.spin < -0.12 ? 'push' : f.spin > 0.3 ? 'loop' : f.pace < 0.16 && Math.abs(f.side) < 0.2 ? 'block' : p.y > 1.12 && f.pace > 0.62 ? 'smash' : 'drive';
    if (f.amount < 0.03) return 'block';
    if (f.spin < -0.05) return 'push';
    if (f.spin > 0.34 || (f.spin > 0.1 && f.pace < 0.5 && f.spin >= f.pace * 0.6)) return 'loop';
    return p.y > 1.12 && f.pace > 0.7 ? 'smash' : 'drive';
  }

  /** Search the predicted flight for the best place to meet the ball. */
  findContact(path: Path, now: number, key: Key, early: boolean, manual: boolean): Contact | null {
    if (path.bounce < 0 || path.bounceSide !== this.side) return null;
    const S = path.samples, tb = S[Math.min(path.bounce, S.length - 1)].t;
    let best: Contact | null = null, bs = -1e9;
    for (let i = path.bounce + 2; i < S.length; i += 2) {
      const s = S[i];
      if (s.t < now + 0.07) continue;
      const p = flip(this.side, s.p);
      if (p.y < 0.3 || p.y > 2.15) continue;
      if (p.z < HALF_L + 0.02 && Math.abs(p.x) < HALF_W + 0.05 && p.y < TABLE_Y + 0.055) continue;
      const v = flip(this.side, s.v), w = flip(this.side, s.w), st = this.resolve(key, p, w, v), d = STROKES[st];
      for (const stance of ['F', 'B'] as const) {
        if (this.intent.stance && stance !== this.intent.stance) continue;
        const o = OFF[stance], bx = p.x - o.x * this.hand, bz0 = p.z - o.z, bz = Math.max(bz0, MIN_Z);
        const run = Math.max(0, s.t - now - 0.04);
        const cx = manual ? this.x + this.vx * Math.min(run, 0.18) : this.x, cz = manual ? this.z + this.vz * Math.min(run, 0.18) : this.z;
        const dx = bx - cx, dz = bz - cz, dist = Math.hypot(dx, dz);
        const res = Math.max(0, dist - (manual ? 0.05 + Math.min(this.helpLeft, this.vmax * run * 0.6) : this.vmax * run * 0.82));
        const k = dist > 1e-6 ? res / dist : 0;
        const ex = (dx * k) / 0.56, ez = (dz * k - (bz0 - bz)) / (dz * k - (bz0 - bz) < 0 ? 0.72 : 0.5);
        const q = 1 - (ex * ex + ez * ez);
        if (q <= 0.02) continue;
        const sb = s.t - tb;
        let sc = q * 2.2 - Math.abs(p.y - d.y) * 1.8 - dist * 0.28 - Math.max(0, bz - this.homeZ - 0.4) * 0.35;
        sc -= d.phase < 0.7 ? sb * 2.2 : d.phase < 1.7 ? Math.abs(v.y) * 0.16 * (v.y > 0 ? 1.2 : 0.8) : Math.max(0, v.y + 0.6) * 0.25;
        if (stance === 'F') sc += 0.12 + (this.prof.fh - this.prof.bh) * 0.006 + (st === 'smash' || st === 'loop' ? 0.12 : 0);
        if (this.plan && this.plan.stance === stance) sc += 0.15;
        if (early) sc = q > 0.2 ? 50 - s.t * 10 + q : -50 + q;
        if (sc > bs) { bs = sc; best = { t: s.t, p, v, w, stance, bx, bz, q, bounceT: tb }; }
      }
      if (early && best && bs > 0 && s.t > best.t + 0.03) break;
    }
    return best;
  }

  steer(dt: number, tx: number, tz: number, cap: number) {
    const dx = tx - this.x, dz = tz - this.z, d = Math.hypot(dx, dz);
    const sp = Math.min(cap, d * 11), ux = d > 1e-4 ? (dx / d) * sp : 0, uz = d > 1e-4 ? (dz / d) * sp : 0;
    this.accelTo(dt, ux, uz);
  }
  accelTo(dt: number, ux: number, uz: number) {
    const a = (12 + 11 * this.prof.speed / 100) * dt, ex = ux - this.vx, ez = uz - this.vz, e = Math.hypot(ex, ez);
    const k = e > a ? a / e : 1;
    this.vx += ex * k; this.vz += ez * k;
  }

  /** Footwork and stroke timing. Returns true on the tick the racket meets the ball. */
  update(dt: number, now: number, path: Path | null, rng: Rng): boolean {
    const I = this.intent, manual = I.auto < 0.05, seen = path && now >= this.seenT;
    if (I.key && this.prepT < 0) this.prepT = now;
    if (!I.key && !this.swing) this.prepT = -1;

    if (seen && !this.swing) {
      if (now - this.lastPlanT > 0.025) {
        this.lastPlanT = now;
        this.plan = this.findContact(path!, now, I.key ?? (this.prof.style === 'chopper' ? 'push' : 'drive'), I.now && !!I.key, manual);
      }
    } else if (!path) this.plan = null;

    let cap = this.vmax * (I.key && I.auto < 0.9 ? (I.help > 0 ? 0.88 : 0.72) : 1);
    if (this.swing) cap *= this.swing.done ? 0.55 : 0.75;
    const push = Math.hypot(I.mx, I.mz);
    const p0 = this.plan;
    if (manual && this.helpLeft > 0 && I.key && p0 && !this.swing?.done && p0.t - now < 0.42) {
      // The last step is the body's own: small adjusting steps toward the ball, with the player still able to lean on them.
      const dx = p0.bx - this.x, dz = p0.bz - this.z, d = Math.hypot(dx, dz), v = Math.min(cap, d * 11, d / Math.max(0.03, p0.t - now - 0.05) * 1.3), far = d > 1e-4 ? v / d : 0;
      this.accelTo(dt, dx * far + I.mx * cap * 0.25, dz * far + I.mz * cap * 0.25); this.helpLeft = Math.max(0, this.helpLeft - Math.hypot(this.vx, this.vz) * dt);
    } else if (push > 0.1) { const m = Math.max(push, 1); this.accelTo(dt, (I.mx / m) * cap, (I.mz / m) * cap); }
    else if (I.auto > 0.05) {
      const p = this.plan;
      if (p && !(this.swing && this.swing.done)) this.steer(dt, p.bx, p.bz, cap * (0.55 + 0.45 * I.auto));
      else this.steer(dt, this.homeX, this.homeZ, cap * 0.62);
    } else this.accelTo(dt, 0, 0);
    this.x += this.vx * dt; this.z += this.vz * dt;
    if (this.z < MIN_Z) { this.z = MIN_Z; this.vz = Math.max(0, this.vz); }
    if (this.z > 5.6) { this.z = 5.6; this.vz = 0; }
    if (Math.abs(this.x) > 2.9) { this.x = Math.sign(this.x) * 2.9; this.vx = 0; }
    this.stamina = Math.max(0.2, this.stamina - (Math.hypot(this.vx, this.vz) / 5) ** 2 * dt * 0.02 * (1.4 - this.prof.stamina / 100));

    if (this.swing) {
      const s = this.swing;
      if (!s.done && now >= s.tc) {
        // A hand swing still on its way gets a moment longer: the ball is met slightly later.
        const f = I.free; if (f && !f.settled && now < s.tc + 0.08) return false;
        if (f && this.plan) s.stroke = this.resolve(this.freeKey(f, this.plan.p), this.plan.p, this.plan.w, this.plan.v);
        s.tEnd = now + 0.22 + (f ? f.pace * 0.06 : 0); s.tc = now; s.done = true; return true;
      }
      if (s.done && now > s.tEnd) { this.swing = null; this.prepT = -1; }
    } else if (I.key && this.plan && now >= this.plan.t - 0.1) this.startSwing(now, rng);
    return false;
  }

  frozen: number | null = null;        // charge is locked once the player lets go
  charge(now: number) { return this.frozen ?? (this.prepT < 0 ? 0 : clamp((now - this.prepT - 0.06) / 0.36, 0, 1)); }

  startSwing(now: number, _rng: Rng) {
    const c = this.plan!, f = this.intent.free, st = this.resolve(f ? this.freeKey(f, c.p) : this.intent.key!, c.p, c.w, c.v), d = STROKES[st];
    const plan = this.compute(st, c, this.charge(c.t));
    if (!plan) return;
    this.swing = { stroke: st, stance: c.stance, t0: now, tc: c.t, p: c.p, n: plan.n, V: plan.V, done: false, tEnd: c.t + 0.22, back: d.back, fwd: d.fwd };
  }

  compute(st: Stroke, c: { p: V3; v: V3; w: V3; q: number; stance: 'F' | 'B' }, charge: number): Plan | null {
    const I = this.intent, P = this.prof, d = STROKES[st];
    const effort = I.effort ?? charge, prep = 0.62 + 0.38 * charge;
    const strong = st === 'push' || st === 'block' || st === 'drop' ? 1 : 0.6 + 0.4 * (st === 'loop' || st === 'chop' ? (P.spin + P.power) / 200 : P.power / 100);
    let vm = d.vmax * strong * (0.6 + 0.4 * c.q) * prep * (0.88 + 0.12 * this.stamina) * (c.stance === 'B' && (st === 'loop' || st === 'smash') ? 0.84 : 1);
    if (I.free && st === 'drive') vm *= 1 + 0.6 * I.free.pace; // a full-blooded swing by hand
    // Reaching over the table leaves no room for a backswing under the ball.
    if (c.p.z < HALF_L && c.p.y < 1.08 && (st === 'loop' || st === 'smash')) vm = Math.min(vm, 8.5);
    const spec = specFor(st, clamp(effort, 0, 1), P.spin / 100, I.side * (st === 'loop' ? 42 : st === 'drive' || st === 'flick' ? 20 : st === 'push' || st === 'chop' ? 18 : 6) * (0.5 + P.spin / 200));
    if (st === 'block') spec.speed = clamp(len(c.v) * 0.62 + 2.4 + effort * 2, 5, 13);
    const f = I.free;
    if (f) {
      const sp = Math.abs(f.spin), t = d.top, up = st === 'loop' ? lerp(38, t[1], sp) : st === 'push' || st === 'chop' ? lerp(t[0] * 0.5, t[1] * 1.15, sp) : st === 'drive' || st === 'flick' ? lerp(14, 52, sp * 3 + (f.full ? 1.5 * Math.max(0, f.pace - 0.35) : 0)) /* a hard flat hit rolls over the ball, or it could never come down on the table */ : lerp(t[0], t[1], 0.5);
      spec.top = up * (0.72 + P.spin / 330) * TAU; spec.side = f.side * (st === 'block' || st === 'smash' ? 14 : 58) * (0.5 + P.spin / 200) * TAU;
      if (st !== 'block' && st !== 'drop') spec.speed = lerp(d.speed[0] * 0.72, d.speed[1] * (st === 'drive' ? 1.35 : 1) * (f.full && st !== 'drive' ? 0.92 : 1), f.pace); if (f.full && st === 'loop') spec.top *= 0.9;
      if (f.full && f.lift && st !== 'lob') { if (f.lift > 0) { spec.clear = 0.6; spec.passive *= 0.5; } else { spec.clear = 0.02; spec.speed = Math.max(spec.speed * 1.12, 10.5); } }
    }
    let tz = I.aimZ;
    if (st === 'drop') tz = clamp(I.aimZ + 0.5, -0.65, -0.3);
    return planShot({ p: c.p, v: c.v, w: add(mul(c.w, I.read), v3(I.readAdd * TAU, 0, 0)) }, I.aimX, tz, spec, vm, this.rubber(c.stance));
  }

  /** Real contact: the ball as it truly is, the racket as the player managed to place it. */
  strike(ball: Ball, now: number, rng: Rng): ShotInfo | null {
    const s = this.swing!, I = this.intent, P = this.prof;
    const L: Ball = { p: flip(this.side, ball.p), v: flip(this.side, ball.v), w: flip(this.side, ball.w) };
    const o = OFF[s.stance], ex = L.p.x - this.x - o.x * this.hand, ez = L.p.z - this.z - o.z;
    const q = 1 - (ex / 0.66) ** 2 - (ez / (ez < 0 ? 0.76 : 0.55)) ** 2;
    if (q <= 0 || L.p.y < 0.12) return null;
    const ch = this.charge(now), plan = this.compute(s.stroke, { ...L, q, stance: s.stance }, ch);
    if (!plan) return null;
    // Swinging harder than the ball allows sends it long.
    if (I.free && I.free.over > 0) plan.V = mul(plan.V, 1 + Math.min(I.free.over, 0.6) * 0.5);
    const d = STROKES[s.stroke], inS = readSpin(L.v, L.w), inV = len(L.v);
    const wing = s.stroke === 'push' || s.stroke === 'drop' || s.stroke === 'block' ? P.touch : s.stance === 'F' ? P.fh : P.bh;
    const skill = clamp((P.steady * 0.55 + wing * 0.45) / 100, 0, 1);
    let sig = (0.5 + 1.75 * (1 - skill) ** 1.2) * d.sigma * I.steady;
    sig *= 1 + 1.5 * (1 - q) + 0.55 * (1 - ch) + 0.028 * Math.max(0, inV - 5) + 0.0035 * Math.abs(inS.top) + 0.35 * Math.min(plan.strain, 1) ** 3 + 0.25 * (1 - this.stamina);
    sig *= 1 + Math.min(1, Math.abs(L.p.y - d.y) * 0.9);
    if (I.free) sig *= 1 + 0.5 * Math.max(0, I.free.pace - 0.7) / 0.3 + (I.free.early ? 0.35 : 0); if (I.free?.full) sig *= 1 + 0.45 * Math.abs(I.free.spin) * I.free.pace + 0.3 * Math.abs(I.free.side) + 0.5 * Math.max(0, I.free.pace - 0.45);
    const t1 = norm(cross(plan.n, v3(0, 1, 0))), t2 = cross(plan.n, t1);
    let n = rot(rot(plan.n, t1, rng.gauss() * sig * DEG), t2, rng.gauss() * sig * 0.8 * DEG);
    let V = mul(rot(plan.V, t1, rng.gauss() * sig * 1.3 * DEG), 1 + rng.gauss() * sig * 0.022);
    const pre = copy(L.v);
    if (racketHit(L, n, V, this.rubber(s.stance)) <= 0) {
      // Racket was moving away faster than the ball: it just dies on the rubber.
      V = mad(V, n, dot(sub(pre, V), n) + 0.8); racketHit(L, n, V, this.rubber(s.stance));
    }
    // The choice decides what comes off the racket. Only a hopeless one can miss.
    const inTop = inS.top, pace = I.free ? I.free.pace : I.effort ?? ch, J = judge({ top: inTop, speed: inV, y: L.p.y, q }, { stroke: s.stroke, pace, lift: I.free?.lift ?? 0, z: L.p.z, chopper: P.style === 'chopper', press: I.mercy !== null ? I.sting : 0, stale: this.stale });
    const person = I.mercy !== null, load = J.load + (person ? 0 : I.sting), cl = person ? 1 - smooth((load - 0.28) / 0.6) : clean(load, skill);
    const miss = person ? Math.max(I.mercy! * smooth((load - 0.75) / 0.6), 0.7 * smooth((load - 1.15) / 0.8)) : 0.92 * smooth((load - 0.24 - 0.42 * skill) / 0.62);
    const fail = rng.chance(miss); if (fail && !person && (I.beaten === 'wide' || I.beaten === 'pace')) return null; // too late: the ball goes past
    if (fail && !person) L.v = spoil(L.p, L.v, L.w, inTop); else if (!fail) { const kept = keep(L.p, L.v, L.w, I.aimX, s.stroke === 'drop' ? clamp(I.aimZ + 0.5, -0.65, -0.3) : I.aimZ, cl, rng); L.v = kept.v; L.w = kept.w; }
    s.p = copy(L.p); s.n = n; s.V = V;
    ball.v = flip(this.side, L.v); ball.w = flip(this.side, L.w);
    const out = readSpin(L.v, L.w), early = this.plan ? now - this.plan.bounceT : 0.2;
    this.stamina = Math.max(0.2, this.stamina - 0.0015 * (len(V) / 10) * (1.5 - P.stamina / 100));
    // Recover toward the middle of the angles this shot leaves open.
    this.homeX = clamp(-0.25 * this.hand - I.aimX * 0.3, -0.75, 0.75);
    this.homeZ = s.stroke === 'chop' || s.stroke === 'lob' ? Math.max(this.baseZ, 2.8) : this.baseZ;
    return {
      by: this.side, stroke: s.stroke, stance: s.stance, label: (s.stance === 'F' ? 'Forehand ' : 'Backhand ') + d.label.toLowerCase(),
      speed: len(L.v), top: out.top, side: out.side, inTop: inS.top, inSide: inS.side, q, charge: ch, strain: plan.strain, clamped: plan.clamped,
      timing: early < 0.09 ? 'Off the bounce' : pre.y > 0.5 ? 'Rising' : pre.y > -0.7 ? 'Top of bounce' : 'Falling',
      target: flip(this.side, v3(I.aimX, TABLE_Y, I.aimZ)), p: copy(ball.p), n: flip(this.side, n), V: flip(this.side, V), t: now, serve: false, read: I.read, height: L.p.y, free: I.free ? { ...I.free } : undefined, load, clean: cl, note: J.note, good: J.good,
    };
  }
}
export { TAU, lerp };
