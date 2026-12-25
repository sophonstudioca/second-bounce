// Test bench for the look of the game. Renders on demand: see window.lab.
import * as T from 'three';
import '@fontsource/barlow-condensed/700.css';
import { buildArena } from './arena.ts';
import { Human } from './human.ts';
import { World } from '../sim/world.ts';
import { HERO, OPPONENTS } from '../sim/players.ts';
import { R } from '../sim/physics.ts';
import { createPost, createTrailMaterial, enhanceBall, enhanceFabric, enhanceRubber, enhanceSkin, type Quality } from './shaders.ts';

const q = new URLSearchParams(location.search);
const gl = new T.WebGLRenderer({ canvas: document.querySelector('#gl') as HTMLCanvasElement, antialias: q.get('aa') !== '0', powerPreference: 'high-performance', preserveDrawingBuffer: true });
gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap;
const scene = new T.Scene(), cam = new T.PerspectiveCamera(40, 1, 0.1, 60), arena = buildArena(scene, gl), post = createPost(gl, scene, cam);

const world = new World({ near: HERO, far: OPPONENTS[+(q.get('opp') ?? 5)], human: false, seed: 7, first: 1 });
const near = new Human(world.near.prof, 1), far = new Human(world.far.prof, -1); scene.add(near.root, far.root);
if (q.get('plain') !== '1') for (const h of [near, far]) {
  const [skin, socks, shirt, shorts] = h.mats; enhanceSkin(skin); [socks, shirt, shorts].forEach((m) => enhanceFabric(m));
  h.racket.traverse((o) => { const m = (o as T.Mesh).material as T.MeshStandardMaterial | undefined; if (m && m.roughness === 0.38) enhanceRubber(m); });
}
const tex = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d')!; g.fillStyle = '#fdfcf7'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#1b3f8c'; g.fillRect(40, 54, 52, 20); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; })();
const ball = new T.Mesh(new T.SphereGeometry(R, 24, 18), enhanceBall(new T.MeshStandardMaterial({ map: tex, roughness: 0.42, emissive: '#fff6e0', emissiveIntensity: 0.12 }))); ball.castShadow = true; scene.add(ball);

const TR = 30, pos = new Float32Array(TR * 6), col = new Float32Array(TR * 8), geo = new T.BufferGeometry(), pts: T.Vector3[] = [];
geo.setAttribute('position', new T.BufferAttribute(pos, 3)); geo.setAttribute('color', new T.BufferAttribute(col, 4));
{ const i: number[] = []; for (let k = 0; k < TR - 1; k++) i.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2); geo.setIndex(i); }
const trail = new T.Mesh(geo, createTrailMaterial()); trail.frustumCulled = false; scene.add(trail);
const tint = new T.Color('#fff4dc');

const VIEWS: Record<string, [number[], number[], number]> = {
  game: [[0, 2.62, 5.0], [0, 0.62, -0.35], 40], low: [[3.3, 1.05, 1.9], [0, 0.85, -0.2], 40], menu: [[2.2, 2.15, 4.56], [-0.79, 0.85, 0.43], 40],
  high: [[0, 3.7, 4.9], [0, 0.55, -0.35], 40], back: [[-2.4, 2.15, -4.6], [0.7, 0.85, -0.4], 40], umpire: [[-0.9, 1.5, 2.0], [-2.9, 0.7, 0], 40], under: [[2.0, 0.75, 2.6], [0, 0.5, 0.1], 40],
  net: [[0.5, 1.15, 1.0], [0, 0.82, 0], 30], close: [[1.3, 1.5, 0.2], [0, 1.0, 1.9], 32], far: [[0.6, 1.4, -0.4], [0, 1.0, -2.1], 34],
};
let w = 0, h = 0, clock = 0;
const lab = {
  gl, scene, cam, arena, post, world, near, far, ball, trail, tint, T,
  size(x = innerWidth, y = innerHeight, pr = 1) { w = x; h = y; gl.setPixelRatio(pr); gl.setSize(x, y, false); post.resize(x, y, pr); cam.aspect = x / y; cam.updateProjectionMatrix(); },
  view(k: string | [number[], number[], number]) { const v = typeof k === 'string' ? VIEWS[k] : k; cam.position.fromArray(v[0]); cam.lookAt(v[1][0], v[1][1], v[1][2]); cam.fov = v[2]; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); },
  /** Advance real play so poses, ball and trail are those of the game. */
  step(sec: number) {
    for (let t = 0; t < sec; t += 1 / 120) {
      const dt = 1 / 120; clock += dt; world.step(dt); world.events.length = 0; const b = world.ball; ball.position.set(b.p.x, b.p.y, b.p.z);
      const sv = (s: number) => (world.server === s && (world.phase === 'ready' || world.phase === 'toss') ? { ball: new T.Vector3(b.p.x * s, b.p.y, b.p.z * s), tossT: world.toss ? world.time - world.toss.t0 : 0, style: world.styleOf(s as 1 | -1), due: 0.636 } : null);
      near.update(world.near, dt, world.time, ball.position, sv(1)); far.update(world.far, dt, world.time, ball.position, sv(-1));
      if (world.held || world.phase === 'toss') pts.length = 0; else { pts.unshift(ball.position.clone()); if (pts.length > TR * 2) pts.pop(); }
      arena.update(dt, clock);
    }
  },
  ribbon() {
    trail.visible = pts.length > 4; if (!trail.visible) return; const a = new T.Vector3(), c = new T.Vector3(), L = pts.length - 1;
    for (let i = 0; i < TR; i++) { const p = pts[Math.min(i * 2, L)], n = pts[Math.min(i * 2 + 2, L)], o = pts[Math.min(Math.max(i * 2 - 2, 0), L)]; a.subVectors(o, n).cross(c.subVectors(cam.position, p)).normalize().multiplyScalar(R * 1.1 * (1 - i / TR)); pos.set([p.x + a.x, p.y + a.y, p.z + a.z, p.x - a.x, p.y - a.y, p.z - a.z], i * 6); const k = i * 2 <= L ? 0.42 * (1 - i / TR) ** 1.4 : 0; col.set([tint.r, tint.g, tint.b, k, tint.r, tint.g, tint.b, k], i * 8); }
    geo.attributes.position.needsUpdate = geo.attributes.color.needsUpdate = true;
  },
  render(k?: Quality) { if (k) post.setQuality(k); lab.ribbon(); post.render(1 / 60); },
  /** Colour on screen where a world point lands. */
  at(x: number, y: number, z: number) { cam.updateMatrixWorld(); const p = new T.Vector3(x, y, z).project(cam); return lab.px((p.x + 1) / 2, (p.y + 1) / 2); },
  px(u: number, v: number) { const c = gl.getContext(), d = new Uint8Array(4 * 25), s = gl.getDrawingBufferSize(new T.Vector2()); gl.setRenderTarget(null); c.readPixels(Math.round(u * s.x) - 2, Math.round(v * s.y) - 2, 5, 5, c.RGBA, c.UNSIGNED_BYTE, d); const m = [0, 0, 0]; for (let i = 0; i < 25; i++) for (let k = 0; k < 3; k++) m[k] += d[i * 4 + k] / 25; return '#' + m.map((n) => Math.round(n).toString(16).padStart(2, '0')).join(''); },
  /** Mean ms per frame over n frames, forcing the GPU to finish by reading one pixel at the end. */
  bench(n = 200, k: Quality = 'high', x = 2560, y = 1440) {
    lab.size(x, y); lab.render(k); const c = gl.getContext(), d = new Uint8Array(4), sync = () => c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, d); for (let i = 0; i < 20; i++) lab.render(k); sync();
    const a = performance.now(); for (let i = 0; i < n; i++) { arena.update(1 / 60, clock += 1 / 60); lab.render(k); } const cpu = performance.now() - a; sync(); const t = performance.now() - a; lab.size(); lab.render();
    return { quality: k, size: `${x}x${y}`, msPerFrame: +(t / n).toFixed(3), cpuSubmitMs: +(cpu / n).toFixed(3) };
  },
  /** GPU time per frame from the driver's own timer, median of n frames. */
  async gpu(n = 40, k: Quality = 'high', x = 2560, y = 1440) {
    const c = gl.getContext() as WebGL2RenderingContext, e = c.getExtension('EXT_disjoint_timer_query_webgl2'); if (!e) return 'no timer'; lab.size(x, y); lab.render(k); const out: number[] = [];
    for (let i = 0; i < n + 5; i++) { arena.update(1 / 60, clock += 1 / 60); const t = c.createQuery()!; c.beginQuery(e.TIME_ELAPSED_EXT, t); lab.render(k); c.endQuery(e.TIME_ELAPSED_EXT); c.flush(); for (let j = 0; j < 400 && !c.getQueryParameter(t, c.QUERY_RESULT_AVAILABLE); j++) await new Promise((r) => setTimeout(r, 1)); if (i > 4 && !c.getParameter(e.GPU_DISJOINT_EXT)) out.push(c.getQueryParameter(t, c.QUERY_RESULT) / 1e6); c.deleteQuery(t); }
    lab.size(); lab.render(); out.sort((a, b) => a - b); return { quality: k, size: `${x}x${y}`, medianMs: +out[out.length >> 1].toFixed(2), p95Ms: +out[Math.floor(out.length * 0.95)].toFixed(2), frames: out.length };
  },
  loop: false,
};
Object.assign(window, { lab });
lab.size(); lab.view('game'); lab.step(1.4); lab.render(); addEventListener('resize', () => { lab.size(); lab.render(); });
const tick = () => { requestAnimationFrame(tick); if (lab.loop) { lab.step(1 / 60); lab.render(); } }; tick();
