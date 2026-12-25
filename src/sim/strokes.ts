import { TAU, DEG, lerp } from './vec.ts';
import type { ShotSpec } from './solver.ts';
export type Key = 'drive' | 'loop' | 'push' | 'smash' | 'block' | 'lob';
export type Stroke = Key | 'flick' | 'chop' | 'drop';
export interface StrokeDef {
  label: string;
  speed: [number, number]; top: [number, number]; clear: number; passive: number; lob?: number;
  swing: [number, number]; face: [number, number];
  vmax: number;      // racket speed ceiling for a 100-rated player, m/s
  y: number;         // preferred contact height
  phase: number;     // 0 = off the bounce, 1 = top of the bounce, 2 = falling
  sigma: number;     // difficulty multiplier
  back: number; fwd: number; // backswing and follow-through length for animation, m
}
export const STROKES: Record<Stroke, StrokeDef> = {
  drive: { label: 'Drive', speed: [8, 14.5], top: [22, 45], clear: 0.055, passive: 0.15, swing: [-32, 40], face: [-38, 16], vmax: 12, y: 1.0, phase: 1, sigma: 0.95, back: 0.42, fwd: 0.5 },
  loop: { label: 'Loop', speed: [9, 18.5], top: [65, 125], clear: 0.085, passive: 0, swing: [16, 84], face: [-62, 12], vmax: 20, y: 0.96, phase: 1.3, sigma: 1.1, back: 0.62, fwd: 0.75 },
  push: { label: 'Push', speed: [4.8, 8.2], top: [-22, -42], clear: 0.035, passive: 0, swing: [-72, 14], face: [16, 74], vmax: 6, y: 0.93, phase: 0.6, sigma: 0.8, back: 0.2, fwd: 0.28 },
  chop: { label: 'Chop', speed: [7.5, 11], top: [-35, -75], clear: 0.06, passive: 0.1, swing: [-86, -14], face: [-4, 68], vmax: 14, y: 0.78, phase: 2, sigma: 0.95, back: 0.55, fwd: 0.6 },
  smash: { label: 'Smash', speed: [15, 30], top: [4, 14], clear: 0.03, passive: 0.2, swing: [-55, 22], face: [-45, 14], vmax: 20, y: 1.25, phase: 1, sigma: 1.15, back: 0.62, fwd: 0.75 },
  block: { label: 'Block', speed: [6, 12], top: [8, 14], clear: 0.06, passive: 0.9, swing: [-60, 60], face: [-42, 34], vmax: 3.6, y: 0.94, phase: 0.2, sigma: 0.8, back: 0.14, fwd: 0.16 },
  drop: { label: 'Drop shot', speed: [2.6, 4.2], top: [-6, -10], clear: 0.03, passive: 0.5, swing: [-85, 40], face: [-30, 80], vmax: 3.6, y: 0.9, phase: 0.3, sigma: 0.75, back: 0.12, fwd: 0.14 },
  flick: { label: 'Flick', speed: [6.5, 11], top: [28, 62], clear: 0.05, passive: 0, swing: [0, 78], face: [-40, 24], vmax: 10, y: 0.95, phase: 1, sigma: 1.05, back: 0.2, fwd: 0.35 },
  lob: { label: 'Lob', speed: [8, 10], top: [35, 60], clear: 1, passive: 0, lob: 56 * DEG, swing: [10, 88], face: [-20, 80], vmax: 13, y: 0.8, phase: 2, sigma: 0.95, back: 0.45, fwd: 0.6 },
};
export function specFor(s: Stroke, effort: number, spin: number, side: number): ShotSpec {
  const d = STROKES[s];
  return { speed: lerp(d.speed[0], d.speed[1], effort), top: lerp(d.top[0], d.top[1], effort * 0.55 + spin * 0.45) * TAU, side: side * TAU, clear: d.clear, passive: d.passive, lob: d.lob, swing: d.swing, face: d.face };
}

export type ServeStyle = 'pendulum' | 'reverse' | 'tomahawk' | 'backhand';
/** break: which way the motion naturally curves the ball for a right-hander, 1 left, -1 right. x: how far to the playing side of the body the ball is met. z: where the server stands. */
export interface ServeStyleDef { label: string; hint: string; break: 1 | -1; x: number; z: number; stance: 'F' | 'B'; top: number; back: number; side: number }
export const SERVE_STYLES: Record<ServeStyle, ServeStyleDef> = {
  pendulum: { label: 'Pendulum', hint: 'curves right, strong backspin', break: -1, x: 0.36, z: 1.76, stance: 'F', top: 0.95, back: 1.1, side: 1 },
  reverse: { label: 'Reverse pendulum', hint: 'looks the same, curves left', break: 1, x: 0.36, z: 1.76, stance: 'F', top: 1, back: 0.95, side: 1 },
  tomahawk: { label: 'Tomahawk', hint: 'curves left, strong sidespin', break: 1, x: 0.24, z: 1.94, stance: 'F', top: 1, back: 0.85, side: 1.2 },
  backhand: { label: 'Backhand', hint: 'curves left, quick topspin', break: 1, x: 0, z: 1.9, stance: 'B', top: 1.12, back: 0.9, side: 0.95 },
};
export const STYLES = Object.keys(SERVE_STYLES) as ServeStyle[];

export interface ServeDef { label: string; hint: string; top: number; side: number; long: number; z: number }
/** Spins in rev/s for a tour-level server. */
export const SERVES: Record<Key, ServeDef> = {
  drive: { label: 'Topspin', hint: 'long, kicks forward', top: 42, side: 0, long: 1, z: -1.12 },
  loop: { label: 'Side-topspin', hint: 'swings and jumps', top: 24, side: 44, long: 0.8, z: -1.02 },
  push: { label: 'Backspin', hint: 'short and heavy', top: -52, side: 0, long: 0, z: -0.5 },
  smash: { label: 'Fast flat', hint: 'deep and quick', top: 14, side: 0, long: 1, z: -1.2 },
  block: { label: 'Dead ball', hint: 'looks like backspin, has none', top: -3, side: 0, long: 0, z: -0.55 },
  lob: { label: 'Side-backspin', hint: 'pendulum, breaks sideways', top: -28, side: 44, long: 0, z: -0.55 },
};
