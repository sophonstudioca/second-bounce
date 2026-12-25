import { type V3, v3, copy, add, mul, mad, sub, dot, len, norm, cross, rot, clamp, flip, lerp, Rng, DEG, TAU } from './vec.ts';
import { type Ball, type BallEvent, type Path, stepBall, predict, racketHit, TABLE_Y, HALF_L, HALF_W, NET_TOP } from './physics.ts';
import { planServe, solveFlight, solveLob, spinVec, headingTo, readSpin } from './solver.ts';
import { Avatar, type ShotInfo } from './avatar.ts';
import { AI } from './ai.ts';
import { SERVES, SERVE_STYLES, STYLES, type Key, type ServeStyle } from './strokes.ts';
import type { Profile } from './players.ts';
import { change, attack } from './tactics.ts';

export type Reason = 'net' | 'long' | 'wide' | 'own' | 'fault' | 'ace' | 'winner' | 'missed' | 'toss';
export type GameEvent =
  | { type: 'hit'; info: ShotInfo } | { type: 'bounce'; p: V3; vn: number; edge: boolean } | { type: 'net'; cord: boolean; speed: number; p: V3 }
  | { type: 'floor'; p: V3; vn: number } | { type: 'toss'; side: 1 | -1 } | { type: 'let' } | { type: 'whiff'; side: 1 | -1 }
  | { type: 'point'; to: 1 | -1; reason: Reason; rally: number; last: ShotInfo | null }
  | { type: 'game'; to: 1 | -1 } | { type: 'match'; to: 1 | -1 } | { type: 'ready'; server: 1 | -1 } | { type: 'drill'; good: boolean; reason: string };
export type Phase = 'ready' | 'toss' | 'rally' | 'dead' | 'over';
export interface Toss { t0: number; key: Key; aimX: number; aimZ: number; rev: boolean; release: number | null; auto: number; swing: number | null; style: ServeStyle; free: ServeFree | null }
/** A serve made by hand: brush up or down and across, each -1..1, and how hard. */
export interface ServeFree { spin: number; side: number; pace: number }
/** Seconds from the throw until the ball is back at racket height. */
export const TOSS_TIME = 0.636;
export interface Drill { id: string; name: string; note: string; feed?: (r: Rng) => Feed; serve?: boolean; gap?: number }
export interface Feed { x: number; tx: number; tz: number; speed: number; top: number; side: number; clear: number; lob?: boolean }

export const DRILLS: Drill[] = [
  { id: 'fh', name: 'Forehand drive', note: 'Medium topspin to your forehand. Find the rhythm.', feed: (r) => ({ x: 0, tx: -0.45 + r.gauss() * 0.06, tz: -1.05, speed: 7.5, top: 22, side: 0, clear: 0.13 }) },
  { id: 'bh', name: 'Backhand block', note: 'Quick topspin to your backhand. Close the face and stay short.', feed: (r) => ({ x: 0, tx: 0.42 + r.gauss() * 0.06, tz: -1.1, speed: 10.5, top: 55, side: 0, clear: 0.1 }) },
  { id: 'lift', name: 'Lift backspin', note: 'Long, heavy backspin. Loop it. A drive goes in the net.', feed: (r) => ({ x: 0, tx: r.range(-0.5, 0.2), tz: -1.12, speed: 5.6, top: -38, side: 0, clear: 0.08 }) },
  { id: 'short', name: 'Short game', note: 'Low balls over the table. Push, drop or flick.', feed: (r) => ({ x: r.range(-0.3, 0.3), tx: r.range(-0.5, 0.5), tz: -0.45, speed: 3.6, top: r.chance(0.6) ? -26 : 4, side: 0, clear: 0.05 }) },
  { id: 'switch', name: 'Side to side', note: 'Forehand, backhand, forehand. Move first, swing second.', feed: ((k = 1) => (r: Rng) => { k = -k; return { x: 0, tx: 0.48 * k, tz: -1.05 + r.gauss() * 0.05, speed: 8.6, top: 35, side: 0, clear: 0.12 }; })() },
  { id: 'smash', name: 'Smash lobs', note: 'High balls. Wait for the top of the bounce and hit down.', gap: 1.5, feed: (r) => ({ x: 0, tx: r.range(-0.4, 0.3), tz: -0.9, speed: 0, top: 18, side: 0, clear: 1, lob: true }) },
  { id: 'mixed', name: 'Random spins', note: 'Anything at all. Read the spin before you choose.', feed: (r) => { const top = r.range(-45, 70); return { x: r.range(-0.4, 0.4), tx: r.range(-0.6, 0.6), tz: r.chance(0.25) ? -0.55 : -1.1, speed: top > 0 ? r.range(7, 12) : 5.5, top, side: r.range(-20, 20), clear: 0.08 }; } },
  { id: 'serve', name: 'Serve practice', note: 'No opponent. Work on spin, height and depth.', serve: true },
];

const QUIET = 0.12; // m/s: a ball touching down softer than this is rolling, not bouncing, and makes no sound
const BARRIER = { x: 3.665, z: 6.565, h: 0.75 }; // the boards around the court, less the ball
export class World {
  rng: Rng; time = 0;
  ball: Ball = { p: v3(0, 1, 1.6), v: v3(), w: v3() };
  held = true;
  near: Avatar; far: Avatar;
  ai: { [k: string]: AI | null };
  path: Path | null = null;
  phase: Phase = 'ready'; phaseT = 0;
  points: [number, number] = [0, 0]; games: [number, number] = [0, 0]; history: [number, number][] = [];
  bestOf: number; server: 1 | -1 = 1; firstServer: 1 | -1 = 1;
  lastHitter: 1 | -1 = 1; need: 'own' | 'opp' | 'return' = 'own'; isServe = true; netTouch = 0; crossed: V3 | null = null;
  rally = 0; lastShot: ShotInfo | null = null; toss: Toss | null = null; serveX = 0;
  events: GameEvent[] = [];
  drill: Drill | null; drillStats = { fed: 0, on: 0, streak: 0, best: 0 };
  stats = { near: blank(), far: blank() };
  acc = 0; aiServeAt = 0;
  /** The serve each side is standing ready to play. The player's own choice carries over from point to point. */
  style: { near: ServeStyle; far: ServeStyle } = { near: 'pendulum', far: 'pendulum' }; private lastServe: { near: ServeStyle | null; far: ServeStyle | null } = { near: null, far: null }; private bx = 0;
  styleOf(side: 1 | -1) { return this.style[side > 0 ? 'near' : 'far']; }
  /** The server has reached the mark for the chosen serve and the ball is where it will be thrown from. */
  get settled() { const s = this.av(this.server); return Math.hypot(s.x - s.homeX, s.z - s.homeZ) < 0.06 && Math.abs(this.bx - SERVE_STYLES[this.styleOf(this.server)].x) < 0.025; }

  constructor(o: { near: Profile; far: Profile; human: boolean; bestOf?: number; seed?: number; drill?: Drill | null; first?: 1 | -1 }) {
    this.rng = new Rng(o.seed ?? (Math.random() * 1e9) | 0);
    this.near = new Avatar(1, o.near); this.far = new Avatar(-1, o.far);
    this.ai = { near: o.human ? null : new AI(this.near, this.rng), far: o.drill ? null : new AI(this.far, this.rng) }; if (o.human) this.near.intent.mercy = 0.12;
    this.bestOf = o.bestOf ?? 5; this.drill = o.drill ?? null;
    this.server = this.firstServer = o.first ?? (this.rng.chance(0.5) ? 1 : -1);
    if (this.drill) this.server = this.firstServer = this.drill.serve ? 1 : -1;
    this.ready();
  }
  av(side: 1 | -1) { return side > 0 ? this.near : this.far; }
  aiOf(side: 1 | -1) { return side > 0 ? this.ai.near : this.ai.far; }

  ready() {
    this.phase = 'ready'; this.phaseT = this.time; this.held = true; this.path = null; this.toss = null; this.rally = 0; this.lastShot = null; this.netTouch = 0; this.crossed = null;
    for (const a of [this.near, this.far]) { a.reset(); a.stamina = Math.min(1, a.stamina + 0.05); a.intent.key = null; }
    const s = this.av(this.server);
    if (this.aiOf(this.server)) { const k = this.server > 0 ? 'near' : 'far', sk = s.prof.serve / 100; this.style[k] = this.rng.chance(0.75 - 0.4 * sk) ? 'pendulum' : STYLES[Math.floor(this.rng.next() * STYLES.length)]; }
    this.serveX = -0.2 * s.hand; this.bx = SERVE_STYLES[this.styleOf(this.server)].x; this.moveServer(0);
    this.aiServeAt = this.time + 1.1 + this.rng.next() * 0.6;
    this.holdBall();
    this.events.push({ type: 'ready', server: this.server });
  }
  holdBall() {
    const s = this.av(this.server);
    if (this.drill && !this.drill.serve) { this.ball = { p: v3(0, 1.05, -1.55), v: v3(), w: v3() }; return; }
    this.ball = { p: flip(this.server, v3(s.x + this.bx * s.hand, 0.98, Math.max(1.5, s.z - (SERVE_STYLES[this.styleOf(this.server)].z - 1.5)))), v: v3(), w: v3() };
  }

  /** Begin the toss. Contact happens on release, or by itself near the bottom of the drop. */
  startToss(key: Key, rev = false) {
    if (this.phase !== 'ready' || (this.drill && !this.drill.serve)) return;
    this.phase = 'toss'; this.held = false;
    this.ball.p = flip(this.server, { ...flip(this.server, this.ball.p), z: 1.5 });
    this.ball.v = v3(0, 3.1, 0); this.ball.w = v3();
    this.toss = { t0: this.time, key, aimX: 0, aimZ: SERVES[key].z, rev, release: null, auto: 0.72, swing: null, style: this.styleOf(this.server), free: null };
    this.events.push({ type: 'toss', side: this.server });
  }
  releaseToss() { if (this.toss && this.toss.release === null) this.toss.release = this.time; }

  serveStrike(q: number) {
    const T = this.toss!, s = this.av(this.server), P = s.prof, d = SERVES[T.key], sk = P.serve / 100, F = T.free, M = SERVE_STYLES[T.style];
    const k = (0.35 + 0.65 * sk) * (0.6 + 0.4 * q) * (T.swing === null ? 1 : 0.3 + 0.85 * T.swing), rub = s.rubber(M.stance), nat = M.break * s.hand * (T.rev ? -1 : 1);
    const L: Ball = { p: flip(this.server, this.ball.p), v: flip(this.server, this.ball.v), w: v3() };
    let top = d.top * k * TAU, side = d.side * k * nat * TAU;
    // By hand the brush is the player's own. Each motion helps the spin it is made for, and fights the opposite one.
    if (F) { const m = (0.45 + 0.75 * sk) * (0.6 + 0.4 * q) * TAU; top = F.spin * (F.spin > 0 ? 48 * M.top : 56 * M.back) * m; side = (F.side * 50 * (F.side * M.break * s.hand > 0 ? 1.15 : 0.6) * M.side + M.break * s.hand * 7 * Math.min(1, Math.hypot(F.spin, F.side) * 2)) * m; }
    let plan = planServe(L, T.aimX, clamp(T.aimZ, -1.3, -0.32), { top, side, long: T.aimZ < -0.85 ? 1 : 0, pace: F?.pace }, rub);
    // Too low or too much asked for: take something off and serve longer rather than straight into the net.
    for (const [z, m] of [[-0.8, 0.75], [-1, 0.45], [-0.9, 0.2]]) { if (plan && plan.clear > 0.012) break; const p = planServe(L, T.aimX * 0.8, z, { top: top * m, side: side * m, long: 1 }, rub); if (p && (!plan || p.clear > plan.clear)) plan = p; }
    if (!plan) { this.award(-this.server as 1 | -1, 'fault'); return; }
    const sig = (0.22 + 0.75 * (1 - sk)) * (1 + 1.6 * (1 - q)) * s.intent.steady * DEG, t1 = norm(cross(plan.n, v3(0, 1, 0))), t2 = cross(plan.n, t1);
    const n = rot(rot(plan.n, t1, this.rng.gauss() * sig), t2, this.rng.gauss() * sig), V = mul(plan.V, 1 + this.rng.gauss() * sig * 1.1);
    racketHit(L, n, V, rub);
    this.ball.v = flip(this.server, L.v); this.ball.w = flip(this.server, L.w);
    const o = readSpin(L.v, L.w);
    const info: ShotInfo = { by: this.server, stroke: 'push', stance: M.stance, label: M.label + ' serve', speed: len(L.v), top: o.top, side: o.side, inTop: 0, inSide: 0, q, charge: 1, strain: plan.strain, clamped: false,
      timing: q > 0.85 ? 'Clean contact' : 'Loose contact', target: flip(this.server, v3(T.aimX, TABLE_Y, T.aimZ)), p: copy(this.ball.p), n: flip(this.server, n), V: flip(this.server, V), t: this.time, serve: true, read: 1, height: L.p.y };
    { const w = this.server > 0 ? 'near' : 'far', was = this.lastServe[w], twin = (a: ServeStyle) => a === 'pendulum' || a === 'reverse'; // the same serve again is easier to read; its look-alike is the hardest
      s.disguise = was === null ? 1 : was === T.style ? Math.max(0.55, s.disguise * 0.8) : twin(was) && twin(T.style) ? 1.6 : 1.25; this.lastServe[w] = T.style; }
    s.swing = { stroke: 'push', stance: M.stance, t0: this.time - 0.09, tc: this.time, p: copy(L.p), n, V, done: true, tEnd: this.time + 0.24, back: 0.3, fwd: 0.35 };
    s.homeX = -0.25 * s.hand; s.homeZ = s.baseZ;
    this.toss = null; this.phase = 'rally'; this.isServe = true; this.need = 'own';
    this.launched(this.server, info);
  }

  launched(by: 1 | -1, info: ShotInfo) {
    this.lastHitter = by; this.netTouch = 0; this.crossed = null; this.rally++; this.lastShot = info;
    this.path = predict(this.ball, this.time, 2.4, false, info.serve ? by : 0);
    const r = this.av(-by as 1 | -1), h = this.av(by), P = r.prof;
    r.seenT = this.time + (this.aiOf(r.side) ? 0.3 - 0.15 * P.react / 100 : 0.1); r.lastPlanT = -1; r.plan = null; r.helpLeft = r.intent.help;
    h.plan = null;
    { const b = this.path.bouncePos, now = { top: info.top, x: b?.x ?? 0, z: b?.z ?? 0 }; r.surprise = Math.max(change(h.lastBall, now), 0.75 * (1 - h.intent.guard)); /* fewer choices: not blamed for repeating */ r.weakBall = info.clean ?? 1; if (r.intent.mercy !== null) r.intent.sting = info.serve || this.drill ? 0 : attack(h.prof, h.intent.sting) * (info.clean ?? 1) * (0.78 + 0.55 * r.intent.mercy) * r.intent.guard * (r.stale ? 1.7 : 0.85) * (1 + 0.09 * Math.max(0, this.rally - 5)); if (this.ai.far && by > 0 && info.load !== undefined) { const k = info.inTop < -8 ? 'under' : 'over'; this.ai.far.learn[k] += 0.3 * (info.load - this.ai.far.learn[k]); } h.stale = r.surprise < 0.22 && !!h.lastBall; h.lastBall = now; }
    (by > 0 ? this.stats.near : this.stats.far).shots++;
    const st = by > 0 ? this.stats.near : this.stats.far; st.fastest = Math.max(st.fastest, info.speed); st.maxSpin = Math.max(st.maxSpin, Math.hypot(info.top, info.side));
    this.events.push({ type: 'hit', info });
  }

  feed() {
    const f = this.drill!.feed!(this.rng), p = v3(f.x, 1.05, 1.55), h = headingTo(p, f.tx, f.tz), w = spinVec(h, f.top * TAU, f.side * TAU);
    let s = f.lob ? solveLob(p, w, f.tx, f.tz, 58 * DEG) : solveFlight(p, w, f.tx, f.tz, f.speed, f.clear);
    for (let v = f.speed * 1.08; !s && !f.lob && v < 14; v *= 1.08) s = solveFlight(p, w, f.tx, f.tz, v, f.clear); // too slow to get there: feed it a little quicker
    if (!s) return;
    this.ball = { p: flip(-1, p), v: flip(-1, s.v), w: flip(-1, w) };
    this.held = false; this.phase = 'rally'; this.isServe = false; this.need = 'opp'; this.drillStats.fed++;
    const o = readSpin(s.v, w);
    this.launched(-1, { by: -1, stroke: 'drive', stance: 'F', label: 'Feed', speed: len(s.v), top: o.top, side: o.side, inTop: 0, inSide: 0, q: 1, charge: 1, strain: 0, clamped: false, timing: '', target: flip(-1, v3(f.tx, TABLE_Y, f.tz)), p: copy(this.ball.p), n: v3(0, 0, 1), V: v3(), t: this.time, serve: false, read: 1, height: 1 });
  }

  award(to: 1 | -1, reason: Reason) {
    if (this.phase === 'dead' || this.phase === 'over') return;
    this.phase = 'dead'; this.phaseT = this.time; this.toss = null; this.path = null;
    this.near.plan = this.far.plan = null; this.near.intent.key = this.far.intent.key = null;
    if (this.drill) {
      const mine = this.lastHitter === 1, good = mine && to === 1, d = this.drillStats;
      if (this.drill.serve) d.fed++;
      if (good) { d.on++; d.streak++; d.best = Math.max(d.best, d.streak); } else d.streak = 0;
      this.events.push({ type: 'drill', good, reason: good ? 'On the table' : mine ? reason : 'missed' });
      return;
    }
    const i = to > 0 ? 0 : 1, w = to > 0 ? this.stats.near : this.stats.far, l = to > 0 ? this.stats.far : this.stats.near;
    this.points[i]++;
    if (reason === 'ace') w.aces++; if (reason === 'winner' || reason === 'ace') w.winners++; else l.errors++;
    if (this.server === to) w.servePts++; w.points++;
    w.longest = l.longest = Math.max(w.longest, this.rally);
    this.events.push({ type: 'point', to, reason, rally: this.rally, last: this.lastShot });
    const [a, b] = this.points;
    if (Math.max(a, b) >= 11 && Math.abs(a - b) >= 2) {
      this.history.push([a, b]); this.games[i]++;
      if (this.games[i] > this.bestOf / 2) { this.phase = 'over'; this.events.push({ type: 'match', to }); return; }
      this.events.push({ type: 'game', to });
    }
  }
  nextPoint() {
    if (this.drill) { this.ready(); return; }
    const [a, b] = this.points;
    if (Math.max(a, b) >= 11 && Math.abs(a - b) >= 2) { this.points = [0, 0]; this.firstServer = -this.firstServer as 1 | -1; this.near.stamina = Math.min(1, this.near.stamina + 0.3); this.far.stamina = Math.min(1, this.far.stamina + 0.3); }
    const [c, d] = this.points, n = c + d;
    const turn = c >= 10 && d >= 10 ? n : Math.floor(n / 2);
    this.server = (turn % 2 === 0 ? this.firstServer : -this.firstServer) as 1 | -1;
    this.ready();
  }

  onBall(e: BallEvent) {
    const H = this.lastHitter, O = -H as 1 | -1;
    if (e.type === 'net') {
      this.events.push({ type: 'net', cord: e.cord, speed: e.speed, p: e.p });
      if (this.phase !== 'rally') return;
      this.netTouch = e.cord ? Math.max(this.netTouch, 1) : 2;
      // Everyone has to read the deflection afresh.
      this.path = predict(this.ball, this.time, 2, false, this.need === 'own' ? H : 0);
      const r = this.av(O); r.seenT = this.time + 0.14; if (!r.swing) r.plan = null;
      return;
    }
    if (e.type === 'table') {
      if (e.vn > QUIET) this.events.push({ type: 'bounce', p: e.p, vn: e.vn, edge: e.edge });
      if (this.phase !== 'rally') return;
      if (this.need === 'own') { if (e.side === H) this.need = 'opp'; else this.award(O, 'fault'); }
      else if (this.need === 'opp') {
        if (e.side === H) this.award(O, this.netTouch ? 'net' : this.isServe ? 'fault' : 'own');
        else if (this.isServe && this.netTouch) { this.events.push({ type: 'let' }); this.phase = 'dead'; this.phaseT = this.time; this.path = null; this.letServe = true; }
        else this.need = 'return';
      } else this.award(H, this.isServe ? 'ace' : 'winner');
      return;
    }
    if (e.type === 'floor' && e.vn > QUIET) this.events.push({ type: 'floor', p: e.p, vn: e.vn });
    if (this.phase !== 'rally') return;
    if (this.need === 'return') this.award(H, this.isServe ? 'ace' : 'winner');
    else if (this.netTouch === 2) this.award(O, 'net');
    else if (this.isServe) this.award(O, 'fault');
    else { const c = this.crossed ?? this.ball.p; this.award(O, Math.abs(c.x) > HALF_W && Math.abs(c.z) < HALF_L ? 'wide' : c.z * O < 0 ? 'net' : 'long'); }
  }
  letServe = false;

  step(dt: number) {
    this.acc += dt;
    while (this.acc >= 0.001) { this.acc -= 0.001; this.tick(0.001); }
  }
  sub = 0;
  tick(dt: number) {
    this.time += dt;
    const slow = ++this.sub % 4 === 0, adt = dt * 4;
    if (this.phase === 'ready') {
      if (slow) { this.moveServer(adt); this.holdBall(); }
      if (this.drill && !this.drill.serve) { if (this.time - this.phaseT > (this.drill.gap ?? 0.9)) this.feed(); }
      else if (this.aiOf(this.server) && this.time > this.aiServeAt) this.aiToss();
    } else if (!this.held) {
      const py = this.ball.p.y, ev: BallEvent[] = [];
      stepBall(this.ball, dt, ev);
      if (this.phase === 'rally' && py > TABLE_Y && this.ball.p.y <= TABLE_Y && !this.crossed) this.crossed = copy(this.ball.p);
      for (const e of ev) this.onBall(e);
      if (this.phase === 'dead' || this.phase === 'over') this.settle(dt);
    }
    if (this.phase === 'toss') this.tossTick();
    if (slow) this.players(adt);
    if (this.phase === 'dead' && this.time - this.phaseT > (this.drill ? 0.55 : 1.7)) { if (this.letServe) { this.letServe = false; this.ready(); } else this.nextPoint(); }
  }

  /** The point is over: the ball stays inside the barriers, rolls out and stops. */
  settle(dt: number) {
    const { p, v, w } = this.ball;
    if (p.y < BARRIER.h) { if (Math.abs(p.x) > BARRIER.x && Math.abs(p.x) < BARRIER.x + 0.1 && v.x * p.x > 0) { v.x *= -0.4; w.y = w.z = 0; } if (Math.abs(p.z) > BARRIER.z && Math.abs(p.z) < BARRIER.z + 0.1 && v.z * p.z > 0) { v.z *= -0.4; w.x = w.y = 0; } }
    if (v.y > 0 && v.y < 0.3 && p.y > TABLE_Y && p.y < TABLE_Y + 0.023) v.y = 0; // the last tiny hops on the table would go on for ever
    if (Math.abs(p.x) > BARRIER.x + 2 || Math.abs(p.z) > BARRIER.z + 2) { v.x = v.y = v.z = w.x = w.y = w.z = 0; p.y = 0.02; this.held = true; return; } // over the boards and out of sight
    if (Math.abs(v.y) > 0.1 || (p.y > 0.03 && Math.abs(p.y - TABLE_Y) > 0.03)) return;
    const s = Math.hypot(v.x, v.z), k = s > 0.03 ? Math.max(0, 1 - (0.35 * dt) / s - 0.5 * dt) : 0; v.x *= k; v.z *= k; w.x *= k; w.y *= k; w.z *= k;
  }

  moveServer(dt: number) {
    const s = this.av(this.server);
    const m = SERVE_STYLES[this.styleOf(this.server)]; // serveX is where the ball is struck; the body stands where that motion needs it
    if (!this.aiOf(this.server)) this.serveX = clamp(this.serveX + s.intent.mx * dt * 1.1, -0.74, 0.74);
    this.bx += (m.x - this.bx) * (1 - Math.exp(-7 * dt)); s.homeX = this.serveX - m.x * s.hand; s.homeZ = m.z;
  }
  aiToss() {
    const s = this.av(this.server), r = this.rng, sk = s.prof.serve / 100;
    const keys: Key[] = sk < 0.3 ? ['drive', 'drive', 'push', 'block'] : ['push', 'push', 'lob', 'loop', 'drive', 'block', 'lob', 'smash'];
    this.startToss(keys[Math.floor(r.next() * keys.length)]);
    const T = this.toss!; T.aimX = r.range(-0.55, 0.55) * (0.6 + 0.4 * sk); T.aimZ += r.gauss() * 0.07; T.auto = clamp(0.7 + 0.3 * sk + r.gauss() * 0.06, 0.4, 1); T.release = this.time;
  }
  tossTick() {
    const T = this.toss!, y = this.ball.p.y, down = this.ball.v.y < 0;
    if (!down) return;
    const ideal = 0.94;
    if (T.release !== null && T.release < T.t0 + 0.4) { if (y <= ideal) this.serveStrike(T.auto); }   // tapped: the body times it
    else if (T.release !== null) this.serveStrike(clamp(1 - Math.max(0, Math.abs(y - ideal) - 0.03) / 0.34, 0.25, 1));
    else if (y < 0.82) this.serveStrike(0.5);
  }

  players(dt: number) {
    const live = this.phase === 'rally' && this.path;
    for (const a of [this.near, this.far]) {
      if (this.drill && a.side < 0) continue;
      const incoming = live && this.lastHitter !== a.side ? this.path : null, ai = this.aiOf(a.side);
      if (ai) ai.update(this.time, incoming, this.av(-a.side as 1 | -1), this.isServe, this.rally);
      if (this.phase === 'toss' && a.side === this.server) { a.accelTo(dt, 0, 0); a.x += a.vx * dt; a.z += a.vz * dt; continue; }
      if (this.phase === 'ready' && a.side === this.server) { a.swing = null; a.steer(dt, a.homeX, a.homeZ, 2.2); a.x += a.vx * dt; a.z += a.vz * dt; continue; }
      if (a.update(dt, this.time, incoming, this.rng)) {
        if (this.phase === 'rally' && this.lastHitter !== a.side && this.need === 'return') {
          const wasServe = this.isServe, info = a.strike(this.ball, this.time, this.rng);
          if (info) { this.isServe = false; this.need = 'opp'; this.launched(a.side, info); void wasServe; }
          else this.events.push({ type: 'whiff', side: a.side });
        }
      }
    }
  }
}
function blank() { return { points: 0, winners: 0, errors: 0, aces: 0, servePts: 0, shots: 0, fastest: 0, maxSpin: 0, longest: 0 }; }
void add; void mad; void sub; void dot; void lerp; void NET_TOP;
