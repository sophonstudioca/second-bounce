import * as T from 'three';
import type { Figure } from './human.ts';

export type Who = 'near' | 'far' | 'umpire';
export interface Cut { who: Who; from: number; to: number }
export interface Moment { kind: 'point' | 'game' | 'match'; to: 1 | -1; reason: string; rally: number }

/** The game rests this long after a point, in simulated seconds (see World.tick). Cuts live inside that rest and never stretch it. */
export const REST = 1.7;
const HOLD = 0.5, BACK = 0.3, SHORTEST = 0.7, LONGEST = 1.5; // real seconds: watch the ball die, then be home before the next serve
const notable = (m: Moment) => m.kind !== 'point' || m.reason === 'winner' || m.reason === 'ace' || m.rally >= 7;

/** Which cuts to show after a point. often: 0 never, 1 big points, 2 every point. n and last keep the subjects varied. */
export function plan(m: Moment, often: number, speed: number, n: number, last: Who | null): Cut[] {
  if (!often || (often === 1 && !notable(m))) return [];
  const win: Who = m.to > 0 ? 'near' : 'far', lose: Who = m.to > 0 ? 'far' : 'near';
  if (m.kind === 'match') return [{ who: win, from: HOLD, to: 2.3 }];
  const room = REST / speed - HOLD - BACK; if (room < SHORTEST) return [];
  if (m.kind === 'game' && room >= 2 * SHORTEST) return [{ who: win, from: HOLD, to: HOLD + room / 2 }, { who: 'umpire', from: HOLD + room / 2, to: HOLD + room }];
  const to = HOLD + Math.min(room, LONGEST); if (notable(m)) return [{ who: win, from: HOLD, to }];
  const order: Who[] = ['umpire', win, lose]; let i = n % 3; if (order[i] === last) i = (i + 1) % 3;
  return [{ who: order[i], from: HOLD, to }];
}

/** Broadcast-style cuts between points. Only ever moves the camera. */
export class Closeups {
  now: Cut | null = null; private cuts: Cut[] = []; private t = 0; private n = 0; private last: Who | null = null; private to: 1 | -1 = 1;
  private head = new T.Vector3(); private seen = new T.Vector3(); private seenUp = new T.Vector3(); private side = 1; private fresh = false;
  start(m: Moment, often: number, speed: number) { if (m.kind === 'point') this.n++; this.cuts = plan(m, often, speed, this.n, this.last); this.t = 0; this.to = m.to; }
  /** Drops the rest of this point's cuts. */
  stop() { this.cuts = []; this.now = null; }
  update(dt: number, resting: boolean) {
    if (!resting) { this.stop(); return; }
    this.t += dt; const c = this.cuts.find((q) => this.t >= q.from && this.t < q.to) ?? null;
    if (c && c !== this.now) { this.fresh = true; this.last = c.who; } this.now = c;
  }
  /** A soft lamp beside the camera, on only while a close-up is showing. */
  lamp = new T.DirectionalLight('#fff3e6', 0);
  frame(cam: T.PerspectiveCamera, f: Figure, dt: number) {
    const c = this.now!, u = (this.t - c.from) / (c.to - c.from); f.headAt(this.head);
    if (this.fresh) { this.seen.copy(this.head); this.side = this.head.x > 0.15 ? -1 : this.head.x < -0.15 ? 1 : this.n % 2 ? 1 : -1; } else this.seen.lerp(this.head, 1 - Math.exp(-7 * dt)); this.fresh = false;
    const h = this.seen; // the head, smoothed, so a small sway does not shake the picture
    if (c.who === 'umpire') { cam.position.set(h.x + 2.0 - 0.12 * u, h.y + 0.16, h.z - this.to * 0.62); cam.lookAt(h.x, h.y - 0.1, h.z + this.to * 0.12); cam.fov = 36; }
    else { const fz = c.who === 'near' ? -1 : 1, d = 1.5 - 0.12 * u; cam.position.set(h.x + this.side * d * 0.32, h.y + 0.05, h.z + fz * d); cam.lookAt(h.x, h.y + 0.05, h.z); cam.fov = 31; }
    cam.updateProjectionMatrix(); this.lamp.intensity = 1.15; this.lamp.target.position.copy(h); this.lamp.position.copy(cam.position).add(this.seenUp.set(this.side * 0.9, 0.55, 0));
  }
}
