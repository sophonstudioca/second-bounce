import { MOCAP, MOCAP_BLOB } from './mocap.data.ts';

/**
 * Real people, recorded: standing about, waiting on bent knees, walking and stepping sideways (CMU motion capture, see README).
 * Each frame is a list of numbers: first the channels of Pose in the order pack() uses, then head yaw and pitch, then the height of each ankle.
 */
export const HY = 28, HP = 29, AR = 30, AL = 31;
const CH: number = MOCAP.ch, raw = atob(MOCAP_BLOB), D = new Float32Array(raw.length / 2);
for (let i = 0; i < D.length; i++) { const v = raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8); D[i] = (v > 32767 ? v - 65536 : v) / MOCAP.scale; }
interface Clip { o: number; n: number }
export interface Cycle extends Clip { stride: number; time: number; swing: [[number, number], [number, number]] }
export const CYCLES: Record<'walk' | 'right' | 'left', Cycle> = MOCAP.cycles;
const frame = (c: Clip, i: number, k: number) => D[c.o + i * CH + k];
const read = (c: Clip, x: number, wrap: boolean) => { const i = Math.floor(x), u = x - i, a = wrap ? i % c.n : Math.min(i, c.n - 1), b = wrap ? (i + 1) % c.n : Math.min(i + 1, c.n - 1), out: number[] = []; for (let k = 0; k < CH; k++) out.push(frame(c, a, k) * (1 - u) + frame(c, b, k) * u); return out; };
const blend = (a: number[], b: number[], w: number) => a.map((x, i) => x + (b[i] - x) * w), ease = (u: number) => u * u * (3 - 2 * u), FADE = 0.7;

/** A long quiet recording: goes from one clip to the next, each fading into the following one. */
export function idle(kind: 'easy' | 'ready', t: number): number[] {
  const l: Clip[] = MOCAP.clips[kind], len = l.map((c) => (c.n - 1) / MOCAP.fps - FADE); t %= len.reduce((a, b) => a + b, 0); let i = 0; while (t >= len[i]) t -= len[i++ % l.length];
  const a = read(l[i], t * MOCAP.fps, false); if (t > FADE) return a; const p = (i + l.length - 1) % l.length; return blend(read(l[p], (len[p] + t) * MOCAP.fps, false), a, ease(t / FADE));
}
const MEAN = Object.fromEntries((['easy', 'ready'] as const).map((k) => { const m = new Array(CH).fill(0); let n = 0; for (const c of MOCAP.clips[k] as Clip[]) for (let i = 0; i < c.n; i++, n++) for (let j = 0; j < CH; j++) m[j] += frame(c, i, j); return [k, m.map((x) => x / n)]; }));
/** Only the movement of the recording, without its posture, to lay over a posture of our own. */
export const sway = (kind: 'easy' | 'ready', t: number) => idle(kind, t).map((x, i) => x - MEAN[kind][i]);

/** Phase in each recording: they all count from the moment the right foot is furthest ahead, and going backwards runs the walk backwards. */
const at = (k: 'walk' | 'right' | 'left', ph: number) => { ph = k === 'left' ? ph + 0.5 : ph; return ((ph % 1) + 1) % 1; };
/** One moment of walking in any direction. ahead and across are how fast they go forward and to the right. */
export function gait(ph: number, ahead: number, across: number) {
  const v = Math.hypot(ahead, across) || 1, w = (across / v) ** 2, side = across > 0 ? 'right' : 'left', back = ahead < 0, A = CYCLES.walk, B = CYCLES[side], pa = at('walk', back ? -ph : ph), pb = at(side, ph);
  const pose = blend(read(A, pa * A.n, true), read(B, pb * B.n, true), w), stride = A.stride * (1 - w) + B.stride * w, time = A.time * (1 - w) + B.time * w;
  const swing = [0, 1].map((f) => { const [l, r] = A.swing[f], a = back ? [1 - r, 1 - l] : [l, r], b = B.swing[f].map((x) => x - (side === 'left' ? 0.5 : 0)); let d = b[0] - a[0]; d -= Math.round(d); const on = a[0] + d * w, len = (a[1] - a[0]) * (1 - w) + (b[1] - b[0]) * w; return [((on % 1) + 1) % 1, len]; });
  // Where each foot lands, seen from the body at that moment.
  const land = [0, 1].map((f) => { const e = swing[f][0] + swing[f][1], j = 22 + f * 3, p = read(A, at('walk', back ? -e : e) * A.n, true), q = read(B, at(side, e) * B.n, true); return [p[j] + (q[j] - p[j]) * w, p[j + 2] + (q[j + 2] - p[j + 2]) * w]; });
  return { pose, stride, time, swing, land };
}
