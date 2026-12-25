import type { Key } from './sim/strokes.ts';
import type { Act } from './sim/easy.ts';
import { defaults, find, type Action, type Binds } from './binds.ts';
const STROKE = new Set<Action>(['drive', 'loop', 'push', 'smash', 'block', 'lob']);
const PAD: [number, Key][] = [[0, 'drive'], [2, 'loop'], [1, 'push'], [3, 'smash'], [4, 'block'], [5, 'lob']];
const playing = () => !document.body.classList.contains('menu');
/** Keys, mouse buttons and the controller. Every key and button goes through binds, so the player can change any of them. */
export class Input {
  down = new Set<string>(); binds: Binds = defaults('full'); pressed: Key[] = []; released: Key[] = [];
  onKey: (code: string) => boolean | void = () => {}; // true: that press only skipped a close-up, so it must not also swing
  onSwing: (which: 'hit' | 'brush', on: boolean) => void = () => {};
  private pad = new Set<Key>(); private ax = 0; private az = 0; private pstart = false; padSide = false; padUsed = false; touched = false;
  easy = false; act: Act | null = null; private acts = new Set<string>(); // simple controls: keys that hit or play it soft
  constructor() {
    addEventListener('keydown', (e) => {
      const el = e.target as HTMLElement; if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'text') return;
      if (playing() && !e.ctrlKey && !e.metaKey && (find(this.binds, e.code) || e.code === 'Space' || e.code.startsWith('Arrow'))) e.preventDefault();
      if (!e.repeat) this.press(e.code);
    });
    addEventListener('keyup', (e) => this.release(e.code));
    addEventListener('blur', () => { this.down.clear(); this.acts.clear(); });
  }
  press(code: string) {
    this.down.add(code); const skipped = this.onKey(code), a = find(this.binds, code); if (skipped || !a || !playing()) return;
    if (a === 'hit' || a === 'brush') { if (this.easy && !code.startsWith('Mouse')) { this.act = a === 'hit' ? 'hit' : 'soft'; this.acts.add(code); this.touched = true; } else this.onSwing(a, true); }
    else if (!this.easy && STROKE.has(a)) { this.pressed.push(a as Key); this.touched = true; }
  }
  release(code: string) {
    this.down.delete(code); this.acts.delete(code); const a = find(this.binds, code); if (!a) return;
    if (a === 'hit' || a === 'brush') { if (!this.held(a)) this.onSwing(a, false); } else if (STROKE.has(a)) this.released.push(a as Key);
  }
  held(a: Action) { return !!this.binds[a]?.some((c) => c && this.down.has(c)); }
  get acting() { return this.acts.size > 0; }
  poll() {
    const g = navigator.getGamepads?.().find((p) => p && p.connected); this.ax = this.az = 0; this.padSide = false; if (!g) return;
    const dz = (v: number) => (Math.abs(v) < 0.18 ? 0 : v); this.ax = dz(g.axes[0] ?? 0) || (g.buttons[15]?.pressed ? 1 : g.buttons[14]?.pressed ? -1 : 0); this.az = dz(g.axes[1] ?? 0) || (g.buttons[13]?.pressed ? 1 : g.buttons[12]?.pressed ? -1 : 0);
    this.padSide = !!g.buttons[6]?.pressed || !!g.buttons[7]?.pressed;
    for (const [i, k] of PAD) { const d = !!g.buttons[i]?.pressed; if (this.easy) { const id = `pad${i}`; if (d && !this.acts.has(id)) { this.acts.add(id); this.act = i === 0 || i === 3 || i === 5 ? 'hit' : 'soft'; this.padUsed = this.touched = true; } if (!d) this.acts.delete(id); continue; } if (d && !this.pad.has(k)) { this.pad.add(k); this.pressed.push(k); this.padUsed = true; } if (!d && this.pad.has(k)) { this.pad.delete(k); this.released.push(k); } }
    const st = !!g.buttons[9]?.pressed; if (st && !this.pstart) this.onKey('Escape'); this.pstart = st;
  }
  get x() { return clampAxis(+this.held('right') - +this.held('left') + this.ax); }
  get z() { return clampAxis(+this.held('down') - +this.held('up') + this.az); }
  get side() { return this.held('side') || this.padSide; }
  clear() { this.pressed.length = this.released.length = 0; this.act = null; }
}
const clampAxis = (v: number) => Math.max(-1, Math.min(1, v));
