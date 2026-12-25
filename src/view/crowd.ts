import * as T from 'three';
import { META, BLOB } from './fans.data.ts';
import { unpack } from './people.ts';
export type Seat = [number, number, number, number];

/** Seated spectators. Idle sway, applause and standing up are all done on the GPU from per-person phases. */
export function buildCrowd(seats: Seat[]) {
  const group = new T.Group(), U = { uT: { value: 0 }, uX: { value: 0 } }, B = unpack(BLOB), F: any[] = META.fans;
  const mat = new T.MeshStandardMaterial({ roughness: 0.9, vertexColors: true, side: T.DoubleSide });
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
      attribute vec4 paint; attribute vec4 iA; attribute vec3 iHair; attribute vec3 iTop; attribute vec3 iLeg; uniform float uT; uniform float uX;`)
      .replace('#include <color_vertex>', `vColor = vec4(1.0); float rg = paint.a * 3.0; vec3 base = pow(paint.rgb, vec3(2.2)); vColor.rgb = rg < 0.5 ? base : base * 3.0 * (rg < 1.5 ? iHair : rg < 2.5 ? iTop : iLeg);`)
      .replace('#include <begin_vertex>', `vec3 transformed = position; float ph = iA.x * 6.283, up = smoothstep(0.45, 1.05, position.y);
        float ex = clamp(uX * 1.35 - iA.y * 0.6, 0.0, 1.0);
        transformed.x += up * (sin(uT * 0.7 + ph) * 0.012 + sin(uT * 7.0 + ph) * 0.018 * ex);
        transformed.z += up * (sin(uT * 0.43 + ph * 1.7) * 0.014 - 0.05 * ex);
        transformed.y += up * abs(sin(uT * 7.0 + ph)) * 0.05 * ex;
        transformed.y += step(iA.z, uX) * smoothstep(0.55, 1.0, uX) * smoothstep(0.35, 0.62, position.y) * 0.24;
        float armz = (1.0 - smoothstep(-0.32, -0.2, position.z)) * smoothstep(0.62, 0.75, position.y); transformed.x += -sign(position.x) * armz * ex * (0.5 + 0.5 * sin(uT * 27.0 + ph)) * 0.04;`);
  };
  const pick = <X,>(a: X[]) => a[(Math.random() * a.length) | 0], c = new T.Color(), o = new T.Object3D();
  const hairs = ['#17120f', '#2a1c13', '#4a3220', '#6b4c30', '#8d8a86', '#a98a5c'], tops = ['#39424e', '#6d2f2a', '#28435a', '#8c8371', '#3d3340', '#35523f', '#a79c86', '#1f242b', '#7d6a3a', '#54606b', '#b8b4aa', '#5a3c55'], legs = ['#1d232c', '#2c3442', '#3a342c', '#15171b'];
  const bins = new Map<number, Seat[]>(), far = F.filter((f) => f.tag === 'lo'), near = F.filter((f) => f.tag === 'hi');
  for (const s of seats) { if (Math.random() < 0.08) continue; const k = F.indexOf(pick(s[1] < 1.25 ? near : far)); (bins.get(k) ?? bins.set(k, []).get(k)!).push(s); }
  for (const [k, list] of bins) {
    const f = F[k], g = new T.BufferGeometry(), n = list.length, P = Float32Array.from(new Int16Array(B, f.pos, f.n * 3), (v) => v / 16000); let lo = 9; for (let i = 1; i < P.length; i += 3) lo = Math.min(lo, P[i]); for (let i = 1; i < P.length; i += 3) P[i] -= lo;
    g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(Float32Array.from(new Int8Array(B, f.nor, f.n * 3), (v) => v / 127), 3)); g.setAttribute('paint', new T.BufferAttribute(new Uint8Array(B, f.col, f.n * 4), 4, true)); g.setAttribute('color', new T.BufferAttribute(new Float32Array(f.n * 3).fill(1), 3)); g.setIndex(new T.BufferAttribute(new Uint16Array(B, f.idx, f.i), 1));
    const m = new T.InstancedMesh(g, mat, n), Q = new Float32Array(n * 4), cols = [0, 1, 2].map(() => new Float32Array(n * 3));
    list.forEach(([x, y, z, ry], i) => {
      o.position.set(x + (Math.random() - 0.5) * 0.08, y, z + (Math.random() - 0.5) * 0.06); o.rotation.y = ry + (Math.random() - 0.5) * 0.3; const s = 0.95 + Math.random() * 0.09; o.scale.set(s * (0.96 + Math.random() * 0.12), s, s); o.updateMatrix(); m.setMatrixAt(i, o.matrix);
      Q.set([Math.random(), Math.random(), 0.6 + Math.random() * 1.1, 0], i * 4); [hairs, tops, legs].forEach((p, j) => { c.set(pick(p)); c.offsetHSL(0, 0, (Math.random() - 0.5) * 0.04); cols[j].set([c.r, c.g, c.b], i * 3); });
    });
    g.setAttribute('iA', new T.InstancedBufferAttribute(Q, 4)); ['iHair', 'iTop', 'iLeg'].forEach((nm, j) => g.setAttribute(nm, new T.InstancedBufferAttribute(cols[j], 3))); m.frustumCulled = false; group.add(m);
  }
  return { group, excite(v: number) { U.uX.value = Math.max(U.uX.value, v); }, update(dt: number, t: number) { U.uT.value = t; U.uX.value = Math.max(0, U.uX.value - dt * 0.3); } };
}
