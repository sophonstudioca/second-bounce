import { type V3, clamp, lerp, mul, type Rng } from './vec.ts';
import { fly, solveFlight, solveLob, type Landing } from './solver.ts';
import type { Stroke } from './strokes.ts';
import type { Profile } from './players.ts';

/** What decides points. A ball that is reached nearly always lands. How good it is depends on the choice: the right spin for the ball that came,
 *  power on the right ball, height, and where it goes. A poor choice comes back slow, high and short, and the other side attacks it. */

/** How high the ball goes over the net: -1 skims it, 1 is a high arc. */
export type Lift = -1 | 0 | 1;
/** What every opponent finds hardest. Shots that go there count for more. */
export type Weak = 'spin' | 'wide' | 'pace' | 'short' | 'backhand' | 'none';
export const WEAK: Record<string, Weak> = { dale: 'spin', ines: 'backhand', tobias: 'wide', marguerite: 'short', kwame: 'spin', sora: 'pace', lukas: 'backhand', wei: 'none' };
export const TIP: Record<Weak, string> = { spin: 'Mix topspin and backspin', wide: 'Move them side to side', pace: 'Hit hard when you get a high ball', short: 'Mix short balls with deep ones', backhand: 'Play to the backhand', none: 'No weak spot. Mix everything' };

export interface Ask { stroke: Stroke; pace: number; lift: Lift; z: number; chopper: boolean; press?: number; stale?: boolean }
export interface Judged { load: number; note: string; good: boolean }
/** How much a stroke asks of the player on this ball. 0 is comfortable, 1 is nearly hopeless. The note names what mattered most. */
export function judge(b: { top: number; speed: number; y: number; q: number }, a: Ask): Judged {
  const heavy = clamp(Math.abs(b.top) / 42, 0.25, 1), st = a.stroke, under = st === 'push' || st === 'chop', flat = st === 'drive' || st === 'smash' || st === 'block' || (st === 'flick' && b.top < -25), safe = a.lift > 0 || st === 'lob' ? 0.55 : 1;
  const parts: [number, string][] = [];
  if (b.top < -8 && flat) parts.push([0.2 + (st === 'smash' ? 0.2 : 0.42) * heavy, 'Flat hit into backspin. Swipe up to lift it.']);
  if (b.top > 8 && under) parts.push([(0.12 + 0.54 * clamp((b.top - 8) / 34, 0, 1)) * (a.chopper ? 0.25 : st === 'chop' ? 0.6 : 1), 'Backspin against topspin floats up. Swipe up or block it.']);
  if (b.y < 0.86 && (st === 'drive' || st === 'smash' || st === 'flick')) parts.push([(0.86 - b.y) * 1.4 * safe + 0.32 * a.pace, 'Too low to hit hard. Swipe up, or take power off.']);
  if (a.lift < 0 && b.y < 0.95) parts.push([0.2, 'Too low for a low shot. Give it more height.']);
  parts.push([(1 - b.q) * 0.85 * safe * (1 + 0.5 * a.pace), 'You were stretched. Get there sooner, or play it high.']);
  parts.push([clamp((b.speed - 8) / 12, 0, 1) * 0.22 * safe * (st === 'block' ? 0.4 : 0.8 + 0.7 * a.pace), 'Fast ball. Block it, or use less power.']);
  if (a.press) parts.push([a.press * safe * (st === 'block' ? 0.7 : 0.85 + 0.4 * a.pace), a.stale ? 'They saw that coming. Change the spin, the side or the height.' : 'They attacked. Play it high to get back in, or block it.']);
  let load = 0, top = 0, note = ''; for (const [v, n] of parts) { load += v; if (v > top) { top = v; note = n; } }
  if (load > 0.3) return { load, note, good: false };
  if (b.y > 1.12 && a.pace > 0.45 && !under) return { load: load * 0.5, note: 'High ball, hit hard. That is how you finish.', good: true };
  if (b.y > 1.15 && !under && a.pace < 0.2) return { load, note: 'High ball. You could have hit that hard.', good: false };
  if (b.top < -8 && st === 'loop') return { load, note: 'Topspin lifts backspin. Good answer.', good: true };
  if (b.top < -8 && under) return { load, note: 'Backspin back, kept low.', good: true };
  return { load, note: '', good: true };
}

/** What the last shot does to the one who has to return it, on top of the stroke itself. All from the choice of shot, none of it luck. */
export interface Sting { spin: number; wide: number; pace: number; short: number; backhand: number }
export function sting(p: Profile, s: { misread: number; side: number; change: number; run: number; wrong: boolean; speed: number; land: number; back: boolean; far: number; clean: number; rally: number }): { load: number; top: keyof Sting } {
  const k = (r: number) => 1.3 - (0.62 * r) / 100, w = WEAK[p.id] ?? 'none';
  const parts: Sting = {
    spin: (0.3 * clamp(s.misread / 30, 0, 1) + 0.24 * s.change + 0.12 * clamp(Math.abs(s.side) / 45, 0, 1)) * k(p.read),
    wide: (0.52 * clamp(s.run - 0.25, 0, 1.1) + (s.wrong ? 0.1 : 0)) * k(p.speed),
    pace: 0.42 * clamp((s.speed - 9) / 12, 0, 1.2) * k(p.react),
    short: (s.land < 0.62 ? 0.26 : s.land > 1.12 ? 0.1 : 0) * k(p.touch) + 0.14 * clamp(s.far - 2.5, 0, 1.5),
    backhand: s.back ? 0.1 * k(p.bh) : 0,
  };
  if (w !== 'none') parts[w] = parts[w] * 1.5 + (w === 'backhand' && s.back ? 0.08 : 0);
  let load = 0, top: keyof Sting = 'spin'; for (const n of Object.keys(parts) as (keyof Sting)[]) { load += parts[n]; if (parts[n] > parts[top]) top = n; }
  // The same ball again is easy to read, and a ball that came off weak hurts nobody.
  return { load: (load + 0.05 * clamp(s.rally - 5, 0, 25)) * lerp(0.3, 1.35, smooth(s.change * 1.25)) * lerp(0.25, 1, s.clean) + 0.03 * clamp(s.rally - 14, 0, 30), top }; // and nobody keeps it up for ever
}
/** How different this shot is from the last one the same player hit, 0 to 1. The same ball twice is easy. */
export const change = (a: { top: number; x: number; z: number } | null, b: { top: number; x: number; z: number }) => (a ? clamp(0.6 * Math.min(1, Math.abs(a.top - b.top) / 55) + 0.25 * Math.min(1, Math.abs(a.x - b.x) / 0.9) + 0.25 * Math.min(1, Math.abs(a.z - b.z) / 0.55), 0, 1) : 0.35);

/** An easy ball hands over the attack: how much the reply presses the other player, for how comfortable it was and who hits it. */
export const attack = (p: Profile, sting: number) => 0.66 * (1 - smooth(sting / 0.4)) * Math.pow((p.power + p.spin + p.fh + p.bh) / 400, 0.7);

export const smooth = (x: number) => { const t = clamp(x, 0, 1); return t * t * (3 - 2 * t); };
/** How clean the shot comes off, 1 to 0, for what was asked and how good the player is. */
export const clean = (load: number, skill: number) => 1 - smooth((load - 0.1 - 0.35 * skill) / 0.6);

const on = (l: Landing) => l.ok && Math.abs(l.x) < 0.735 && l.z < -0.12 && l.z > -1.345 && l.clear > 0.004;
/** A lost ball: under backspin it drops into the net, otherwise it sails off the end. */
export function spoil(p: V3, v: V3, w: V3, inTop: number): V3 {
  const down = inTop < -8, o = { ...v }; for (let i = 0; i < 24; i++) { const l = fly(p, o, w); if (!l.ok || l.z < -1.4 || l.clear < -0.01) break; o.y += (down ? -0.02 : 0.03) * Math.abs(o.z); } return o;
}
/** Keep a ball on the table. A clean one that lands is left alone. Otherwise it is played the way a body would save it: slower, higher and nearer the middle, the worse it came off. */
export function keep(p: V3, v: V3, w: V3, tx: number, tz: number, q: number, rng: Rng): { v: V3; w: V3 } {
  const l = fly(p, v, w); if (q > 0.8 && on(l)) return { v, w };
  const sp = Math.max(3.4, Math.hypot(v.x, v.y, v.z)), x = clamp(tx * lerp(0.45, 1, q) + rng.gauss() * 0.07, -0.66, 0.66), z = clamp(lerp(-0.72, tz, q) + rng.gauss() * 0.06, -1.23, -0.28);
  for (const [s, k, c] of [[lerp(0.55, 1, q), lerp(0.35, 1, q), lerp(0.34, 0.035, q)], [0.85, 0.6, 0.03], [0.65, 0.3, 0.03]]) { const w2 = mul(w, k), f = solveFlight(p, w2, x, z, sp * s, c); if (f && on(f.land)) return { v: f.v, w: w2 }; }
  for (const e of [0.7, 0.95, 1.15]) { const w2 = mul(w, 0.15), f = solveLob(p, w2, x, z, e); if (f && on(f.land)) return { v: f.v, w: w2 }; }
  return { v, w };
}
