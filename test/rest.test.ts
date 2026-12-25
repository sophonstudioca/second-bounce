import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../src/sim/world.ts';
import { OPPONENTS } from '../src/sim/players.ts';

test('after a match the ball comes to rest near the court and goes quiet', () => {
  for (let m = 0; m < 24; m++) {
    const w = new World({ near: OPPONENTS[m % 8], far: OPPONENTS[(m * 3 + 2) % 8], human: false, bestOf: 1 }); let over = -1, late = 0, most = 0, n = 0, sec = 0;
    for (let i = 0; i < 240 * 1500; i++) {
      w.step(1 / 240); const ev = w.events.splice(0); if (over < 0) { if (w.phase === 'over') over = w.time; continue; }
      const t = w.time - over, s = ev.filter((e) => e.type === 'floor' || e.type === 'bounce' || e.type === 'net').length; if (Math.floor(t) !== sec) { sec = Math.floor(t); n = 0; } most = Math.max(most, (n += s)); if (t > 5) late += s; if (t > 14) break;
    }
    const b = w.ball, at = `match ${m}: ${JSON.stringify(b)}`; assert.ok(over > 0, 'match never ended'); assert.equal(late, 0, `still sounding, ${at}`); assert.ok(most <= 12, `${most} sounds in a second, ${at}`);
    assert.ok(Math.hypot(b.v.x, b.v.z) < 0.02, `still rolling, ${at}`); assert.ok(Math.abs(b.p.x) < 6 && Math.abs(b.p.z) < 9, `left the court, ${at}`);
  }
});
