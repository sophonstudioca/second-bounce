import { clamp, type Rng } from './vec.ts';
import { readSpin } from './solver.ts';
import { len } from './vec.ts';
import { type Avatar, freshIntent } from './avatar.ts';
import type { Key } from './strokes.ts';
import type { Path } from './physics.ts';
import { sting } from './tactics.ts';

/** Reads the ball with human error, weighs its options, then plays through the same body a human does. */
export class AI {
  av: Avatar; rng: Rng; pathSeen: Path | null = null; decided = false;
  hurt: { load: number; top: string } = { load: 0, top: 'spin' }; // what the last ball did to this player
  learn = { under: 0, over: 0 }; // how much trouble the other player has had with backspin and with topspin
  form = 1; // difficulty offset: scales execution error
  constructor(av: Avatar, rng: Rng) { this.av = av; this.rng = rng; av.intent = freshIntent(); }

  update(now: number, path: Path | null, opp: Avatar | null, afterServe: boolean, rally: number) {
    const I = this.av.intent;
    I.steady = this.form;
    if (path !== this.pathSeen) { this.pathSeen = path; this.decided = false; I.key = null; I.effort = 0.5; }
    if (!path || this.decided || now < this.av.seenT || path.bounceSide !== this.av.side) return;
    if (this.decide(now, path, opp, afterServe, rally)) this.decided = true;
  }

  decide(now: number, path: Path, opp: Avatar | null, afterServe: boolean, rally: number): boolean {
    const { av, rng } = this, P = av.prof, I = av.intent, un = 1 - P.read / 100;
    let bk: Key | null = null, bs = -1e9, bc = null;
    // Misreading is a fraction of the spin, plus a flat error on serves disguised with the same motion.
    const hidden = afterServe ? opp?.disguise ?? 1 : 1;
    I.read = clamp(1 + rng.gauss() * (0.04 + 0.34 * un) * (afterServe ? 1.5 * hidden : 1), 0.2, 1.8);
    I.readAdd = afterServe ? -Math.abs(rng.gauss()) * 16 * un * hidden * (path.samples[0].w ? 1 : 0) : 0;
    for (const key of ['drive', 'loop', 'push', 'block', 'smash', 'lob'] as Key[]) {
      const c = av.findContact(path, now, key, false, false);
      if (!c) continue;
      const st = av.resolve(key, c.p, c.w, c.v), top = readSpin(c.v, c.w).top * I.read + I.readAdd, sp = len(c.v), time = c.t - now;
      let s = c.q * 1.6 + rng.gauss() * 0.3;
      if (time < 0.26 && (st === 'loop' || st === 'smash')) s -= 0.9;
      if (st === 'loop') { s += (P.spin - 52) / 45 + (top < -8 ? 0.7 : 0.15) + (P.style === 'looper' ? 0.45 : 0); if (sp > 11) s -= 0.5; if (c.p.y < 0.7) s -= 0.4; if (P.style === 'chopper') s -= 0.35; if (P.style === 'hitter' && top > -10) s -= 0.4; }
      if (st === 'drive') { s += 0.55 + (P.style === 'hitter' ? 0.5 : 0); if (top < -10) s -= 1.1 + (-top - 10) / 25; if (c.p.y < 0.82) s -= 0.6; }
      if (st === 'flick') { s += (P.touch - 60) / 70 + (top < -25 ? -0.45 : 0.25); if (c.p.y < 0.88) s -= 0.5; }
      if (st === 'push') { s += (top < -4 ? 0.95 : top < 16 ? 0.35 : -2.4) + 1.6 * clamp(this.learn.under - this.learn.over, -0.2, 0.5); if (c.p.y > 1.1) s -= 0.7; }
      if (st === 'chop') { s += P.style === 'chopper' && top > -6 ? 1.7 : top > -6 && c.p.y < 0.75 ? -0.1 : -1.3; }
      if (st === 'block') { s += (sp > 8.5 ? 0.75 : -0.35) + (P.style === 'blocker' ? 0.5 : 0) + (time < 0.3 ? 0.4 : 0); if (top < -6) s -= 1.6; if (c.p.z > 2.3) s -= 0.8; }
      if (st === 'drop') { s += (P.touch - 60) / 50 + (c.p.z < 1.3 ? 0.35 : -1) + (P.style === 'chopper' ? -0.4 : 0); if (sp > 6) s -= 1.2; }
      if (st === 'smash') { s += c.p.y > 1.22 ? 1.7 : c.p.y > 1.08 ? (P.style === 'hitter' ? 0.7 : 0) : -1.8; if (top < -20) s -= 0.6; if (av.weakBall < 0.6 && c.p.y > 0.98) s += 3 * (1 - av.weakBall); }
      if (st === 'lob') s += c.p.z > 2.9 && c.q < 0.75 ? 1.1 : -2.2;
      if (s > bs) { bs = s; bk = key; bc = c; }
    }
    if (!bk || !bc) return false;
    const steady = P.steady / 100, st = av.resolve(bk, bc.p, bc.w, bc.v);
    const mx = 0.1 + 0.24 * (1 - steady), wide = 0.7625 - mx, deep = -(1.37 - 0.27 - 0.2 * (1 - steady));
    let ax = 0, az = deep, as = -9;
    const ox = opp ? -opp.x - 0.25 * opp.hand * -1 : 0; // opponent's middle, seen from here
    for (const x of [-1, -0.55, 0, 0.55, 1]) for (const z of [deep, deep + 0.24]) {
      const X = x * wide, s = Math.abs(X - ox) * (0.4 + 0.9 * P.read / 100) - Math.abs(X - bc.p.x) * 0.12 + rng.gauss() * 0.28 + (z === deep ? 0.12 : 0);
      if (s > as) { as = s; ax = X; az = z; }
    }
    if (st === 'push' && bc.p.z < 1.25 && rng.chance(P.touch / 140)) az = -0.45;
    if (av.weakBall < 0.6 && opp && bc.q > 0.5) ax = (ox > 0 ? -1 : 1) * wide; // a floating ball gets put away from the other player
    if (bc.q < 0.5) ax *= 0.6;
    { const top = readSpin(bc.v, bc.w), t = Math.max(0.12, bc.t - now), dx = bc.bx - av.x, dz = bc.bz - av.z, land = path.bouncePos ? Math.abs(path.bouncePos.z) : 1; this.hurt = sting(P, { misread: Math.abs(I.read - 1) * Math.abs(top.top) + Math.abs(I.readAdd), side: top.side, change: av.surprise, run: Math.hypot(dx, dz) / (av.vmax * t), wrong: av.vx * dx < -0.25, speed: len(path.samples[0].v), land, back: bc.stance === 'B', far: bc.p.z, clean: av.weakBall, rally }); I.sting = this.hurt.load; I.beaten = this.hurt.top; }
    I.key = bk; I.aimX = ax; I.aimZ = az;
    I.side = st === 'loop' && rng.chance(0.3) ? rng.range(-0.8, 0.8) : 0;
    I.effort = clamp((st === 'smash' ? 0.7 : 0.28) + P.power / 260 + (P.style === 'hitter' ? 0.12 : 0) + Math.min(rally, 8) * 0.015 + rng.gauss() * 0.13 - (1 - bc.q) * 0.35 + 0.3 * clamp(0.3 - I.sting, -0.6, 0.3) / 0.3 * (P.power / 100) + (bc.p.y > 1.1 ? 0.2 : 0) + 0.6 * (1 - av.weakBall), 0.05, 1);
    // Against a person on the easier levels they hold back: less pace, and not right on the lines.
    const m = opp?.intent.mercy ?? null; if (m !== null) { const g = clamp((0.75 - m) / 0.63, 0, 1); I.effort *= 1 - 0.45 * g; I.aimX *= 1 - 0.3 * g; }
    return true;
  }
}
