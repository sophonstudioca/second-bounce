// Scripted player for the browser console (dev server only). Uses real mouse or key events on a simulated clock.
window.__manual = true; const r0 = () => document.querySelector('#call b')?.textContent;
window.bot = (o) => {
  const g = window.__g, el = document.querySelector('#gl'), real = performance.now.bind(performance); let t = real(); performance.now = () => t;
  const R = () => { let u = 0; for (let i = 0; i < 6; i++) u += Math.random(); return (u - 3) / 0.707; };
  const ev = (n, b, x = 0, y = 0) => (n === 'mouseup' || n === 'mousemove' ? window : el).dispatchEvent(new MouseEvent(n, { button: b, movementX: x, movementY: y, bubbles: true, cancelable: true }));
  const key = (n, c) => window.dispatchEvent(new KeyboardEvent(n, { code: c, bubbles: true }));
  g.setControls(o.keys ? 'keys' : 'swing'); g.setLevel(o.level); g.save.bestOf = 1; g.begin('match', g.hero(false), g.OPPONENTS.find((p) => p.id === o.opp), { bestOf: 1 });
  const speed = g.save.custom.speed; let down = null, plan = null, log = {}, info = [], last = null, k = null;
  for (let f = 0; f < 60 * (o.secs || 400) && g.world.phase !== 'over'; f++) {
    const w = g.world, a = w.near, sv = w.server === 1; t += 1000 / 60;
    if (w.phase === 'ready' && sv && w.time - w.phaseT > 0.6 && !down) { down = 2; if (o.keys) { k = ['KeyL', 'KeyJ', 'KeyO'][Math.random() * 3 | 0]; key('keydown', k); setTimeout(() => 0); } else { ev('mousedown', 2); plan = { sy: Math.random() < 0.6 ? 1 : -1, sx: R() * 0.4, v: 1500 + 700 * Math.random(), y: 1.12 + R() * 0.03, serve: true }; } }
    if (w.phase === 'toss' && sv && down) { if (o.keys) { if (w.ball.v.y < 0 && w.ball.p.y < 1.0 + R() * 0.04) { key('keyup', k); down = null; } } else if (w.ball.v.y < 0 && w.ball.p.y < plan.y) ev('mousemove', 0, plan.sx * plan.v / 60, plan.sy * plan.v / 60); }
    if (w.phase === 'rally') {
      const inc = w.lastHitter === -1;
      if (!inc && down && !(a.swing && !a.swing.done)) { o.keys ? key('keyup', k) : (ev('mouseup', 0), ev('mouseup', 2)); down = null; plan = null; }
      if (inc && !down && w.ball.p.z > -0.5 && a.plan) {
        const top = w.lastShot ? w.lastShot.top : 0, back = top < -8, hi = a.plan.p.y > 1.15; down = 1;
        if (o.keys) { k = back ? (Math.random() < 0.6 ? 'KeyK' : 'KeyL') : hi ? 'KeyU' : top > 60 ? 'KeyI' : Math.random() < 0.5 ? 'KeyJ' : 'KeyK'; key('keydown', k); }
        else { const brush = o.btn != null ? o.btn === 2 : back || Math.random() < 0.4, push = o.v ? o.dn : back && Math.random() < 0.35; ev('mousedown', brush ? 2 : 0); plan = { sx: R() * 0.25, sy: push ? 1 : -1, v: (hi ? 3300 : push ? 1000 : 1900) * (1 + R() * 0.2), dt: 0.07 + R() * 0.035 }; if (o.v) plan.v = o.v; if (o.sx != null) { plan.sx = o.sx; } const tx = (Math.random() - 0.5) * 1.1; g.aim.x = tx; g.aim.z = -1.0; }
      }
      if (inc && down && !o.keys && plan && a.plan) { const left = ((a.swing ? a.swing.tc : a.plan.t) - w.time) / speed; if (left < plan.dt + 0.02 && left > plan.dt - 0.12) ev('mousemove', 0, plan.sx * plan.v / 60, plan.sy * plan.v / 60); }
    } else if (w.phase === 'dead' && down) { o.keys ? key('keyup', k) : (ev('mouseup', 0), ev('mouseup', 2)); down = null; plan = null; }
    g.advance(1 / 60);
    if (w.lastShot && w.lastShot !== last) { last = w.lastShot; if (last.by > 0) info.push(last); }
    if (o.stop && o.stop(g)) { performance.now = real; return 'stopped'; }
    if (w.phase === 'dead' && !w._l) { w._l = 1; const L = w.lastShot; if (L && L.by > 0 && o.det) (window.det ??= []).push([L.label, r0(), 'in', L.inTop | 0, 'q', +L.q.toFixed(2), 'ch', +L.charge.toFixed(2), 'str', +L.strain.toFixed(2), L.clamped, 'v', +L.speed.toFixed(1), 'top', L.top | 0, 'y', +L.height.toFixed(2), 'rx', +L.p.z.toFixed(2), JSON.stringify(L.free ?? null)].join(' ')); const m = w.lastShot && w.lastShot.by > 0 ? 'mine ' : 'theirs '; const r = document.querySelector('#call b')?.textContent; log[m + r] = (log[m + r] || 0) + 1; } if (w.phase !== 'dead') w._l = 0;
  }
  ev('mouseup', 0); ev('mouseup', 2); performance.now = real; const w = g.world, c = {};
  for (const i of info) { const q = (c[i.label] ??= { n: 0, kmh: 0, top: 0, side: 0, max: 0 }); q.n++; q.kmh += i.speed * 3.6; q.top += i.top; q.side += i.side; q.max = Math.max(q.max, Math.round(i.speed * 3.6)); } for (const q of Object.values(c)) { q.kmh = Math.round(q.kmh / q.n); q.top = Math.round(q.top / q.n); q.side = Math.round(q.side / q.n); }
  return { opp: o.opp, level: o.level, keys: !!o.keys, score: [...w.points], phase: w.phase, log, shots: c };
};
