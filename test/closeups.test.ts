import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.ts';
import { OPPONENTS } from '../src/sim/players.ts';
import { plan, REST, Closeups, type Moment, type Who } from '../src/view/closeups.ts';

const pt = (o: Partial<Moment> = {}): Moment => ({ kind: 'point', to: 1, reason: 'long', rally: 3, ...o });

test('close-ups always end before the game moves on', () => {
  // The real length of the rest after a point, measured from the game itself.
  const w = new World({ near: OPPONENTS[1], far: OPPONENTS[4], human: false, bestOf: 3 }); let dead = -1, rest = 0, seen = 0;
  for (let i = 0; i < 240 * 120 && seen < 5; i++) { const was = w.phase; w.step(1 / 240); w.events.length = 0; if (was !== 'dead' && w.phase === 'dead') dead = w.time; if (was === 'dead' && w.phase === 'ready' && dead > 0) { rest = w.time - dead; seen++; assert.ok(Math.abs(rest - REST) < 0.02, `rest ${rest}`); } }
  assert.ok(seen >= 5);
  for (const speed of [0.5, 0.68, 0.84, 1]) for (const kind of ['point', 'game'] as const) for (const reason of ['long', 'winner']) for (let n = 0; n < 6; n++) {
    const c = plan(pt({ kind, reason }), 2, speed, n, null); assert.ok(c.length > 0, `no cut at speed ${speed}`);
    for (const q of c) { assert.ok(q.to <= REST / speed - 0.25, `late at ${speed}`); assert.ok(q.to - q.from >= 0.69, `flash at ${speed}`); assert.ok(q.from >= 0.5); }
  }
});

test('close-ups follow the setting and vary', () => {
  assert.equal(plan(pt({ reason: 'winner' }), 0, 1, 0, null).length, 0); assert.equal(plan(pt(), 1, 1, 0, null).length, 0); assert.equal(plan(pt({ rally: 9 }), 1, 1, 0, null).length, 1);
  assert.equal(plan(pt({ reason: 'winner', to: -1 }), 2, 1, 0, null)[0].who, 'far');
  const seen = new Set<Who>(); let last: Who | null = null; for (let n = 0; n < 12; n++) { const c = plan(pt(), 2, 0.68, n, last)[0]; assert.notEqual(c.who, last); last = c.who; seen.add(c.who); } assert.equal(seen.size, 3);
});

test('a skip lasts for that point only, and play ends a cut at once', () => {
  const c = new Closeups(); c.start(pt(), 2, 0.68); c.update(0.6, true); assert.ok(c.now); c.stop(); c.update(0.1, true); assert.equal(c.now, null);
  c.start(pt(), 2, 0.68); c.update(0.6, true); assert.ok(c.now); c.update(0.01, false); assert.equal(c.now, null);
});
