import type { Avatar, Contact, FreeSwing } from './avatar.ts';
import type { World } from './world.ts';
import type { Path } from './physics.ts';
import type { Mercy } from './easy.ts';
import { SERVE_STYLES, type ServeStyle } from './strokes.ts';
import { clamp } from './vec.ts';
import type { Lift } from './tactics.ts';

/** The brush read off the mouse: up is topspin, down is backspin, across is sidespin. Speed is the amount, 0..1. */
export interface Brush { spin: number; side: number; amount: number; settled: boolean }
export const FLAT: Brush = { spin: 0, side: 0, amount: 0, settled: true };
export interface FullInput { press: 'F' | 'B' | null; space: boolean; mx: number; mz: number; aimX: number; aimZ: number; brush: Brush; lift?: Lift }

/** Power without Space, and the seconds of holding it takes to go from there to full. HELP is the last step the body takes by itself, in metres per ball. */
export const BASE = 0.2, FILL = 0.8, HELP = 0.28;

/** Full control: you run, you choose forehand or backhand, you brush the spin and Space sets the power. The body only times the contact. */
export class Full {
  /** What the next stroke has: BASE until Space is held. Letting go keeps it, pressing again starts over. */
  power = BASE; charging = false; side: 'F' | 'B' | null = null; brush: Brush = FLAT; lift: Lift = 0;
  /** The height picked for the next shot. It goes back to normal once that shot is played. */
  arc: Lift = 0;
  /** The serve picked with the number keys. Right click always plays the backhand one. */
  pick: ServeStyle = 'pendulum';
  /** A click that came before the ball was on its way. It counts as soon as it is. */
  queued: 'F' | 'B' | null = null; private space = false; private phase = ''; private rest = 0;
  reset() { this.side = this.queued = null; this.brush = FLAT; this.spent(); }
  /** 0 without Space, 1 at full. */
  get fill() { return (this.power - BASE) / (1 - BASE); }
  private spent() { this.power = BASE; this.charging = false; }

  /** dt is real seconds, so holding feels the same at every game speed. */
  update(w: World, dt: number, i: FullInput, m: Mercy, steady: number) {
    const a = w.near, I = a.intent, serving = w.server === 1 && (w.phase === 'ready' || w.phase === 'toss') && (!w.drill || !!w.drill.serve);
    I.auto = 0; I.help = HELP; I.mercy = m.miss; I.guard = 1; I.now = false; I.side = 0; I.mx = i.mx; I.mz = i.mz;
    if (w.phase !== this.phase) { if (w.phase === 'rally' ? w.lastHitter === 1 : w.phase !== 'toss') { this.reset(); if (w.phase === 'ready') this.space = false; } this.phase = w.phase; } // a new point: a Space already held starts filling
    this.charge(dt, i.space); this.rest -= dt;
    if (serving) { this.serve(w, i); return; }
    const incoming = w.phase === 'rally' && w.lastHitter === -1;
    if (i.press && this.rest <= 0 && (w.phase === 'rally' || w.phase === 'toss' || (w.phase === 'ready' && w.drill))) this.queued = i.press; // rest: a double click must not start the next stroke
    if (w.phase !== 'rally') { this.side = null; this.drop(a); return; }
    if (this.queued && incoming && !(a.swing && !a.swing.done)) { this.side = this.queued; this.queued = null; this.brush = FLAT; a.swing = null; a.prepT = -1; }
    if (!this.side) { this.drop(a); return; }
    // The shot has been played: finish the follow-through, then wait for the next click.
    if (a.swing?.done) { this.side = this.queued = null; this.rest = 0.3; this.arc = 0; this.spent(); this.drop(a); return; }
    this.brush = i.brush; this.lift = i.lift ?? this.arc;
    I.stance = this.side; I.free = this.swing(); I.effort = this.power; I.steady = steady; I.aimX = i.aimX; I.aimZ = i.aimZ;
    if (!a.swing) I.key = a.freeKey(I.free, a.plan?.p ?? { x: 0, y: 1, z: 1.6 });
    a.frozen = null; a.frozen = Math.max(m.prep, a.charge(w.time));
  }
  private swing(): FreeSwing { const b = this.brush; return { pace: this.power, spin: b.spin, side: b.side, over: 0, early: false, amount: b.amount, settled: b.settled, full: true, lift: this.lift }; }
  private drop(a: Avatar) { const I = a.intent; I.key = null; I.free = null; I.stance = null; I.effort = null; a.frozen = null; }
  private charge(dt: number, on: boolean) { if (on && !this.space) { this.charging = true; this.power = BASE; } this.space = on; if (!on) this.charging = false; if (this.charging) this.power = Math.min(1, this.power + (dt * (1 - BASE)) / FILL); }

  private serve(w: World, i: FullInput) {
    this.drop(w.near);
    if (w.phase === 'ready') {
      if (i.press) this.queued = i.press;
      w.style.near = this.queued === 'B' ? 'backhand' : this.pick; this.side = null; this.brush = FLAT;
      if (!this.queued || w.time - w.phaseT < 0.25 || !w.settled) return;
      this.side = SERVE_STYLES[w.style.near].stance; this.queued = null; w.startToss('push'); if (!w.toss) return; w.toss.auto = 0.95; w.releaseToss();
    }
    const t = w.toss; if (!t) return; this.brush = i.brush;
    const b = this.brush, roll = b.spin < -0.1 ? 0 : 0.6 * this.fill * (1 - Math.min(1, Math.abs(b.side)));
    t.free = { spin: Math.min(1, b.spin + roll), side: b.side, pace: this.fill }; t.aimX = clamp(i.aimX, -0.7, 0.7); t.aimZ = this.depth(i.aimZ);
  }

  /** Where a serve lands: a serve is only as fast as it is long, so power carries it deeper than the ring was put. */
  depth(z: number) { const a = clamp(z, -1.28, -0.34); return a + (Math.min(a, -1.24) - a) * this.fill; }

  /** Where the ball could be met and which side it suits from where the player is standing: null when nobody has to do anything. side is null when it is out of reach of both. */
  read(w: World): { at: Contact; side: 'F' | 'B' | null } | null {
    if (w.phase !== 'rally' || w.lastHitter !== -1 || !w.path || w.time < w.near.seenT) return null; const a = w.near, I = a.intent, p = w.path as Path, was = I.stance, plan = a.plan; I.stance = null; a.plan = null;
    const at = a.findContact(p, w.time, 'drive', false, false); let side: 'F' | 'B' | null = null, q = 0.12; for (const s of ['F', 'B'] as const) { I.stance = s; const c = a.findContact(p, w.time, 'drive', false, true); if (c && c.q > q) { q = c.q; side = s; } } I.stance = was; a.plan = plan;
    return at && { at, side };
  }
}
