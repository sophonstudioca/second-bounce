import type { Key } from './sim/strokes.ts';
import type { FreeSwing } from './sim/avatar.ts';
import type { Brush } from './sim/full.ts';

const LOOK = 300, FULL = 3400; // ms of history that count as the swing; cursor speed in px/s for a full-blooded one
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Reads the mouse as a racket: no button aims, a held button readies the swing, and the swipe itself is the stroke. */
export class Mouse {
  sens = 1; enabled = true; hit = false; brush = false; dx = 0; dy = 0; used = false; locked = false;
  pressed = 0; released = 0; lastPeak = 0;
  point = false; x = 0; y = 0; moved = false; soft = false; // point: a plain visible cursor, for simple controls
  onLockLost: () => void = () => {}; onButton: (code: string, on: boolean) => void = () => {};
  side: 'F' | 'B' = 'F'; private clicked = -999; // which button started the stroke, and when
  private h: { t: number; x: number; y: number }[] = [];
  private el: HTMLElement;
  constructor(el: HTMLElement) {
    this.el = el;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('mousedown', (e) => { e.preventDefault(); this.lock(); if (this.point) { this.x = e.clientX; this.y = e.clientY; this.moved = true; } this.onButton('Mouse' + e.button, true); });
    addEventListener('mouseup', (e) => { if (e.button > 2) e.preventDefault(); /* or the browser goes back a page */ this.onButton('Mouse' + e.button, false); });
    addEventListener('mousemove', (e) => { if (this.point) { this.x = e.clientX; this.y = e.clientY; this.moved = true; return; } const x = e.movementX, y = e.movementY; if (!this.enabled || Math.abs(x) + Math.abs(y) > 900) return; this.dx += x; this.dy += y; this.h.push({ t: performance.now(), x, y }); while (this.h.length && this.h[0].t < performance.now() - 1300) this.h.shift(); });
    addEventListener('blur', () => { this.hit = this.brush = false; });
    document.addEventListener('pointerlockchange', () => { const l = document.pointerLockElement === el; if (this.locked && !l) this.onLockLost(); this.locked = l; });
  }
  get held() { return this.hit || this.brush; }
  /** A swing button goes down or up. It can be a mouse button or a key, whichever the player chose. */
  swing(which: 'hit' | 'brush', on: boolean) {
    if (on && !this.enabled) return; const was = this.held; this[which] = on;
    if (on) { this.soft = which === 'brush'; this.used = true; if (!was) { this.side = which === 'brush' ? 'B' : 'F'; this.pressed++; this.h.length = 0; this.clicked = performance.now(); } } else if (was && !this.held) this.released++;
  }
  lock() { if (!this.enabled || this.point || document.pointerLockElement === this.el) return; try { const p = this.el.requestPointerLock() as unknown as Promise<void> | undefined; p?.catch?.(() => {}); } catch { /* not allowed here: plain cursor movement still works */ } }
  unlock() { this.locked = false; if (document.pointerLockElement) document.exitPointerLock(); }
  /** Fastest moment of the recent swipe. Recent movement counts for more, so a pull-back before the swing is ignored. */
  swipe(now = performance.now()) {
    let best = { v: 0, x: 0, y: 0, age: 0 }, score = 0;
    for (let i = 0; i < this.h.length; i++) {
      const a = this.h[i]; if (now - a.t > LOOK) continue;
      let x = 0, y = 0; for (let j = i; j >= 0 && a.t - this.h[j].t < 40; j--) { x += this.h[j].x; y += this.h[j].y; }
      const v = (Math.hypot(x, y) / 0.04) * this.sens, age = now - a.t, s = v * (1 - (0.55 * age) / LOOK);
      if (s > score) { score = s; const l = Math.hypot(x, y) || 1; best = { v, x: x / l, y: -y / l, age }; }
    }
    return best;
  }
  /** Forget the movement so far: from here on it is a brush. */
  fresh() { this.h.length = 0; }
  /** The spin a swipe puts on: its direction is the mix of top, back and side, its speed is the amount. keep is how many ms a swipe is remembered. */
  readBrush(keep = 1250, now = performance.now()): Brush {
    let v = 0, x = 0, y = 0, age = 0, score = 0;
    for (let i = 0; i < this.h.length; i++) { const a = this.h[i]; if (now - a.t > keep || a.t - this.clicked < 70) continue; /* the hand is still settling from aiming */ let sx = 0, sy = 0; for (let j = i; j >= 0 && a.t - this.h[j].t < 45; j--) { sx += this.h[j].x; sy += this.h[j].y; } const u = (Math.hypot(sx, sy) / 0.045) * this.sens, s = u * (1 - (0.35 * (now - a.t)) / keep); if (s > score) { score = s; const l = Math.hypot(sx, sy) || 1; v = u; x = sx / l; y = -sy / l; age = now - a.t; } }
    // Nearly straight swipes count as straight, so a clean upward brush carries no stray sidespin.
    const n = clamp((v - 300) / 2300, 0, 1), d = (c: number) => Math.sign(c) * Math.max(0, Math.abs(c) - 0.2) / 0.8, amount = n < 0.02 ? 0 : 0.12 + 0.88 * n;
    return { spin: d(y) * amount, side: d(x) * amount, amount, settled: amount === 0 || age > 14 };
  }
  /** Turn the swipe into pace, spin and sidespin. Null means no swing: a soft block. */
  free(over: number): FreeSwing {
    const s = this.swipe(), raw = Math.max(0, s.v - 260) / (FULL - 260), late = clamp((s.age - 130) / 170, 0, 1) * 0.45, a = clamp(raw, 0, 1) * (1 - late), f: FreeSwing = { pace: 0, spin: 0, side: 0, over: Math.max(0, raw - 1.1) * over, early: late > 0.12, amount: a, settled: s.v > 420 && s.age > 14 };
    if (a < 0.03) return f;
    if (this.hit && this.brush) { f.pace = 0.35 + a * 0.65; f.spin = (s.y < -0.35 ? -1 : 1) * (0.35 + 0.65 * a); f.side = s.x * a * 0.5; }
    else if (this.brush) { f.pace = 0.08 + a * 0.38; f.spin = clamp(s.y * 1.15, -1, 1) * a; f.side = s.x * a; if (Math.abs(f.spin) < 0.12) f.spin = 0.12; }
    else { f.pace = 0.1 + a * 0.9; f.spin = clamp(0.1 + s.y * 0.2, 0, 0.3) * a; f.side = s.x * a * 0.25; }
    return f;
  }
  /** Serves: the swipe picks spin and length. Up is topspin, down is backspin, sideways is sidespin. */
  serve(): { key: Key; free: FreeSwing } {
    const f = this.free(0), s = this.swipe();
    const key: Key = f.amount < 0.03 ? 'block' : this.hit && !this.brush ? (s.y > -0.3 ? (f.amount > 0.7 ? 'smash' : 'drive') : 'block') : Math.abs(s.x) > Math.abs(s.y) * 1.3 ? (s.y >= 0 ? 'loop' : 'lob') : s.y > 0 ? 'drive' : 'push';
    return { key, free: f };
  }
}
