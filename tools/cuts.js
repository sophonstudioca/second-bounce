// Close-up checks for the browser console (dev server only). Forces a point and grabs the picture in the middle of the cut.
window.cutShot = (opp, who, to, at = 0.7, w = 640, h = 360) => {
  const g = __g; g.save.cuts = 2; g.begin('match', g.hero(false), opp, { bestOf: 3 }); for (let i = 0; i < 50; i++) g.advance(1 / 60);
  g.world.near.x += (Math.random() - 0.5) * 1.2; g.world.far.x += (Math.random() - 0.5) * 1.2; g.world.award(to, 'long');
  g.advance(1 / 60); g.cuts.cuts = [{ who, from: 0.5, to: 2 }]; let n = 0; while (n++ < 60 * (0.5 + at)) g.advance(1 / 60);
  g.render(); const q = document.createElement('canvas'); q.width = w; q.height = h; q.getContext('2d').drawImage(g.gl.domElement, 0, 0, w, h); q.title = g.cuts.now?.who; return q;
};
window.sheet = (l, cols) => { const o = document.getElementById('sheet') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'sheet' })); o.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#000'; o.replaceChildren(...l); l.forEach((c) => (c.style.cssText = `width:${100 / cols}%;float:left`)); };
