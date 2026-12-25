// Close-up camera helpers for the browser console (dev server only).
window.__manual = true;
window.look = {
  run(n, dt = 1 / 60) { for (let i = 0; i < n; i++) __g.advance(dt); },
  head(h, dx, dy, dz, ty, fov) { // offsets in the figure's own frame: -z is in front of the face
    const g = __g, c = g.cam; h.root.updateMatrixWorld(true); const b = h.J.head.clone().applyMatrix4(h.bones.H.matrixWorld), o = h.J.head.clone().set(dx, 0, dz).applyQuaternion(h.root.quaternion);
    c.position.set(b.x + o.x, b.y + dy, b.z + o.z); c.fov = fov; c.lookAt(b.x, b.y + ty, b.z); c.updateProjectionMatrix(); c.updateMatrixWorld(); return this.grab();
  },
  grab() { __g.render(); const s = __g.gl.domElement, q = document.createElement('canvas'), w = (s.height * 4) / 3; q.width = 640; q.height = 480; q.getContext('2d').drawImage(s, (s.width - w) / 2, 0, w, s.height, 0, 0, 640, 480); return q; },
  grid(l, cols = 2) { let o = document.getElementById('sheet') ?? document.body.appendChild(Object.assign(document.createElement('div'), { id: 'sheet' })); o.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#000'; o.replaceChildren(...l); l.forEach((c) => (c.style.cssText = `width:${100 / cols}%;float:left`)); },
};
