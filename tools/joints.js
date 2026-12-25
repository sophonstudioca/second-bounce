// Are the joints ones a person has? Plays matches and reports, for every movement, the worst wrist bend, forearm roll, trunk twist
// and foot turn, with the share of frames past what a body allows. (dev server only)
window.jointCheck = (pairs, secs = 60) => {
  window.__manual = true; const g = __g, P = (id) => g.OPPONENTS.find((o) => o.id === id), T = {};
  const LIM = { flex: 75, dev: 38, twist: 50, foot: 60, lift: 120 };
  for (const [a, b] of pairs) { g.begin('demo', P(a), P(b)); for (let i = 0; i < secs * 60; i++) { g.advance(1 / 60); const w = g.world; if (w.phase === 'over') break;
    for (const who of ['near', 'far']) { const h = g.humans[who], sv = w.server === (who === 'near' ? 1 : -1), act = h.act, tau = act ? w.time - act.tc : 0, k = sv && (w.phase === 'ready' || w.phase === 'toss') ? 'serve ' + w.phase : act ? `${act.kind} ${act.stance} ${tau < -0.12 ? '1 wind' : tau < 0.05 ? '2 hit' : '3 through'}` : 'none', j = h.joints, t = (T[k] ??= { n: 0, flex: [0, 0], dev: [0, 0], twist: [0, 0], foot: [0, 0], lift: [0, 0] });
      t.n++; const v = { flex: j.flex, dev: j.dev, twist: j.twist, foot: Math.abs(j.feet[0]) > Math.abs(j.feet[1]) ? j.feet[0] : j.feet[1], lift: j.lift }; for (const n in v) { if (Math.abs(v[n]) > Math.abs(t[n][0])) t[n][0] = Math.round(v[n]); if (Math.abs(v[n]) > LIM[n]) t[n][1]++; } } } }
  return Object.entries(T).sort().map(([k, t]) => k.padEnd(20) + ' n' + String(t.n).padEnd(6) + ['flex', 'dev', 'twist', 'foot', 'lift'].map((n) => `${n} ${t[n][0]} (${Math.round((100 * t[n][1]) / t.n)}%)`).join('  ')).join('\n');
};
