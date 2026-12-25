// Plays the simple controls headless. Each part is independent, so run them side by side:
//   node tools/easy-sim.ts drills casual hit   |   node tools/easy-sim.ts match casual ines,sora
import { World, DRILLS } from '../src/sim/world.ts';
import { HERO, OPPONENTS } from '../src/sim/players.ts';
import { Easy, MERCY, type Act } from '../src/sim/easy.ts';
import { LEVELS, type Level } from '../src/save.ts';

/** sloppy: a person, with uneven clicks, forgotten clicks and a wandering hand. Otherwise every click is on time. */
export interface Style { act: Act | 'mix'; hold: number; sloppy?: boolean }
export function play(w: World, lv: Level, s: Style, secs: number) {
  const L = LEVELS[lv], e = new Easy(), I = w.near.intent, dt = 1 / 60, tally: Record<string, Record<string, number>> = {}; I.auto = 1; I.read = 1;
  let t = 0, at = -1, act: Act = 'hit', hold = s.hold, seen: unknown = null, ax = 0, az = -1.05;
  for (let f = 0; f < secs * 60 && w.phase !== 'over'; f++) {
    t += dt; let press: Act | null = null;
    const key = w.phase === 'rally' && w.lastHitter === -1 ? w.lastShot : w.phase === 'ready' && w.server === 1 ? `s${w.phaseT}` : null;
    if (key && key !== seen) {
      seen = key; const r = w.rng; at = s.sloppy ? (typeof key !== 'string' && r.chance(0.05) ? -1 : t + Math.max(0.1, 0.42 + r.gauss() * 0.14)) : t + 0.25;
      act = s.act === 'mix' ? (r.chance(0.75) ? 'hit' : 'soft') : s.act; hold = s.sloppy ? Math.max(0.06, s.hold + r.gauss() * 0.15) : s.hold; ax = Math.max(-0.62, Math.min(0.62, s.sloppy ? r.gauss() * 0.35 : r.range(-0.62, 0.62))); az = s.sloppy ? Math.max(-1.2, Math.min(-0.45, -0.95 + r.gauss() * 0.15)) : -1.05;
    }
    if (at > 0 && t >= at && t < at + dt * 1.001) press = act;
    e.update(w, dt, { press, held: at > 0 && t >= at && t < at + hold, aimX: ax, aimZ: az }, MERCY[lv]); w.step(dt * L.speed);
    for (const v of w.events.splice(0)) if (v.type === 'point' || v.type === 'drill') { const l = w.lastShot, k = l && l.by > 0 ? l.label.replace(/^(Fore|Back)hand /, '') : 'theirs'; (tally[k] ??= {})[v.reason] = (tally[k][v.reason] ?? 0) + 1; }
  }
  return { w, tally };
}
if (process.argv[1]?.endsWith('easy-sim.ts')) {
  const what = process.argv[2], lv = (process.argv[3] ?? 'casual') as Level, only = process.argv[4]?.split(','), out: string[] = [];
  if (what === 'drills') for (const act of (only ?? ['hit', 'soft']) as Act[]) for (const hold of [0.08, 0.7]) for (const drill of DRILLS) {
    const { w, tally } = play(new World({ near: HERO, far: HERO, human: true, drill, seed: 7 }), lv, { act, hold }, 150); out.push([lv, act, hold, drill.id.padEnd(7), `${w.drillStats.on}/${w.drillStats.fed}`.padEnd(7), JSON.stringify(tally).replaceAll('On the table', 'in')].join(' '));
  } else for (const o of OPPONENTS.filter((p) => !only || only.includes(p.id))) for (const s of [{ act: 'mix', hold: 0.25 }, { act: 'mix', hold: 0.25, sloppy: true }, { act: 'hit', hold: 0.7, sloppy: true }] as Style[]) {
    let won = 0, a = 0, b = 0, shots = 0; const N = 5; for (let i = 0; i < N; i++) { const { w } = play(new World({ near: HERO, far: o, human: true, bestOf: 1, seed: i + 1 }), lv, s, 600), g = w.history[0] ?? w.points; if (g[0] > g[1]) won++; a += g[0]; b += g[1]; shots += w.stats.near.shots; }
    out.push(`${lv} ${o.id.padEnd(10)} ${s.sloppy ? 'human ' : 'steady'} hold ${s.hold} won ${won}/${N} points ${a}-${b} shots/point ${(shots / (a + b)).toFixed(1)}`);
  }
  console.log(out.join('\n'));
}
