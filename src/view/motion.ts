import { clamp } from '../sim/vec.ts';
import type { ServeStyle, Stroke } from '../sim/strokes.ts';

/**
 * Body motion, written as key poses read off match and training footage frame by frame, then timed around ball contact.
 * Everything is for a right-hander facing the table (-z), in metres from the point the simulation calls "the player";
 * left-handers are mirrored. Angles are radians: positive yaw turns to the player's left, so a forehand backswing is negative.
 */
export interface Pose {
  py: number; cy: number;              // pelvis and chest yaw
  ln: number; sd: number;              // trunk lean forward, tilt to the right
  hh: number; hx: number; hz: number;  // hip height as a share of standing, hip offset
  r: V; n: V; u: V;                    // racket centre, the way its forehand side points, the way its tip points
  e: V;                                // where the elbow wants to go, seen from the chest
  f: V;                                // free hand
  rf: V; lf: V;                        // right and left foot: x, heel lift (0 flat, 1 on the toes), z
}
type V = [number, number, number];
const deg = Math.PI / 180;
const P = (py: number, cy: number, ln: number, sd: number, hh: number, hx: number, hz: number, r: V, n: V, u: V, e: V, f: V, rf: V, lf: V): Pose => ({ py: py * deg, cy: cy * deg, ln: ln * deg, sd: sd * deg, hh, hx, hz, r, n, u, e, f, rf, lf });

// Waiting in a rally: feet well outside the shoulders, weight on the balls of the feet, racket in front of the belly, both elbows free.
export const READY = P(-6, -4, 34, 0, 0.84, 0, 0.16, [0.17, 0.99, -0.36], [-0.75, 0.05, -0.62], [-0.25, 0.42, -0.87], [0.9, -0.85, 0.3], [-0.27, 1.02, -0.38], [0.36, 0.3, 0.12], [-0.36, 0.25, -0.02]);
// Receiving serve: lower, chest over the table edge.
export const RECEIVE = P(-10, -8, 46, 2, 0.78, 0.02, 0.2, [0.16, 0.9, -0.36], [-0.7, 0.1, -0.65], [-0.25, 0.35, -0.9], [0.95, -0.85, 0.25], [-0.26, 0.94, -0.4], [0.4, 0.35, 0.2], [-0.38, 0.25, -0.02]);
// Between points: upright, arms hanging, racket by the thigh.
export const EASY = P(0, 3, 5, 1, 0.985, 0, 0.12, [0.33, 0.66, -0.02], [-0.95, 0.05, -0.2], [0.05, -0.72, -0.68], [0.5, -0.6, 1], [-0.27, 0.78, -0.02], [0.13, 0, 0.03], [-0.13, 0, -0.03]);

// Backhand poses are written with the side that hits the ball. Turned over here, so the racket is one solid thing that
// has to be rotated from a forehand to a backhand, not a face that changes sides.
const turned = (m: Move): Move => { const t = (p: Pose): Pose => ({ ...p, n: [-p.n[0], -p.n[1], -p.n[2]] }); return { ...m, load: t(m.load), hit: t(m.hit), end: t(m.end) }; };
interface Move { load: Pose; hit: Pose; end: Pose; wind: number; through: number; hold: number }
const F_LOOP: Move = { // side-on, low, arm hanging almost straight behind the hip; then up and through to the forehead with a folded elbow
  load: P(-52, -84, 44, 13, 0.735, 0.13, 0.24, [0.4, 0.44, 0.88], [-0.6, -0.75, -0.3], [0.4, -0.5, 0.75], [0.75, -0.25, 0.65], [-0.1, 1.2, -0.56], [0.48, 0.1, 0.3], [-0.42, 0.35, -0.12]),
  hit: P(-8, -22, 30, 7, 0.82, 0.03, 0.12, [0.52, 1.0, -0.3], [-0.2, -0.3, -0.93], [0.85, -0.2, -0.45], [0.7, -1, 0.5], [-0.32, 1.32, -0.34], [0.48, 0.6, 0.26], [-0.42, 0.1, -0.12]),
  end: P(24, 38, 21, -5, 0.87, -0.1, 0.02, [0.02, 1.42, -0.58], [-0.86, -0.42, 0.1], [-0.35, 0.86, -0.3], [1, 0.1, -0.5], [-0.46, 1.08, 0.08], [0.46, 0.95, 0.2], [-0.42, 0, -0.12]), wind: 0.42, through: 0.17, hold: 0.09 };
const F_DRIVE: Move = {
  load: P(-36, -62, 36, 8, 0.79, 0.09, 0.2, [0.52, 0.64, 0.6], [-0.35, -0.35, -0.87], [0.66, -0.34, 0.66], [0.75, -0.6, 0.6], [-0.18, 1.16, -0.52], [0.44, 0.15, 0.24], [-0.38, 0.3, -0.08]),
  hit: P(-8, -20, 30, 5, 0.83, 0.03, 0.12, [0.52, 1.0, -0.32], [-0.15, -0.2, -0.95], [0.88, 0.05, -0.42], [0.7, -1, 0.5], [-0.35, 1.22, -0.3], [0.44, 0.5, 0.22], [-0.38, 0.1, -0.08]),
  end: P(15, 26, 24, -3, 0.86, -0.07, 0.05, [-0.02, 1.3, -0.5], [-0.82, -0.42, -0.35], [-0.2, 0.86, -0.46], [1, -0.25, -0.35], [-0.42, 1.07, 0.02], [0.42, 0.75, 0.18], [-0.38, 0, -0.08]), wind: 0.36, through: 0.15, hold: 0.07 };
const F_SMASH: Move = {
  load: P(-55, -86, 16, 14, 0.87, 0.12, 0.24, [0.66, 1.34, 0.3], [-0.4, 0.1, -0.9], [0.62, 0.45, 0.62], [0.5, -0.3, 0.9], [-0.12, 1.56, -0.5], [0.46, 0.1, 0.3], [-0.4, 0.5, -0.12]),
  hit: P(-6, -14, 20, 5, 0.9, 0.02, 0.1, [0.5, 1.26, -0.34], [-0.15, -0.35, -0.92], [0.85, 0.3, -0.42], [0.75, -0.6, 0.4], [-0.38, 1.3, -0.2], [0.46, 0.8, 0.22], [-0.4, 0, -0.12]),
  end: P(30, 50, 36, -6, 0.84, -0.14, -0.02, [-0.36, 0.98, -0.36], [-0.8, -0.5, 0.35], [-0.72, 0.1, -0.68], [0.9, -0.2, -0.6], [-0.42, 1.02, 0.16], [0.44, 1, 0.14], [-0.4, 0, -0.12]), wind: 0.42, through: 0.19, hold: 0.06 };
const F_SOFT: Move = { // push, block, drop: the body stays quiet, the forearm does the work
  load: P(-20, -32, 38, 5, 0.8, 0.06, 0.12, [0.45, 1.06, -0.1], [-0.2, 0.35, -0.9], [0.72, 0.42, -0.55], [0.7, -0.9, 0.6], [-0.36, 1.05, -0.26], [0.4, 0.2, 0.1], [-0.36, 0.25, -0.04]),
  hit: P(-14, -22, 40, 4, 0.8, 0.05, 0.05, [0.5, 1.0, -0.36], [-0.12, 0.3, -0.94], [0.8, 0.15, -0.58], [0.7, -0.9, 0.5], [-0.48, 1.1, -0.06], [0.4, 0.3, 0.1], [-0.36, 0.15, -0.04]),
  end: P(-6, -10, 42, 3, 0.8, 0.02, -0.02, [0.34, 0.98, -0.56], [-0.2, 0.35, -0.9], [0.6, 0.1, -0.78], [0.7, -0.9, 0.3], [-0.5, 1.12, 0.04], [0.4, 0.45, 0.1], [-0.36, 0.1, -0.04]), wind: 0.26, through: 0.15, hold: 0.04 };
const F_CHOP: Move = {
  load: P(-44, -66, 20, 8, 0.84, 0.1, 0.2, [0.56, 1.34, 0.12], [-0.3, 0.3, -0.9], [0.5, 0.75, 0.42], [0.7, -0.5, 0.6], [-0.2, 1.24, -0.5], [0.46, 0.15, 0.3], [-0.4, 0.3, -0.1]),
  hit: P(-20, -34, 34, 9, 0.76, 0.06, 0.12, [0.52, 0.86, -0.28], [-0.1, 0.65, -0.75], [0.82, -0.1, -0.52], [0.6, -1, 0.5], [-0.42, 1.14, -0.16], [0.46, 0.4, 0.28], [-0.4, 0.1, -0.1]),
  end: P(4, 6, 42, 5, 0.74, -0.03, 0.0, [0.14, 0.7, -0.62], [-0.2, 0.92, -0.35], [0.4, -0.2, -0.9], [0.6, -1, 0.2], [-0.52, 1.1, 0.06], [0.44, 0.7, 0.24], [-0.4, 0.05, -0.1]), wind: 0.38, through: 0.18, hold: 0.06 };
const B_LOOP = turned({ // coil down over the hips, racket tucked by the left hip, elbow out in front; the forearm flings up and out
  load: P(10, 20, 56, -3, 0.75, -0.05, 0.22, [-0.1, 0.74, -0.2], [0.25, -0.72, -0.64], [-0.78, -0.45, 0.42], [1, 0.05, -0.85], [-0.36, 0.92, -0.32], [0.42, 0.25, 0.06], [-0.42, 0.2, 0.0]),
  hit: P(2, 6, 42, 0, 0.82, 0, 0.12, [-0.12, 1.0, -0.42], [0.05, -0.32, -0.94], [-0.75, 0.35, -0.55], [1, -0.05, -0.6], [-0.48, 1.12, -0.1], [0.42, 0.4, 0.06], [-0.42, 0.35, 0.0]),
  end: P(-8, -14, 27, 2, 0.88, 0.05, 0.05, [0.54, 1.33, -0.66], [0.72, -0.1, -0.68], [0.35, 0.86, -0.36], [1, -0.35, -0.2], [-0.56, 1.24, 0.08], [0.42, 0.55, 0.06], [-0.42, 0.55, 0.0]), wind: 0.38, through: 0.15, hold: 0.08 });
const B_DRIVE = turned({
  load: P(7, 14, 47, -2, 0.79, -0.03, 0.18, [-0.1, 0.9, -0.2], [0.15, -0.35, -0.92], [-0.82, 0.15, 0.4], [1, -0.1, -0.7], [-0.34, 0.97, -0.34], [0.4, 0.25, 0.06], [-0.4, 0.2, 0.0]),
  hit: P(1, 4, 39, 0, 0.82, 0, 0.1, [-0.12, 1.02, -0.44], [0.03, -0.2, -0.98], [-0.8, 0.42, -0.42], [1, -0.15, -0.5], [-0.46, 1.1, -0.14], [0.4, 0.35, 0.06], [-0.4, 0.3, 0.0]),
  end: P(-6, -9, 31, 1, 0.855, 0.03, 0.04, [0.36, 1.2, -0.7], [0.5, -0.28, -0.82], [0.1, 0.86, -0.5], [1, -0.4, -0.2], [-0.52, 1.17, 0.0], [0.4, 0.45, 0.06], [-0.4, 0.4, 0.0]), wind: 0.32, through: 0.14, hold: 0.06 });
const B_SOFT = turned({
  load: P(5, 9, 40, -1, 0.8, -0.02, 0.12, [-0.08, 1.06, -0.24], [0.05, 0.32, -0.94], [-0.78, 0.5, 0.1], [1, -0.5, -0.4], [-0.35, 1.0, -0.3], [0.38, 0.25, 0.06], [-0.38, 0.2, 0.0]),
  hit: P(2, 4, 42, 0, 0.8, 0, 0.05, [-0.12, 1.0, -0.46], [0, 0.25, -0.97], [-0.82, 0.42, -0.3], [1, -0.5, -0.4], [-0.45, 1.05, -0.12], [0.38, 0.3, 0.06], [-0.38, 0.25, 0.0]),
  end: P(-2, 0, 44, 0, 0.8, 0.01, -0.02, [0.0, 0.98, -0.62], [0.1, 0.35, -0.92], [-0.6, 0.42, -0.62], [1, -0.55, -0.3], [-0.48, 1.08, -0.02], [0.38, 0.35, 0.06], [-0.38, 0.35, 0.0]), wind: 0.24, through: 0.14, hold: 0.04 });
const B_CHOP = turned({
  load: P(26, 44, 24, -6, 0.84, -0.08, 0.18, [-0.3, 1.34, -0.08], [0.2, 0.4, -0.88], [-0.55, 0.76, 0.3], [1, 0.1, -0.5], [-0.42, 1.12, 0.0], [0.4, 0.3, -0.04], [-0.44, 0.15, 0.2]),
  hit: P(12, 22, 36, -5, 0.77, -0.04, 0.1, [-0.14, 0.88, -0.42], [0.05, 0.62, -0.78], [-0.85, 0.05, -0.5], [1, -0.4, -0.4], [-0.45, 1.0, 0.04], [0.4, 0.4, -0.04], [-0.44, 0.3, 0.2]),
  end: P(-6, -8, 42, -1, 0.75, 0.03, 0.0, [0.3, 0.7, -0.58], [0.25, 0.9, -0.35], [0.25, -0.1, -0.95], [1, -0.7, 0], [-0.56, 1.14, 0.18], [0.4, 0.5, -0.04], [-0.44, 0.5, 0.2]), wind: 0.38, through: 0.18, hold: 0.06 });
/**
 * Serves, read off slow-motion coaching footage of all four. Each goes: settle over the ball, stand up tall as it is thrown, coil, whip, finish.
 * The feet stay where they are until the ball is gone, and point where the hips point. yaw is the way each foot is turned, right then left, in degrees.
 */
export interface ServeMove extends Move { set: Pose; up: Pose; cock: Pose; yaw: [number, number] }
const SIDE: [V, V] = [[-0.04, 0.05, 0.42], [0.04, 0.05, -0.24]]; // side-on: left foot by the table, right foot well behind it
const PEND_SET = P(-62, -66, 40, 3, 0.86, -0.1, 0.16, [0.4, 1.02, -0.06], [-0.2, 0.75, -0.6], [0.7, 0.15, -0.6], [0.9, -0.6, 0.6], [0.36, 0.95, -0.24], ...SIDE);
const PEND_UP = P(-64, -72, 10, 4, 0.93, -0.02, 0.19, [0.24, 0.66, 0.62], [0.75, 0.1, -0.6], [0.45, -0.85, 0.2], [0.15, -0.3, 1], [0.4, 1.2, -0.22], ...SIDE);
/** Pendulum: the racket hangs back by the hip, the elbow lifts, and the forearm swings down and in toward the belly. */
const PENDULUM: ServeMove = { set: PEND_SET, up: PEND_UP, yaw: [-84, -58],
  cock: P(-62, -80, 26, 6, 0.89, -0.04, 0.16, [0.3, 1.1, 0.34], [0.3, 0.55, -0.75], [0.55, 0.0, 0.8], [0.9, 0.35, 0.6], [0.2, 1.06, -0.36], ...SIDE),
  load: PEND_UP,
  hit: P(-48, -54, 42, 5, 0.83, -0.08, 0.05, [0.36, 0.94, -0.26], [-0.2, 0.6, -0.75], [0.62, -0.6, -0.35], [0.95, 0.35, 0.3], [-0.24, 1.22, -0.4], ...SIDE),
  end: P(-20, -20, 38, 1, 0.84, 0.0, 0.0, [0.1, 1.0, -0.36], [-0.75, 0.35, -0.5], [0.1, -0.3, -0.9], [1, 0.05, 0.2], [-0.42, 1.12, -0.22], [0.3, 0.7, 0.2], [-0.2, 0.05, -0.16]), wind: 0.4, through: 0.15, hold: 0.06 };
/** Reverse pendulum: the same until the last moment, then the racket tucks in by the belly and the elbow throws it outward. */
const REVERSE: ServeMove = { set: PEND_SET, up: PEND_UP, yaw: [-84, -58],
  cock: P(-60, -64, 32, 2, 0.89, -0.06, 0.14, [0.2, 1.08, -0.04], [0.5, 0.45, -0.7], [0.2, -0.6, -0.75], [1, 0.35, 0.1], [0.12, 1.04, -0.4], ...SIDE),
  load: PEND_UP,
  hit: P(-48, -54, 40, 3, 0.84, -0.08, 0.05, [0.36, 0.94, -0.26], [0.1, 0.6, -0.78], [0.45, -0.62, -0.6], [1, 0.4, 0.1], [-0.24, 1.22, -0.4], ...SIDE),
  end: P(-32, -34, 34, 2, 0.85, 0.0, 0.0, [0.5, 1.02, -0.42], [0.1, 0.85, -0.5], [0.75, -0.1, -0.65], [0.8, -0.5, 0.4], [-0.42, 1.12, -0.24], [0.3, 0.7, 0.2], [-0.2, 0.05, -0.16]), wind: 0.4, through: 0.16, hold: 0.07 };
const SQUARE: [V, V] = [[0.29, 0.1, 0.14], [-0.3, 0.05, -0.04]];
/** Tomahawk: nearly square to the table, racket up beside the ear with the tip to the ceiling, then a chop down and across. */
const TOMAHAWK: ServeMove = { set: P(-16, -20, 32, 1, 0.85, 0.0, 0.14, [0.28, 1.26, -0.3], [-0.94, 0.05, -0.2], [0.0, 0.94, -0.3], [0.9, -0.8, 0.3], [0.02, 0.95, -0.4], ...SQUARE), yaw: [-26, 6],
  up: P(-20, -34, 8, 3, 0.95, 0.02, 0.16, [0.36, 1.5, -0.06], [-0.85, 0.05, -0.5], [0.12, 0.96, 0.15], [0.9, -0.7, 0.4], [0.0, 1.26, -0.36], ...SQUARE),
  cock: P(-20, -38, 14, 5, 0.91, 0.03, 0.15, [0.4, 1.4, -0.06], [-0.7, 0.15, -0.7], [0.3, 0.9, 0.2], [0.9, -0.6, 0.5], [-0.04, 1.22, -0.36], ...SQUARE),
  load: PEND_UP,
  hit: P(-12, -20, 40, 5, 0.78, 0.0, 0.1, [0.24, 0.96, -0.42], [-0.6, 0.35, -0.72], [0.1, 0.6, -0.78], [0.8, -0.8, 0.4], [-0.38, 1.12, -0.26], ...SQUARE),
  end: P(8, 16, 42, -3, 0.78, -0.03, 0.02, [-0.14, 0.82, -0.44], [-0.75, 0.55, 0.1], [-0.45, 0.15, -0.88], [0.9, -0.6, -0.1], [-0.34, 1.0, -0.06], [0.33, 0.45, 0.14], [-0.33, 0.05, -0.04]), wind: 0.4, through: 0.15, hold: 0.07 };
const OPEN: [V, V] = [[0.3, 0.05, -0.1], [-0.32, 0.1, 0.12]];
/** Backhand: square on, racket tucked under the free arm with the elbow in front, then a sweep out to the playing side. */
const BACKHAND: ServeMove = { set: P(8, 12, 34, -1, 0.86, -0.02, 0.16, [-0.12, 1.14, -0.24], [0.15, 0.4, 0.9], [-0.95, 0.05, 0.05], [1, 0.0, -0.8], [0.0, 0.95, -0.4], ...OPEN), yaw: [-10, 22],
  up: P(12, 22, 9, -2, 0.955, -0.04, 0.18, [-0.2, 1.22, -0.18], [0.3, 0.25, 0.9], [-0.92, 0.2, 0.3], [1, 0.05, -0.9], [0.0, 1.22, -0.38], ...OPEN),
  cock: P(14, 28, 18, -3, 0.91, -0.05, 0.16, [-0.24, 1.14, -0.16], [0.4, 0.1, 0.9], [-0.9, -0.1, 0.35], [1, 0.1, -0.8], [-0.16, 1.16, -0.38], ...OPEN),
  load: PEND_UP,
  hit: P(4, 6, 33, 0, 0.86, 0.0, 0.1, [0.0, 0.95, -0.38], [0.05, -0.45, 0.88], [-0.7, -0.6, -0.3], [1, 0.3, -0.5], [-0.44, 1.12, -0.2], ...OPEN),
  end: P(-8, -14, 28, 2, 0.88, 0.04, 0.08, [0.38, 1.0, -0.46], [-0.45, -0.3, 0.8], [0.25, -0.6, -0.75], [1, 0.0, 0.1], [-0.52, 1.12, -0.02], [0.33, 0.35, -0.04], [-0.34, 0.2, 0.1]), wind: 0.4, through: 0.16, hold: 0.07 };
for (const m of [PENDULUM, REVERSE, TOMAHAWK, BACKHAND]) m.load = m.cock;
export const SERVE_MOVES: Record<ServeStyle, ServeMove> = { pendulum: PENDULUM, reverse: REVERSE, tomahawk: TOMAHAWK, backhand: BACKHAND };
/** The body t seconds into the toss, with the ball due at the racket at t = due. */
export function servePose(m: ServeMove, t: number, due: number): Pose {
  if (t <= 0) return m.set; const a = smooth(t / (due * 0.52)), b = smooth((t - due * 0.6) / (due * 0.26)), c = clamp((t - due + 0.12) / 0.12, 0, 1);
  const up = mix(m.set, m.up, () => a), coil = b > 0 ? mix(up, m.cock, () => b) : up; return c > 0 ? mix(coil, m.hit, (g) => clamp(c + LEAD[g] * 5 * (c > 0 ? c : 0), 0, 1) ** 1.6) : coil;
}

export type Kind = Stroke | 'serve';
export function moveFor(kind: Kind, stance: 'F' | 'B', style: ServeStyle = 'pendulum'): Move {
  if (kind === 'serve') return SERVE_MOVES[style]; const f = stance === 'F';
  if (kind === 'loop' || kind === 'lob') return f ? F_LOOP : B_LOOP; if (kind === 'smash') return f ? F_SMASH : B_DRIVE; if (kind === 'chop') return f ? F_CHOP : B_CHOP;
  if (kind === 'drive' || kind === 'flick') return f ? F_DRIVE : B_DRIVE; return f ? F_SOFT : B_SOFT;
}

const NUM = ['py', 'cy', 'ln', 'sd', 'hh', 'hx', 'hz'] as const, VEC = ['r', 'n', 'u', 'e', 'f', 'rf', 'lf'] as const;
export type Group = 'pelvis' | 'chest' | 'arm' | 'free' | 'feet';
const GROUP: Record<string, Group> = { py: 'pelvis', hh: 'pelvis', hx: 'pelvis', hz: 'pelvis', cy: 'chest', ln: 'chest', sd: 'chest', r: 'arm', n: 'arm', u: 'arm', e: 'arm', f: 'free', rf: 'feet', lf: 'feet' };
/** Seconds each part runs ahead of the arm on the forward swing: legs and hips first, then the chest, then the arm whips through. */
const LEAD: Record<Group, number> = { pelvis: 0.055, chest: 0.03, arm: 0, free: 0.045, feet: 0.05 };
const smooth = (u: number) => { u = clamp(u, 0, 1); return u * u * u * (u * (6 * u - 15) + 10); };

/** Turn a point on the floor plan by yaw. */
const spin = (p: V, yaw: number, ox = 0, oz = 0): V => { const c = Math.cos(yaw), s = Math.sin(yaw); return [p[0] * c + p[2] * s + ox, p[1], p[2] * c - p[0] * s + oz]; };
/**
 * Hands and racket as the chest sees them (and back again). Everything is blended this way round, so the arms are carried by the
 * turning trunk: blended in the room instead, a hand cuts straight through the ribs whenever the chest turns away from it.
 */
const onChest = (p: Pose): Pose => ({ ...p, r: spin([p.r[0] - p.hx, p.r[1], p.r[2] - p.hz], -p.cy), f: spin([p.f[0] - p.hx, p.f[1], p.f[2] - p.hz], -p.cy), n: spin(p.n, -p.cy), u: spin(p.u, -p.cy) });
const offChest = (p: Pose): Pose => ({ ...p, r: spin(p.r, p.cy, p.hx, p.hz), f: spin(p.f, p.cy, p.hx, p.hz), n: spin(p.n, p.cy), u: spin(p.u, p.cy) });
export const packChest = (p: Pose) => pack(onChest(p)), unpackChest = (a: number[]) => offChest(unpack(a));

export function mix(a0: Pose, b0: Pose, k: (g: Group) => number): Pose { const a = onChest(a0), b = onChest(b0);
  const o = {} as Pose; for (const c of NUM) { const w = k(GROUP[c]); o[c] = a[c] + (b[c] - a[c]) * w; }
  for (const c of VEC) { const w = k(GROUP[c]), p = a[c], q = b[c]; o[c] = [p[0] + (q[0] - p[0]) * w, p[1] + (q[1] - p[1]) * w, p[2] + (q[2] - p[2]) * w]; } return offChest(o);
}
export const RECOVER = 0.34, SWING = 0.15;
/** The pose t seconds after contact (negative before it). amp scales how much of a backswing there is time and need for. */
export function strokePose(m: Move, base: Pose, t: number, amp: number): Pose {
  const load = mix(m.hit, m.load, () => amp), from = -SWING - m.wind;
  const back = () => mix(base, load, (g) => smooth((t + LEAD[g] * 1.5 - from) / (m.wind - 0.02)));
  if (t < -SWING - 0.06) return back();
  if (t < m.through + m.hold) {
    // One continuous curve per part: coil, uncoil through the ball, ease into the finish.
    const w = (g: Group) => { const u = t + LEAD[g]; return u < 0 ? [clamp(1 + u / SWING, 0, 1) ** 1.9, 0] : [1, 1 - (1 - clamp(u / m.through, 0, 1)) ** 2.3]; };
    const a = back();
    return mix(mix(a, m.hit, (g) => w(g)[0]), m.end, (g) => w(g)[1] * (0.55 + 0.45 * amp));
  }
  const end = mix(m.hit, m.end, () => 0.55 + 0.45 * amp); return mix(end, base, (g) => smooth((t - m.through - m.hold + LEAD[g]) / RECOVER));
}
export const over = (m: Move) => m.through + m.hold + RECOVER;

/** Flat list of numbers, for blending out the jump when one movement replaces another. */
export const CHANNELS = 28;
export const pack = (p: Pose) => [...NUM.map((c) => p[c]), ...VEC.flatMap((c) => p[c])];
export const unpack = (a: number[]): Pose => { const o = {} as Pose; NUM.forEach((c, i) => { o[c] = a[i]; }); VEC.forEach((c, i) => { const j = NUM.length + i * 3; o[c] = [a[j], a[j + 1], a[j + 2]]; }); return o; };
