import * as T from 'three';
import { clamp } from '../sim/vec.ts';
import { FACES } from './people.ts';

type Pose = Partial<Record<'blink' | 'squint' | 'browDown' | 'browUp' | 'open' | 'smile' | 'frown' | 'grit', number>>;
export type Mood = 'win' | 'lose';
const rnd = (a: number, b: number) => a + Math.random() * (b - a);

/** What a face does by itself: blinks, small eye jumps, breath, and moods that rise and fade. */
export class Face {
  w = new Array(FACES.length).fill(0) as number[];  // shared with every mesh of the head
  yaw = 0; pitch = 0; effort = 0; tired = 0; focus = 0.5; talkT = 0;
  private blinkT = rnd(0.5, 3); private closing = -1; private mood: Mood | null = null; private moodT = 0; private force = 0; private jump = 0; private jx = 0; private jy = 0; private t = Math.random() * 9; private seed = rnd(0.8, 1.2);
  feel(m: Mood, force: number) { this.mood = m; this.force = clamp(force, 0.25, 1); this.moodT = 0; }
  talk(s: number) { this.talkT = Math.max(this.talkT, s); }
  /** dir is the direction to look, in the head's own frame (forward is -z). watching holds off blinks while the ball is live. */
  update(dt: number, dir: T.Vector3, watching: boolean) {
    if (dt <= 0) return; this.t += dt;
    // Eyes move first and fast, with a tiny jump now and then.
    if ((this.jump -= dt) < 0) { this.jump = rnd(0.3, 1.4); const a = watching ? 0.012 : 0.05; this.jx = rnd(-a, a); this.jy = rnd(-a, a) * 0.6; }
    const y = clamp(Math.atan2(-dir.x, -dir.z), -0.5, 0.5) + this.jx, p = clamp(Math.asin(clamp(dir.y, -1, 1)), -0.26, 0.22) + this.jy; if (Math.abs(y - this.yaw) > 0.3 && this.closing < 0 && Math.random() < 0.3) this.blinkT = Math.min(this.blinkT, 0); // big shifts of gaze bring a blink
    const k = 1 - Math.exp(-32 * dt); this.yaw += (y - this.yaw) * k; this.pitch += (p - this.pitch) * k;
    if ((this.blinkT -= dt * (watching ? 0.35 : 1)) < 0 && this.closing < 0) { this.closing = 0; this.blinkT = Math.random() < 0.15 ? 0.25 : rnd(1.8, 5); }
    let lid = 0; if (this.closing >= 0) { this.closing += dt; const c = this.closing; lid = c < 0.08 ? c / 0.08 : c < 0.11 ? 1 : (1 - (c - 0.11) / 0.19) ** 1.4; if (c >= 0.3) { this.closing = -1; lid = 0; } }
    const g: Pose = { browDown: 0.07 * this.focus, squint: 0.05 * this.focus, open: Math.max(0, this.tired - 0.35) * (0.12 + 0.07 * Math.sin(this.t * 6)), grit: 0, smile: 0.13, frown: 0, browUp: 0.12 + 0.05 * Math.sin(this.t * 0.7) };
    const e = this.effort; g.grit! += 0.16 * e; g.browDown! += 0.22 * e; g.squint! += 0.18 * e; g.open! += 0.12 * e;
    if (this.mood) {
      const u = (this.moodT += dt), a = this.force * this.seed * Math.min(1, u / 0.22) * clamp((2.6 - u) / 1.1, 0, 1);
      if (this.mood === 'win') { g.smile = 0.13 + 0.55 * a; g.squint! += 0.22 * a; g.browUp! += 0.08 * a; g.browDown! *= 1 - a; }
      else { g.frown! += 0.2 * a; g.browUp! += 0.1 * a; g.browDown! += 0.1 * a; if (u > 0.3 && u < 0.75) lid = Math.max(lid, a); }
      if (u > 2.6) this.mood = null;
    }
    if (this.talkT > 0) { this.talkT -= dt; g.open! += 0.1 + 0.12 * Math.sin(this.t * 19) * Math.sin(this.t * 7.3 + 1); g.browUp! += 0.12; g.smile! += 0.06; }
    const lag = 1 - Math.exp(-14 * dt); this.effort *= Math.exp(-5 * dt);
    FACES.forEach((n, i) => { if (n === 'blink') this.w[i] = clamp(Math.max(lid, -this.pitch * 1.45), 0, 1); else this.w[i] += (clamp((g as Record<string, number>)[n] ?? 0, 0, 1) - this.w[i]) * lag; });
  }
}
