import * as T from 'three';
import { clamp } from '../sim/vec.ts';
import { Figure, canvasTex, frameAt } from './human.ts';
import { person } from './people.ts';

const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z), ONE = V(1, 1, 1);
const SEAT = 0.555, DESK = 0.752;
type Signal = { side: 1 | -1; kind: 'point' | 'serve'; t: number };

/** Official at the side desk: follows the ball, calls the score, raises an arm for the point and shows who serves. */
export class Umpire extends Figure {
  private sig: Signal | null = null; private hands = { R: V(0.17, DESK + 0.04, -0.42), L: V(-0.17, DESK + 0.04, -0.4) }; private turn = 0; private glance = 0; private up = { R: 0, L: 0 };
  constructor() {
    const P = person('umpire');
    super(P, { shirt: canvasTex(1024, 512, (c) => { c.fillStyle = '#1b2733'; c.fillRect(0, 0, 1024, 512); c.fillStyle = '#d9dde0'; c.font = '700 13px "Barlow Condensed", Arial Narrow, sans-serif'; c.textAlign = 'center'; c.fillText('OFFICIAL', 224, 170); }), legs: '#2b2d31', legPart: 'pants', hair: new T.Color(3.4, 3.3, 3.2), brow: '#9a9288' });
    const pn = V(...(P.palmN as [number, number, number])), py = V(...(P.palmY as [number, number, number])), mx = (v: T.Vector3) => V(-v.x, v.y, v.z);
    for (const s of ['R', 'L'] as const) { const n = s === 'L' ? pn : mx(pn), y = s === 'L' ? py : mx(py); this.inv['hd' + s] = frameAt(new T.Matrix4(), this.J['wr' + s], y, n).invert(); this.side0[s] = this.roll(s, n); }
    this.root.position.set(-3.47, 0, 0); this.root.rotation.y = -Math.PI / 2; this.face.focus = 0.35;
  }
  signal(side: 1 | -1, kind: Signal['kind']) { this.sig = { side, kind, t: 0 }; if (kind === 'point') this.glance = 1.35; }
  tick(dt: number, time: number, ball: T.Vector3, watching: boolean) {
    const J = this.J, O = this.O, m = new T.Matrix4(), l = (a: string, b: string) => J[a].distanceTo(J[b]); if (dt <= 0) return;
    const g = this.sig; if (g && (g.t += dt) > (g.kind === 'point' ? 1.7 : 1.3)) this.sig = null;
    this.glance -= dt; const tgt = this.root.worldToLocal(ball.clone()); if (!watching && this.glance > 0 && this.glance < 0.4) tgt.set(-0.2, 0.85, -0.6); tgt.y = clamp(tgt.y, 0.4, 1.8);
    const wantYaw = clamp(Math.atan2(-tgt.x, -tgt.z), -1.15, 1.15); this.turn += (wantYaw * 0.16 - this.turn) * (1 - Math.exp(-4 * dt));
    const hip = V(0, SEAT + 0.05, 0), lean = 0.1 + Math.sin(time * 1.5) * 0.006, q = new T.Quaternion().setFromEuler(new T.Euler(-lean, this.turn, 0, 'YXZ')), pq = new T.Quaternion().setFromEuler(new T.Euler(0.06, 0, 0));
    this.set('P', m.compose(hip, pq, ONE)); this.set('S', m.compose(hip, pq.clone().slerp(q, 0.5), ONE)); this.set('T', m.compose(hip, q, ONE)); this.drape(hip, this.turn, 0.1, dt, time);
    const at = (p: T.Vector3) => p.clone().sub(O).applyQuaternion(q).add(hip), nk = at(J.neck);
    const d = tgt.clone().sub(nk).normalize(), hq = new T.Quaternion().setFromEuler(new T.Euler(clamp(Math.asin(d.y) + 0.06, -0.5, 0.3), wantYaw * 0.86, 0, 'YXZ')); this.headQ.slerp(hq, 1 - Math.exp(-7 * dt));
    const nq = q.clone().slerp(this.headQ, 0.5), hd = J.head.clone().sub(J.neck).applyQuaternion(nq).add(nk); this.set('N', m.compose(nk, nq, ONE)); this.set('H', m.compose(hd, this.headQ, ONE)); this.look(hd, tgt, dt, watching);
    for (const s of ['R', 'L'] as const) {
      const k = s === 'R' ? 1 : -1, sh = at(J['sh' + s]), on = !!this.sig && this.sig.side === k; this.up[s] += ((on ? 1 : 0) - this.up[s]) * (1 - Math.exp(-(on ? 9 : 6) * dt)); const u = this.up[s];
      const point = !this.sig || this.sig.kind === 'point';
      const goal = !on ? V(k * 0.15, DESK + 0.035, -0.4) : point ? sh.clone().add(V(k * 0.27, 0.23, -0.08)) : sh.clone().add(V(k * 0.46, -0.06, -0.16)); const h = this.hands[s]; h.lerp(goal, 1 - Math.exp(-7.5 * dt));
      const pole = V(k * (0.9 + u), -0.9 + (on && !point ? 0.3 : 0) - u * 0.2, 0.35 - u * 0.3), [el, wr] = this.ik(sh, h, l('sh' + s, 'el' + s), l('el' + s, 'wr' + s), pole), fa = wr.clone().sub(el).normalize();
      const n = V(0, -1, 0).lerp(point ? V(0, 0, -1) : V(0, 0.5, -1), u).normalize(), y = V(-k * 0.3, -0.06, -1).lerp(fa, u); n.addScaledVector(y.clone().normalize(), -n.dot(y.clone().normalize())).normalize();
      this.set('hd' + s, frameAt(m, wr, y, n)); this.arm(s, sh, el, wr, pole, n);
      const hj = J['hip' + s].clone().sub(O).applyQuaternion(pq).add(hip), [kn, an] = this.ik(hj, V(k * 0.15, J['ank' + s].y, -0.42), l('hip' + s, 'knee' + s), l('knee' + s, 'ank' + s), V(k * 0.12, 0.6, -1));
      const dd = an.clone().sub(hj).normalize(), kb = kn.clone().sub(hj); kb.addScaledVector(dd, -kb.dot(dd)).normalize(); this.set('th' + s, frameAt(m, hj, kn.clone().sub(hj), kb)); this.set('sh' + s, frameAt(m, kn, an.clone().sub(kn), kb)); this.set('ft' + s, m.compose(an, new T.Quaternion().setFromEuler(new T.Euler(0, -k * 0.15, 0)), ONE));
    }
  }
}
