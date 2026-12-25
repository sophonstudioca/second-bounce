import test from 'node:test';
import assert from 'node:assert/strict';
import { World, DRILLS } from '../src/sim/world.ts';
import { HERO } from '../src/sim/players.ts';
import { STYLES } from '../src/sim/strokes.ts';
import { play, type Plan } from '../tools/full-sim.ts';

const drill = (id: string, hand: 1 | -1 = 1) => new World({ near: { ...HERO, hand }, far: HERO, human: true, seed: 7, drill: DRILLS.find((d) => d.id === id)! });
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length, run = (id: string, p: Plan, secs = 30) => play(drill(id), 'casual', p, secs);

test('full control: you always get the side you click', () => {
  for (const side of ['F', 'B'] as const) for (const id of ['fh', 'switch', 'mixed']) { const { shots } = run(id, { side }); assert.ok(shots.length > 3); assert.ok(shots.every((s) => s.stance === side), `${id} ${side}`); }
});
test('full control: the swipe makes the spin and the power makes the speed', () => {
  const at = (p: Plan) => { const { shots } = run('fh', { side: 'F', aim: [0, -1], ...p }); return { top: mean(shots.map((s) => s.top)), side: mean(shots.map((s) => s.side)), v: mean(shots.map((s) => s.speed)) }; };
  const up = at({ spin: 0.9 }), some = at({ spin: 0.5 }), flat = at({ spin: 0 }), down = at({ spin: -0.8 }), right = at({ spin: 0.4, across: 0.8 }), left = at({ spin: 0.4, across: -0.8 });
  assert.ok(up.top > some.top + 8 && some.top > flat.top + 20 && down.top < -8, JSON.stringify([up, some, flat, down])); assert.ok(right.side > 15 && left.side < -15, `${right.side} ${left.side}`);
  assert.ok(at({ spin: 0.5, power: 0.9 }).v > at({ spin: 0.5, power: 0 }).v + 3);
});
test('full control: standing in the wrong place costs you the ball, running there does not', () => {
  const still = run('switch', { side: 'F', run: false }, 45).w.drillStats, runs = run('switch', { side: 'F' }, 45).w.drillStats;
  assert.ok(still.on / still.fed < 0.65 && runs.on / runs.fed > 0.85, `${still.on}/${still.fed} ${runs.on}/${runs.fed}`);
});
test('full control: Space alone does not swing', () => { const w = drill('fh'), { shots } = play(w, 'casual', { click: false, power: 1 }, 15); assert.equal(shots.length, 0); });
test('every serve is legal for both hands, and curves the way its motion says', () => {
  for (const hand of [1, -1] as const) for (const serve of STYLES) for (const [serveSpin, across, power, z] of [[-0.9, 0, 0.1, -0.45], [0.9, 0, 0.9, -1.2], [0, 0.9, 0.4, -0.8], [0, -0.9, 0.4, -0.8]]) {
    const { w, shots } = play(drill('serve', hand), 'casual', { serve, serveSpin, across, power, aim: [0.3, z] }, 16), s = w.drillStats; assert.ok(s.fed >= 3 && s.on / s.fed > 0.7, `${serve} ${hand} ${serveSpin} ${across} ${s.on}/${s.fed}`);
    if (across) assert.equal(Math.sign(mean(shots.map((q) => q.side))), Math.sign(across)); else { assert.equal(Math.sign(mean(shots.map((q) => q.top))), Math.sign(serveSpin)); assert.equal(Math.sign(mean(shots.map((q) => q.side))), (serve === 'pendulum' ? -1 : 1) * hand); }
  }
});
test('full control: holding Space longer always hits harder, in rallies and on serve', () => {
  const v = (id: string, power: number, spin: number) => { const { shots, w } = play(drill(id), 'casual', { side: 'F', serve: 'pendulum', spin, serveSpin: spin, power, aim: [0, id === 'serve' ? -0.7 : -1] }, 25); assert.ok(w.drillStats.on / w.drillStats.fed > 0.6); return mean(shots.map((s) => s.speed)); };
  for (const id of ['fh', 'serve']) for (const spin of [0, 0.5]) { const soft = v(id, 0, spin), mid = v(id, 0.6, spin), hard = v(id, 1, spin); assert.ok(mid > soft + 0.6 && hard > mid + 0.6, `${id} ${spin}: ${soft} ${mid} ${hard}`); }
});
