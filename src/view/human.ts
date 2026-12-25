import * as T from 'three';
import type { Avatar, Swing } from '../sim/avatar.ts';
import type { Profile } from '../sim/players.ts';
import type { ServeStyle } from '../sim/strokes.ts';
import { clamp } from '../sim/vec.ts';
import { piece, person, printUV, tex, RIG, type Person, HAIR_TONE } from './people.ts';
import { READY, RECEIVE, EASY, SERVE_MOVES, servePose, SWING, mix, moveFor, over, pack, packChest, strokePose, unpack as unpackPose, unpackChest, type Kind, type Pose, CHANNELS } from './motion.ts';
import { idle as idleAt, sway, gait as gaitAt, HY, HP, AR, AL } from './mocap.ts';
import { Face } from './face.ts';
import { enhanceSkin, enhanceEye, enhanceFabric, enhanceRubber } from './shaders.ts';

const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), A = (a: number[]) => V(a[0], a[1], a[2]);
const damp = (a: number, b: number, k: number, dt: number) => b + (a - b) * Math.exp(-k * dt);
const ONE = V(1, 1, 1);

export function buildRacket(fh: string, bh: string) {
  const g = new T.Group(), sh = new T.Shape();
  for (let i = 0; i <= 56; i++) { const a = -Math.PI / 2 + 0.32 + (i / 56) * (Math.PI * 2 - 0.64), x = Math.cos(a) * 0.0755, y = Math.sin(a) * 0.079; i ? sh.lineTo(x, y) : sh.moveTo(x, y); }
  const slab = (d: number, m: T.Material, z: number, s: number) => { const e = new T.Mesh(new T.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false, curveSegments: 1 }), m); e.scale.set(s, s, 1); e.position.z = z; e.castShadow = true; g.add(e); };
  const wood = new T.MeshStandardMaterial({ color: '#b98d55', roughness: 0.55 }), sponge = new T.MeshStandardMaterial({ color: '#e2b84f', roughness: 0.9 });
  slab(0.006, wood, -0.003, 1); slab(0.002, sponge, 0.003, 0.985); slab(0.002, sponge, -0.005, 0.985);
  const pips = (r: string) => r === 'short' || r === 'long', rub = (c: string, p: boolean) => enhanceRubber(new T.MeshStandardMaterial({ color: c, roughness: 0.38 }), { pips: p });
  slab(0.0018, rub(pips(fh) ? '#a8231f' : '#b81c1a', pips(fh)), 0.005, 0.985); slab(0.0018, rub(pips(bh) ? '#23262b' : '#0d0e10', pips(bh)), -0.0068, 0.985); // forehand faces +z
  const prof = [[0.0001, -0.166], [0.0165, -0.165], [0.0168, -0.158], [0.0136, -0.13], [0.013, -0.1], [0.0142, -0.078], [0.0001, -0.076]].map(([x, y]) => new T.Vector2(x, y)), h = new T.Mesh(new T.LatheGeometry(prof, 24), new T.MeshStandardMaterial({ color: '#7d4f2c', roughness: 0.6 })); h.scale.z = 0.78; h.castShadow = true; g.add(h);
  return g;
}

/** Matrix with +Y along y and +Z as close to z as possible. */
export function frameAt(m: T.Matrix4, o: T.Vector3, y: T.Vector3, z: T.Vector3) { const Y = y.clone().normalize(), Z = z.clone().addScaledVector(Y, -z.dot(Y)); if (Z.lengthSq() < 1e-8) Z.set(0.01, 0, 1).addScaledVector(Y, -Y.z); Z.normalize(); return m.makeBasis(new T.Vector3().crossVectors(Y, Z), Y, Z).setPosition(o); }
/** The turn that points a racket's forehand side along n and its tip as near u as it can. */
const facing = (n: T.Vector3, u: T.Vector3) => { const f = n.clone().normalize(), t = u.clone().addScaledVector(f, -u.dot(f)); if (t.lengthSq() < 1e-4) t.set(0, 1, 0).addScaledVector(f, -f.y); t.normalize(); return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(new T.Vector3().crossVectors(t, f), t, f)); };
export const canvasTex = (w: number, h: number, f: (c: CanvasRenderingContext2D) => void) => { const e = document.createElement('canvas'); e.width = w; e.height = h; f(e.getContext('2d')!); const t = new T.CanvasTexture(e); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
/** Match shirt print. Each half covers one metre across; the front is on the left, the back on the right. */
function shirtMap(p: Profile) {
  return canvasTex(2048, 1024, (c) => {
    c.fillStyle = p.shirt; c.fillRect(0, 0, 2048, 1024);
    for (const o of [0, 1024]) {
      c.save(); c.beginPath(); c.rect(o, 0, 1024, 1024); c.clip(); c.translate(o, 0); c.fillStyle = p.accent; const k = p.look.kit;
      if (k === 0) for (const s of [0, 1]) { const m = (x: number) => (s ? 1024 - x : x); c.beginPath(); c.moveTo(m(0), 0); c.lineTo(m(372), 0); c.lineTo(m(352), 330); c.lineTo(m(372), 1024); c.lineTo(m(0), 1024); c.fill(); }
      else if (k === 1) { for (let i = 0; i < 6; i++) { c.globalAlpha = 0.95 - i * 0.13; c.beginPath(); c.moveTo(0, 600 + i * 58); c.lineTo(1024, 400 + i * 58); c.lineTo(1024, 430 + i * 58 - i * 3); c.lineTo(0, 630 + i * 58 - i * 3); c.fill(); } }
      else for (const s of [0, 1]) { c.globalAlpha = 0.95; c.fillRect(s ? 640 : 366, 0, 18, 1024); c.globalAlpha = 0.5; c.fillRect(s ? 626 : 390, 0, 7, 1024); }
      c.restore();
    }
    const light = new T.Color(p.shirt).getHSL({ h: 0, s: 0, l: 0 }).l > 0.6, ink = light ? '#14181d' : '#fbf7ee', nm = (p.name.trim().split(/\s+/).pop() || 'You').toUpperCase();
    c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '700 82px "Barlow Condensed", Arial Narrow, sans-serif'; const w = clamp(c.measureText(nm).width + 36, 190, 270);
    c.fillStyle = light ? '#ffffff' : 'rgba(10,14,18,.6)'; c.fillRect(1536 - w / 2, 330, w, 104); c.fillStyle = ink; c.fillText(nm, 1536, 386, 250); c.font = '700 34px "Barlow Condensed", Arial Narrow, sans-serif'; c.fillText('SECOND BOUNCE', 1536, 478); c.fillText('SB', 440, 330);
  });
}
export interface Cloth { uSway: { value: T.Vector3 }; uHip: { value: T.Vector3 }; uTwist: { value: number }; uFlap: { value: T.Vector2 } }
/**
 * Loose kit: cloth lags behind the body, more so toward its open edges, but it cannot be blown into the limb inside it.
 * aLayer nudges depth by a few centimetres (shirt over shorts over skin), so a deep crouch never reverses the layers.
 */
function hang(m: T.Material, c: Cloth, shadow = false) {
  const prev = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (s, g) => {
    prev.call(m, s, g); Object.assign(s.uniforms, c);
    s.vertexShader = 'attribute float aLoose; attribute float aLayer; uniform vec3 uSway; uniform vec3 uHip; uniform float uTwist; uniform vec2 uFlap;\n' + s.vertexShader.replace('#include <skinning_vertex>', `#include <skinning_vertex>
      { vec3 r = transformed - uHip; float an = atan( r.z, r.x );
        vec3 mv = uSway + uTwist * vec3( r.z, 0.0, -r.x ) + uFlap.y * vec3( cos( an ), 0.25, sin( an ) ) * sin( uFlap.x + an * 5.0 + position.y * 26.0 );
        vec4 n0 = bindMatrix * vec4( normal, 0.0 ); vec3 cn = normalize( ( boneMatX * n0 * skinWeight.x + boneMatY * n0 * skinWeight.y + boneMatZ * n0 * skinWeight.z + boneMatW * n0 * skinWeight.w ).xyz );
        transformed += aLoose * ( mv - min( dot( mv, cn ), 0.0 ) * cn ); }`).replace('#include <project_vertex>', shadow ? '#include <project_vertex>' : '#include <project_vertex>\n{ vec4 hq = projectionMatrix * vec4(mvPosition.xyz * (1.0 - aLayer / length(mvPosition.xyz)), 1.0); gl_Position.z = hq.z / hq.w * gl_Position.w; }');
  };
  m.customProgramCacheKey = () => key() + (shadow ? 'clothshadow' : 'cloth'); return m;
}
const HAIR_TINT: Record<string, T.ColorRepresentation> = { dale: '#d6d0c6', tobias: '#ffe2b4', lukas: new T.Color(3.6, 2.3, 1.25), wei: '#8a8a8a', sora: '#57504f', kwame: '#8f8782', you: '#c8b8a8' };

const EYES: Record<string, string> = { dale: 'Blue', tobias: 'Grey', marguerite: 'Hazel', lukas: 'Blue', ines: 'Hazel' };
const hairTone = (hair: string, tint: T.ColorRepresentation) => { const c = new T.Color().setRGB(...(HAIR_TONE[hair] ?? [0.15, 0.11, 0.09]) as [number, number, number], T.SRGBColorSpace); return c.multiply(new T.Color(tint)); };
const SOLID = new Map<string, ImageData>();
/** The see-through part of a hair texture, small, for asking whether a spot of the mesh really shows hair. */
const cutout = (hair: string) => { let d = SOLID.get(hair); if (!d) { const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(tex(hair).image as CanvasImageSource, 0, 0, 256, 256); SOLID.set(hair, (d = x.getImageData(0, 0, 256, 256))); } return d; };
/** How close each point of the head is to visible hair, so skin can shade into it instead of stopping at a hard edge. */
function scalp(g: T.BufferGeometry, hair: T.BufferGeometry, name: string) {
  const p = g.attributes.position, q = hair.attributes.position, uv = hair.attributes.uv, ix = hair.index!.array, px = cutout(name), K = 0.013, map = new Map<number, number[]>(), cell = (v: number) => Math.floor(v / K) + 200, key = (x: number, y: number, z: number) => (x * 512 + y) * 512 + z; let low = 9, top = 0;
  for (let i = 0; i < ix.length; i += 3) for (const [u, v] of [[0.33, 0.33], [0.1, 0.1], [0.8, 0.1], [0.1, 0.8], [0.45, 0.1], [0.1, 0.45], [0.45, 0.45]]) {
    const w = 1 - u - v, at = (t: T.BufferAttribute | T.InterleavedBufferAttribute | T.GLBufferAttribute, c: number) => { const A = t as T.BufferAttribute; return A.getComponent(ix[i], c) * w + A.getComponent(ix[i + 1], c) * u + A.getComponent(ix[i + 2], c) * v; };
    const s = ((at(uv, 0) % 1) + 1) % 1, t = 1 - ((at(uv, 1) % 1) + 1) % 1; if (px.data[(Math.min(255, Math.floor(t * 256)) * 256 + Math.min(255, Math.floor(s * 256))) * 4 + 3] < 150) continue;
    const x = at(q, 0), y = at(q, 1), z = at(q, 2), k = key(cell(x), cell(y), cell(z)), l = map.get(k); if (l) l.push(x, y, z); else map.set(k, [x, y, z]); low = Math.min(low, y);
  }
  const d = new Float32Array(p.count); for (let i = 0; i < p.count; i++) top = Math.max(top, p.getY(i));
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i); if (y < top - 0.24 || y < low - K) continue; let m = 1; const a = cell(x), b = cell(y), c = cell(z);
    for (let e = -1; e < 2; e++) for (let f = -1; f < 2; f++) for (let h = -1; h < 2; h++) { const l = map.get(key(a + e, b + f, c + h)); if (l) for (let j = 0; j < l.length; j += 3) m = Math.min(m, (l[j] - x) ** 2 + (l[j + 1] - y) ** 2 + (l[j + 2] - z) ** 2); }
    d[i] = 1 - T.MathUtils.smoothstep(Math.sqrt(m), 0.004, 0.012);
  }
  g.setAttribute('aScalp', new T.BufferAttribute(d, 1)); hair.dispose(); return g;
}
/** Marks the wet rims of the eyelids (as negative scalp), which sit in the shade of the lashes and the brow. */
function lids(g: T.BufferGeometry, eyes: T.BufferGeometry, J: Record<string, T.Vector3>) {
  const p = g.attributes.position, q = eyes.attributes.position, s = g.attributes.aScalp as T.BufferAttribute, v = V(); let r = 0; for (let i = 0; i < q.count; i++) { v.fromBufferAttribute(q, i); r = Math.max(r, Math.min(v.distanceTo(J.eyeR), v.distanceTo(J.eyeL))); }
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const d = Math.min(v.distanceTo(J.eyeR), v.distanceTo(J.eyeL)); if (d < r * 1.2 && v.y < J.eyeR.y + r * 0.1) s.setX(i, -(1 - T.MathUtils.smoothstep(d, r * 1.0, r * 1.12))); } return g;
}
interface Foot { to: T.Vector3; walk: boolean; lift: number; cur: T.Vector3; from: T.Vector3; t: number; dur: number; hop: boolean; heel: number; yaw: number }

export interface Kit { eyes?: string; shirt: T.Texture; legs: string; legPart: 'shorts' | 'pants'; hair: T.ColorRepresentation; brow: string }

/** A dressed, rigged person with a living face. What they do with it is up to the subclass. */
export class Figure {
  root = new T.Group(); mats: T.MeshStandardMaterial[] = []; geos: T.BufferGeometry[] = [];
  bones: Record<string, T.Bone> = {}; inv: Record<string, T.Matrix4> = {}; depth: T.Mesh[] = []; soft = new Set<T.Material>(); extra: T.Material[] = []; ghost = false;
  main: 'R' | 'L' = 'R'; protected lastRoll = 0;
  J: Record<string, T.Vector3> = {}; O = V(); side0 = { R: 0, L: 0 }; headQ = new T.Quaternion(); face = new Face();
  cloth: Cloth = { uSway: { value: V() }, uHip: { value: V() }, uTwist: { value: 0 }, uFlap: { value: new T.Vector2() } };
  M: (o: T.MeshStandardMaterialParameters) => T.MeshStandardMaterial; throat: T.Mesh; throatAt: T.Vector3;

  constructor(P: Person, kit: Kit) {
    for (const [k, v] of Object.entries(P.joints)) this.J[k] = A(v);
    const J = this.J; this.O.set(0, J.hipR.y + 0.05, (J.hipR.z + J.hipL.z) / 2);
    // Every bone is driven directly: matrix = pose * inverse(rest), so the bind matrices are identity.
    const list = RIG.map((n) => { const b = new T.Bone(); b.matrixAutoUpdate = false; this.root.add(b); this.bones[n] = b; return b; }), sk = new T.Skeleton(list, list.map(() => new T.Matrix4()));
    const F = (n: string, o: T.Vector3, y: T.Vector3, z: T.Vector3) => { this.inv[n] = frameAt(new T.Matrix4(), o, y, z).invert(); }, TR = (n: string, o: T.Vector3) => { this.inv[n] = new T.Matrix4().makeTranslation(-o.x, -o.y, -o.z); };
    for (const n of ['P', 'S', 'T']) TR(n, this.O); TR('N', J.neck); TR('H', J.head);
    const back = V(0, 0, 1), fwd = V(0, 0, -1);
    for (const s of ['R', 'L']) { const ua = J['el' + s].clone().sub(J['sh' + s]), fa = J['wr' + s].clone().sub(J['el' + s]); F('ua' + s, J['sh' + s], ua, back); F('fa' + s, J['el' + s], fa, back); F('fb' + s, J['el' + s], fa, back); F('th' + s, J['hip' + s], J['knee' + s].clone().sub(J['hip' + s]), fwd); F('sh' + s, J['knee' + s], J['ank' + s].clone().sub(J['knee' + s]), fwd); TR('ft' + s, J['ank' + s]); }
    TR('eR', J.eyeR); TR('eL', J.eyeL);
    const M = (o: T.MeshStandardMaterialParameters) => { const m = new T.MeshStandardMaterial(o); this.mats.push(m); return m; };
    const add = (g: T.BufferGeometry, m: T.MeshStandardMaterial, order = 2, cut = false) => {
      this.geos.push(g); const mk = (mm: T.Material) => { const q = new T.SkinnedMesh(g, mm); q.bind(sk, new T.Matrix4()); q.frustumCulled = false; this.root.add(q); return q; };
      const o = mk(m); if (o.morphTargetInfluences) o.morphTargetInfluences = this.face.w; o.castShadow = o.receiveShadow = true; o.renderOrder = order;
      if (order === 2) { const d = mk(new T.MeshBasicMaterial({ colorWrite: false, map: cut ? m.map : null, alphaTest: cut ? 0.5 : 0, side: m.side })); if (d.morphTargetInfluences) d.morphTargetInfluences = this.face.w; d.renderOrder = 1; d.visible = false; this.depth.push(d); } return o;
    };
    this.M = M;
    const each = (g: T.BufferGeometry, name: string, f: (x: number, y: number, z: number, arm: number) => number) => { const p = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, d = new Float32Array(p.count), ua = [RIG.indexOf('uaR'), RIG.indexOf('uaL')]; for (let i = 0; i < p.count; i++) { let w = 0; for (let c = 0; c < 4; c++) if (ua.includes(si.getComponent(i, c))) w += sw.getComponent(i, c); d[i] = f(p.getX(i), p.getY(i), p.getZ(i), w); } g.setAttribute(name, new T.BufferAttribute(d, 1)); return g; };
    const dress = (g: T.BufferGeometry, m: T.MeshStandardMaterial) => { hang(m, this.cloth); const sd = hang(new T.MeshDepthMaterial({ side: T.DoubleSide }), this.cloth, true); add(g, m).customDepthMaterial = sd; this.extra.push(sd); hang(this.depth[this.depth.length - 1].material as T.Material, this.cloth); };
    const trousers = kit.legPart === 'pants'; const eg = piece(P, 'eyes'); add(lids(scalp(piece(P, 'body', trousers ? (b) => /^(th|sh)/.test(b) : undefined), piece(P, P.hair), P.hair), eg, J), enhanceSkin(M({ map: tex(P.skin), roughness: 0.56 }), hairTone(P.hair, kit.hair)));
    const nm = tex('shirtN', false).clone(); nm.channel = 1; const shirt = enhanceFabric(M({ map: kit.shirt, roughness: 0.84, normalMap: nm, side: T.DoubleSide })); shirt.normalScale.set(1.2, 1.2);
    const sg = printUV(piece(P, 'shirt')); sg.computeBoundingBox(); const hem = sg.boundingBox!.min.y, top = J.shR.y - 0.16;
    const fade = (y: number, a: number, b: number) => T.MathUtils.smoothstep(y, a, b);
    each(sg, 'aLayer', (_x, y, _z, arm) => Math.max(0.07 * (1 - fade(y, hem + 0.1, hem + 0.24)) * (1 - arm), 0.045 * arm)); each(sg, 'aLoose', (x, y, z, arm) => Math.max(clamp((top - y) / (top - hem), 0, 1) ** 1.5 * (1 - arm), arm * 0.55 * clamp(((x - Math.sign(x) * J.shR.x) ** 2 + (y - J.shR.y) ** 2 + (z - J.shR.z) ** 2) ** 0.5 / 0.24, 0, 1) ** 1.5)); dress(sg, shirt);
    const lg = piece(P, kit.legPart); lg.computeBoundingBox(); const l0 = lg.boundingBox!.min.y, lt = J.hipR.y - 0.03;
    each(lg, 'aLayer', (_x, y) => (trousers ? 0 : 0.03) - (trousers ? 0.05 : 0.08) * fade(y, hem - 0.1, hem + 0.01)); each(lg, 'aLoose', (_x, y) => clamp((lt - y) / (lt - l0), 0, 1) ** 1.6 * (trousers ? 0.12 : 0.7)); dress(lg, enhanceFabric(M({ color: kit.legs, roughness: 0.88, normalMap: trousers ? null : tex('shortsN', false), side: T.DoubleSide })));
    add(piece(P, 'shoes'), M({ map: tex('shoes'), normalMap: tex('shoesN', false), roughness: 0.62, color: trousers ? '#2a2a2c' : '#ffffff' }));
    const eyes = add(eg, enhanceEye(M({ map: tex('eyes' + (kit.eyes ?? '')), roughness: 0.2, transparent: true, alphaTest: 0.02 })), 3); eyes.castShadow = eyes.receiveShadow = false;
    // Teeth sit in the shadow of the lips, so they carry a little light of their own, with a dark throat behind them.
    const tm = M({ map: tex('teeth'), roughness: 0.3, color: new T.Color(1.5, 1.42, 1.3), emissive: '#fff2e2', emissiveMap: tex('teeth'), emissiveIntensity: 0.16 });
    tm.onBeforeCompile = (s) => { s.vertexShader = s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 hq = projectionMatrix * vec4(mvPosition.xyz * (1.0 - 0.006 / length(mvPosition.xyz)), 1.0); gl_Position.z = hq.z / hq.w * gl_Position.w; }'); }; // in front of the thin mouth lining, still behind the lips
    const tg = piece(P, 'teeth'), teeth = add(tg, tm); teeth.castShadow = teeth.receiveShadow = false; tg.computeBoundingBox(); const tb = tg.boundingBox!;
    this.throat = new T.Mesh(new T.SphereGeometry(1, 20, 14), M({ color: '#2b0c0a', roughness: 1, side: T.BackSide })); this.throat.scale.set((tb.max.x - tb.min.x) * 0.42, (tb.max.y - tb.min.y) * 0.32, (tb.max.z - tb.min.z) * 0.42); this.throatAt = V(0, (tb.max.y + tb.min.y) / 2 + 0.006, (tb.max.z + tb.min.z) / 2 + 0.006).sub(J.head); this.root.add(this.throat);
    const strands = (n: string, c: T.ColorRepresentation, o: number, t: number) => { const m = M({ map: tex(n), color: c, roughness: 0.74, side: T.DoubleSide, alphaTest: t }); m.alphaToCoverage = true; return add(piece(P, n), m, o, true); };
    // Hair is solid where it is dense, with a soft blended fringe over it so the hairline is not a hard cut.
    const soft = (n: string, c: T.ColorRepresentation) => { const m = M({ map: tex(n), color: c, roughness: 0.8, side: T.DoubleSide, transparent: true, depthWrite: false }); this.soft.add(m); add(piece(P, n), m, 4).castShadow = false; };
    strands(P.hair, kit.hair, 2, 0.62); soft(P.hair, kit.hair); soft(P.brow, kit.brow); soft('lashes', '#120d0b');
  }
  /** Hand roll around the forearm at rest, so the forearm can share the twist. */
  roll(s: string, dir: T.Vector3) { const J = this.J, back = V(0, 0, 1); const Y = J['wr' + s].clone().sub(J['el' + s]).normalize(), Z = back.clone().addScaledVector(Y, -back.dot(Y)).normalize(), XX = new T.Vector3().crossVectors(Y, Z); return Math.atan2(dir.dot(XX), dir.dot(Z)); }

  dispose() { this.root.removeFromParent(); this.geos.forEach((g) => g.dispose()); this.mats.forEach((m) => m.dispose()); this.extra.forEach((m) => m.dispose()); }
  /** See-through mode draws depth first, so you see the table through the player and not the player's insides. */
  setOpacity(o: number) {
    const t = o < 0.99; if (t !== this.ghost) { this.ghost = t; for (const d of this.depth) d.visible = t; for (const m of this.mats) { m.transparent = t || this.soft.has(m); m.alphaToCoverage = !t && m.alphaTest > 0.1; m.needsUpdate = true; } }
    for (const m of this.mats) m.opacity = o;
  }
  set(n: string, m: T.Matrix4) { const b = this.bones[n]; b.matrix.multiplyMatrices(m, this.inv[n]); b.matrixWorldNeedsUpdate = true; }

  /** Two-bone IK: returns the middle joint and the reached end. */
  ik(a: T.Vector3, t: T.Vector3, l1: number, l2: number, pole: T.Vector3): [T.Vector3, T.Vector3] {
    const d = t.clone().sub(a), L = clamp(d.length(), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.996); d.normalize();
    const e = a.clone().addScaledVector(d, L), x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const p = pole.clone().addScaledVector(d, -pole.dot(d)); if (p.lengthSq() < 1e-6) p.set(0, -1, 0); p.normalize();
    return [a.clone().addScaledVector(d, x).addScaledVector(p, h), e];
  }
  arm(s: 'R' | 'L', sh: T.Vector3, el: T.Vector3, wr: T.Vector3, pole: T.Vector3, palm: T.Vector3) {
    const d = wr.clone().sub(sh).normalize(), b = el.clone().sub(sh); b.addScaledVector(d, -b.dot(d)); if (b.length() < 0.012) b.copy(pole); b.normalize();
    const m = new T.Matrix4(), Y = wr.clone().sub(el).normalize(); this.set('ua' + s, frameAt(m, sh, el.clone().sub(sh), b));
    const Z = b.clone().addScaledVector(Y, -b.dot(Y)).normalize(), X = new T.Vector3().crossVectors(Y, Z); let tw = Math.atan2(palm.dot(X), palm.dot(Z)) - this.side0[s]; tw = clamp(Math.atan2(Math.sin(tw), Math.cos(tw)), -2.4, 2.4); if (s === this.main) this.lastRoll = tw;
    const at = (k: number) => Z.clone().multiplyScalar(Math.cos(tw * k)).addScaledVector(X, Math.sin(tw * k)); this.set('fa' + s, frameAt(m, el, Y, at(0.22))); this.set('fb' + s, frameAt(m, el, Y, at(0.66)));
  }


  private clothP = V(); private clothV = V(); private clothYaw = 0; private clothW = 0; private clothOn = false;
  /** Swing the kit: a damped spring towed by the hips, with air drag. */
  drape(hip: T.Vector3, yaw: number, lean: number, dt: number, time: number) {
    const p = this.clothP, v = this.clothV, u = this.cloth; if (!this.clothOn || p.distanceTo(hip) > 0.5) { p.copy(hip); v.set(0, 0, 0); this.clothYaw = yaw; this.clothW = 0; this.clothOn = true; }
    for (let n = Math.ceil(dt * 120), h = n ? dt / n : 0; n > 0; n--) { v.addScaledVector(hip.clone().sub(p), 300 * h).multiplyScalar(Math.exp(-13 * h)); p.addScaledVector(v, h); this.clothW = (this.clothW + (yaw - this.clothYaw) * 260 * h) * Math.exp(-12 * h); this.clothYaw += this.clothW * h; }
    const s = p.clone().sub(hip); s.y *= 0.5; u.uSway.value.copy(s.clampLength(0, 0.055)); u.uSway.value.y -= 0.028 * Math.sin(clamp(lean, 0, 1)); u.uHip.value.copy(hip); u.uTwist.value = clamp(this.clothYaw - yaw, -0.22, 0.22);
    u.uFlap.value.set(time * 24, Math.min(0.007, v.length() * 0.0022 + Math.abs(this.clothW) * 0.0009));
  }
  private hd = V();
  /** Where the head is, in the hall. */
  headAt(out: T.Vector3) { this.root.updateWorldMatrix(true, false); return this.root.localToWorld(out.copy(this.hd)); }
  /** Eyes, lids and expression, given where the head is and what it is looking at (both in this figure's frame). */
  look(hd: T.Vector3, at: T.Vector3, dt: number, watching: boolean) {
    this.hd.copy(hd); const J = this.J, f = this.face, mid = J.eyeR.clone().add(J.eyeL).multiplyScalar(0.5).sub(J.head).applyQuaternion(this.headQ).add(hd); f.update(dt, at.clone().sub(mid).normalize().applyQuaternion(this.headQ.clone().invert()), watching);
    this.throat.quaternion.copy(this.headQ); this.throat.position.copy(this.throatAt).applyQuaternion(this.headQ).add(hd); const q = this.headQ.clone().multiply(new T.Quaternion().setFromEuler(new T.Euler(f.pitch, f.yaw, 0, 'YXZ'))), m = new T.Matrix4(); for (const s of ['R', 'L']) this.set('e' + s, m.compose(J['eye' + s].clone().sub(J.head).applyQuaternion(this.headQ).add(hd), q, ONE));
  }
}

// Which channels of the recorded sway go over our own waiting stance. Order as in pack(): pelvis, chest, hips, racket, its facing, elbow, free hand, feet.
const SWAY = [0.5, 0.5, 0.6, 0.6, 0.8, 1, 0.6, 0.6, 0.6, 0.6, 0.3, 0.3, 0.3, 0.3, 0.3, 0.3, 0, 0, 0, 0.6, 0.6, 0.6, 0, 0, 0, 0, 0, 0];
export class Human extends Figure {
  racket: T.Group; hand: 1 | -1; racketInv = new T.Matrix4(); band: T.Mesh; breath = 0;
  /** Set between points: they stand up, let the arms hang and walk it off. turn is the way they turn away. */
  rest = false; turn = 0.9; ease = 0;
  /** How much of the walk is in the body, where in the step cycle, and how the body has been moving. */
  gait = 0; private phase = 0; private legs = false; private vel = V(); private bodyWas: T.Vector3 | null = null;
  private was: T.Vector3 | null = null; private glide = V(); private act: { kind: Kind; stance: 'F' | 'B'; tc: number; s: Swing | null; amp: number; style?: ServeStyle } | null = null; private serving: ServeStyle = 'pendulum'; private cur = packChest(READY); private off: number[] = pack(READY).map(() => 0); private jumped = false; private wasServing = false; private wait = 0; private restT = 0; private seed = Math.random() * 20;
  private fromT = 0; private at = V(); private sink = 0; private dip = 0; private palm = V(1, 0, 0); private sinceStep = 1; private hitOf: Swing | null = null; private hitAt = V();
  yaw = 0; lean = 0.5; hipY = 0.86; lunge = V();
  /** Racket centre, and how it is turned: +y to the tip, +z out of the forehand rubber. */
  rp = V(0.3, 1, 1.6); rq = new T.Quaternion();
  from = V(); fromQ = new T.Quaternion(); lastSwing: Swing | null = null;
  free = V(-0.3, 1, 1.6); feet: Foot[] = [];


  constructor(p: Profile, side: 1 | -1) {
    const h = p.hand, P = person(p.id === 'you' ? 'you' + (h > 0 ? 'R' : 'L') : p.id); super(P, { eyes: EYES[p.id] ?? '', shirt: shirtMap(p), legs: p.id === 'dale' ? '#3b4250' : '#16191f', legPart: 'shorts', hair: HAIR_TINT[p.id] ?? '#ffffff', brow: p.id === 'dale' ? '#8a7d72' : '#4a3a30' }); this.hand = h; this.root.rotation.y = side > 0 ? 0 : Math.PI; const J = this.J, M = this.M;
    const R = h > 0 ? 'R' : 'L', L = h > 0 ? 'L' : 'R', u = A(P.u).normalize(), f = A(P.f).normalize(), X = new T.Vector3().crossVectors(u, f);
    // Where the racket sits in the closed hand. Its centre is 11.8 cm up the blade axis from the grip.
    this.racketInv = new T.Matrix4().makeBasis(X, u, f).setPosition(A(P.grip).addScaledVector(u, 0.118)).invert(); this.inv['hd' + L] = frameAt(new T.Matrix4(), J['wr' + L], A(P.palmY), A(P.palmN)).invert();
    this.main = R; this.palmRest.copy(f); this.along.copy(J['wr' + R]).sub(J['el' + R]).normalize().applyQuaternion(new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(X, u, f)).invert()); this.side0[R] = this.roll(R, f); this.side0[L] = this.roll(L, A(P.palmN));
    this.racket = buildRacket(p.fhRubber, p.bhRubber); this.root.add(this.racket);
    this.band = new T.Mesh(new T.LatheGeometry([[-0.004, -0.03], [0.0015, -0.027], [0.0035, -0.012], [0.0035, 0.012], [0.0015, 0.027], [-0.004, 0.03]].map(([a, y]) => new T.Vector2(a + (p.look.sex === 'f' ? 0.0275 : 0.0325), y)), 28), M({ color: p.accent, roughness: 0.95, side: T.DoubleSide })); this.band.scale.z = 0.86; this.band.castShadow = true; this.root.add(this.band);
    for (const s of [1, -1]) { const c = V(s * 0.25, 0, 2); this.feet.push({ cur: c.clone(), from: c.clone(), to: c.clone(), t: 1, dur: 0.15, hop: false, walk: false, lift: 0, heel: 0, yaw: 0 }); }
    this.hipY = this.O.y * 0.86; this.outline(); this.wing = [...p.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 97, 7) / 96;
  }

  /** time is simulation time. serve carries the ball position in the player's frame while serving. */
  update(av: Avatar, dt: number, time: number, ball: T.Vector3, serve: { ball: T.Vector3; tossT: number; style: ServeStyle; due: number } | null, watching = true, receiving = false) {
    const h = this.hand, s = av.swing, plan = av.plan, J = this.J, O = this.O, R = h > 0 ? 'R' : 'L', L = h > 0 ? 'L' : 'R', H0 = O.y, size = H0 / 0.93, speed = Math.hypot(av.vx, av.vz), m = new T.Matrix4();
    const vec = (a: [number, number, number]) => V(a[0] * h * size, a[1] * size, a[2] * size), dir = (a: [number, number, number]) => V(a[0] * h, a[1], a[2]).normalize();
    // ---- which movement, and where in it
    let act = this.act;
    // The rules put players straight on their marks for the next serve. Here they step over to them.
    if (this.was && Math.hypot(av.x - this.was.x, av.z - this.was.z) > 0.08) this.glide.add(this.was).sub(V(av.x, 0, av.z)); this.was = (this.was ?? V()).set(av.x, 0, av.z); const gl = this.glide.length(); if (gl > 0) this.glide.multiplyScalar(Math.max(0, 1 - Math.min(1, (Math.min(gl * 5.5, 1.7) * dt) / gl)));
    // A server on the way to the mark walks there with the ball in hand, and only then settles into the serve.
    const holding = !!serve && serve.tossT <= 0, mark = holding ? serve!.ball : null; if (holding && (this.carrying ? gl > 0.12 : gl > 0.3)) { this.carrying = true; serve = null; } else this.carrying = false; this.carry = this.carrying || (holding && !this.held) ? 1 : damp(this.carry, 0, 7, dt); this.held = holding;
    if (serve) { if (serve.style !== this.serving) this.jump(); this.serving = serve.style; } const SM = SERVE_MOVES[this.serving];
    if (s && s !== this.lastSwing) { this.lastSwing = s; const kind: Kind = this.wasServing && s.done ? 'serve' : s.stroke, pow = clamp(Math.hypot(s.V.x, s.V.y, s.V.z) / 9, 0.5, 1.05); this.act = act = { kind, stance: s.stance, tc: s.tc, s, amp: act && act.stance === s.stance ? clamp(pow, act.amp * 0.9, act.amp + 0.3) : s.stroke && this.wasServing && s.done ? pow : pow * clamp((s.tc - time) / 0.3, 0.4, 1) }; this.from.copy(this.rp).sub(this.at); this.fromQ.copy(this.rq); this.fromT = time; this.jump(); }
    // A mouse swing still under way meets the ball a touch late: the body waits at contact until it does.
    const late = s && !s.done && time > s.tc ? time - s.tc : 0;
    // Caught late, nobody takes a full backswing: the less time there is, the shorter it gets.
    const short = (tc: number) => 0.95 * clamp((tc - time - 0.06) / 0.4, 0.3, 1);
    if (act?.s) { act.tc = act.s.tc + (act.s === s ? late : 0); if (time - act.tc > over(moveFor(act.kind, act.stance, this.serving))) { this.act = act = null; } }
    if (!s && plan && (av.intent.auto > 0.05 || av.intent.key) && (!act || (act.s && time - act.tc > 0.2)) && !serve) { const guess = av.intent.key ?? (av.prof.style === 'chopper' ? 'push' : 'loop'), kind = av.resolve(guess, plan.p, plan.w, plan.v); if (plan.t - time < SWING + moveFor(kind, plan.stance).wind) { this.act = act = { kind, stance: plan.stance, tc: plan.t, s: null, amp: short(plan.t) }; this.jump(); } }
    else if (act && !act.s) { if (!plan || serve || !(av.intent.auto > 0.05 || av.intent.key)) { this.act = act = null; this.jump(); } else { if (plan.stance !== act.stance) act.amp = short(plan.t); if (plan.stance !== act.stance || Math.abs(plan.t - act.tc) > 0.04) this.jump(); act.stance = plan.stance; act.tc = plan.t; } }
    if (this.wasServing !== !!serve) this.jump(); this.wasServing = !!serve;
    const easy = this.ease = damp(this.ease, this.rest && !act && !serve ? 1 : 0, this.rest ? 4.5 : 7, dt), wait = (this.wait = damp(this.wait, receiving ? 1 : 0, 5, dt));
    // Waiting on bent knees: our stance, with the shifting and swaying of a real person laid over it.
    this.still = damp(this.still, act || serve ? 0 : 1, act || serve ? 12 : 5, dt); const calm = this.still * (1 - easy), rs = sway('ready', time * 0.95 + this.seed * 7), es = idleAt('easy', time + this.seed * 5), eh = [HY, HP].map((k) => sway('easy', time + this.seed * 5)[k]); let base = mix(READY, RECEIVE, () => wait);
    { const b = pack(base), k = calm * (watching ? 0.75 : 1); for (let i = 0; i < b.length; i++) b[i] += clamp(rs[i], -0.3, 0.3) * k * SWAY[i]; base = unpackPose(b); }
    if (easy > 0.002) { const e = es.slice(0, CHANNELS), f = pack(EASY); for (let i = CHANNELS - 6; i < CHANNELS; i++) e[i] = f[i]; base = mix(base, unpackPose(e), () => easy); }
    // Walking anywhere between rallies: the recorded walk, side step or back step, in the measure of how the body really moves.
    const go2 = this.vel.clone().applyAxisAngle(V(0, 1, 0), -this.turnNow), sp2 = go2.length(), onFoot = !watching && !act && !(serve && serve.tossT > 0), G = onFoot && sp2 > 0.02 ? gaitAt(this.phase, -go2.z, go2.x * h) : null;
    this.legs = !!G && (this.legs ? sp2 > 0.16 : sp2 > 0.3); this.gait = damp(this.gait, this.legs && !serve ? clamp((sp2 - 0.15) / 0.45, 0, 1) * Math.max(easy, clamp((gl - 0.12) / 0.35, 0, 1)) : 0, 9, dt);
    if (G && this.gait > 0.002) { const e = G.pose.slice(0, CHANNELS), b = pack(base); for (let i = CHANNELS - 6; i < CHANNELS; i++) e[i] = b[i]; base = mix(base, unpackPose(e), () => this.gait); }
    const stretch = G ? clamp(Math.sqrt(sp2 / (G.stride / G.time)), 0.55, 1.5) : 1; if (G && this.legs) this.phase += (sp2 * dt) / (G.stride * stretch * size);
    let want: Pose; const mv = act ? moveFor(act.kind, act.stance, this.serving) : null, tau = act ? time - act.tc : -9;
    if (serve) want = servePose(SM, serve.tossT, serve.due);
    else want = mv ? strokePose(mv, base, tau, act!.amp) : base;
    // Blend out whatever jump there was when the movement changed.
    const w = packChest(want); if (this.jumped) { this.off = this.off.length ? w.map((x, i) => this.cur[i] - x) : w.map(() => 0); this.jumped = false; } const kOff = Math.exp(-(act?.s && tau < 0 ? 24 : serve && serve.tossT <= 0 ? 5 : 9.5) * dt); for (let i = 0; i < w.length; i++) { this.off[i] *= kOff; w[i] += this.off[i]; } this.cur = w; const p = unpackChest(w);

    // ---- reaching: the whole body goes to the ball, not only the arm
    const C = act?.s ? act.s.p : act ? plan?.p : null, reach = V(); let drop = 0;
    if (C && mv && act!.kind !== 'serve') { const c = vec(mv.hit.r), k = tau < 0 ? clamp((tau + 0.4) / 0.32, 0, 1) : clamp(1 - (tau - 0.06) / 0.36, 0, 1), e = k * k * (3 - 2 * k); reach.set(clamp(C.x - av.x - c.x, -0.5, 0.5) * 0.85, 0, clamp(C.z - av.z - c.z, -0.55, 0.3) * 0.8).multiplyScalar(e); drop = clamp((C.y - c.y) * 0.4, -0.2, 0.08) * e; }
    this.lunge.lerp(reach, 1 - Math.exp(-22 * dt)); this.sink = damp(this.sink, drop, 16, dt);
    // Between points they wander off a step or two and come back.
    if (this.rest) this.restT += dt; else if (this.restT > 0) { this.restT = 0; this.glide.add(this.stroll); this.stroll.set(0, 0, 0); }
    const sm = (u: number) => { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); }; this.away = this.rest ? Math.max(this.away * (1 - dt * 4), sm(this.restT / 0.8) * (1 - sm((this.restT - 1.7) / 1.1))) : damp(this.away, 0, 6, dt); const go = this.away, turn = this.turn * 1.3 * go; if (this.rest) this.stroll.set(-Math.sign(this.turn) * 0.5, 0, 0.16).multiplyScalar(sm(this.restT / 1.3));
    const stroll = this.stroll, body = V(av.x, 0, av.z).add(this.glide).add(stroll); this.at.copy(body); this.turnNow = turn;
    if (this.bodyWas && dt > 0) { const v = body.clone().sub(this.bodyWas).divideScalar(dt); this.vel.lerp(v.clampLength(0, 3), 1 - Math.exp(-14 * dt)); } this.bodyWas = (this.bodyWas ?? V()).copy(body);
    // Never quite still: breath in the ribs, weight drifting from foot to foot, a light bounce while waiting for the ball.
    const n1 = Math.sin(time * 1.13 + this.seed) * 0.6 + Math.sin(time * 1.93 + this.seed * 2.1) * 0.4, n2 = Math.sin(time * 0.83 + this.seed * 3.7), quiet = 1 - easy, idle = this.still * quiet;
    const br = Math.sin(time * (1.9 + this.breath * 3.4) + this.seed) * (0.008 + this.breath * 0.016), bounce = idle * (watching ? Math.abs(Math.sin(time * 5.2 + this.seed)) * 0.016 : 0);
    // Weight goes into the ground just before each push-off, and the whole body floats a little on each hop.
    const air = Math.max(...this.feet.map((f) => (f.t < 1 && f.hop ? Math.sin(f.t * Math.PI) : 0))); this.dip = damp(this.dip, air > 0.05 ? 0.022 : -0.012 * Math.min(1, speed), 18, dt);
    const py = p.py * h + turn, cy = p.cy * h + turn, lean = p.ln + br + this.sink * -0.5 - clamp(av.vz, -2, 2) * 0.03, side = -p.sd * h - clamp(av.vx, -3, 3) * 0.035 - this.lunge.x * 0.35;
    const hip = body.clone().add(V(p.hx * h * size, 0, p.hz * size)).add(V(this.lunge.x * 0.72, 0, this.lunge.z * 0.72)); hip.y = clamp(H0 * p.hh + this.sink + bounce + this.dip - speed * 0.008, H0 * 0.62, H0 * 0.992);
    this.yaw = cy; this.lean = lean; const q = new T.Quaternion().setFromEuler(new T.Euler(-lean, cy, side, 'YXZ')), pq = new T.Quaternion().setFromEuler(new T.Euler(-lean * 0.42, py, side * 0.35, 'YXZ'));
    const at = (a: T.Vector3) => a.clone().sub(O).applyQuaternion(q).add(hip), l = (a: string, b: string) => J[a].distanceTo(J[b]);

    // ---- racket: follows the pose, then a clean curve through the real contact point
    const goal = body.clone().add(vec(p.r)).add(V(this.lunge.x * 0.7, this.sink * 0.6, this.lunge.z * 0.7)), gn = dir(p.n), gu = dir(p.u); if (turn) { const ty = V(0, 1, 0); goal.sub(body).applyAxisAngle(ty, turn).add(body); gn.applyAxisAngle(ty, turn); gu.applyAxisAngle(ty, turn); }
    let chase = 26; if (serve && serve.tossT > serve.due * 0.6) { // the arm comes down with the ball and meets it
      const b = serve.ball, k = clamp((1.3 - b.y) / 0.34, 0, 1), e = k * k * (3 - 2 * k); goal.lerp(V(b.x, b.y, b.z).addScaledVector(gn, SM === SERVE_MOVES.backhand ? 0.026 : -0.026), e); chase = 26 + 60 * k; }
    const gq = facing(gn, gu);
    // The arm hangs from the chest and is carried round with it.
    { const d = cy - this.carriedYaw; this.carriedYaw = cy; if (!(act?.s && time >= act.s.tc - SWING) && !serve && Math.abs(d) < 0.5) { const up = V(0, 1, 0), g = V(hip.x, 0, hip.z); this.rp.sub(g).applyAxisAngle(up, d).add(g); this.free.sub(g).applyAxisAngle(up, d).add(g); this.rq.premultiply(new T.Quaternion().setFromAxisAngle(up, d)); } }
    // A swing decided early still gets its whole backswing: the racket only sets off for the ball when the body does.
    const early = !!act?.s && act.kind !== 'serve' && !late && time < act.s.tc - SWING; if (early) { const a = 1 - Math.exp(-30 * dt); this.rp.lerp(goal, a); this.rq.rotateTowards(gq, Math.min(this.rq.angleTo(gq) * a, 26 * dt)); this.from.copy(this.rp).sub(this.at); this.fromQ.copy(this.rq); this.fromT = time; }
    else if (act?.s) {
      const k = act.s, c = V(k.p.x, k.p.y, k.p.z), n = V(k.n.x, k.n.y, k.n.z), v = V(k.V.x, k.V.y, k.V.z), sp = Math.min(v.length(), 12); v.normalize(); c.addScaledVector(n, -0.026); if (late && plan) c.add(V(plan.v.x, plan.v.y, plan.v.z).multiplyScalar(late)); if (late) this.wasLate = k;
      const herm = (a: T.Vector3, ta: T.Vector3, b: T.Vector3, tb: T.Vector3, u: number) => { const u2 = u * u, u3 = u2 * u; return a.clone().multiplyScalar(2 * u3 - 3 * u2 + 1).addScaledVector(ta, u3 - 2 * u2 + u).addScaledVector(b, -2 * u3 + 3 * u2).addScaledVector(tb, u3 - u2); };
      if (this.tipOf !== k) { this.tipOf = k; this.tip.copy(this.tipAt(mv!, k, body.clone().add(V(av.vx, 0, av.vz).multiplyScalar(Math.max(0, k.tc - time))), size)); } const hq = facing(k.stance === 'B' ? n.clone().negate() : n, this.tip);
      if (time < k.tc || late) { const D = Math.max(k.tc - this.fromT, 0.012); this.slip.set(0, 0, 0); const u = clamp((time - this.fromT) / D, 0, 1), e = u * u * (3 - 2 * u); this.rp.copy(herm(this.from.clone().add(this.at), V(), c, v.clone().multiplyScalar(Math.min(sp * D, 1.5)), u)); if (k.stance === 'F') this.rp.x += Math.sin(Math.PI * u) ** 2 * clamp(this.from.z + this.at.z - c.z, 0, 1) * 0.17 * h; /* wide of the hip on the way through */ this.rq.slerpQuaternions(this.fromQ, hq, e); }
      else { const D = mv!.through, u = clamp((time - k.tc) / D, 0, 1), e = 1 - (1 - u) ** 2.2, c2 = c.clone().add(body).sub(this.atHit(k, body)); if (this.wasLate === k) { this.wasLate = null; this.slip.copy(this.rp).sub(c); } else this.slip.multiplyScalar(Math.exp(-9 * dt)); c2.add(this.slip); this.rp.copy(herm(c2, v.clone().multiplyScalar(Math.min(sp * D * 0.55, 0.75)), goal, V(), u)); this.rq.slerpQuaternions(hq, gq, e);
        if (act.kind === 'serve') { const j = 1 - clamp((time - this.fromT) / 0.07, 0, 1); this.rp.lerp(this.from.clone().add(this.at), j * j); this.rq.slerp(this.fromQ, j * j); } }
    } else { const a = 1 - Math.exp(-(serve ? chase : 30) * dt); this.rp.lerp(goal, a); this.rq.rotateTowards(gq, Math.min(this.rq.angleTo(gq) * a, 26 * dt)); }
    const face = V(0, 0, 1).applyQuaternion(this.rq), RM = new T.Matrix4().compose(this.rp, this.rq, ONE);
    const HM = new T.Matrix4().multiplyMatrices(RM, this.racketInv), wr = J['wr' + R].clone().applyMatrix4(HM);

    // ---- elbow room: an arm cannot fold flat, so the hand is never let onto the shoulder. Away from the ball the racket gives way.
    // Near contact the racket stays exactly where it is and the body sits back instead.
    const near = act ? (tau < 0 ? sm((tau + 0.3) / 0.2) : 1 - sm((tau - 0.05) / 0.3)) : serve && serve.tossT > 0.2 ? 1 : 0; this.sit = clamp(near, this.sit - 6 * dt, this.sit + 16 * dt); if (act?.s && tau < 0) this.sit = Math.max(this.sit, this.sit + (1 - this.sit) * Math.min(1, dt / Math.max(-tau - 0.012, dt)));
    const ROOM = 0.2 * size, gap = wr.distanceTo(at(J['sh' + R])), give = ROOM * Math.max(0, 1 - (gap / (1.5 * ROOM)) ** 2), aim = V(0.25 * h, -0.5, -0.8).applyAxisAngle(V(0, 1, 0), turn).normalize();
    hip.addScaledVector(aim, -give * this.sit); hip.y = Math.min(hip.y, H0 * 0.992); const hold = this.rp.clone().addScaledVector(aim, give * (1 - this.sit)); wr.add(hold).sub(this.rp); RM.setPosition(hold);
    // Nor do hand and racket pass through the body on the way round it. Again the racket gives way, except at the ball, where the body does.
    const qb = q.clone().invert(), away = this.room.clone().multiplyScalar(1), blade = V(); { const pts: [T.Vector3, number][] = [[wr, 0.05], [wr.clone().lerp(hold, 0.4), 0.045], [hold.clone(), 0.03], [hold.clone().add(blade.set(0, 0.075, 0).applyQuaternion(this.rq)), 0.02], [hold.clone().add(blade.set(0.07, 0, 0).applyQuaternion(this.rq)), 0.02], [hold.clone().add(blade.set(-0.07, 0, 0).applyQuaternion(this.rq)), 0.02]]; for (let i = 0; i < 4; i++) for (const [a, r] of pts) if (this.inside(blade.copy(a).add(away), r, hip, qb) > 0) away.add(this.outTo); away.clampLength(0, 0.32); this.aside.lerp(away, 1 - Math.exp(-26 * dt)); away.copy(this.aside); }
    hip.addScaledVector(away, -this.sit); hold.addScaledVector(away, 1 - this.sit); wr.addScaledVector(away, 1 - this.sit); RM.setPosition(hold); HM.multiplyMatrices(RM, this.racketInv);
    this.set('T', m.compose(hip, q, ONE)); this.set('P', m.compose(hip, pq, ONE)); this.set('S', m.compose(hip, pq.clone().slerp(q, 0.5), ONE)); this.drape(hip, cy, lean, dt, time);

    // ---- head: steady on the ball, eyes first. Between points it drops and turns with the walk.
    const nk = at(J.neck), look = this.root.worldToLocal(ball.clone()).sub(nk).normalize(); look.y = clamp(look.y - 0.1, -0.55, 0.45); if (look.z > -0.35 && !turn) look.z = -0.35; look.normalize();
    const hy = turn + clamp(Math.atan2(-look.x, -look.z) - turn, cy - turn - 1.25, cy - turn + 1.25) * (1 - 0.55 * go), hp = Math.asin(look.y) * (1 - 0.3 * go) - 0.16 * go, hq = new T.Quaternion().setFromEuler(new T.Euler(hp + (rs[HP] * calm + eh[1] * easy) * 0.5, hy + clamp(rs[HY] * calm + eh[0] * easy, -0.25, 0.25) * 0.4 * h, side * 0.25, 'YXZ')); this.headQ.slerp(hq, 1 - Math.exp(-(easy > 0.3 ? 5 : 13) * dt));
    const nq = q.clone().slerp(this.headQ, 0.5), hd = J.head.clone().sub(J.neck).applyQuaternion(nq).add(nk); this.set('N', m.compose(nk, nq, ONE)); this.set('H', m.compose(hd, this.headQ, ONE));
    this.breath = clamp(this.breath + (speed * 0.05 - 0.03) * dt, 0, 1); this.face.tired = this.breath; if (s && time > s.tc - 0.12 && time < s.tc + 0.08) this.face.effort = Math.max(this.face.effort, clamp(Math.hypot(s.V.x, s.V.y, s.V.z) / 13, 0.15, 1));
    this.look(hd, this.root.worldToLocal(ball.clone()), dt, watching);

    // ---- racket arm. The shoulder girdle gives toward the hand.
    const shR = at(J['sh' + R]); shR.addScaledVector(wr.clone().sub(shR).normalize(), 0.035);
    const rqNow = new T.Quaternion().setFromRotationMatrix(RM), qi = q.clone().invert(), lu = l('sh' + R, 'el' + R), lf = l('el' + R, 'wr' + R), [easyE] = this.easyElbow(shR, wr, lu, lf, rqNow, dir(p.e).applyAxisAngle(V(0, 1, 0), cy), this.bendR.lengthSq() ? this.bendR : null, hip, qi);
    const pole = this.steady(this.bendR, this.armR, easyE, wr.clone().sub(shR), 38, dt).clone(), stuck = this.clearElbow(shR, wr, lu, lf, pole, hip, qi, this.elbowR, dt); this.room.multiplyScalar(Math.exp(-7 * dt)); if (stuck > 0.004) this.room.addScaledVector(this.outTo, 0.5).clampLength(0, 0.16);
    const [elR, haR] = this.ik(shR, wr, l('sh' + R, 'el' + R), l('el' + R, 'wr' + R), pole);
    // If the arm runs out of reach the racket stays in the hand instead of floating off.
    const off = haR.clone().sub(wr).multiplyScalar(act?.s ? 1 - 0.65 * sm(1.35 - Math.abs(tau) / 0.06) : 1); RM.setPosition(hold.clone().add(off));
    // Away from the ball the wrist never bends further than a wrist can: the racket turns with the hand instead.
    const firm = act?.s ? (tau < 0 ? sm((tau + 0.066) / 0.052) : 1 - sm((tau - 0.01) / 0.1)) : serve && serve.tossT > 0.4 ? sm((1.06 - serve.ball.y) / 0.1) : 0;
    { const wq = this.easeWrist(rqNow, haR.clone().sub(elR).normalize(), 1 - 0.75 * firm), c = new T.Vector3().setFromMatrixPosition(RM).sub(haR).applyQuaternion(wq).add(haR); RM.compose(c, wq.multiply(rqNow), ONE); face.set(0, 0, 1).transformDirection(RM); }
    this.racket.position.setFromMatrixPosition(RM); this.racket.quaternion.setFromRotationMatrix(RM);
    HM.multiplyMatrices(RM, this.racketInv); this.bones['hd' + R].matrix.copy(HM); this.bones['hd' + R].matrixWorldNeedsUpdate = true;
    const wEnd = J['wr' + R].clone().applyMatrix4(HM); this.arm(R, shR, elR, wEnd, pole, face); const fd = wEnd.clone().sub(elR).normalize(); this.band.position.copy(wEnd).addScaledVector(fd, -0.035); this.band.quaternion.setFromUnitVectors(V(0, 1, 0), fd);

    this.measure(R, HM, elR, wEnd, shR, q, pq);
    // ---- free arm: balances the swing, or holds and throws the ball
    const shL = at(J['sh' + L]); let fr = body.clone().add(vec(p.f)).add(V(this.lunge.x * 0.6, this.sink * 0.5, this.lunge.z * 0.6)); if (turn) fr.sub(body).applyAxisAngle(V(0, 1, 0), turn).add(body);
    // Reaching in over the table throws it out behind as a counterweight. On backhands some players lift it to the shoulder and others sweep it low.
    { const k = clamp(-this.lunge.z / 0.45, 0, 1), b = act?.stance === 'B' && act.kind !== 'serve' ? sm((tau + 0.1) / 0.16) * (1 - sm((tau - 0.22) / 0.3)) : 0; fr.add(V(-0.12 * h * k, 0.1 * k + (this.wing - 0.5) * 0.3 * b, 0.34 * k)); }
    if (serve) { const c = serve.ball.clone().add(V(-0.02 * h, -0.05, 0.07)); fr = serve.tossT <= 0 ? c : serve.tossT < 0.14 ? V(this.free.x, Math.min(c.y, 1.3), this.free.z) : fr; }
    this.free.lerp(fr, 1 - Math.exp(-(serve ? (serve.tossT < 0.14 ? 30 - 21 * this.carry : serve.tossT < 0.3 ? 9 : 19) : 16) * dt)); const handL = this.free.clone(), tipL = V(), upL = clamp((handL.y - shL.y + 0.16) / 0.3, 0, 1); { const gapL = handL.distanceTo(shL); handL.addScaledVector(V(-0.45 * h, -0.55, -0.7).applyAxisAngle(V(0, 1, 0), cy * 0.8), ROOM * Math.max(0, 1 - (gapL / (1.5 * ROOM)) ** 2)); const fwd = handL.clone().sub(shL).normalize(), was = handL.clone(); for (let i = 0; i < 3; i++) for (const [d, r] of [[0, 0.045], [0.08, 0.04]]) if (this.inside(tipL.copy(handL).addScaledVector(fwd, d), r, hip, qi) > 0) handL.add(this.outTo); this.asideL.lerp(handL.sub(was), 1 - Math.exp(-30 * dt)); handL.copy(was).add(this.asideL).add(this.roomL); }
    // A low hand hangs from the elbow; a raised one lifts the elbow out to the side.
    const pL = this.steady(this.bendL, this.armL, V((-0.75 - 0.5 * upL) * h, -0.9 + 0.75 * upL, 0.45).applyAxisAngle(V(0, 1, 0), cy * 0.75), handL.clone().sub(shL), 22, dt).clone(), l1L = l('sh' + L, 'el' + L), l2L = l('el' + L, 'wr' + L), stuckL = this.clearElbow(shL, handL, l1L, l2L, pL, hip, qi, this.elbowL, dt); this.roomL.multiplyScalar(Math.exp(-7 * dt)); if (stuckL > 0.004) this.roomL.addScaledVector(this.outTo, 0.5).clampLength(0, 0.16);
    const [elL, haL] = this.ik(shL, handL, l1L, l2L, pL), dL = haL.clone().sub(elL).normalize();
    const flat = serve && serve.tossT < 0.14, pn = flat ? V(0, 1, 0) : V(0.75 * h, -0.45, 0.15).applyAxisAngle(V(0, 1, 0), cy * 0.5), yy = flat ? V(0.1 * h, 0, -1) : dL.clone().add(V(0.12 * h, -0.12, 0)); yy.normalize(); this.palm.lerp(pn, 1 - Math.exp(-14 * dt)); const pz = this.palm.clone(); pz.addScaledVector(yy, -pz.dot(yy)).normalize(); this.set('hd' + L, frameAt(m, haL, yy, pz)); this.inHand.k = mark ? this.carry : 0; if (mark) { this.root.updateMatrixWorld(); this.root.localToWorld(this.inHand.at.copy(haL).addScaledVector(yy, 0.075).addScaledVector(pz, 0.045)); } this.arm(L, shL, elL, haL, pL, pz);

    // ---- feet: planted through the swing, reset with a quick hop between shots, walking between points
    const locked = act && tau > -0.17 && tau < 0.13, live = !easy || easy < 0.4, need: number[] = [], des = this.feet.map((f, i) => {
      const right = (i === 0) === h > 0, q0 = right ? p.rf : p.lf, d = V(q0[0] * h * size, 0, q0[2] * size + 0.12); if (turn) d.applyAxisAngle(V(0, 1, 0), turn); d.add(body).add(V(this.lunge.x * 0.8, 0, this.lunge.z * (right ? 0.95 : 0.45))); if (!(this.legs && G)) f.heel = damp(f.heel, q0[1], 16, dt); const turned = serve || (act?.kind === 'serve' && tau < 0.1) ? SM.yaw[right ? 0 : 1] * (Math.PI / 180) * h : null; f.yaw = damp(f.yaw, turned ?? (right ? -0.42 : 0.3) * h * (1 - 0.5 * easy) + (py - turn) * (right ? 0.75 : 0.35) + turn, 12, dt); need[i] = d.distanceTo(f.cur); return d; });
    // On foot: each foot leaves and lands when the recorded one does, and stays put in between.
    const step = this.legs && G ? G : null; if (step) this.feet.forEach((f, i) => { const k = (i === 0) === h > 0 ? 0 : 1, [on, len] = step.swing[k], u = (((this.phase - on) % 1) + 1) % 1; f.lift = 0; if (u < len) { if (f.t >= 1 && u < len * 0.45) { f.from.copy(f.cur); f.t = 0; f.walk = true; f.hop = false; } if (f.walk) { f.t = Math.max(f.t, u / len); f.lift = Math.max(0, step.pose[k ? AL : AR] - 0.03); const left = ((len - u) * step.stride * stretch * size) / Math.max(sp2, 0.1), q = V(step.land[k][0] * h * size, 0, step.land[k][1] * stretch * size + 0.06); if (turn) q.applyAxisAngle(V(0, 1, 0), turn); f.to.copy(body).addScaledVector(this.vel, Math.min(left, 0.6)).add(q); } } else if (f.walk) { if (f.t > 0.85) { f.t = 1; f.walk = false; f.cur.y = 0; } else this.settle(f); } const hl = step.pose[23 + k * 3]; f.heel = damp(f.heel, hl, 22, dt); }); else this.feet.forEach((f) => { if (f.walk) this.settle(f); });
    const both = Math.max(...need), rested = this.feet.every((f) => f.t >= 1); this.sinceStep += dt;
    if (live && !step && !locked && rested && both > (speed > 0.5 ? 0.16 : 0.1) && this.sinceStep > 0.05) { const lead = need[0] > need[1] ? 0 : 1; this.feet.forEach((f, i) => { if (need[i] > 0.035) { f.from.copy(f.cur); f.t = i === lead ? 0 : -0.28; f.dur = 0.13 + Math.min(need[i], 0.6) * 0.12; f.hop = true; } }); }
    this.feet.forEach((f, i) => {
      const o = this.feet[1 - i]; if (!step && !live && f.t >= 1 && o.t > 0.75 && need[i] > 0.09 && need[i] >= need[1 - i] * 0.8) { f.from.copy(f.cur); f.t = 0; f.dur = 0.27; f.hop = false; } if (locked && f.t >= 1 && need[i] > 0.42) { f.from.copy(f.cur); f.t = 0; f.dur = 0.12; f.hop = true; }
      if (f.walk) { this.sinceStep = 0; const u = f.t; f.cur.lerpVectors(f.from, f.to, u * u * (3 - 2 * u)); f.cur.y = f.lift * Math.min(1, u * 6, (1 - u) * 6); }
      else if (f.t < 1) { this.sinceStep = 0; f.t = Math.min(1, f.t + dt / f.dur); const u = Math.max(0, f.t), to = des[i].clone().add(V(av.vx, 0, av.vz).multiplyScalar(f.dur * (1 - u) * 0.9 + 0.03)); f.cur.lerpVectors(f.from, to, u * u * (3 - 2 * u)); f.cur.y = f.from.y * (1 - u) ** 2 + Math.sin(u * Math.PI) * Math.min(0.022 + f.from.distanceTo(to) * 0.09, f.hop ? 0.075 : 0.05); }
      const c = i === 0 ? 'R' : 'L', sx = i === 0 ? 1 : -1, fy = new T.Quaternion().setFromEuler(new T.Euler(0, f.yaw, 0)), roll = f.heel * 0.62 + (!f.walk && f.t < 1 && f.t > 0 ? 0.3 * Math.sin(f.t * Math.PI) : 0), aH = J['ank' + c].y, toe = V(0, -aH, roll < 0 ? 0.045 : -0.135), pit = new T.Quaternion().setFromEuler(new T.Euler(-roll, 0, 0)), fq = fy.clone().multiply(pit);
      const ank = f.cur.clone().add(V(0, aH, 0)).add(toe.clone().sub(toe.clone().applyQuaternion(pit)).applyQuaternion(fy)), hj = J['hip' + c].clone().sub(O).applyQuaternion(pq).add(hip), kp = V(sx * 0.16, 0.05, -1).applyAxisAngle(V(0, 1, 0), f.yaw * 0.75 + py * 0.25), [kn, an] = this.ik(hj, ank, l('hip' + c, 'knee' + c), l('knee' + c, 'ank' + c), kp);
      const d = an.clone().sub(hj).normalize(), kb = kn.clone().sub(hj); kb.addScaledVector(d, -kb.dot(d)); if (kb.length() < 0.015) kb.copy(kp); kb.normalize();
      this.set('th' + c, frameAt(m, hj, kn.clone().sub(hj), kb)); this.set('sh' + c, frameAt(m, kn, an.clone().sub(kn), kb)); this.set('ft' + c, m.compose(an, fq, ONE));
    });
  }
  /** Joint angles of the racket arm and trunk in degrees, for tools/joints.js: wrist bend (flex to palm or back, dev to thumb or little finger), forearm roll, trunk twist, feet against hips. */
  joints = { flex: 0, dev: 0, roll: 0, twist: 0, lift: 0, elbow: 0, feet: [0, 0] };
  private measure(R: 'R' | 'L', HM: T.Matrix4, el: T.Vector3, wr: T.Vector3, sh: T.Vector3, q: T.Quaternion, pq: T.Quaternion) {
    const J = this.J, D = 180 / Math.PI, y = J['wr' + R].clone().sub(J['el' + R]).transformDirection(HM), f = this.palmRest.clone().transformDirection(HM), fd = wr.clone().sub(el).normalize(); f.addScaledVector(y, -f.dot(y)).normalize(); const x = new T.Vector3().crossVectors(y, f), k = fd.dot(y);
    this.joints.flex = Math.atan2(-fd.dot(f), k) * D; this.joints.dev = Math.asin(clamp(-fd.dot(x), -1, 1)) * D * (R === 'R' ? 1 : -1);
    const up = V(0, 1, 0).applyQuaternion(q), ua = el.clone().sub(sh).normalize(), yaw = (a: T.Quaternion) => { const v = V(0, 0, -1).applyQuaternion(a); return Math.atan2(-v.x, -v.z) * D; }; this.joints.lift = Math.acos(clamp(-ua.dot(up), -1, 1)) * D; this.joints.elbow = Math.acos(clamp(ua.dot(fd), -1, 1)) * D;
    this.joints.twist = yaw(q) - yaw(pq); this.joints.roll = this.lastRoll * D; this.joints.feet = this.feet.map((g) => g.yaw * D - yaw(pq));
  }
  private palmRest = V(0, 0, 1); private along = V(0, 1, 0);
  /** Hand axes for a racket turned by rq: along the forearm when the wrist is straight, out of the palm, and toward the thumb. */
  private handAxes(rq: T.Quaternion): [T.Vector3, T.Vector3, T.Vector3] { const y = this.along.clone().applyQuaternion(rq), f = V(0, 0, 1).applyQuaternion(rq); f.addScaledVector(y, -f.dot(y)).normalize(); return [y, f, new T.Vector3().crossVectors(y, f).multiplyScalar(this.hand)]; }
  /** The trunk's own outline, shirt and all, read off the mesh: half-width, middle and half-depth every 3 cm up, in the rest pose. */
  private trunk: [number, number, number][] = [];
  private outline() {
    const name = new Map(Object.entries(this.bones).map(([k, b]) => [b as T.Object3D, k])), rows = this.trunk, lim: [number, number, number][] = [];
    this.root.traverse((o) => { const k = o as T.SkinnedMesh; if (!k.isSkinnedMesh || !k.castShadow) return; const g = k.geometry, p = g.attributes.position, si = g.attributes.skinIndex, sw = g.attributes.skinWeight, on = k.skeleton.bones.map((b) => /^[TPS]$/.test(name.get(b) ?? ''));
      for (let i = 0; i < p.count; i++) { let w = 0; for (let c = 0; c < 4; c++) if (on[si.getComponent(i, c)]) w += sw.getComponent(i, c); if (w < 0.97) continue; const y = Math.round(p.getY(i) / 0.03), r = (lim[y] ??= [0, 9, -9]); r[0] = Math.max(r[0], Math.abs(p.getX(i))); r[1] = Math.min(r[1], p.getZ(i)); r[2] = Math.max(r[2], p.getZ(i)); } });
    const top = Math.round(this.J.shR.y / 0.03), neck = this.J.neck, end = Math.round((neck.y + 0.1) / 0.03), waist = Math.round((this.O.y + 0.12) / 0.03), at = lim[waist] ?? [0.16, -0.17, 0.06];
    // Below the waist the skin belongs partly to the legs, so the hips take the waist's outline, a little wider.
    for (let y = 0; y <= end; y++) { const r = y < waist ? [at[0] + 0.012, at[1], at[2] + 0.03] : lim[y] ?? at; rows[y] = y > top ? [0.07, neck.z, 0.07] : [Math.max(r[0], 0.12), (r[1] + r[2]) / 2, Math.max((r[2] - r[1]) / 2, 0.085)]; }
  }
  private outTo = V();
  /** How deep a ball of radius r at p is inside the trunk, in metres. outTo becomes the shortest way out. */
  private inside(p: T.Vector3, r: number, hip: T.Vector3, qi: T.Quaternion): number {
    const k = p.clone().sub(hip).applyQuaternion(qi).add(this.O), y = k.y / 0.03, i = Math.floor(y), top = this.trunk.length - 1; if (y >= top || y < (this.O.y - 0.2) / 0.03) return 0;
    const A = this.trunk[i], B = this.trunk[Math.min(top, i + 1)], f = y - i, s = Math.min(1, (top - y) / 1.5), a = (A[0] + (B[0] - A[0]) * f) * s + r, b = (A[2] + (B[2] - A[2]) * f) * s + r, ex = k.x / a, ez = (k.z - A[1] - (B[1] - A[1]) * f) / b, e = Math.hypot(ex, ez); if (e >= 1) return 0;
    if (e < 0.05) { this.outTo.set(0, 0, -b); } else { const gx = ex / (a * e), gz = ez / (b * e), g2 = gx * gx + gz * gz; this.outTo.set((gx * (1 - e)) / g2, 0, (gz * (1 - e)) / g2).clampLength(0, 0.25); }
    const d = this.outTo.length(); this.outTo.applyQuaternion(qi.clone().invert()); return d;
  }
  /** The deepest any part of an arm goes into the trunk. An upper arm may rest against the ribs, so it is given less room near the shoulder. */
  private armIn(sh: T.Vector3, el: T.Vector3, wr: T.Vector3, hip: T.Vector3, qi: T.Quaternion): number {
    let d = 0; const p = V(), way = V(); for (const [a, b, k, r] of [[sh, el, 0.6, 0.02], [sh, el, 0.8, 0.032], [el, wr, 0, 0.042], [el, wr, 0.25, 0.042], [el, wr, 0.5, 0.04], [el, wr, 0.78, 0.036]] as [T.Vector3, T.Vector3, number, number][]) { const n = this.inside(p.copy(a).lerp(b, k), r, hip, qi); if (n > d) { d = n; way.copy(this.outTo); } }
    this.outTo.copy(way); return d;
  }
  /** Swing the elbow round the line from shoulder to hand by as little as it takes to bring the arm out of the body. Returns what is left. */
  private clearElbow(sh: T.Vector3, wr: T.Vector3, l1: number, l2: number, pole: T.Vector3, hip: T.Vector3, qi: T.Quaternion, st: { a: number }, dt: number): number {
    const at = (p: T.Vector3) => { const [e, w] = this.ik(sh, wr, l1, l2, p); return this.armIn(sh, e, w, hip, qi); }, d = at(pole);
    const ax = wr.clone().sub(sh).normalize(), from = pole.clone(); let best = d + Math.abs(st.a) * 0.004, turn = 0; if (d > 0.003) for (let i = 1; i <= 22; i++) { if (best < 0.003 + i * 0.0004) break; for (const s of [1, -1]) { const a = s * i * 0.1, c = at(from.clone().applyAxisAngle(ax, a)) + i * 0.0002 + Math.abs(a - st.a) * 0.004; if (c < best) { best = c; turn = a; } } }
    if (Math.abs(turn) > 1e-3 || Math.abs(st.a) > 1e-3) { st.a = damp(st.a, turn, 26, dt); pole.applyAxisAngle(ax, st.a); } return at(pole);
  }
  private wing = 0.5; private carriedYaw = 0; private elbowR = { a: 0 }; private elbowL = { a: 0 }; private aside = V(); private asideL = V(); private room = V(); private roomL = V();
  /** How far an arm is from one a person would choose: 0 is easy, 1 is a joint at its limit. */
  private strain(sh: T.Vector3, el: T.Vector3, wr: T.Vector3, ax: [T.Vector3, T.Vector3, T.Vector3], hip: T.Vector3, qi: T.Quaternion) {
    const fd = wr.clone().sub(el).normalize(), ua = el.clone().sub(sh).normalize(), [y, f, t] = ax, D = 180 / Math.PI, over = (v: number, lo: number, hi: number) => (v < lo ? lo - v : v > hi ? v - hi : 0) / 45;
    const flex = Math.atan2(-fd.dot(f), fd.dot(y)) * D, dev = Math.asin(clamp(-fd.dot(t), -1, 1)) * D;
    // The upper arm turns freely in front and to the side, but not far across the chest or up behind the back.
    const u = ua.clone().applyQuaternion(qi), out = u.x * this.hand, lift = Math.acos(clamp(-u.y, -1, 1)) * D; let c = over(flex, -35, 35) ** 2 + over(dev, -25, 12) ** 2 + over(lift, 0, 78) ** 2 * 3 + Math.max(0, -out - 0.35) ** 2 * 6 + Math.max(0, u.z - 0.55) ** 2 * 6;
    c += this.armIn(sh, el, wr, hip, qi) * 45; // elbow and forearm stay outside the ribs and the belly
    return c;
  }
  /** Where the elbow should point (square to the arm) for the easiest wrist, staying near the way the pose has it. */
  private easyElbow(sh: T.Vector3, wr: T.Vector3, l1: number, l2: number, rq: T.Quaternion, pose: T.Vector3, now: T.Vector3 | null, hip: T.Vector3, qi: T.Quaternion, n = 24): [T.Vector3, number] {
    const d = wr.clone().sub(sh).normalize(), a = pose.clone().addScaledVector(d, -pose.dot(d)); if (a.lengthSq() < 1e-4) a.set(0, -1, 0).addScaledVector(d, d.y); a.normalize(); const ax = this.handAxes(rq); let best = a, bs = 1e9;
    for (let i = 0; i < n; i++) { const p = a.clone().applyAxisAngle(d, (i / n) * Math.PI * 2), [el] = this.ik(sh, wr, l1, l2, p), c = this.strain(sh, el, wr, ax, hip, qi) + 0.22 * (1 - p.dot(a)) + (now ? 0.18 * (1 - p.dot(now)) : 0); if (c < bs) { bs = c; best = p; } }
    return [best, bs];
  }
  /** Turn a racket about the wrist until the wrist is one a person has. k is how much of the turn to make. */
  private easeWrist(rq: T.Quaternion, fd: T.Vector3, k: number): T.Quaternion {
    const [y, f, t] = this.handAxes(rq), a = fd.dot(y), flex = Math.atan2(-fd.dot(f), a), dev = Math.asin(clamp(-fd.dot(t), -1, 1)), soft = (v: number, lo: number, hi: number) => { const s = 0.3; return v > hi - s ? hi - s * Math.exp(-(v - hi + s) / s) : v < lo + s ? lo + s * Math.exp((v - lo - s) / s) : v; };
    const f2 = soft(flex, -1.05, 1.05), d2 = soft(dev, -0.62, 0.38), w = y.multiplyScalar(Math.cos(d2) * Math.cos(f2)).addScaledVector(f, -Math.cos(d2) * Math.sin(f2)).addScaledVector(t, -Math.sin(d2)).normalize();
    return new T.Quaternion().slerp(new T.Quaternion().setFromUnitVectors(w, fd), k);
  }
  /** The racket's face at contact belongs to the ball. Which way the tip points is the player's to choose, so choose the easy one. */
  private tipAt(mv: { hit: Pose }, s: Swing, body: T.Vector3, size: number): T.Vector3 {
    const h = this.hand, p = mv.hit, J = this.J, R = this.main, n = V(s.n.x, s.n.y, s.n.z).normalize(), face = s.stance === 'B' ? n.clone().negate() : n, c = V(s.p.x, s.p.y, s.p.z).addScaledVector(n, -0.026), want = V(p.u[0] * h, p.u[1], p.u[2]).normalize();
    const lx = clamp(s.p.x - body.x - p.r[0] * h * size, -0.5, 0.5) * 0.85, lz = clamp(s.p.z - body.z - p.r[2] * size, -0.55, 0.3) * 0.8, hip = body.clone().add(V(p.hx * h * size + lx * 0.72, this.O.y * p.hh, p.hz * size + lz * 0.72)), q = new T.Quaternion().setFromEuler(new T.Euler(-p.ln, p.cy * h, -p.sd * h, 'YXZ')), qi = q.clone().invert();
    const sh = J['sh' + R].clone().sub(this.O).applyQuaternion(q).add(hip), l1 = J['sh' + R].distanceTo(J['el' + R]), l2 = J['el' + R].distanceTo(J['wr' + R]), wrist = J['wr' + R].clone().applyMatrix4(this.racketInv), e = V(p.e[0] * h, p.e[1], p.e[2]).normalize().applyAxisAngle(V(0, 1, 0), p.cy * h); let best = want, bs = 1e9;
    for (let i = -8; i <= 8; i++) { const u = want.clone().applyAxisAngle(face, (i * Math.PI) / 12), rq = facing(face, u), wr = wrist.clone().applyQuaternion(rq).add(c), reach = Math.max(0, wr.distanceTo(sh) - (l1 + l2) * 0.98) * 12 + Math.max(0, 0.2 - wr.distanceTo(sh)) * 10, [, cost] = this.easyElbow(sh, wr, l1, l2, rq, e, null, hip, qi, 16); const t = cost + reach + 0.004 * i * i; if (t < bs) { bs = t; best = u; } }
    return best;
  }
  private tipOf: Swing | null = null; private tip = V();
  private turnNow = 0; private wasLate: Swing | null = null; private slip = V(); private still = 1; private sit = 0; private away = 0; private stroll = V(); private carrying = false; private held = false; private carry = 0;
  /** While the server still holds the ball: where it sits in the hand, in world space, and how far it has left the serving spot (1 to 0). */
  inHand = { at: V(), k: 0 }; private bendR = V(); private bendL = V(); private armR = V(); private armL = V();
  /** The way an elbow points. It is carried round with the arm (was) and turns at a human rate, so it never flips over when the arm passes in line with it. */
  private steady(b: T.Vector3, was: T.Vector3, want: T.Vector3, arm: T.Vector3, rate: number, dt: number) {
    arm.normalize(); if (was.lengthSq()) b.applyQuaternion(new T.Quaternion().setFromUnitVectors(was, arm)); was.copy(arm); const w = want.clone().normalize(), t = w.clone().addScaledVector(arm, -w.dot(arm)), clear = t.length(); t.normalize(); if (!b.lengthSq()) return b.copy(t);
    b.addScaledVector(arm, -b.dot(arm)); if (b.lengthSq() < 1e-6) b.copy(t); b.normalize(); const an = Math.acos(clamp(b.dot(t), -1, 1)); if (an < 1e-4) return b.copy(t);
    const ax = new T.Vector3().crossVectors(b, t); if (ax.lengthSq() < 1e-8) ax.copy(arm); return b.applyAxisAngle(ax.normalize(), Math.min(an * (1 - Math.exp(-rate * clamp(clear * 2, 0.1, 1) * dt)), 24 * dt)).normalize();
  }
  /** A walking step cut short: finish it from where the foot is now. */
  private settle(f: Foot) { f.walk = false; f.hop = false; f.from.copy(f.cur); f.t = 0; f.dur = 0.24; }
  private jump() { this.jumped = true; }
  /** Where the player stood at contact, so the follow-through travels with the body. */
  private atHit(k: Swing, body: T.Vector3) { if (this.hitOf !== k) { this.hitOf = k; this.hitAt.copy(body); } return this.hitAt; }
}
