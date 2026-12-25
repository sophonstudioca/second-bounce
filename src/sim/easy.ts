import type { Avatar } from './avatar.ts';
import type { World } from './world.ts';
import type { Key } from './strokes.ts';
import type { Path } from './physics.ts';
import { readSpin } from './solver.ts';
import { clamp } from './vec.ts';

/** The two things a player can ask for with simple controls. */
export type Act = 'hit' | 'soft';
export interface EasyInput { press: Act | null; held: boolean; aimX: number; aimZ: number }

export const TAP = 0.3;             // power of a quick click
const FULL = 0.5, EARLY = 0.45;     // seconds of holding for full power; how long a click made too soon is remembered

/** Choose the stroke a coach would call for: the player only says "hit it" or "keep it soft". */
export function pickStroke(a: Avatar, path: Path, now: number, act: Act): Key {
  const c = a.findContact(path, now, act === 'hit' ? 'drive' : 'block', false, false); if (!c) return act === 'hit' ? 'drive' : 'block';
  const top = readSpin(c.v, c.w).top;
  // Far back there is no pushing a long backspin ball safely: roll it over instead.
  if (act === 'soft') return c.p.z > 2.9 ? 'lob' : top < 6 ? (c.p.z > 1.9 ? 'loop' : 'push') : c.p.z > 2.3 ? 'push' : 'block';
  const high = a.findContact(path, now, 'smash', false, false);
  if (high && high.p.y > 1.2 && high.q > 0.4 && top > -20) return 'smash';
  return top < -6 || c.p.y < 0.82 ? 'loop' : 'drive';
}

/** How kind each level is: the least preparation a late click still gets, and how much wilder full power is. */
export interface Mercy { prep: number; risk: number; steady: number; miss: number } // miss: how often a hopeless choice misses outright, instead of only coming off weak
export const MERCY: Record<'casual' | 'club' | 'pro', Mercy> = { casual: { prep: 0.6, risk: 0.5, steady: 1, miss: 0.12 }, club: { prep: 0.3, risk: 1.3, steady: 1.25, miss: 0.4 }, pro: { prep: 0, risk: 1.6, steady: 1.5, miss: 0.75 } };

/** Point and click: aim at a spot, press to hit, hold for more power. Feet, stroke and timing look after themselves. */
export class Easy {
  act: Act | null = null; power = 0;
  private want: Act | null = null; private wantT = 0; private down = false; private pickT = 0;
  reset() { this.act = this.want = null; this.power = 0; this.down = false; }

  /** dt is real seconds, so holding feels the same at every game speed. */
  update(w: World, dt: number, i: EasyInput, m: Mercy) {
    const a = w.near, I = a.intent, mine = w.server === 1, incoming = w.phase === 'rally' && w.lastHitter === -1;
    I.mx = I.mz = I.side = 0; I.free = null; I.now = false; I.mercy = m.miss; I.guard = 0.45;
    if (w.phase === 'dead' || w.phase === 'over') { this.reset(); I.key = null; a.frozen = null; return; }
    if (i.press) { this.want = i.press; this.wantT = 0; } else if (this.want && !i.held && !(mine && w.phase === 'ready') && (this.wantT += dt) > EARLY) this.want = null;
    if (mine && w.phase === 'ready') {
      if (this.want && w.time - w.phaseT > 0.25) { this.act = this.want; this.want = null; this.down = true; this.power = TAP; w.startToss(this.act === 'soft' ? 'push' : 'drive'); if (w.toss) { w.toss.auto = 0.95; w.releaseToss(); } }
    }
    if (w.toss && mine) {
      this.charge(dt, i.held); if (this.act === 'hit') w.toss.key = this.power > 0.85 ? 'smash' : 'drive';
      w.toss.aimX = i.aimX; w.toss.aimZ = clamp((w.toss.key === 'push' ? -0.5 : -1.12) + (i.aimZ + 0.95) * 0.35, -1.28, -0.4); return;
    }
    // Our own shot has left: let the follow-through finish, then be ready for the next click.
    if (!incoming) { if (this.act && w.phase === 'rally' && (!a.swing || a.swing.done)) { this.act = null; I.key = null; a.frozen = null; } return; }
    if (this.want && !(a.swing && !a.swing.done)) {
      if (a.swing) { a.swing = null; a.prepT = -1; }
      this.act = this.want; this.want = null; this.down = true; this.power = TAP; this.pickT = 0;
    }
    if (!this.act) return;
    this.charge(dt, i.held);
    if (!a.swing && w.path && w.time >= a.seenT && w.time >= this.pickT) { I.key = pickStroke(a, w.path, w.time, this.act); this.pickT = w.time + 0.04; }
    I.key ??= this.act === 'hit' ? 'drive' : 'block';
    I.aimX = i.aimX; I.aimZ = i.aimZ; 
    // Holding longer hits harder but wilder. A late click leaves less time to prepare, which costs control.
    I.effort = this.act === 'soft' ? 0 : this.power; I.steady = m.steady * (1 + (m.risk * Math.max(0, this.power - 0.6)) / 0.4);
    a.frozen = null; a.frozen = Math.max(m.prep, a.charge(w.time));
  }
  private charge(dt: number, held: boolean) { if (!held || this.act === 'soft') this.down = false; if (this.down) this.power = Math.min(1, this.power + (dt * (1 - TAP)) / FULL); }
}
