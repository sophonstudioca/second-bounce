import test from 'node:test';
import assert from 'node:assert/strict';
import { World, DRILLS } from '../src/sim/world.ts';
import { HERO, OPPONENTS } from '../src/sim/players.ts';
import { Full } from '../src/sim/full.ts';
import { MERCY } from '../src/sim/easy.ts';
import { judge, change, attack } from '../src/sim/tactics.ts';
import { fly } from '../src/sim/solver.ts';
import { play, type Mind } from '../tools/full-sim.ts';

const match = (id: string, mind: Mind, seeds = [1, 2]) => { let a = 0, b = 0, miss = 0, n = 0; for (const seed of seeds) { const { w, points } = play(new World({ near: HERO, far: OPPONENTS.find((o) => o.id === id)!, human: true, bestOf: 1, seed }), 'casual', { sloppy: true, mind }, 200), h = w.history[0] ?? w.points; a += h[0]; b += h[1]; for (const k in points) { n += points[k]; if (!k.startsWith('theirs') && /net|long|wide|own|fault/.test(k)) miss += points[k]; } } return { share: a / (a + b), miss: miss / n }; };

test('good choices win matches, and hardly any points are lost to misses', () => {
  const smart = match('sora', 'smart'), random = match('sora', 'random'); assert.ok(smart.share > 0.65 && random.share < 0.45, JSON.stringify([smart, random])); assert.ok(smart.miss < 0.06, `${smart.miss}`);
});
test('each ball has right and wrong answers', () => {
  const back = { top: -35, speed: 7, y: 0.95, q: 1 }, topspin = { top: 45, speed: 9, y: 1, q: 1 }, a = { pace: 0.4, lift: 0 as const, z: 1.8, chopper: false }, l = (b: typeof back, stroke: any, o = {}) => judge(b, { ...a, stroke, ...o }).load;
  assert.ok(l(back, 'drive') > l(back, 'loop') + 0.3); assert.ok(l(topspin, 'push') > l(topspin, 'drive') + 0.3); const far = { ...topspin, q: 0.4 }; assert.ok(l(far, 'loop', { lift: 1 }) < l(far, 'loop')); assert.ok(judge({ ...topspin, y: 1.3 }, { ...a, stroke: 'smash', pace: 1 }).good);
});
test('the same ball twice is easy to read, and an easy ball gets attacked', () => { const s = { top: 60, x: 0.2, z: 1 }; assert.ok(change(s, s) < 0.05 && change(s, { top: -20, x: -0.5, z: 0.5 }) > 0.8); assert.ok(attack(OPPONENTS[5], 0) > attack(OPPONENTS[5], 0.35) + 0.3); });
test('low and high balls really go low and high, and both land', () => {
  const go = (arc: -1 | 0 | 1) => { const w = new World({ near: HERO, far: HERO, human: true, seed: 7, drill: DRILLS.find((d) => d.id === 'fh')! }), f = new Full(), c: number[] = []; let back = arc === 0, seen: unknown = null;
    for (let i = 0; i < 60 * 20; i++) { const k = w.phase === 'rally' && w.lastHitter === -1 ? w.lastShot : null, press = k && k !== seen ? 'F' as const : null; if (press) { seen = k; f.arc = arc; } f.update(w, 1 / 60, { press, space: false, mx: 0, mz: 0, aimX: 0, aimZ: -1, brush: { spin: 0.5, side: 0, amount: 0.5, settled: true } }, MERCY.casual, 0.75); w.step(0.68 / 60); if (c.length && f.arc === 0) back = true; for (const e of w.events.splice(0)) if (e.type === 'hit' && e.info.by === 1) c.push(fly(e.info.p, w.ball.v, w.ball.w).clear); }
    assert.ok(c.length > 3 && w.drillStats.on / c.length > 0.7, `${w.drillStats.on}/${c.length}`); assert.ok(back, 'height was not reset'); return c.reduce((x, y) => x + y, 0) / c.length; };
  const low = go(-1), mid = go(0), high = go(1); assert.ok(low < mid - 0.08 && high > mid + 0.15, `${low} ${mid} ${high}`);
});
