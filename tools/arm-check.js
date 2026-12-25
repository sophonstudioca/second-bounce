// Does an arm ever jump? Plays seeded matches and lists every frame where a hand, elbow or the racket moves far faster than
// in the frames either side of it. Also records where the racket is as it meets the ball, to compare versions. (dev server only)
window.armCheck = (pairs, secs = 40, hz = 120, seed = 7, budget = 28000) => {
  const g = __g, P = (id) => g.OPPONENTS.find((o) => o.id === id), real = Math.random, events = [], hits = [], top = {}; let frames = 0, shots = 0, done = 0; const clock = performance.now(), V3 = g.cam.position.constructor;
  const joint = (h, n) => { const o = h.inv[n].clone().invert(); return new V3().setFromMatrixPosition(h.bones[n].matrix.clone().multiply(o)); };
  for (const [a, b] of pairs) { if (performance.now() - clock > budget) break; done++; let r = seed; Math.random = () => { r = (r * 1664525 + 1013904223) >>> 0; return r / 4294967296; };
    try { g.begin('demo', P(a), P(b)); const hist = {}, seen = {};
      for (let i = 0; i < secs * hz; i++) { const t0 = g.world.time; g.advance(1 / hz); const dt = g.world.time - t0, w = g.world; if (w.phase === 'over') break; if (dt <= 0) continue; frames++;
        for (const who of ['near', 'far']) { const h = g.humans[who], s = w[who].swing, R = h.hand > 0 ? 'R' : 'L', L = h.hand > 0 ? 'L' : 'R', at = { racket: h.racket.position.clone(), hand: h.band.position.clone(), elbow: joint(h, 'fa' + R), freeHand: joint(h, 'hd' + L), freeElbow: joint(h, 'fa' + L) };
          if (s && seen[who] !== s) { seen[who] = s; shots++; }
          if (s && t0 < s.tc && w.time >= s.tc) hits.push([who, s.stroke, s.stance, ...h.racket.position.toArray(), ...new V3(0, 0, 1).applyQuaternion(h.racket.quaternion).toArray()]);
          const H = (hist[who] ??= []), c = { at, info: [a + '/' + b, who, w.phase, h.act?.kind, h.act?.stance, 'tau ' + (w.time - (h.act?.tc ?? 0)).toFixed(3), s ? 'swing ' + (s.tc - h.fromT).toFixed(3) + ' long, since ' + (w.time - h.fromT).toFixed(3) : 'no swing', 'V ' + (s ? Math.hypot(s.V.x, s.V.y, s.V.z).toFixed(1) : '-'), 't ' + w.time.toFixed(2)].join(' ') }; H.push(c); if (H.length > 4) H.shift(); if (H.length < 4) continue;
          for (const n in at) { const v = [1, 2, 3].map((k) => H[k].at[n].distanceTo(H[k - 1].at[n]) * hz); if (v[1] > (top[n]?.[0] ?? 0)) top[n] = [+v[1].toFixed(1), H[2].info]; const jump = v[1] - Math.max(v[0], v[2]); if (v[1] > 9 && jump > 5) events.push([+v[1].toFixed(1), +v[0].toFixed(1), +v[2].toFixed(1), n, H[2].info]); } } }
    } finally { Math.random = real; } }
  events.sort((x, y) => y[0] - x[0]); return { done, frames, shots, jumps: events.length, events, top, hits };
};
window.armBrief = (...a) => { const r = armCheck(...a); return [r.jumps + ' jumps in ' + r.shots + ' shots', ...r.events.slice(0, 14).map((e) => e.slice(0, 5).join(' '))].join('\n'); };
