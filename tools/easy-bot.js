// Scripted player for the simple controls, for the browser console (dev server only). Real DOM events on a simulated clock.
window.easyBot = (o = {}) => {
  window.__manual = true;
  const g = window.__g, el = document.querySelector('#gl'), real = performance.now.bind(performance); let t = real(); performance.now = () => t;
  const m = (n, b, x, y) => (n === 'mouseup' ? window : el).dispatchEvent(new MouseEvent(n, { button: b, clientX: x, clientY: y, bubbles: true, cancelable: true }));
  const k = (n, c) => window.dispatchEvent(new KeyboardEvent(n, { code: c, bubbles: true, cancelable: true }));
  const px = (x, z) => { const v = g.world.ball.p, q = g.humans.near.root.position.clone().set(x, 0.76, z).project(g.cam); void v; return [(q.x + 1) / 2 * innerWidth, (1 - q.y) / 2 * innerHeight]; };
  g.setControls('easy'); g.setLevel(o.level || 'casual'); if (o.drill) g.begin('drill', g.hero(false), g.HERO, { drill: g.DRILLS.find((d) => d.id === o.drill) }); else g.begin('match', g.hero(false), g.OPPONENTS.find((p) => p.id === (o.opp || 'ines')), { bestOf: 1 });
  let seen = null, at = 0, up = 0, tx = 0, tz = -1, b = 0; const aimErr = [], land = [], calls = {}, labels = {}, bars = {}; let last = null, was = '';
  for (let f = 0; f < 60 * (o.secs || 60) && g.world.phase !== 'over'; f++) {
    const w = g.world; t += 1000 / 60;
    const key = w.phase === 'rally' && w.lastHitter === -1 ? w.lastShot : w.phase === 'ready' && w.server === 1 ? 's' + w.phaseT : null;
    if (key && key !== seen) { seen = key; at = f + (o.delay ?? 18); up = at + (o.hold ?? 8); tx = (Math.random() - 0.5) * 1.1; tz = -0.6 - Math.random() * 0.5; b = o.soft ?? Math.random() < 0.25 ? 2 : 0; }
    if (o.keys) { if (key) { const d = tx - g.aim.x; k(d > 0.04 ? 'keydown' : 'keyup', 'KeyD'); k(d < -0.04 ? 'keydown' : 'keyup', 'KeyA'); } } else if (!g.cuts.now) m('mousemove', 0, ...px(tx, tz));
    if (f === at && !o.never) o.keys ? k('keydown', b ? 'KeyE' : 'Space') : m('mousedown', b, ...px(tx, tz));
    if (f === up) { o.keys ? (k('keyup', 'Space'), k('keyup', 'KeyE')) : (m('mouseup', 0, 0, 0), m('mouseup', 2, 0, 0)); }
    g.advance(1 / 60);
    if (!o.keys && !g.cuts.now && w.phase === 'rally') aimErr.push(Math.hypot(g.aim.x - tx, g.aim.z - tz));
    const L = w.lastShot; if (L && L !== last) { last = L; if (L.by > 0) labels[L.label] = (labels[L.label] || 0) + 1; }
    if (w.phase === 'dead' && was !== 'dead') { const c = document.querySelector('#call').innerText.replace(/\n/g, ': ').replace(/\d+/g, 'N'); calls[c] = (calls[c] || 0) + 1; } was = w.phase;
    const bar = document.querySelector('#bar'); if (bar.style.visibility === 'visible') { const s = bar.querySelector('.lab').textContent; bars[s] = (bars[s] || 0) + 1; }
    if (o.stop && o.stop(g, f)) break;
  }
  if (!o.stop) { m('mouseup', 0, 0, 0); m('mouseup', 2, 0, 0); for (const c of ['Space', 'KeyE', 'KeyA', 'KeyD']) k('keyup', c); } performance.now = real; const w = g.world; void land;
  return { points: [...w.points], games: [...w.games], drill: { ...w.drillStats }, longest: w.stats.near.longest, aimErrMean: +(aimErr.reduce((a, c) => a + c, 0) / Math.max(1, aimErr.length)).toFixed(3), labels, calls, bars, locked: !!document.pointerLockElement };
};
