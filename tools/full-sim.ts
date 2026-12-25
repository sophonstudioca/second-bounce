// Plays full control headless: runs with WASD-style steps, picks a side, brushes and sets power.
//   node tools/full-sim.ts drills casual   |   node tools/full-sim.ts serves   |   node tools/full-sim.ts match casual ines,sora
import { World, DRILLS } from '../src/sim/world.ts';
import { HERO, OPPONENTS, type Profile } from '../src/sim/players.ts';
import { Full, FLAT, type Brush } from '../src/sim/full.ts';
import { MERCY } from '../src/sim/easy.ts';
import { LEVELS, type Level } from '../src/save.ts';
import type { Lift } from '../src/sim/tactics.ts';
import { STYLES, type ServeStyle } from '../src/sim/strokes.ts';
import type { ShotInfo } from '../src/sim/avatar.ts';

/** side: which button, or auto for the one that suits. spin, across: the swipe, or auto to answer the incoming spin. run false: never moves. sloppy: a person. */
export interface Plan { side?: 'F' | 'B' | 'auto'; spin?: number | 'auto'; across?: number; power?: number; click?: boolean; run?: boolean; sloppy?: boolean; aim?: [number, number]; serve?: ServeStyle; serveSpin?: number; mind?: Mind }
/** How a match is thought through. smart: answers the spin, aims away, varies, finishes high balls. same: one good topspin to one place. flat: always a flat hit. random: anything anywhere. */
export type Mind = 'smart' | 'same' | 'flat' | 'random';
export function play(w: World, lv: Level, p: Plan, secs: number) {
  const L = LEVELS[lv], f = new Full(), I = w.near.intent, dt = 1 / 60, shots: ShotInfo[] = [], r = w.rng, asked: ('F' | 'B')[] = []; I.read = L.read; f.pick = p.serve ?? 'pendulum';
  let walk: unknown = null, walkAt = 0, seen: unknown = null, at = -1, t = 0, side: 'F' | 'B' = 'F', br: Brush = FLAT, ax = 0, az = -1, want = 0, lift: Lift = 0, turn = 0; const g = () => (p.sloppy ? r.gauss() : 0), points: Record<string, number> = {};
  for (let k = 0; k < secs * 60 && w.phase !== 'over'; k++) {
    t += dt; const key = w.phase === 'rally' && w.lastHitter === -1 ? w.lastShot : w.phase === 'ready' && w.server === 1 ? `s${w.phaseT}` : null, a = w.near; let press: 'F' | 'B' | null = null, mx = 0, mz = 0;
    const see = f.read(w);
    if (key && key !== seen && (typeof key === 'string' || see)) {
      lift = 0; seen = key; want = (p.power ?? 0.5) + g() * 0.1; [ax, az] = p.aim ?? [p.sloppy ? Math.max(-0.7, Math.min(0.7, g() * 0.32)) : r.range(-0.5, 0.5), -1.02 + g() * 0.12]; at = t + (typeof key === 'string' ? 0.4 : Math.max(0.05, 0.14 + g() * 0.06));
      if (typeof key === 'string') { const s = p.serveSpin ?? -0.7; br = { spin: s, side: p.across ?? 0, amount: 0.7, settled: true }; if (p.mind === 'smart') { br.spin = r.chance(0.5) ? -0.8 : 0.7; ax = r.chance(0.5) ? -0.5 : 0.5; } }
      else { const c = see!.at, bx = c.p.x; side = p.side === 'F' || p.side === 'B' ? p.side : (bx - a.x) * a.hand > 0.2 ? 'F' : 'B'; const top = key.top, s = p.spin === undefined || p.spin === 'auto' ? (top < -8 ? 0.8 : 0.45) + g() * 0.2 : p.spin; br = { spin: s, side: (p.across ?? 0) + g() * 0.1, amount: Math.max(0.05, Math.abs(s)), settled: true };
        if (p.mind && p.mind !== 'smart') { const s2 = p.mind === 'flat' ? 0 : p.mind === 'same' ? 0.6 + g() * 0.15 : r.range(-1, 1); br = { spin: s2, side: 0, amount: Math.abs(s2), settled: true }; want = p.mind === 'random' ? r.range(0, 1) : 0.5; ax = p.mind === 'random' ? r.range(-0.7, 0.7) : 0.1 + g() * 0.12; lift = p.mind === 'random' ? (Math.floor(r.range(0, 3)) - 1) as Lift : 0; }
        if (p.mind === 'smart') { turn++; const opp = -w.far.x, far = Math.hypot(c.p.x - a.x, c.p.z - a.z - 0.4), high = c.p.y > 1.12, cut = top < -8, s2 = high ? 0.35 : cut ? (turn % 3 === 0 ? -0.6 : 0.85) : turn % 2 ? 0.75 : 0.2; br = { spin: s2 + g() * 0.15, side: 0, amount: Math.abs(s2), settled: true };
          ax = Math.max(-0.7, Math.min(0.7, (opp > 0 ? -0.55 : 0.55) + g() * 0.12)); az = s2 < -0.3 && turn % 2 ? -0.5 : -1.08; want = high ? 1 : cut ? 0.4 : 0.55; lift = far > 1.1 ? 1 : 0; if (lift) want = 0.2; } }
    }
    if (key !== walk) { walk = key; walkAt = t + (p.sloppy ? 0.28 + g() * 0.05 : 0); }
    if (p.run !== false && see && t < walkAt) { /* a person needs a moment to see where it goes */ } else if (p.run !== false && see) { const o = side === 'F' ? 0.52 : -0.12, dx = see.at.p.x - o * a.hand - a.x, dz = Math.max(1.5, see.at.p.z + (side === 'F' ? 0.32 : 0.46)) - a.z, q = p.sloppy ? 0.22 : 0.08; if (Math.abs(dx) > q) mx = Math.sign(dx); if (Math.abs(dz) > q + 0.05) mz = Math.sign(dz); }
    else if (p.run !== false && w.phase === 'rally') { const dx = -0.2 * a.hand - a.x, dz = 2 - a.z; if (Math.abs(dx) > 0.15) mx = Math.sign(dx); if (Math.abs(dz) > 0.15) mz = Math.sign(dz); }
    if (p.click !== false && at > 0 && t >= at && t < at + dt * 1.001) { press = side; if (w.phase === 'rally') asked.push(side); if (w.phase === 'ready') press = 'F'; }
    const serving = w.phase === 'toss', space = !!key || serving ? f.power < Math.min(1, want) && want > 0.2 : false, past = t - at > 0.12;
    f.update(w, dt, { press, space, mx, mz, aimX: ax, aimZ: serving || w.phase === 'ready' ? p.aim?.[1] ?? -0.7 : az, brush: past ? br : FLAT, lift }, MERCY[lv], L.steady); w.step(dt * L.speed);
    for (const e of w.events.splice(0)) { if (e.type === 'hit' && e.info.by === 1) shots.push(e.info); if (e.type === 'point' || e.type === 'drill') { const l = w.lastShot, n = (l && l.by > 0 ? (l.serve ? 'serve ' : l.stroke + ' ') : 'theirs ') + e.reason; points[n] = (points[n] ?? 0) + 1; } }
  }
  return { w, shots, asked, points };
}
if (process.argv[1]?.endsWith('full-sim.ts')) {
  const what = process.argv[2], lv = (process.argv[3] ?? 'casual') as Level, only = process.argv[4]?.split(','), avg = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const drill = (id: string, near: Profile = HERO) => new World({ near, far: HERO, human: true, drill: DRILLS.find((d) => d.id === id)!, seed: 7 });
  if (what === 'drills') for (const d of DRILLS.filter((x) => !x.serve)) for (const s of (only ? [{ side: 'F' }, { side: 'B' }, { side: 'F', run: false }, { side: 'B', run: false }, { run: false }] : [{}, { sloppy: true }, { power: 0 }, { power: 1 }, { spin: 0 }]) as Plan[]) { const { w, shots, points } = play(drill(d.id), lv, s, 90); console.log(d.id.padEnd(7), JSON.stringify(s).padEnd(26), `${w.drillStats.on}/${w.drillStats.fed}`.padEnd(8), `v ${avg(shots.map((x) => x.speed)).toFixed(1)} top ${avg(shots.map((x) => x.top)).toFixed(0)} q ${avg(shots.map((x) => x.q)).toFixed(2)}`, JSON.stringify(points).replaceAll('On the table', 'in')); }
  if (what === 'serves') for (const st of STYLES) for (const [sp, ac, base, az] of [[-0.9, 0, 0.2, -0.45], [0.9, 0, 0.8, -1.2], [0, 0.9, 0.4, -0.8], [0, -0.9, 0.4, -0.8], [0, 0, 1, -1.2], [-0.7, -0.7, 0, -0.5], [1, 0, 0.3, -0.5], [-1, 0, 1, -1.2]]) { const { w, shots } = play(drill('serve'), lv, { serve: st, serveSpin: sp, across: ac, power: base, aim: [0.3, az] }, 60); console.log(st.padEnd(10), `up ${sp} across ${ac} power ${base} depth ${az}`.padEnd(46), `${w.drillStats.on}/${w.drillStats.fed}`.padEnd(7), `v ${avg(shots.map((x) => x.speed)).toFixed(1)} top ${avg(shots.map((x) => x.top)).toFixed(0)} side ${avg(shots.map((x) => x.side)).toFixed(0)}`); }
  if (what === 'minds') for (const id of only ?? OPPONENTS.map((o) => o.id)) for (const mind of (process.argv[5]?.split(',') ?? ['smart', 'same', 'flat', 'random']) as Mind[]) { let won = 0, a = 0, b = 0, n = 0, len = 0; const N = +(process.argv[6] ?? 2), why: Record<string, number> = {}; for (let i = 0; i < N; i++) { const { w, points } = play(new World({ near: HERO, far: OPPONENTS.find((o) => o.id === id)!, human: true, bestOf: 1, seed: i + 1 }), lv, { sloppy: true, mind, serve: STYLES[i % 4] }, 240), h = w.history[0] ?? w.points; if (h[0] > h[1]) won++; a += h[0]; b += h[1]; n += w.stats.near.shots + w.stats.far.shots; len = Math.max(len, w.stats.near.longest); for (const k in points) why[k] = (why[k] ?? 0) + points[k]; }
    const sum = (f: (k: string) => boolean) => Object.keys(why).filter(f).reduce((t, k) => t + why[k], 0), T = a + b, pc = (x: number) => `${Math.round((100 * x) / T)}%`, out = (k: string) => /net|long|wide|own|fault/.test(k); console.log(`${lv} ${id.padEnd(10)} ${mind.padEnd(7)} won ${won}/${N} points ${a}-${b} rally ${(n / T).toFixed(1)} max ${len} | you miss ${pc(sum((k) => !k.startsWith('theirs') && out(k)))} you are beaten ${pc(sum((k) => k.startsWith('theirs') && !out(k)))} they miss ${pc(sum((k) => k.startsWith('theirs') && out(k)))} you win outright ${pc(sum((k) => !k.startsWith('theirs') && !out(k)))}`); }
  if (what === 'match') for (const o of OPPONENTS.filter((q) => !only || only.includes(q.id))) { let won = 0, a = 0, b = 0, n = 0; const why: Record<string, number> = {}; for (let i = 0; i < 5; i++) { const { w, points } = play(new World({ near: HERO, far: o, human: true, bestOf: 1, seed: i + 1 }), lv, { sloppy: true, serve: STYLES[i % 4], across: 0 }, 900), h = w.history[0] ?? w.points; if (h[0] > h[1]) won++; a += h[0]; b += h[1]; n += w.stats.near.shots; for (const k in points) why[k] = (why[k] ?? 0) + points[k]; } console.log(lv, o.id.padEnd(10), `won ${won}/5 points ${a}-${b} shots/point ${(n / (a + b)).toFixed(1)}`, JSON.stringify(why)); }
}
