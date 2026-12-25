import test from 'node:test';
import assert from 'node:assert/strict';
import { v3, len, sub, TAU, mul, flip, cross, DEG } from '../src/sim/vec.ts';
import { stepBall, racketHit, predict, TABLE_Y, R, NET_TOP, type Ball, type BallEvent } from '../src/sim/physics.ts';
import { invertRacket, solveFlight, spinVec, headingTo, fly, planServe, solveLob } from '../src/sim/solver.ts';
import { RUBBERS } from '../src/sim/gear.ts';
const run = (b: Ball, t: number, net = true) => { const ev: BallEvent[] = []; for (let i = 0; i < t * 1000; i++) stepBall(b, 0.001, ev, net); return ev; };

test('ITTF rebound: dropped from 30 cm the ball rises about 23 cm', () => {
  const b: Ball = { p: v3(0, TABLE_Y + 0.3 + R, 0.7), v: v3(), w: v3() }; const ev: BallEvent[] = []; let top = 0;
  for (let i = 0; i < 700; i++) { stepBall(b, 0.001, ev); if (ev.length === 1) top = Math.max(top, b.p.y - R - TABLE_Y); }
  assert.ok(top > 0.22 && top < 0.245, `rose ${top}`);
});
test('topspin dips and kicks, backspin floats and checks', () => {
  const go = (top: number) => { const b: Ball = { p: v3(0, 1.1, 1.4), v: v3(0, 0.3, -6.6), w: spinVec(0, top * TAU, 0) }; const p = predict(b, 0); const s = p.samples[p.bounce + 5]; return { z: p.bouncePos!.z, vz: -s.v.z, vy: s.v.y }; };
  const t = go(80), f = go(0), u = go(-50);
  assert.ok(t.z > f.z + 0.2 && f.z > u.z + 0.1, `${t.z} ${f.z} ${u.z}`);
  assert.ok(t.vz > f.vz && f.vz > u.vz);
});
test('sidespin curves the ball the documented way', () => { assert.ok(fly(v3(0, 1.1, 1.4), v3(0, 1, -7), spinVec(0, 0, 50 * TAU)).x < -0.03); });
test('net mesh stops the ball, cord can let it through', () => {
  const b: Ball = { p: v3(0, 0.85, 0.3), v: v3(0, 0, -10), w: v3() }; assert.equal(run(b, 0.3)[0].type, 'net'); assert.ok(b.p.z > 0);
  const c: Ball = { p: v3(0, NET_TOP + 0.02, 0.2), v: v3(0, 0, -10), w: v3() }; const ev = run(c, 0.1); assert.ok(ev[0].type === 'net' && ev[0].cord); assert.ok(c.p.z < 0);
});
test('edge ball is in, side of table is out', () => {
  const a: Ball = { p: v3(0.77, 0.9, 0.5), v: v3(0, -2, 0), w: v3() }; const e = run(a, 0.1)[0]; assert.ok(e.type === 'table' && e.edge);
  const s: Ball = { p: v3(0.9, 0.745, 0.5), v: v3(-5, 0, 0), w: v3() }; assert.equal(run(s, 0.05)[0].type, 'side');
});
test('racket inversion is exact for every reachable shot', () => {
  for (const id of ['tensor', 'tacky', 'control']) for (const inTop of [-60, 0, 70]) for (const top of [-30, 20, 60]) {
    const r = RUBBERS[id], p = v3(0.3, 1, 1.6), vi = v3(1, 0.5, 6), wi = v3(inTop * TAU, 40, 10);
    const w2 = spinVec(headingTo(p, -0.3, -1), top * TAU, 0), f = solveFlight(p, w2, -0.3, -1, 12, 0.05)!;
    const k = invertRacket(vi, wi, f.v, w2, r), b: Ball = { p, v: { ...vi }, w: { ...wi } };
    racketHit(b, k.n, k.V, r); assert.ok(len(sub(b.v, f.v)) < 0.05, `${id} ${inTop} ${top}`);
    const l = fly(p, b.v, b.w); assert.ok(Math.abs(l.z + 1) < 0.08 && Math.abs(l.x + 0.3) < 0.06, JSON.stringify(l));
  }
});
test('ignoring heavy backspin puts the ball in the net, ignoring topspin sends it long', () => {
  const r = RUBBERS.tensor, p = v3(0, 0.98, 1.6), vi = v3(0, 0, 4), w2 = spinVec(0, 30 * TAU, 0), f = solveFlight(p, w2, 0, -0.9, 10, 0.06)!;
  const k = invertRacket(vi, v3(), f.v, w2, r);
  const hit = (inTop: number) => { const b: Ball = { p, v: { ...vi }, w: v3(inTop * TAU, 0, 0) }; racketHit(b, k.n, k.V, r); return fly(p, b.v, b.w); };
  assert.ok(hit(-45).clear < 0, `back ${hit(-45).clear}`); assert.ok(hit(60).z < -1.37, `top ${hit(60).z}`);
});
test('serves bounce once each side and clear the net', () => {
  for (const [top, side, long, tz] of [[-45, 0, 0, -0.45], [0, 0, 0, -0.5], [35, 0, 1, -1.2], [10, 45, 0.3, -0.7], [-20, 45, 0, -0.5], [15, 40, 1, -1.15]]) {
    const p = v3(-0.3, 0.93, 1.5), k = planServe({ p, v: v3(0, -2.6, 0), w: v3() }, 0.3, tz, { top: top * TAU, side: side * TAU, long }, RUBBERS.tacky);
    assert.ok(k, `${top} ${side}`); const b: Ball = { p, v: v3(0, -2.6, 0), w: v3() }; racketHit(b, k!.n, k!.V, RUBBERS.tacky);
    const ev = run(b, 0.9); const e = ev.slice(0, 2);
    assert.ok(e[0]?.type === 'table' && e[0].side === 1 && e[1]?.type === 'table' && e[1].side === -1, JSON.stringify([top, side, k!.clear, ev.slice(0, 3)]));
    assert.ok(Math.abs(e[1].p.z - tz) < 0.1, `${e[1].p.z} vs ${tz}`); assert.ok(len(k!.V) < 15, `racket ${len(k!.V)}`);
  }
});
test('lob goes high and lands', () => { const f = solveLob(v3(0, 0.8, 3), spinVec(0, 30 * TAU, 0), 0, -1.1, 58 * DEG)!; assert.ok(f.land.clear > 1 && Math.abs(f.land.z + 1.1) < 0.05); });
void mul; void flip; void cross;
