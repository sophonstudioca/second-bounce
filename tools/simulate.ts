// AI against AI with no graphics: the balance check for the whole simulation.
import { World } from '../src/sim/world.ts';
import { OPPONENTS } from '../src/sim/players.ts';
const pairs: [number, number][] = process.argv[2] ? [process.argv[2].split(',').map(Number) as [number, number]] : [[0, 0], [1, 1], [3, 3], [5, 5], [7, 7], [7, 5], [5, 3], [3, 1], [4, 5], [6, 7]];
const N = Number(process.argv[3] ?? 3), T0 = Date.now();
for (const [a, b] of pairs) {
  let pts = [0, 0], games = [0, 0], shots = 0, n = 0, rallies: number[] = []; const why: Record<string, number> = {}, str: Record<string, number> = {}, miss: Record<string, number> = {}; let lets = 0, sp = 0, spin = 0, whiff = 0, vmax = 0;
  for (let s = 0; s < N; s++) {
    const w = new World({ near: OPPONENTS[a], far: OPPONENTS[b], human: false, bestOf: 5, seed: 100 + s * 7 });
    while (w.phase !== 'over' && w.time < 3000) { w.step(0.02); for (const e of w.events) {
      if (e.type === 'hit') { shots++; if (!e.info.serve) { str[e.info.stroke] = (str[e.info.stroke] ?? 0) + 1; sp += e.info.speed; spin += Math.abs(e.info.top); n++; vmax = Math.max(vmax, e.info.speed); } }
      if (e.type === 'let') lets++; if (e.type === 'whiff') whiff++;
      if (e.type === 'point') { why[e.reason] = (why[e.reason] ?? 0) + 1; rallies.push(e.rally); if (['net', 'long', 'wide'].includes(e.reason) && e.last) { const k = e.last.stroke + ':' + e.reason; miss[k] = (miss[k] ?? 0) + 1; } }
    } w.events.length = 0; }
    pts[0] += w.stats.near.points; pts[1] += w.stats.far.points; games[0] += w.games[0]; games[1] += w.games[1];
  }
  rallies.sort((x, y) => x - y); const P = pts[0] + pts[1], f = (o: Record<string, number>, d: number) => Object.entries(o).sort((x, y) => y[1] - x[1]).map(([k, v]) => `${k} ${(100 * v / d).toFixed(0)}%`).join(' ');
  console.log(`\n${OPPONENTS[a].name} v ${OPPONENTS[b].name}: games ${games} pts ${pts} | rally mean ${(shots / P).toFixed(1)} median ${rallies[P >> 1]} max ${rallies.at(-1)} | ${(sp / n).toFixed(1)} m/s avg ${vmax.toFixed(1)} max, ${(spin / n).toFixed(0)} rps | lets ${(100 * lets / P).toFixed(1)}% whiff ${whiff}`);
  console.log('  ends:', f(why, P)); console.log('  strokes:', f(str, n)); console.log('  misses:', f(miss, P));
}
console.log('ms', Date.now() - T0);
