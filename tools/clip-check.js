// Does an arm or the racket pass through the body? Reads the real shape of each player's trunk from the mesh, then plays matches and
// reports, per movement, the share of frames each part is inside it and the deepest it goes, in cm. (dev server only)
window.bodyHull = (hu) => {
  if (hu.__hull) return hu.__hull; const B = new Map(Object.entries(hu.bones).map(([k, b]) => [b, k])), trunk = new Set(['T', 'P', 'S']), rows = new Map();
  hu.root.traverse((o) => { if (!o.isSkinnedMesh || !o.visible || !o.castShadow) return; const g = o.geometry, p = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, names = o.skeleton.bones.map((b) => B.get(b));
    for (let i = 0; i < p.count; i++) { let w = 0; for (let c = 0; c < 4; c++) if (trunk.has(names[si.getComponent(i, c)])) w += sw.getComponent(i, c); if (w < 0.97) continue; const y = Math.round(p.getY(i) / 0.03), r = rows.get(y) ?? { x: 0, z0: 9, z1: -9 }; r.x = Math.max(r.x, Math.abs(p.getX(i))); r.z0 = Math.min(r.z0, p.getZ(i)); r.z1 = Math.max(r.z1, p.getZ(i)); rows.set(y, r); } });
  return (hu.__hull = rows);
};
// Depth in metres of a point (player's frame) inside the trunk; negative is outside.
window.inTrunk = (hu, v) => { const q = v.clone().applyMatrix4(hu.bones.T.matrix.clone().invert()), r = hu.trunk[Math.round(q.y / 0.03)]; if (!r || q.y < hu.O.y - 0.1) return -1; const e = Math.hypot(q.x / r[0], (q.z - r[1]) / r[2]); return (1 - e) * Math.min(r[0], r[2]); };
window.armParts = (hu) => { const R = hu.main, L = R === 'R' ? 'L' : 'R', J = hu.J, at = (b, j) => J[j].clone().applyMatrix4(hu.bones[b].matrix), out = {};
  for (const [n, s] of [['hit', R], ['free', L]]) { const sh = at('ua' + s, 'sh' + s), el = at('ua' + s, 'el' + s), wr = at('fb' + s, 'wr' + s); out[n + 'Upper'] = [0.55, 0.75, 0.95].map((k) => [sh.clone().lerp(el, k), 0.042]); out[n + 'Fore'] = [0.15, 0.4, 0.65, 0.9].map((k) => [el.clone().lerp(wr, k), 0.036]); out[n + 'Hand'] = [[wr.clone().addScaledVector(wr.clone().sub(el).normalize(), 0.06), 0.035]]; }
  hu.racket.updateMatrix(); const V = J.neck; out.blade = [[0, 0], [0.07, 0], [-0.07, 0], [0, 0.075], [0, -0.07]].map(([x, y]) => [V.clone().set(x, y, 0).applyMatrix4(hu.racket.matrix), 0.005]); return out; };
window.clipCheck = (pairs, secs = 30, fps = 60) => {
  window.__manual = true; const g = __g, P = (id) => g.OPPONENTS.find((o) => o.id === id), T = {};
  for (const [a, b] of pairs) { g.begin('demo', P(a), P(b)); for (let i = 0; i < secs * fps; i++) { g.advance(1 / fps); const w = g.world; if (w.phase === 'over') break;
    for (const who of ['near', 'far']) { const h = g.humans[who], sv = w.server === (who === 'near' ? 1 : -1), act = h.act, tau = act ? w.time - act.tc : 0, k = sv && (w.phase === 'ready' || w.phase === 'toss') ? `serve ${w.styleOf(who === 'near' ? 1 : -1)} ${w.phase}` : act ? `${act.kind} ${act.stance} ${tau < -0.12 ? '1 wind' : tau < 0.05 ? '2 hit' : '3 through'}` : 'none', t = (T[k] ??= { n: 0, p: {} }); t.n++;
      for (const [n, pts] of Object.entries(armParts(h))) { let d = -1; for (const [v, r] of pts) d = Math.max(d, inTrunk(h, v) + r); const q = (t.p[n] ??= [0, 0]); if (d > 0.015) { q[0]++; q[1] = Math.max(q[1], d); } } } } }
  return Object.entries(T).sort().map(([k, t]) => k.padEnd(24) + ' n' + String(t.n).padEnd(6) + Object.entries(t.p).filter(([, q]) => q[0]).map(([n, q]) => `${n} ${Math.round((100 * q[0]) / t.n)}% ${Math.round(q[1] * 100)}cm`).join('  ')).join('\n');
};
// The worst moments, one line each: who, movement, part, and where that part sits against the trunk (rest frame).
window.clipWorst = (pairs, secs = 25, min = 0.05, show = 24) => { const g = __g, P = (id) => g.OPPONENTS.find((o) => o.id === id), W = []; window.__manual = true;
  for (const [a, b] of pairs) { g.begin('demo', P(a), P(b)); for (let i = 0; i < secs * 60; i++) { g.advance(1 / 60); const w = g.world; if (w.phase === 'over') break; for (const who of ['near', 'far']) { const h = g.humans[who], act = h.act, sv = w.server === (who === 'near' ? 1 : -1) && w.phase !== 'rally' && w.phase !== 'dead'; let best = null; for (const [n, pts] of Object.entries(armParts(h))) pts.forEach(([v, r], k) => { const d = inTrunk(h, v) + r; if (d > min && (!best || d > best[0])) best = [d, n + k, v]; });
    if (best) { const q = best[2].clone().applyMatrix4(h.bones.T.matrix.clone().invert()); W.push([best[0], `${Math.round(best[0] * 100)}cm ${who === 'near' ? a : b} h${h.hand} ${act ? act.kind + act.stance + (w.time - act.tc).toFixed(2) : sv ? 'serve ' + w.phase : 'idle'} ${best[1]} [${q.toArray().map((x) => x.toFixed(2))}] ease${h.ease.toFixed(1)} walk${h.gait.toFixed(1)} t${w.time.toFixed(2)}`]); } } } }
  W.sort((a, b) => b[0] - a[0]); return [W.length, ...W.filter((_, i) => i % Math.ceil(W.length / show) === 0).map((w) => w[1])].join('\n'); };
