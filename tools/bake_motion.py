# Turns CMU motion capture clips (mocap.cs.cmu.edu, FBX copies) into the game's own pose numbers.
# blender -b --factory-startup -P tools/bake_motion.py -- <folder of .fbx>
import bpy, numpy as np, json, os, sys, base64
SRC = sys.argv[-1]; OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'view', 'mocap.data.ts'); FPS = 30
J = dict(hip='hip', hR='rThigh', hL='lThigh', aR='rFoot', aL='lFoot', sR='rShldr', sL='lShldr', eR='rForeArm', eL='lForeArm', wR='rHand', wL='lHand', nk='neck', iR='rIndex1', pR='rPinky1', mR='rMid1'); TIP = dict(tR='rFoot', tL='lFoot')
unit = lambda v: v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-9)
wrap = lambda a: (a + np.pi) % (2 * np.pi) - np.pi
def load(name):
    """Joints in metres for a 0.93 m hip, x right, y up, z back, first frame (a T-pose) apart."""
    bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.fbx(filepath=os.path.join(SRC, name + '.fbx'))
    a = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]; n = int(a.animation_data.action.frame_range[1]); pb, mw, sc = a.pose.bones, a.matrix_world, bpy.context.scene; P = {k: np.zeros((n, 3)) for k in [*J, *TIP]}; M = np.zeros((n, 3, 3))
    r0 = (mw.to_3x3() @ a.data.bones['head'].matrix_local.to_3x3()).normalized().inverted()
    for i in range(n):
        sc.frame_set(i + 1)
        for k, b in J.items(): P[k][i] = mw @ pb[b].head
        for k, b in TIP.items(): P[k][i] = mw @ pb[b].tail
        m = np.array((mw.to_3x3() @ pb['head'].matrix.to_3x3()).normalized() @ r0); M[i] = m
    r = P['hR'][0] - P['hL'][0]; fwd = np.array([-r[1], r[0], 0]); f0 = unit(P['tR'][0] - P['aR'][0]); s = np.sign(fwd @ f0); assert s > 0, name + ' faces backwards'
    k = .88 / ((P['hR'][0, 2] + P['hL'][0, 2]) / 2 - (P['aR'][0, 2] + P['aL'][0, 2]) / 2 + 8.5); conv = lambda q: np.stack([q[:, 0], q[:, 2], -q[:, 1]], 1) # blender z up to y up
    H = M @ unit(fwd); T = {q: conv(v) * k for q, v in P.items()}; floor = min(T['aR'][1:, 1].min(), T['aL'][1:, 1].min())
    for v in T.values(): v[:, 1] -= floor
    T['H'] = conv(H); T['rest'] = {q: v[0].copy() for q, v in T.items()}; return {q: (v if q == 'rest' else v[1:]) for q, v in T.items()}
yaw_of = lambda r: np.arctan2(-r[:, 2], r[:, 0])          # of a vector pointing to the right; 0 is facing -z, positive turns left
def spin(v, a): c, s = np.cos(a), np.sin(a); return np.stack([v[:, 0] * c + v[:, 2] * s, v[:, 1], -v[:, 0] * s + v[:, 2] * c], 1)
def poses(C, root, head):
    """The game's pose channels (see motion.ts) plus head yaw and pitch, seen from root turned by head (per frame)."""
    L = lambda k: spin(C[k] - np.c_[root[:, 0], np.zeros(len(root)), root[:, 1]], -head); D = lambda v: spin(v, -head); n = len(root); hip = (L('hR') + L('hL')) / 2; hip0 = (C['rest']['hR'] + C['rest']['hL'])[1] / 2
    py = wrap(np.unwrap(yaw_of(C['hR'] - C['hL'])) - head); cy = wrap(np.unwrap(yaw_of(C['sR'] - C['sL'])) - head); up = lambda c: spin(c['nk'] - (c['hR'] + c['hL']) / 2, -np.unwrap(yaw_of(c['sR'] - c['sL']))); t = up(C); t0 = up({k: v[None] for k, v in C['rest'].items()})[0]
    ln = np.arctan2(-t[:, 2], t[:, 1]) - np.arctan2(-t0[2], t0[1]); sd = np.arctan2(t[:, 0], t[:, 1]); hd = unit(L('mR') - L('wR')); n_ = unit(np.cross(L('iR') - L('wR'), L('pR') - L('wR'))); up_ = np.cross(n_, hd); up_ *= np.sign((up_ * (L('iR') - L('pR'))).sum(1, keepdims=True)); tip = unit(hd + up_ * .9); rk = L('wR') + hd * .08 + tip * .118 # a relaxed grip: the blade tips forward out of the hanging hand
    sh, wr, el = L('sR'), L('wR'), L('eR'); ax = unit(wr - sh); e = el - sh; e = e - (e * ax).sum(1, keepdims=True) * ax; e = spin(unit(e), -cy); off = np.array([0, 0, .12])
    feet = []
    for s in 'RL': a, tp = L('a' + s), L('t' + s); pit = np.arcsin(np.clip(-unit(tp - a)[:, 1], -1, 1)); p0 = np.arcsin(-unit((C['rest']['t' + s] - C['rest']['a' + s])[None])[0, 1]); feet.append(np.stack([a[:, 0], np.clip((pit - p0) / .62, -.6, 1.6), a[:, 2]], 1))
    g = D(C['H']); hy = np.arctan2(-g[:, 0], -g[:, 2]); hp = np.arcsin(np.clip(g[:, 1], -1, 1)); h0 = C['rest']['H']
    return np.c_[py, cy, ln, sd, hip[:, 1] / hip0, hip[:, 0], hip[:, 2] + .12, rk + off, n_, tip, e, L('wL') + off, feet[0], feet[1], hy, hp - np.arcsin(h0[1]), L('aR')[:, 1], L('aL')[:, 1]]
hipxz = lambda C: ((C['hR'] + C['hL']) / 2)[:, [0, 2]]
low = lambda C: (np.maximum(C['wR'][:, 1], C['wL'][:, 1]) < .99) & (np.linalg.norm(C['wR'] - C['wL'], axis=1) > .3) # arms hanging, hands apart
def up_right(C, s):
    """Sideways and forward tilt of the trunk, as the person stands."""
    t = spin(C['nk'][s] - (C['hR'][s] + C['hL'][s]) / 2, -np.unwrap(yaw_of(C['sR'][s] - C['sL'][s]))); return np.c_[np.arctan2(t[:, 0], t[:, 1]), np.arctan2(-t[:, 2], t[:, 1])]
def stand(name, secs, count, need_low=True, spread=.3):
    """The quietest stretches of a clip: feet and hips stay about one spot, facing one way, hands down."""
    C = load(name); n, w = len(C['hR']), int(secs * FPS); hx = hipxz(C); fa = np.unwrap(yaw_of(C['hR'] - C['hL'])); cand = []
    for i in range(4, n - w - 2, 5):
        s = slice(i, i + w); sp = np.ptp(hx[s], 0).max(); tu = np.ptp(fa[s])
        if sp < spread and tu < 1.1 and (not need_low or low(C)[s].mean() > .97): t = up_right(C, s); tilt = np.abs(t).mean(0); cand.append((sp + tu * .25 + (tilt[0] * 2 + tilt[1] + np.ptp(t[:, 0]) + np.ptp(t[:, 1]) * .5 if need_low else 0) + (0 if not need_low else C['wR'][s, 1].max() * .3), i))
    out, used = [], []
    for _, i in sorted(cand):
        if all(abs(i - u) >= w * .8 for u in used): used.append(i)
        if len(used) == count: break
    for i in used: s = slice(i, i + w); D = {k: (v if k == 'rest' else v[s]) for k, v in C.items()}; mid = (np.median(D['aR'][:, [0, 2]], 0) + np.median(D['aL'][:, [0, 2]], 0)) / 2; out.append(poses(D, np.repeat(mid[None], w, 0), np.full(w, np.median(fa[s]))))
    print('STAND', name, 'windows', len(cand), 'used', [round(u / FPS, 1) for u in used]); return out
def swing(x, z, d, stride):
    """When in the cycle (0 to 1, may run past 1) this foot is off the ground: it moves over the floor faster than a third of its top speed."""
    n = len(x); v = np.stack([np.roll(x, -1) - np.roll(x, 1), np.roll(z, -1) - np.roll(z, 1)], 1) / 2 + d * stride / n; sp = np.linalg.norm(v, axis=1); on = sp > sp.max() * .33; top = int(sp.argmax()); a = b = top
    while on[(a - 1) % n] and top - a < n - 2: a -= 1
    while on[(b + 1) % n] and b - a < n - 2: b += 1
    return [round((a % n) / n, 3), round((a % n + b - a + 1) / n, 3)]
def cycles(names, side=0, N=32):
    """One averaged step cycle, sampled by phase. side: 0 walking forward, 1 or -1 stepping to the right or left."""
    got, strides, times = [], [], []
    for name in names:
        C = load(name); n = len(C['hR']); hx = hipxz(C); fa = np.unwrap(yaw_of(C['hR'] - C['hL'])); k = np.ones(9) / 9; fs = np.convolve(np.pad(fa, 4, 'edge'), k, 'valid')
        rel = spin(C['aR'] - C['aL'], -fs); sig = -rel[:, 2] if side == 0 else rel[:, 0]; sig = np.convolve(np.pad(sig, 2, 'edge'), np.ones(5) / 5, 'valid'); pk = [i for i in range(8, n - 8) if sig[i] == sig[i - 7:i + 8].max() and sig[i] > (.28 if side == 0 else .3)]
        for a, b in zip(pk, pk[1:]):
            T = (b - a) / FPS; d = hx[b] - hx[a]; L = np.linalg.norm(d); tr = np.arctan2(-d[0], -d[1]); face = fa[a:b + 1].mean(); rel_t = wrap(tr - face)
            if not ((.6 if side == 0 else .4) < T < 1.7) or np.ptp(fs[a:b + 1]) > .5: continue
            if side == 0 and (L < .7 or abs(rel_t) > .3): continue
            if side and (L < .25 or abs(wrap(rel_t + side * np.pi / 2)) > .45): continue
            u = np.linspace(0, 1, b - a + 1); root = hx[a] + d * u[:, None]; D = {q: (v if q == 'rest' else v[a:b + 1]) for q, v in C.items()}; X = poses(D, root, np.full(b - a + 1, tr if side == 0 else tr + side * np.pi / 2)); X[:, :] -= (X[-1] - X[0]) * (u - .5)[:, None]; got.append(np.stack([np.interp(np.arange(N) / N, u, X[:, c]) for c in range(X.shape[1])], 1)); strides.append(L); times.append(T)
    G = np.array(got); med = np.median(G, 0); keep = np.argsort(np.abs(G - med).mean((1, 2)))[:max(3, int(len(G) * .7))]; M = G[keep].mean(0); feet = [swing(M[:, a], M[:, a + 2], np.array([0, -1.]) if side == 0 else np.array([side, 0.]), np.mean(strides)) for a in (22, 25)]; print('CYCLE', names, side, 'found', len(G), 'stride', round(np.mean(strides), 2), 'time', round(np.mean(times), 2)); print('  swing R, L', feet); return M, float(np.mean(strides)), float(np.mean(times)), feet
blob, meta = bytearray(), dict(fps=FPS, scale=4096, ch=0, clips=dict(easy=[], ready=[]), cycles={})
def put(X): o = len(blob) // 2; blob.extend(np.clip(np.round(X * 4096), -32767, 32767).astype('<i2').tobytes()); meta['ch'] = X.shape[1]; return dict(o=o, n=len(X))
for x in stand('137_28', 2.6, 2, spread=.36): meta['clips']['easy'].append(put(x))
for x in stand('140_07', 7, 1, False) + stand('140_06', 8, 2, False): meta['clips']['ready'].append(put(x))
for key, names, side in (('walk', ['69_06', '36_02', '16_17', '16_19'], 0), ('right', ['141_33'], 1), ('left', ['141_33'], -1)): X, L, T, sw = cycles(names, side); meta['cycles'][key] = dict(**put(X), stride=round(L, 3), time=round(T, 3), swing=sw)
open(OUT, 'w').write('// Generated by tools/bake_motion.py. The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.\nexport const MOCAP: any = ' + json.dumps(meta, separators=(',', ':')) + ';\nexport const MOCAP_BLOB = "' + base64.b64encode(bytes(blob)).decode() + '";\n')
print('BYTES', len(blob), 'channels', meta['ch'], json.dumps(meta['clips']))
