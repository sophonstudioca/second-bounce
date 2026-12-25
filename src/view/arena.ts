import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { HALF_L, HALF_W, TABLE_Y, NET_H, NET_HALF } from '../sim/physics.ts';
import { buildCrowd } from './crowd.ts';
import { createCourtMaterial, createNetMaterial, createTableMaterial, enhanceBarrier, enhanceStands } from './shaders.ts';

/** Collects static pieces by material and turns each material into one draw call. */
class Batch {
  sets = new Map<T.Material, T.BufferGeometry[]>(); o = new T.Object3D();
  add(m: T.Material, g: T.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    this.o.position.set(x, y, z); this.o.rotation.set(rx, ry, rz, 'YXZ'); this.o.updateMatrix(); return this.put(m, g, this.o.matrix);
  }
  put(m: T.Material, g: T.BufferGeometry, mat: T.Matrix4) {
    const f = g.index ? g.toNonIndexed() : g.clone(); for (const k of Object.keys(f.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') f.deleteAttribute(k);
    f.clearGroups(); f.applyMatrix4(mat); (this.sets.get(m) ?? this.sets.set(m, []).get(m)!).push(f); return this;
  }
  box(m: T.Material, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0) { return this.add(m, new T.BoxGeometry(w, h, d), x, y, z, 0, ry); }
  round(m: T.Material, w: number, h: number, d: number, r: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) { return this.add(m, new RoundedBoxGeometry(w, h, d, 3, r), x, y, z, rx, ry, rz); }
  /** Tube between two points. */
  tube(m: T.Material, a: number[], b: number[], r: number, seg = 10) {
    const A = new T.Vector3(...a), B = new T.Vector3(...b), d = B.clone().sub(A), L = d.length();
    return this.put(m, new T.CylinderGeometry(r, r, L, seg), new T.Matrix4().compose(A.add(B).multiplyScalar(0.5), new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d.normalize()), new T.Vector3(1, 1, 1)));
  }
  flush(scene: T.Scene, cast: boolean, receive: boolean) {
    for (const [m, list] of this.sets) { const o = new T.Mesh(mergeGeometries(list)!, m); o.castShadow = cast; o.receiveShadow = receive; o.matrixAutoUpdate = false; scene.add(o); list.forEach((g) => g.dispose()); }
    this.sets.clear();
  }
}
const panel = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void) => {
  const e = document.createElement('canvas'); e.width = w; e.height = h; const c = e.getContext('2d')!, t = new T.CanvasTexture(e); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8;
  const redraw = () => { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, w, h); draw(c); t.needsUpdate = true; };
  redraw(); document.fonts?.load('700 100px "Barlow Condensed"').then(redraw, () => {}); // the web font may arrive after the hall is built
  return { t, redraw };
};
const FONT = (px: number) => `700 ${px}px "Barlow Condensed", "Arial Narrow", sans-serif`;

/** Flood panels on the trusses. The spots and the reflections are placed from this list. */
const FLOODS: [number, number][] = []; for (const x of [-3.1, 3.1]) for (const z of [-6.2, -3, 0, 3, 6.2]) FLOODS.push([x, z]);
const TRUSS_Y = 7.3;

/** What glossy surfaces see: a dark hall, the flood panels overhead, a red floor. */
function hallEnvironment(renderer: T.WebGLRenderer) {
  const s = new T.Scene(), geo = new T.BoxGeometry(1, 1, 1);
  const lit = (r: number, g: number, b: number, side: T.Side = T.FrontSide) => { const m = new T.MeshBasicMaterial({ side }); m.color.setRGB(r, g, b); return m; };
  const add = (m: T.Material, x: number, y: number, z: number, w: number, h: number, d: number) => { const b = new T.Mesh(geo, m); b.position.set(x, y, z); b.scale.set(w, h, d); s.add(b); };
  add(lit(0.055, 0.06, 0.068, T.BackSide), 0, 3.5, 0, 26, 10, 32);
  add(lit(0.10, 0.034, 0.026), 0, -1.35, 0, 8, 0.1, 15);
  const p = lit(20, 19, 17.6); for (const [x, z] of FLOODS) add(p, x, TRUSS_Y - 1, z, 2.1, 0.05, 0.75);
  const pm = new T.PMREMGenerator(renderer), t = pm.fromScene(s, 0.03).texture;
  pm.dispose(); geo.dispose(); s.traverse((o) => { const m = o as T.Mesh; if (m.isMesh) (m.material as T.Material).dispose(); });
  return t;
}

export function buildArena(scene: T.Scene, renderer: T.WebGLRenderer) {
  scene.environment = hallEnvironment(renderer); scene.environmentIntensity = 1;
  scene.background = new T.Color('#0a0c0e');
  const std = (color: string, roughness: number, metalness = 0) => new T.MeshStandardMaterial({ color, roughness, metalness });
  const play = new Batch(), far = new Batch(); // play: inside the barriers, full lighting. far: stands and hall, glow only.

  // ---------------------------------------------------------------- court
  const BX = 3.7, BZ = 6.6;
  const court = new T.Mesh(new T.PlaneGeometry(8, 15), createCourtMaterial({ barrierX: BX - 0.015, barrierZ: BZ - 0.015, barrierH: 0.73, tableHalfW: HALF_W, tableHalfL: HALF_L, tableY: TABLE_Y }));
  court.rotation.x = -Math.PI / 2; court.receiveShadow = true; court.updateMatrix(); court.matrixAutoUpdate = false; scene.add(court);

  // ---------------------------------------------------------------- table
  const steel = std('#14181c', 0.42, 0.35), chrome = std('#8d9296', 0.32, 0.85), rubber = std('#0e0f10', 0.85), side = std('#10294a', 0.5), rail = std('#1a2027', 0.38, 0.4);
  const topM = createTableMaterial({ halfW: HALF_W, halfL: HALF_L, netHalf: NET_HALF, netH: NET_H });
  const slab = new T.Mesh(new T.BoxGeometry(HALF_W * 2, 0.025, HALF_L * 2), [side, side, topM, steel, side, side]);
  slab.position.y = TABLE_Y - 0.0125; slab.castShadow = slab.receiveShadow = true; scene.add(slab);
  for (const s of [-1, 1]) {
    // Rounded steel rail under each half, set in from the edge.
    const y = TABLE_Y - 0.025 - 0.027;
    play.round(rail, 1.42, 0.054, 0.032, 0.012, 0, y, s * (HALF_L - 0.045)).round(rail, 1.42, 0.054, 0.032, 0.012, 0, y, s * 0.05);
    for (const x of [-1, 1]) play.round(rail, 0.032, 0.054, HALF_L - 0.11, 0.012, x * 0.694, y, s * (HALF_L / 2 + 0.002));
    play.round(rail, 0.05, 0.04, HALF_L - 0.1, 0.01, 0, y + 0.006, s * (HALF_L / 2));
    // Folding carriage: splayed legs into a foot bar on castors, tied back to the middle.
    const zf = s * 1.0;
    for (const x of [-1, 1]) {
      play.tube(steel, [x * 0.63, TABLE_Y - 0.06, zf], [x * 0.52, 0.12, zf], 0.021, 14).tube(steel, [x * 0.545, 0.27, zf], [x * 0.40, TABLE_Y - 0.06, s * 0.36], 0.013);
      play.round(steel, 0.07, 0.05, 0.46, 0.018, x * 0.52, 0.105, zf);
      for (const dz of [-0.19, 0.19]) {
        play.add(chrome, new T.CylinderGeometry(0.011, 0.011, 0.03, 10), x * 0.52, 0.076, zf + dz).add(rubber, new T.CylinderGeometry(0.034, 0.034, 0.024, 20), x * 0.52, 0.034, zf + dz, 0, 0, Math.PI / 2).add(chrome, new T.CylinderGeometry(0.014, 0.014, 0.027, 14), x * 0.52, 0.034, zf + dz, 0, 0, Math.PI / 2);
        play.round(steel, 0.036, 0.022, 0.05, 0.006, x * 0.52, 0.066, zf + dz);
      }
      play.add(chrome, new T.CylinderGeometry(0.009, 0.009, 0.06, 10), x * 0.63, TABLE_Y - 0.075, zf, 0, 0, Math.PI / 2);
    }
    play.round(steel, 1.0, 0.036, 0.036, 0.012, 0, 0.27, zf).round(steel, 0.05, 0.03, 0.96, 0.01, 0, 0.27, s * 0.53);
  }
  play.round(steel, 0.30, 0.085, 0.16, 0.02, 0, TABLE_Y - 0.10, 0).round(steel, 0.09, 0.40, 0.07, 0.02, 0, 0.47, 0); // folding hinge housing

  // ---------------------------------------------------------------- net
  const net = new T.Mesh(new T.PlaneGeometry(NET_HALF * 2, NET_H), createNetMaterial()); net.receiveShadow = true;
  net.position.set(0, TABLE_Y + NET_H / 2, 0); scene.add(net);
  const tape = new T.Mesh(new T.BoxGeometry(NET_HALF * 2, 0.014, 0.006), std('#d5d8d8', 0.7)); tape.position.set(0, TABLE_Y + NET_H - 0.007, 0); tape.castShadow = tape.receiveShadow = true; scene.add(tape);
  for (const x of [-1, 1]) {
    const px = x * NET_HALF, cx = x * (HALF_W + 0.012);
    play.add(steel, new T.CylinderGeometry(0.011, 0.011, NET_H + 0.075, 18), px, TABLE_Y + (NET_H - 0.075) / 2, 0).add(steel, new T.SphereGeometry(0.0125, 16, 10), px, TABLE_Y + NET_H, 0);
    play.round(steel, 0.17, 0.02, 0.046, 0.008, x * (HALF_W + 0.082), TABLE_Y - 0.052, 0);                                             // arm out to the post
    play.round(steel, 0.05, 0.007, 0.07, 0.003, x * (HALF_W - 0.02), TABLE_Y + 0.0035, 0).round(steel, 0.012, 0.075, 0.07, 0.004, cx, TABLE_Y - 0.03, 0); // clamp jaw over the edge
    play.add(chrome, new T.CylinderGeometry(0.006, 0.006, 0.07, 10), x * (HALF_W - 0.03), TABLE_Y - 0.075, 0).add(rubber, new T.CylinderGeometry(0.02, 0.02, 0.018, 12), x * (HALF_W - 0.03), TABLE_Y - 0.115, 0); // screw and knob
  }

  // ---------------------------------------------------------------- barriers
  const words = ['SECOND BOUNCE', 'TO ELEVEN', 'WIN BY TWO', 'READ THE SPIN'];
  const print = (w: string) => enhanceBarrier(new T.MeshStandardMaterial({ roughness: 0.82, map: panel(1024, 512, (c) => { c.fillStyle = '#123039'; c.fillRect(0, 0, 1024, 512); c.fillStyle = '#76908f'; c.font = FONT(120); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(w, 512, 268); }).t }));
  const boards = words.map(print), blank = enhanceBarrier(std('#123039', 0.82));
  const W = 1.44, face = new T.PlaneGeometry(W, 0.70), hem = new RoundedBoxGeometry(W + 0.012, 0.712, 0.026, 3, 0.012); let k = 0;
  const board = (x: number, z: number, ry: number) => {
    const m = boards[k++ % 4], nx = Math.sin(ry), nz = Math.cos(ry);
    play.add(blank, hem, x, 0.374, z, 0, ry).add(m, face, x + nx * 0.0136, 0.374, z + nz * 0.0136, 0, ry);
    for (const e of [-0.62, 0.62]) { const fx = x + nz * e, fz = z - nx * e; play.round(rubber, 0.034, 0.016, 0.30, 0.006, fx, 0.008, fz, 0, ry); }
  };
  for (let i = 0; i < 5; i++) { board(-2.95 + i * 1.475, -BZ, 0); if (i !== 2) board(-2.95 + i * 1.475, BZ, Math.PI); } // the gap behind the camera is the way in
  for (let i = 0; i < 9; i++) { board(-BX, -5.9 + i * 1.475, Math.PI / 2); board(BX, -5.9 + i * 1.475, -Math.PI / 2); }

  // ---------------------------------------------------------------- umpire: desk, chair, flip scoreboard, bottle, towel boxes
  const laminate = std('#1d2b31', 0.55), cloth = enhanceBarrier(std('#123039', 0.85)), plastic = std('#15181b', 0.6), paper = std('#b9b6ad', 0.9), ux = -2.9;
  play.round(laminate, 0.56, 0.028, 1.15, 0.01, ux, 0.735, 0).round(cloth, 0.012, 0.60, 1.09, 0.004, ux + 0.245, 0.42, 0);
  for (const z of [-0.52, 0.52]) play.tube(steel, [ux - 0.2, 0.72, z], [ux - 0.2, 0.02, z], 0.014).tube(steel, [ux + 0.2, 0.72, z], [ux + 0.2, 0.02, z], 0.014).round(steel, 0.52, 0.02, 0.035, 0.008, ux, 0.012, z);
  for (const z of [-0.2, 0.2]) play.tube(chrome, [ux - 0.7, 0.44, z], [ux - 0.7, 0.01, z], 0.011).tube(chrome, [ux - 0.32, 0.44, z], [ux - 0.30, 0.01, z], 0.011).tube(chrome, [ux - 0.7, 0.44, z], [ux - 0.78, 0.86, z], 0.011);
  play.round(plastic, 0.43, 0.03, 0.43, 0.014, ux - 0.51, 0.45, 0).round(plastic, 0.028, 0.26, 0.42, 0.013, ux - 0.765, 0.76, 0, 0, 0, 0.18);
  play.round(paper, 0.21, 0.004, 0.297, 0.001, ux - 0.08, 0.751, -0.18, 0, 0.15).add(std('#5f8f98', 0.15), new T.CylinderGeometry(0.031, 0.033, 0.19, 18), ux - 0.12, 0.844, -0.42).add(plastic, new T.CylinderGeometry(0.015, 0.015, 0.025, 12), ux - 0.12, 0.951, -0.42);
  const score = { n: [0, 0, 0, 0] };
  const flip = panel(512, 256, (c) => {
    c.fillStyle = '#101417'; c.fillRect(0, 0, 512, 256); c.textAlign = 'center'; c.textBaseline = 'middle';
    const leaf = (x: number, w: number, h: number, v: number, bg: string, px: number) => { c.fillStyle = bg; c.fillRect(x - w / 2, 134 - h / 2, w, h); c.fillStyle = '#14181a'; c.font = FONT(px); c.fillText(String(v), x, 134 + px * 0.05); c.fillStyle = 'rgba(0,0,0,.35)'; c.fillRect(x - w / 2, 133, w, 2); };
    leaf(104, 156, 196, score.n[0], '#c9c5b9', 180); leaf(408, 156, 196, score.n[1], '#c9c5b9', 180); leaf(222, 52, 84, score.n[2], '#b98a35', 76); leaf(290, 52, 84, score.n[3], '#b98a35', 76);
  });
  const flipM = new T.MeshStandardMaterial({ map: flip.t, roughness: 0.75 }), fy = 0.95; // turned a little toward the main camera
  play.add(flipM, new T.PlaneGeometry(0.40, 0.20), ux + 0.158, 0.868, 0.2606, -0.2, fy).round(plastic, 0.43, 0.23, 0.012, 0.005, ux + 0.15, 0.866, 0.254, -0.2, fy).round(plastic, 0.43, 0.20, 0.01, 0.004, ux + 0.09, 0.85, 0.212, 0.25, fy);
  for (const s of [-1, 1]) { // towel boxes at the corners of the court
    const x = s * 3.28, z = s * 2.9; play.round(cloth, 0.30, 0.42, 0.30, 0.012, x, 0.22, z).round(paper, 0.26, 0.03, 0.20, 0.012, x - s * 0.01, 0.442, z, 0, 0.12 * s).round(std(s > 0 ? '#8d4a2d' : '#3c5a66', 0.95), 0.17, 0.028, 0.22, 0.012, x + 0.02, 0.466, z, 0, -0.3);
  }

  // ---------------------------------------------------------------- stands: a bowl on three sides with aisles
  const stand = (color: string) => enhanceStands(new T.MeshStandardMaterial({ color, roughness: 1 }));
  const concrete = stand('#4c5054'), nosing = stand('#8f8d84'), wall = stand('#33383d'), dark = stand('#1c2024'), skirt = stand('#173640'), tube = stand('#5d6467'), deck = stand('#34393e');
  const ROWS = 7, RISE = 0.46, RUN = 0.85, X0 = 5.9, Z0 = 8.8, END = 8.9, seats: [number, number, number, number][] = [], chairs: [number, number, number, number][] = [];
  const aisleFar = [-3.3, 3.3], aisleSide = [-3.6, 2.6], gap = 0.52;
  far.add(deck, new T.PlaneGeometry(60, 60), 0, -0.01, 0, -Math.PI / 2);
  const take = (x: number, y: number, z: number, ry: number) => { seats.push([x, y, z, ry]); chairs.push([x, y, z, ry]); };
  for (let r = 0; r < ROWS; r++) {
    const top = 0.33 + r * RISE, d = r * RUN, hf = X0 - RUN / 2 + d, zs = -(Z0 + RUN / 2 + d), len = END - zs, zc = (END + zs) / 2;
    far.box(concrete, hf * 2, top, RUN, 0, top / 2, -Z0 - d).box(nosing, hf * 2, 0.012, 0.045, 0, top + 0.004, -Z0 - d + RUN / 2 - 0.024);
    for (const s of [-1, 1]) far.box(concrete, RUN, top, len, s * (X0 + d), top / 2, zc).box(nosing, 0.045, 0.012, END + Z0 - RUN / 2 + d, s * (X0 + d - RUN / 2 + 0.024), top + 0.004, (END - Z0 + RUN / 2 - d) / 2);
    // Half steps in the aisles, with a pale edge.
    if (r) {
      for (const x of aisleFar) far.box(concrete, gap * 1.9, RISE / 2, 0.30, x, top - RISE * 0.75, -Z0 - d + RUN / 2 + 0.15).box(nosing, gap * 1.9, 0.012, 0.04, x, top - RISE / 2 + 0.004, -Z0 - d + RUN / 2 + 0.28);
      for (const s of [-1, 1]) for (const z of aisleSide) far.box(concrete, 0.30, RISE / 2, gap * 1.9, s * (X0 + d - RUN / 2 - 0.15), top - RISE * 0.75, z).box(nosing, 0.04, 0.012, gap * 1.9, s * (X0 + d - RUN / 2 - 0.28), top - RISE / 2 + 0.004, z);
    }
    const nf = Math.floor((hf * 2 - 0.5) / 0.56); for (let i = 0; i < nf; i++) { const x = (i - (nf - 1) / 2) * 0.56; if (aisleFar.every((a) => Math.abs(x - a) > gap)) take(x, top, -Z0 - d, Math.PI); }
    const ns = Math.floor((END - 0.4 + Z0 - 0.7 + d) / 0.58); for (let i = 0; i < ns; i++) { const z = END - 0.4 - i * 0.58; if (aisleSide.every((a) => Math.abs(z - a) > gap)) { take(-X0 - d, top, z, -Math.PI / 2); take(X0 + d, top, z, Math.PI / 2); } }
  }
  // Front parapet with a rail, and a sloping handrail in each aisle.
  const pz = -(Z0 - RUN / 2 - 0.22), pxw = X0 - RUN / 2 - 0.22; // clear of the front row's shoes
  far.box(skirt, pxw * 2, 0.78, 0.07, 0, 0.39, pz).box(tube, pxw * 2 + 0.04, 0.03, 0.10, 0, 0.795, pz).tube(tube, [-pxw, 1.0, pz], [pxw, 1.0, pz], 0.018, 8);
  for (let x = -5; x <= 5; x += 1.25) far.tube(tube, [x, 0.79, pz], [x, 1.0, pz], 0.012, 6);
  for (const s of [-1, 1]) {
    far.box(skirt, 0.07, 0.78, END - pz, s * pxw, 0.39, (END + pz) / 2).box(tube, 0.10, 0.03, END - pz, s * pxw, 0.795, (END + pz) / 2).tube(tube, [s * pxw, 1.0, pz], [s * pxw, 1.0, END], 0.018, 8);
    for (let z = pz + 0.6; z < END; z += 1.5) far.tube(tube, [s * pxw, 0.79, z], [s * pxw, 1.0, z], 0.012, 6);
    for (const z of aisleSide) { far.tube(tube, [s * (X0 + 0.1), 1.25, z], [s * (X0 + 6 * RUN), 1.25 + 5.9 * RISE, z], 0.018, 8); for (let r = 0; r < ROWS; r += 2) far.tube(tube, [s * (X0 + 0.1 + r * RUN), 0.33 + r * RISE, z], [s * (X0 + 0.1 + r * RUN), 1.25 + r * RISE, z], 0.015, 6); }
    far.box(wall, ROWS * RUN + 0.1, 3.6, 0.12, s * (X0 - RUN / 2 + ROWS * RUN / 2), 1.8, END + 0.06); // end wall of the side stands
  }
  for (const x of aisleFar) { far.tube(tube, [x, 1.25, -Z0 - 0.1], [x, 1.25 + 5.9 * RISE, -Z0 - 6 * RUN], 0.018, 8); for (let r = 0; r < ROWS; r += 2) far.tube(tube, [x, 0.33 + r * RISE, -Z0 - 0.1 - r * RUN], [x, 1.25 + r * RISE, -Z0 - 0.1 - r * RUN], 0.015, 6); }

  // Hall shell: hung drapes behind the last row, and at the open end the entrance under a video wall.
  const drape = (w: number, h: number) => { const g = new T.PlaneGeometry(w, h, Math.round(w * 7), 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 9) * 0.07 + Math.sin(p.getX(i) * 3.7) * 0.05); g.computeVertexNormals(); return g; };
  const bz = Z0 + (ROWS - 0.5) * RUN + 0.25, bx = X0 + (ROWS - 0.5) * RUN + 0.25;
  far.add(wall, drape(bx * 2 + 0.6, 9), 0, 4.5, -bz).add(wall, drape(26.6, 9), -bx, 4.5, -1.6, 0, Math.PI / 2).add(wall, drape(26.6, 9), bx, 4.5, -1.6, 0, -Math.PI / 2);
  far.add(wall, drape(bx * 2 + 0.6, 9), 0, 4.5, 11.4, 0, Math.PI).box(dark, 2.0, 2.2, 0.3, 0, 1.1, 11.2).box(skirt, 0.35, 2.4, 0.5, -1.2, 1.2, 11.1).box(skirt, 0.35, 2.4, 0.5, 1.2, 1.2, 11.1).box(skirt, 2.75, 0.3, 0.5, 0, 2.45, 11.1);
  const video = panel(1024, 360, (c) => { const g = c.createLinearGradient(0, 0, 1024, 360); g.addColorStop(0, '#0f2c36'); g.addColorStop(1, '#1a4a55'); c.fillStyle = g; c.fillRect(0, 0, 1024, 360); c.fillStyle = 'rgba(255,255,255,.05)'; for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(560 + i * 90, 0); c.lineTo(600 + i * 90, 0); c.lineTo(440 + i * 90, 360); c.lineTo(400 + i * 90, 360); c.fill(); } c.fillStyle = '#d8d3c4'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = FONT(130); c.fillText('SECOND BOUNCE', 512, 160); c.fillStyle = '#c0873a'; c.font = FONT(44); c.fillText('CENTRE COURT', 512, 262); });
  const screen = new T.Mesh(new T.PlaneGeometry(5.1, 1.8), new T.MeshBasicMaterial({ map: video.t, color: '#9a9a9a' })); screen.position.set(0, 3.65, 10.98); screen.rotation.y = Math.PI; scene.add(screen);
  far.box(dark, 5.24, 1.94, 0.16, 0, 3.65, 11.08);
  for (const x of [-2.6, 2.6]) { // camera positions either side of the entrance
    far.box(deck, 1.3, 0.5, 1.3, x, 0.25, 9.7).box(dark, 0.22, 0.24, 0.46, x, 1.98, 9.55).box(dark, 0.11, 0.11, 0.26, x, 1.98, 9.2); for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; far.tube(dark, [x, 1.86, 9.6], [x + Math.cos(a) * 0.4, 0.5, 9.7 + Math.sin(a) * 0.4], 0.018, 6); }
  }

  // Truss and floods.
  const alu = stand('#7c8285'), lamp = new T.MeshBasicMaterial({ color: '#fff7e6' }); lamp.color.multiplyScalar(2.2);
  const truss = (a: T.Vector3, b: T.Vector3) => {
    const d = b.clone().sub(a), L = d.length(), n = Math.round(L / 0.6); d.normalize(); const s = new T.Vector3(-d.z, 0, d.x), at = (t: number, u: number, v: number) => a.clone().addScaledVector(d, t).addScaledVector(s, u * 0.17).setY(a.y + v * 0.17).toArray();
    for (const u of [-1, 1]) for (const v of [-1, 1]) far.tube(alu, at(0, u, v), at(L, u, v), 0.024, 6);
    for (let i = 0; i < n; i++) { const p = (i * L) / n, q = ((i + 1) * L) / n, f = i % 2 ? 1 : -1; far.tube(alu, at(p, -1, -f), at(q, -1, f), 0.011, 4).tube(alu, at(p, 1, f), at(q, 1, -f), 0.011, 4).tube(alu, at(p, -f, -1), at(q, f, -1), 0.011, 4); }
  };
  for (const x of [-3.1, 3.1]) truss(new T.Vector3(x, TRUSS_Y, -7.4), new T.Vector3(x, TRUSS_Y, 7.4));
  for (const z of [-7.4, 7.4]) truss(new T.Vector3(-3.1, TRUSS_Y, z), new T.Vector3(3.1, TRUSS_Y, z));
  const aim = new T.Object3D();
  for (const [x, z] of FLOODS) { aim.position.set(x, TRUSS_Y - 0.42, z); aim.lookAt(0, 0.6, z * 0.45); aim.updateMatrix(); far.put(dark, new T.BoxGeometry(1.2, 0.42, 0.10), aim.matrix); aim.translateZ(0.053); aim.updateMatrix(); far.put(lamp, new T.PlaneGeometry(1.12, 0.34), aim.matrix); far.tube(alu, [x, TRUSS_Y - 0.17, z], [x, TRUSS_Y - 0.40, z], 0.02, 6); }

  play.flush(scene, true, true); far.flush(scene, false, false);

  // Seats: shell, back and post, one instanced draw.
  const cg = mergeGeometries([[0.44, 0.045, 0.40, 0, 0.385, -0.03, 0], [0.44, 0.40, 0.04, 0, 0.62, 0.205, 0.12], [0.05, 0.37, 0.05, 0, 0.18, 0.12, 0]].map(([w, h, d, x, y, z, rx]) => { const g = new T.BoxGeometry(w, h, d); g.rotateX(rx); g.translate(x, y, z); return g; }))!;
  const cm = new T.InstancedMesh(cg, stand('#1f3d47'), chairs.length), o = new T.Object3D(); chairs.forEach(([x, y, z, ry], i) => { o.position.set(x, y, z); o.rotation.y = ry; o.updateMatrix(); cm.setMatrixAt(i, o.matrix); }); scene.add(cm);

  // Spectators.
  const crowd = buildCrowd(seats); scene.add(crowd.group);
  crowd.group.traverse((c) => { const m = c as T.Mesh; if (m.isMesh) for (const x of [m.material].flat() as T.Material[]) if ((x as T.MeshStandardMaterial).isMeshStandardMaterial) enhanceStands(x as T.MeshStandardMaterial, true); });

  // ---------------------------------------------------------------- light rig, hung where the floods are
  const spot = (color: string, cd: number, x: number, y: number, z: number, tx: number, tz: number, angle: number, pen: number) => { const l = new T.SpotLight(color, cd, 0, angle, pen, 1); l.position.set(x, y, z); l.target.position.set(tx, 0.4, tz); scene.add(l, l.target); return l; };
  const shade = (l: T.SpotLight, size: number, radius: number) => { l.castShadow = true; l.shadow.mapSize.set(size, size); l.shadow.camera.near = 2; l.shadow.camera.far = 15; l.shadow.bias = -0.0004; l.shadow.normalBias = 0.012; l.shadow.radius = radius; };
  const key = spot('#fff7ec', 9.2, -3.1, TRUSS_Y - 0.5, 3, 0, 0.2, 0.84, 0.7), back = spot('#eaf1ff', 7.4, 3.1, TRUSS_Y - 0.5, -3, 0, -0.4, 0.84, 0.7);
  spot('#fff4e4', 5.2, 1.2, TRUSS_Y - 0.9, 7.4, 0, 0, 0.78, 0.9);
  shade(key, 2048, 3); shade(back, 1024, 2.5); back.userData.highOnly = true;
  scene.add(new T.HemisphereLight('#d2d8e0', '#8a6258', 1.25));

  return {
    net, tape,
    excite(v: number) { crowd.excite(v); },
    shake: 0,
    /** Turns the umpire's flip scoreboard: points, then games, for the near and far player. */
    setScore(near: number, farP: number, gamesNear = 0, gamesFar = 0) { const n = [near, farP, gamesNear, gamesFar]; if (n.some((v, i) => v !== score.n[i])) { score.n = n; flip.redraw(); } },
    update(dt: number, t: number) {
      crowd.update(dt, t);
      this.shake = Math.max(0, this.shake - dt * 3);
      net.position.z = tape.position.z = Math.sin(t * 60) * 0.008 * this.shake;
    },
  };
}
export type Arena = ReturnType<typeof buildArena>;
