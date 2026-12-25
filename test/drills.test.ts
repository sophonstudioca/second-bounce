import test from 'node:test';
import assert from 'node:assert/strict';
import { World, DRILLS } from '../src/sim/world.ts';
import { HERO } from '../src/sim/players.ts';

test('every ball robot drill feeds balls that land on your side', () => {
  for (const drill of DRILLS.filter((d) => !d.serve)) {
    const w = new World({ near: HERO, far: HERO, human: true, bestOf: 1, drill }); let bounced = 0;
    for (let i = 0; i < 240 * 20; i++) { w.step(1 / 240); for (const e of w.events.splice(0)) if (e.type === 'bounce' && e.p.z > 0) bounced++; }
    assert.ok(w.drillStats.fed >= 5, drill.id + ' fed ' + w.drillStats.fed); assert.ok(bounced >= w.drillStats.fed - 1, drill.id + ' landed ' + bounced + ' of ' + w.drillStats.fed);
  }
});
