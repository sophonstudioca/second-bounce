import test from 'node:test';
import assert from 'node:assert/strict';
import { World, DRILLS } from '../src/sim/world.ts';
import { HERO } from '../src/sim/players.ts';
import { Easy, MERCY, type Act } from '../src/sim/easy.ts';
import { play } from '../tools/easy-sim.ts';

const drill = (id: string) => new World({ near: HERO, far: HERO, human: true, seed: 7, drill: DRILLS.find((d) => d.id === id)! });

test('simple controls: a quick click or a right click returns nearly every practice ball', () => {
  for (const d of DRILLS) for (const act of ['hit', 'soft'] as Act[]) {
    const { w } = play(drill(d.id), 'casual', { act, hold: 0.08 }, 60), s = w.drillStats;
    assert.ok(s.fed >= 5 && s.on / s.fed > (d.id === 'smash' ? 0.6 : 0.8), `${d.id} ${act} ${s.on}/${s.fed}`);
  }
});

test('simple controls: nothing happens without a click, and one click is one shot', () => {
  const w = drill('fh'), e = new Easy(); let hits = 0, clicked = false;
  for (let i = 0; i < 60 * 12; i++) {
    const incoming = w.phase === 'rally' && w.lastHitter === -1, press = !clicked && w.drillStats.fed === 2 && incoming ? 'hit' : null; if (press) clicked = true;
    e.update(w, 1 / 60, { press, held: clicked, aimX: 0, aimZ: -1 }, MERCY.casual); w.step(1 / 60);
    for (const v of w.events.splice(0)) if (v.type === 'hit' && v.info.by === 1) hits++;
  }
  assert.ok(clicked && w.drillStats.fed > 3); assert.equal(hits, 1);
});
