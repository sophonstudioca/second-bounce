# Builds the players and spectators from MakeHuman's CC0 base mesh, targets, skins and clothes.
# Run twice: blender -b -P tools/bake_people.py -- <makehuman folder> people   (and again with: fans)
import bpy, numpy as np, json, os, sys, base64, math, tempfile
ROOT, WHAT = sys.argv[sys.argv.index('--') + 1:][:2]; D = ROOT + '/repo/makehuman/data/'; K = ROOT + '/packs/'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'view', WHAT + '.data.ts'); TMP = tempfile.mkdtemp()

def load_obj(path, only=None):
    v, vt, f, ft, g = [], [], [], [], ''
    for l in open(path, encoding='utf8', errors='ignore'):
        p = l.split()
        if not p: continue
        if p[0] == 'v': v.append([float(x) for x in p[1:4]])
        elif p[0] == 'vt': vt.append([float(x) for x in p[1:3]])
        elif p[0] == 'g': g = p[1] if len(p) > 1 else ''
        elif p[0] == 'f':
            if only and g != only: continue
            c = [(q.split('/') + ['', ''])[:2] for q in p[1:]]; vi = [int(q[0]) - 1 for q in c]; ti = [int(q[1]) - 1 if q[1] else 0 for q in c]
            for i in range(1, len(vi) - 1): f.append([vi[0], vi[i], vi[i + 1]]); ft.append([ti[0], ti[i], ti[i + 1]])
    return np.array(v), np.array(vt if vt else [[0, 0]]), np.array(f), np.array(ft)

BASE, BVT, BF, BFT = load_obj(D + '3dobjs/base.obj', 'body'); NV = len(BASE)
_t = {}
def target(rel):
    if rel not in _t:
        i, d = [], []
        for l in open(D + 'targets/' + rel + '.target', encoding='utf8'):
            p = l.split()
            if len(p) == 4 and p[0].isdigit(): i.append(int(p[0])); d.append([float(x) for x in p[1:]])
        _t[rel] = (np.array(i, int), np.array(d).reshape(-1, 3))
    return _t[rel]

SK = json.load(open(D + 'rigs/default.mhskel')); WT = json.load(open(D + 'rigs/default_weights.mhw'))['weights']; MB = list(SK['bones']); MI = {b: i for i, b in enumerate(MB)}
W = np.zeros((NV, len(MB)))
for b, l in WT.items():
    if b in MI:
        for i, w in l: W[i, MI[b]] = w
s = W.sum(1); have = s > 1e-6; W[have] /= s[have][:, None]
# Helper vertices without weights copy the nearest weighted one.
from mathutils import kdtree
kd = kdtree.KDTree(int(have.sum()));
for i in np.nonzero(have)[0]: kd.insert(BASE[i], int(i))
kd.balance()
for i in np.nonzero(~have)[0]: W[i] = W[kd.find(BASE[i])[1]]

RIG = ['P', 'S', 'T', 'N', 'H', 'uaR', 'faR', 'fbR', 'hdR', 'uaL', 'faL', 'fbL', 'hdL', 'thR', 'shR', 'ftR', 'thL', 'shL', 'ftL', 'eR', 'eL']; RI = {b: i for i, b in enumerate(RIG)}
def to_rig(b):
    n, s = (b[:-2], b[-1]) if b[-2:] in ('.L', '.R') else (b, '')
    if n in ('root', 'pelvis'): return {'P': 1}
    if n == 'spine05': return {'P': .5, 'S': .5}
    if n in ('spine04', 'spine03'): return {'S': 1}
    if n in ('spine02', 'spine01', 'breast', 'clavicle'): return {'T': 1}
    if n == 'shoulder01': return {'T': .5, 'ua' + s: .5}
    if n.startswith('upperarm'): return {'ua' + s: 1}
    if n == 'lowerarm01': return {'fa' + s: 1}
    if n == 'lowerarm02': return {'fb' + s: 1}
    if n == 'wrist' or n.startswith('metacarpal') or n.startswith('finger'): return {'hd' + s: 1}
    if n == 'neck01': return {'T': .5, 'N': .5}
    if n in ('neck02', 'neck03'): return {'N': 1}
    if n.startswith('upperleg'): return {'th' + s: 1}
    if n.startswith('lowerleg'): return {'sh' + s: 1}
    if n == 'foot' or n.startswith('toe'): return {'ft' + s: 1}
    return {'H': 1}
MAP = np.zeros((len(MB), len(RIG)))
for b in MB:
    for r, w in to_rig(b).items(): MAP[MI[b], RI[r]] = w
RW = W @ MAP

def parse_clo(folder):
    f = [x for x in os.listdir(folder) if x.endswith('.mhclo')][0]; c = dict(refs=[], w=[], off=[], scale={}, dele=[]); mode = ''
    for l in open(os.path.join(folder, f), encoding='utf8', errors='ignore'):
        p = l.split()
        if not p or p[0][0] == '#': continue
        if p[0] == 'verts': mode = 'v'; continue
        if p[0] == 'delete_verts': mode = 'd'; continue
        if p[0] in ('x_scale', 'y_scale', 'z_scale'): c['scale'][p[0][0]] = (int(p[1]), int(p[2]), float(p[3])); continue
        if p[0] == 'obj_file': c['obj'] = p[1]; continue
        if mode == 'v':
            if len(p) == 1 and p[0].isdigit(): c['refs'].append([int(p[0])] * 3); c['w'].append([1, 0, 0]); c['off'].append([0, 0, 0])
            elif len(p) >= 9:
                try: c['refs'].append([int(x) for x in p[:3]]); c['w'].append([float(x) for x in p[3:6]]); c['off'].append([float(x) for x in p[6:9]])
                except ValueError: mode = ''
            elif len(p) == 6: c['refs'].append([int(x) for x in p[:3]]); c['w'].append([float(x) for x in p[3:6]]); c['off'].append([0, 0, 0])
            elif c['refs']: mode = ''
        elif mode == 'd':
            i = 0
            while i < len(p):
                if i + 2 < len(p) and p[i + 1] == '-': c['dele'] += range(int(p[i]), int(p[i + 2]) + 1); i += 3
                else: c['dele'].append(int(p[i])); i += 1
    for k in ('refs', 'w', 'off'): c[k] = np.array(c[k])
    return c

def subdivide(v_w, F, FT, VT):
    """One midpoint split, kept linear so the same matrix applies to every body."""
    n, e, rows = v_w, {}, []
    def mid(a, b, tab, base):
        k = (min(a, b), max(a, b))
        if k not in tab: tab[k] = base + len(tab)
        return tab[k]
    te, nt = {}, len(VT); F2, T2 = [], []
    for (a, b, c), (x, y, z) in zip(F, FT):
        ab, bc, ca = mid(a, b, e, n), mid(b, c, e, n), mid(c, a, e, n); xy, yz, zx = mid(x, y, te, nt), mid(y, z, te, nt), mid(z, x, te, nt)
        F2 += [[a, ab, ca], [ab, b, bc], [ca, bc, c], [ab, bc, ca]]; T2 += [[x, xy, zx], [xy, y, yz], [zx, yz, z], [xy, yz, zx]]
    VT2 = np.vstack([VT, [(VT[a] + VT[b]) / 2 for a, b in te]]); N = n + len(e); A = np.zeros((N, n)); A[:n] = np.eye(n)
    for (a, b), i in e.items(): A[i, a] = A[i, b] = .5
    nb = [set() for _ in range(N)]
    for a, b, c in F2: nb[a] |= {b, c}; nb[b] |= {a, c}; nb[c] |= {a, b}
    S = np.zeros((N, N))
    for i in range(N): S[i, i] = .55; S[i, list(nb[i])] += .45 / len(nb[i])
    edge = {}
    for f in F2:
        for a, b in ((f[0], f[1]), (f[1], f[2]), (f[2], f[0])): k = (min(a, b), max(a, b)); edge[k] = edge.get(k, 0) + 1
    for (a, b), c in edge.items():
        if c == 1: S[a] = 0; S[a, a] = 1; S[b] = 0; S[b, b] = 1
    return S @ A, np.array(F2), np.array(T2), VT2

ASSET, DELE = {}, set()
def asset(name, folder, sub=False, hide=False):
    c = parse_clo(folder); _, vt, f, ft = load_obj(os.path.join(folder, c['obj'])); w = np.clip(c['w'], 0, None) + 1e-9; w /= w.sum(1)[:, None]
    rw = np.einsum('ij,ijk->ik', w, RW[c['refs']]); mw = np.einsum('ij,ijk->ik', w, W[c['refs']]); A = None
    if sub: A, f, ft, vt = subdivide(len(rw), f, ft, vt); rw = np.clip(A @ rw, 0, None); mw = np.clip(A @ mw, 0, None)
    if hide: DELE.update(c['dele'])
    ASSET[name] = dict(c=c, f=f, ft=ft, vt=vt, rw=rw, mw=mw, A=A)
S1 = K + 'system/'
asset('shirt', K + 'shirts01/clothes/namuhekam_male_polo_shirt', hide=True); asset('shorts', K + 'pants03/clothes/mindfront_male_swimming_trunks_01', sub=True, hide=True); asset('shoes', K + 'shoes02/clothes/punkduck_tennis_shoes', hide=True)
print('deleted by clothes', len(DELE))
asset('eyes', S1 + 'eyes/high-poly'); asset('lashes', S1 + 'eyelashes/eyelashes01')
asset('teeth', S1 + 'teeth/teeth_base')
_e = ASSET['eyes']; _e['rw'] = np.zeros_like(_e['rw']); _s = (BASE[_e['c']['refs']][:, :, 0].mean(1) > 0); _e['rw'][_s, RI['eL']] = 1; _e['rw'][~_s, RI['eR']] = 1 # eyeballs turn on their own
for n in ('eyebrow001', 'eyebrow002', 'eyebrow006', 'eyebrow010'): asset(n, S1 + 'eyebrows/' + n)
for n in ('short01', 'short02', 'short03', 'short04', 'ponytail01', 'bob01', 'afro01'): asset(n, S1 + 'hair/' + n)
asset('bun', K + 'hair01/hair/rehmanpolanski_hair_bun_brown'); asset('pants', K + 'pants01/clothes/toigo_wool_pants'); asset('sweater', K + 'shirts01/clothes/toigo_fisherman_sweater')

def shape(c):
    v = BASE.copy()
    def add(rel, w):
        if w > 1e-4: i, d = target(rel); v[i] += d * w
    sx = {'m': 'male', 'f': 'female'}[c['sex']]; old = c.get('old', 0); ages = [('young', 1 - old), ('old', old)]
    m, wt = c.get('muscle', .7), c.get('weight', .5)
    ms = [('averagemuscle', 1 - max(0, m - .5) * 2 - max(0, .5 - m) * 2), ('maxmuscle', max(0, m - .5) * 2), ('minmuscle', max(0, .5 - m) * 2)]; ws = [('averageweight', 1 - max(0, wt - .5) * 2 - max(0, .5 - wt) * 2), ('maxweight', max(0, wt - .5) * 2), ('minweight', max(0, .5 - wt) * 2)]
    for a, aw in ages:
        for r, rw in c['race'].items(): add(f'macrodetails/{r}-{sx}-{a}', rw * aw)
        for mm, mw in ms:
            for ww, w2 in ws:
                add(f'macrodetails/universal-{sx}-{a}-{mm}-{ww}', aw * mw * w2); add(f'macrodetails/proportions/{sx}-{a}-{mm}-{ww}-idealproportions', aw * mw * w2 * .7)
    for t, w in c.get('face', {}).items(): add(t, w)
    return v
def fit(a, v):
    c = a['c']; sc = np.array([abs(v[c['scale'][k][0], i] - v[c['scale'][k][1], i]) / c['scale'][k][2] if k in c['scale'] else 1 for i, k in enumerate('xyz')])
    p = np.einsum('ij,ijk->ik', c['w'], v[c['refs']]) + c['off'] * sc
    return a['A'] @ p if a['A'] is not None else p
# The shirt hem is a separate band with inward lips. In motion they cut through the outer cloth: trim the lips and weld the band on.
def rings(f):
    e, nb, seen, out = {}, {}, set(), []
    for t in f:
        for a, c in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])): k = (min(a, c), max(a, c)); e[k] = e.get(k, 0) + 1
    for (a, c), n in e.items():
        if n == 1: nb.setdefault(a, []).append(c); nb.setdefault(c, []).append(a)
    for v0 in nb:
        st, L = [v0], []
        while st:
            x = st.pop()
            if x not in seen: seen.add(x); L.append(int(x)); st += nb[x]
        if L: out.append(L)
    return out
def weld_hem():
    A = ASSET['shirt']; s = fit(A, BASE); low = lambda f: sorted([L for L in rings(f) if np.abs(s[L, 0]).max() < 2.2 and s[L, 1].max() < 1.2 and len(L) > 20], key=lambda L: s[L, 1].mean())
    lips = np.array(sum(low(A['f']), [])); k = ~np.isin(A['f'], lips).any(1); f, ft = A['f'][k].copy(), np.array(A['ft'])[k]; L = low(f); print('hem rings', [(len(q), round(float(s[q, 1].mean()), 2)) for q in L])
    _, top, main = L; to = {q: main[int(np.argmin(np.linalg.norm(s[main] - s[q], axis=1)))] for q in top}; hit = np.array(sorted(set(to.values()))); to.update({q: int(hit[int(np.argmin(np.linalg.norm(s[hit] - s[q], axis=1)))]) for q in main if q not in set(hit.tolist())}); f = np.array([[to.get(int(q), int(q)) for q in t] for t in f]); ok = np.array([len(set(t)) == 3 for t in f.tolist()]); A['f'], A['ft'] = f[ok], ft[ok]
    A['collar'] = smooth((s[:, 1] - 4.6) / .45) * (np.abs(s[:, 0]) < 1.15); print('hem rings now', [len(q) for q in low(A['f'])])
smooth = lambda x: (lambda t: t * t * (3 - 2 * t))(np.clip(x, 0, 1))
weld_hem()
_e = {}
for _f in ASSET['shirt']['f']:
    for _a, _b in ((_f[0], _f[1]), (_f[1], _f[2]), (_f[2], _f[0])): _k = (min(_a, _b), max(_a, _b)); _e[_k] = _e.get(_k, 0) + 1
EDGE = np.array(sorted({int(v) for k, c in _e.items() if c == 1 for v in k}))
_w = ASSET['shirt']['rw']
_p = np.einsum('ij,ijk->ik', ASSET['shirt']['c']['w'], BASE[ASSET['shirt']['c']['refs']]); _tr = np.abs(_p[:, 0]) < 2.6; _lo = _p[_tr][:, 1].min(); _z = _p[_tr & (_p[:, 1] < _lo + 2)].mean(0)
# Around the hem, neighbours must follow the same bones or the edge splits when the body bends.
_an = np.arctan2(_p[:, 2] - _z[2], _p[:, 0]); _i = np.nonzero(_tr & (_p[:, 1] < _lo + 3.2))[0]; _old = _w[_i].copy()
_g = np.exp(-(np.angle(np.exp(1j * (_an[_i][:, None] - _an[_i][None]))) / .4) ** 2 - ((np.maximum(_p[_i, 1], _lo + .7)[:, None] - np.maximum(_p[_i, 1], _lo + .7)[None]) / .5) ** 2); _g /= _g.sum(1)[:, None]
_k = np.clip((_lo + 3.2 - _p[_i, 1]) / 1.4, 0, 1)[:, None]; _w[_i] = _old * (1 - _k) + (_g @ _old) * _k
for _s in ('thR', 'thL'): _d = _w[:, RI[_s]] * .45; _w[:, RI[_s]] -= _d; _w[:, RI['P']] += _d
smooth = lambda x: (lambda t: t * t * (3 - 2 * t))(np.clip(x, 0, 1))
def relax(f, d, n):
    a, c = np.r_[f[:, 0], f[:, 1], f[:, 2]], np.r_[f[:, 1], f[:, 2], f[:, 0]]
    for _ in range(n):
        t, k = d.copy(), np.ones(len(d)); np.add.at(t, a, d[c]); np.add.at(k, a, 1); np.add.at(t, c, d[a]); np.add.at(k, c, 1); d = t / (k[:, None] if d.ndim > 1 else k)
    return d
def loosen(P, v):
    """Turn the skin-tight fit into match kit: cloth hangs from the widest point above it, with room and folds toward the edges."""
    s, A = P['shirt'], ASSET['shirt']; ua = np.clip((A['rw'][:, RI['uaR']] + A['rw'][:, RI['uaL']]) * 1.6, 0, 1); ys = head(v, 'upperarm01.L')[1]; body = ua < .5
    cz = s[body][:, 2].mean(); a = np.arctan2(s[:, 2] - cz, s[:, 0]); R = np.hypot(s[:, 0], s[:, 2] - cz); y = s[:, 1]; lo = y[body].min(); pit = ys - 1.1; t = np.clip((pit - y) / (pit - lo), 0, 1)
    above = body[None] & (np.abs(np.angle(np.exp(1j * (a[:, None] - a[None])))) < .16) & (y[None] > y[:, None]) & (y[None] < pit + .5)
    hang = np.where(above, R[None] - .16 * (y[None] - y[:, None]), 0).max(1); dr = np.maximum(hang - R, 0) * .8 * smooth(t * 3)
    dr += .05 + .2 * smooth(t) + smooth(t * 1.2) * (.075 * np.sin(7 * a + .9 * y + 1) + .05 * np.sin(12 * a - .7 * y))
    dr *= (1 - ua) * smooth((ys + .3 - y) / 1.2); dr = relax(A['f'], dr, 7); s[:, 0] += np.cos(a) * dr; s[:, 2] += np.sin(a) * dr
    d = np.zeros_like(s)
    for sd in 'RL':
        p0, p1 = head(v, 'upperarm01.' + sd), head(v, 'lowerarm01.' + sd); ax = norm(p1 - p0); w = smooth(A['rw'][:, RI['ua' + sd]] * 1.5 - .3); q = (s - p0) @ ax; e = s - p0 - q[:, None] * ax; e /= np.linalg.norm(e, axis=1)[:, None] + 1e-9; u = np.clip(q / q[w > .6].max(), 0, 1)
        d += e * (w * (.04 + .2 * smooth(u)) * (1 - .55 * e[:, 1]))[:, None] + ax * (w * .22 * smooth(u))[:, None]
    s += relax(A['f'], d, 2)
    cw = A['collar']; cc = s[cw > .9].mean(0); o = (s - cc) * [1, 0, 1]; s += o / (np.linalg.norm(o, axis=1)[:, None] + 1e-9) * (cw * .09)[:, None]
    h, A = P['shorts'], ASSET['shorts']; d = np.zeros_like(h)
    for sd, g in (('R', -1), ('L', 1)):
        p0, p1 = head(v, 'upperleg01.' + sd), head(v, 'lowerleg01.' + sd); ax = norm(p1 - p0); w = smooth(h[:, 0] * g / .5 + .5); q = (h - p0) @ ax; e = h - p0 - q[:, None] * ax; e /= np.linalg.norm(e, axis=1)[:, None] + 1e-9; u = np.clip(q / q[w > .9].max(), 0, 1); an = np.arctan2(e[:, 2], e[:, 0])
        d += (e * ((.05 + .3 * smooth(u) + .06 * smooth(u) * np.sin(6 * an + g)) * np.where(e[:, 0] * g < 0, 1 + .6 * e[:, 0] * g, 1))[:, None] + ax * (.45 * smooth(u))[:, None]) * w[:, None]
    h += relax(A['f'], d, 2)
def hem(P):
    """Let the shirt hang outside the waistband instead of cutting through it."""
    s, t = P['shirt'], P['shorts']; n = (s - t.mean(0)) * [1, 0, 1.4]; n /= np.linalg.norm(n, axis=1)[:, None] + 1e-9; torso = np.abs(s[:, 0]) < 2.4; lo = s[torso][:, 1].min(); mid = t.mean(0)
    k = np.clip(1 - (s[:, 1] - lo) / 2.6, 0, 1) * torso; s += n * (k * k * (3 - 2 * k))[:, None] * .06; s[:, 1] -= k * .24
    # The source shirt ends in a saw-tooth row. Level it to a smooth line around the body.
    h = EDGE[(np.abs(s[EDGE, 0]) < 2.6) & (s[EDGE, 1] < lo + 1.6)]; a = np.arctan2(s[h, 2] - mid[2], s[h, 0]); y = s[h].copy()
    for i, v in enumerate(h): g = np.exp(-((np.angle(np.exp(1j * (a - a[i])))) / .22) ** 2); q = (g[:, None] * y).sum(0) / g.sum(); s[v, 1] = q[1] - .06; d = np.hypot(*(y[:, [0, 2]] - mid[[0, 2]]).T); s[v, 0] = np.cos(a[i]) * (g * d).sum() / g.sum(); s[v, 2] = mid[2] + np.sin(a[i]) * (g * d).sum() / g.sum()
    # The hem is folded, so its lowest points are not on an open edge. Nothing hangs below the levelled line.
    m = np.nonzero(torso & (s[:, 1] < lo + 1.6))[0]; am = np.arctan2(s[m, 2] - mid[2], s[m, 0]); G = np.exp(-(np.angle(np.exp(1j * (am[:, None] - a[None]))) / .22) ** 2); line = (G * s[h, 1][None]).sum(1) / G.sum(1)
    print('hem', len(h), 'below', int((s[m, 1] < line - .03).sum()), 'deepest', float((line - s[m, 1]).max().round(2))); s[m, 1] = np.maximum(s[m, 1], line - .03)
    e = relax(ASSET['shirt']['f'], s, 4); w = torso * smooth((lo + 1.9 - s[:, 1]) / .8); w[EDGE] = 0; s += (e - s) * w[:, None] # settle the side seams
    q = np.clip((t[:, 1] - (lo - .15)) / .3, 0, 1)[:, None]; d = (t - mid) * [1, 0, 1]; d /= np.linalg.norm(d, axis=1)[:, None] + 1e-9; t -= d * q * .16
J = lambda v, n: v[SK['joints'][n]].mean(0)
def head(v, b): return J(v, SK['bones'][b]['head'])
def rotm(ax, ang):
    ax = ax / np.linalg.norm(ax); x, y, z = ax; c, s = math.cos(ang), math.sin(ang); C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])
norm = lambda a: a / np.linalg.norm(a)
def lbs(P, w, mats): # mats: bone index -> 4x4
    R = np.zeros_like(P); H = np.c_[P, np.ones(len(P))]
    rest = 1 - sum(w[:, i] for i in mats); R += P * rest[:, None]
    for i, m in mats.items():
        q = w[:, i]; k = q > 0
        if k.any(): R[k] += (H[k] @ m.T)[:, :3] * q[k][:, None]
    return R
def about(p, r): m = np.eye(4); m[:3, :3] = r; m[:3, 3] = p - r @ p; return m
def palm(v, s):
    w = head(v, 'wrist.' + s); kn = [head(v, f'finger{i}-1.{s}') for i in (2, 3, 4, 5)]; m = np.mean(kn, 0); Y = norm(m - w); t = kn[0] - kn[3]; t = norm(t - Y * (t @ Y)); n = np.cross(t, Y) if s == 'R' else np.cross(Y, t); return w, m, Y, t, n
def fingers(v, s, grip):
    w, m, Y, t, n = palm(v, s); mats = {}
    curl = {2: (18, 30, 14), 3: (62, 82, 48), 4: (68, 84, 50), 5: (70, 82, 50)} if grip else {2: (14, 20, 12), 3: (20, 24, 14), 4: (25, 28, 16), 5: (30, 30, 18)}
    for f, angs in curl.items():
        M = np.eye(4); d = norm(head(v, f'finger{f}-2.{s}') - head(v, f'finger{f}-1.{s}')); ax = np.cross(d, n)
        for k, a in enumerate(angs): b = f'finger{f}-{k + 1}.{s}'; r = rotm(ax, math.radians(a)); (r := rotm(n if s == 'R' else -n, math.radians(-7 if f == 2 else 0)) @ r) if grip and k == 0 else 0; M = M @ about(head(v, b), r); mats[MI[b]] = M.copy()
    M = np.eye(4)
    for k, a in enumerate((26, 14, 22) if grip else (8, 8, 10)):
        b = f'finger1-{k + 1}.{s}'; d = norm(head(v, f'finger1-{min(k + 2, 3)}.{s}') - head(v, f'finger1-{min(k + 1, 2)}.{s}')); toward = norm(n * .8 - t * .6) if k == 0 else norm(n * .15 - t); r = rotm(np.cross(d, toward), math.radians(a)); M = M @ about(head(v, b), r); mats[MI[b]] = M.copy()
    return mats

PEOPLE = [] if WHAT == 'fans' else [
    dict(id='dale', sex='m', race={'caucasian': 1}, old=.42, muscle=.45, weight=.74, height=1.77, skin='middleage_caucasian_male', hair='short04', brow='eyebrow006', face={'nose/nose-scale-horiz-incr': .25, 'chin/chin-width-incr': .25}),
    dict(id='ines', sex='f', race={'caucasian': .7, 'african': .3}, muscle=.62, weight=.48, height=1.67, skin='young_caucasian_female2', hair='ponytail01', brow='eyebrow010'),
    dict(id='tobias', sex='m', race={'caucasian': 1}, old=.2, muscle=.65, weight=.5, height=1.84, skin='middleage_caucasian_male', hair='short02', brow='eyebrow001', face={'nose/nose-hump-incr': .2, 'head/head-rectangular': .15}),
    dict(id='marguerite', sex='f', race={'caucasian': 1}, old=.1, muscle=.66, weight=.45, height=1.71, skin='young_caucasian_female', hair='bun', brow='eyebrow010', face={'nose/nose-point-up': .4, 'chin/chin-triangle': .4}),
    dict(id='kwame', sex='m', race={'african': 1}, muscle=.84, weight=.48, height=1.83, skin='young_african_male', hair='afro01', brow='eyebrow002'),
    dict(id='sora', sex='f', race={'asian': 1}, muscle=.62, weight=.44, height=1.64, skin='young_asian_female', hair='ponytail01', brow='eyebrow010'),
    dict(id='lukas', sex='m', race={'caucasian': 1}, muscle=.82, weight=.47, height=1.81, skin='young_caucasian_male2', hair='short04', brow='eyebrow001', face={'chin/chin-prominent-incr': .4}),
    dict(id='wei', sex='m', race={'asian': 1}, muscle=.78, weight=.47, height=1.77, skin='young_asian_male', hair='short01', brow='eyebrow001'),
    dict(id='umpire', sex='m', race={'caucasian': 1}, old=.62, muscle=.45, weight=.62, height=1.76, skin='old_caucasian_male', hair='short04', brow='eyebrow006', face={'nose/nose-hump-incr': .4, 'chin/chin-width-incr': .3}),
    dict(id='you', sex='m', race={'caucasian': .6, 'asian': .4}, muscle=.74, weight=.48, height=1.79, skin='young_caucasian_male', hair='short04', brow='eyebrow001'),
]
HANDS = {'tobias': 'L', 'lukas': 'L'}
blob, meta = bytearray(), dict(rig=RIG, assets={}, people={}, tex={}, fans=[])
def put(a):
    while len(blob) % 4: blob.append(0)
    o = len(blob); blob.extend(a.tobytes()); return o
def pack_asset(name, f, ft, vt, rw):
    key, src, uv, idx = {}, [], [], []
    for tri, tt in zip(f, ft):
        for a, b in zip(tri, tt):
            k = (int(a), int(b))
            if k not in key: key[k] = len(src); src.append(a); uv.append(vt[b])
            idx.append(key[k])
    used = np.unique(src); re = {int(u): i for i, u in enumerate(used)}; o = np.argsort(-rw[used], 1)[:, :4]; w = np.take_along_axis(rw[used], o, 1); w /= w.sum(1)[:, None]; q = np.round(w * 255).astype(int); q[:, 0] += 255 - q.sum(1)
    uv = np.array(uv); uv -= 0
    meta['assets'][name] = dict(n=len(src), o=len(used), i=len(idx), src=put(np.array([re[int(s)] for s in src], '<u2')), uv=put(np.clip(np.round(uv * 16384), -32768, 32767).astype('<i2')), idx=put(np.array(idx, '<u2')), bi=put(o.astype('u1')), bw=put(q.astype('u1')))
    return used
if WHAT == 'fans': pack_asset = lambda *a: None
# Skin just inside the openings of the looser kit stays, so nobody sees into an empty collar or sleeve.
for _ in range(3): nr_v = {int(i) for t in BF if not all(int(i) in DELE for i in t) for i in t}; DELE -= nr_v
def tuck(p, v, P, c):
    """Draw covered skin in under the cloth, so a bent elbow or knee cannot push it through."""
    sm, out = smooth, p.copy(); ua = ASSET['shirt']['rw']; s = P['shirt']; ys = head(v, 'upperarm01.L')[1]
    for sd, g in (('R', -1), ('L', 1)):
        p0, p1 = head(v, 'upperarm01.' + sd), head(v, 'lowerarm01.' + sd); ax = norm(p1 - p0); end = np.percentile(((s - p0) @ ax)[ua[:, RI['ua' + sd]] > .8], 97); q = (p - p0) @ ax; e = p - p0 - q[:, None] * ax; w = sm(RW[:, RI['ua' + sd]] * 2) * sm((end - .12 - q) / .45); out -= e * (w * .3)[:, None]
        if 'shorts' in P: h = P['shorts']; p0, p1 = head(v, 'upperleg01.' + sd), head(v, 'lowerleg01.' + sd); ax = norm(p1 - p0); end = np.percentile(((h - p0) @ ax)[h[:, 0] * g > .3], 98); q = (p - p0) @ ax; e = p - p0 - q[:, None] * ax; w = sm(p[:, 0] * g / .3 + .3) * (RW[:, RI['th' + sd]] > .02) * sm((end - .15 - q) / .7); out -= e * (w * .26)[:, None]
    return out
keep = np.array([not all(int(i) in DELE for i in t) for t in BF]); USED = {'body': pack_asset('body', BF[keep], BFT[keep], BVT, RW)}
for n in ('shirt', 'shorts', 'shoes', 'eyes', 'lashes', 'eyebrow001', 'eyebrow002', 'eyebrow006', 'eyebrow010', 'short01', 'short02', 'short04', 'ponytail01', 'afro01', 'bun', 'pants', 'teeth'): a = ASSET[n]; USED[n] = pack_asset(n, a['f'], a['ft'], a['vt'], a['rw'])
# ---- expressions: shared shapes per ancestry, blended and scaled for each person at load
FACES = dict(blink={'eye-left-closure': 1, 'eye-right-closure': 1}, squint={'eye-left-slit': 1, 'eye-right-slit': 1}, browDown={'eyebrows-left-down': 1, 'eyebrows-right-down': 1}, browUp={'eyebrows-left-up': 1, 'eyebrows-right-up': 1},
    open={'mouth-open': 1}, smile={'mouth-corner-puller': 1}, frown={'mouth-depression': 1}, grit={'mouth-retraction': 1, 'nose-left-elevation': .5, 'nose-right-elevation': .5})
RACES = ('caucasian', 'asian', 'african')
def pack_faces():
    D = np.zeros((3, len(FACES), NV, 3))
    for ri, rc in enumerate(RACES):
        for mi, u in enumerate(FACES.values()):
            for t, w in u.items(): i, d = target(f'expression/units/{rc}/{t}'); D[ri, mi, i] += d * w
    D *= [-1, 1, -1]; sc = np.abs(D).max((0, 2, 3)) / 127; parts = {}
    for n in ('body', 'teeth', 'lashes', 'eyebrow001', 'eyebrow002', 'eyebrow006', 'eyebrow010'):
        E = D[:, :, USED['body']] if n == 'body' else np.einsum('ij,rmijk->rmik', ASSET[n]['c']['w'], D[:, :, ASSET[n]['c']['refs']])[:, :, USED[n]]
        ids = np.nonzero(np.abs(E).max((0, 1, 3)) > .002)[0]; q = np.clip(np.round(E[:, :, ids] / sc[None, :, None, None]), -127, 127).astype('i1'); parts[n] = dict(n=len(ids), ids=put(ids.astype('<u2')), d=put(q)); print('face', n, len(ids))
    meta['faces'] = dict(names=list(FACES), races=RACES, scale=sc.tolist(), parts=parts)
if WHAT != 'fans': pack_faces()
flip = lambda p: p * np.array([-1, 1, -1])   # MakeHuman faces +z, the game's players face -z
def world(v, c, extra):
    lo = min(v[BF].reshape(-1, 3)[:, 1].min(), *(e[:, 1].min() for e in extra)); top = v[BF].reshape(-1, 3)[:, 1].max(); k = c['height'] / (top - v[BF].reshape(-1, 3)[:, 1].min()); return lambda p: flip((p - [0, lo, 0]) * k)
for c in PEOPLE:
    v = shape(c)
    for hand in (['R', 'L'] if c['id'] == 'you' else [HANDS.get(c['id'], 'R')]):
        parts = ['shirt', 'pants' if c['id'] == 'umpire' else 'shorts', 'shoes', 'eyes', 'lashes', 'teeth', c['brow'], c['hair']]; P = {n: fit(ASSET[n], v) for n in parts}; P['shorts'] = P.get('shorts', fit(ASSET['shorts'], v)); loosen(P, v); hem(P)
        if 'pants' in P: del P['shorts']
        X = world(v, c, [P['shoes']])
        mats = {**fingers(v, hand, c['id'] != 'umpire'), **fingers(v, 'L' if hand == 'R' else 'R', False)}; P['body'] = lbs(tuck(v, v, P, c), W, mats)
        w, m, Y, t, n = palm(v, hand); k = np.linalg.norm(X(m) - X(w)) / np.linalg.norm(m - w)
        grip = w + (m - w) * .84 + n * (.027 / k); u = norm(.76 * Y + .65 * t); r3 = lambda d: flip(d)
        j = {q: X(head(v, b)).round(5).tolist() for q, b in dict(hipR='upperleg01.R', hipL='upperleg01.L', kneeR='lowerleg01.R', kneeL='lowerleg01.L', ankR='foot.R', ankL='foot.L', shR='upperarm01.R', shL='upperarm01.L', elR='lowerarm01.R', elL='lowerarm01.L', wrR='wrist.R', wrL='wrist.L', fbR='lowerarm02.R', fbL='lowerarm02.L', neck='neck01', head='head', spine='spine03', eyeR='eye.R', eyeL='eye.L').items()}
        w2, m2, Y2, t2, n2 = palm(v, 'L' if hand == 'R' else 'R')
        meta['people'][c['id'] + (hand if c['id'] == 'you' else '')] = dict(joints=j, grip=X(grip).round(5).tolist(), u=r3(u).round(5).tolist(), f=r3(n).round(5).tolist(), palmN=r3(n2).round(5).tolist(), palmY=r3(Y2).round(5).tolist(), palmC=X(w2 + (m2 - w2) * .8).round(5).tolist(), k=round(float(k), 6), race=[c['race'].get(x, 0) for x in RACES], skin=c['skin'], hair=c['hair'], brow=c['brow'], pos={q: put(np.round(X(p)[USED[q]] * 16000).astype('<i2')) for q, p in P.items()})
        print(c['id'], hand, {q: a[1].__round__(3) if hasattr(a[1], '__round__') else a[1] for q, a in j.items()}, 'top', X(P['body'])[:, 1].max().round(3))

# ---- textures
def image(name, path, size, q, alpha=False):
    if WHAT == 'fans': return
    im = bpy.data.images.load(path); w, h = im.size; s = size / max(w, h)
    if s < 1: im.scale(max(1, int(w * s)), max(1, int(h * s)))
    im.file_format = 'WEBP'; f = os.path.join(TMP, name + '.webp'); im.save(filepath=f, quality=q); d = open(f, 'rb').read(); meta['tex'][name] = 'data:image/webp;base64,' + base64.b64encode(d).decode(); print('tex', name, im.size[:], len(d)); bpy.data.images.remove(im)
def pixels(path):
    im = bpy.data.images.load(path); w, h = im.size
    if max(w, h) > 1024: im.scale(1024, 1024); w, h = 1024, 1024
    a = np.array(im.pixels[:], 'f4').reshape(h, w, 4); bpy.data.images.remove(im); return a
def even_out(path, size):
    """The skins have shading painted in (hollow cheeks, dark sockets). Under real lights that counts twice and looks gaunt, so level the slow changes in brightness and keep the fine detail."""
    im = bpy.data.images.load(path); w, h = im.size
    if max(w, h) > size: im.scale(size, size); w, h = size, size
    a = np.array(im.pixels[:], 'f4').reshape(h, w, 4); bpy.data.images.remove(im); lm = np.clip(a[:, :, :3] @ np.array([.3, .59, .11], 'f4'), .02, 1)
    def blur(x, rad):
        for ax in (0, 1):
            for _ in range(2): p = np.concatenate([np.repeat(np.take(x, [0], ax), rad + 1, ax), x, np.repeat(np.take(x, [-1], ax), rad, ax)], ax).cumsum(ax, dtype='f8'); n = x.shape[ax]; x = ((np.take(p, range(2 * rad + 1, 2 * rad + 1 + n), ax) - np.take(p, range(0, n), ax)) / (2 * rad + 1)).astype('f4')
        return x
    lo, hi = blur(np.log(lm), int(size * .008)), blur(np.log(lm), int(size * .05)); gain = np.exp(np.clip(hi - lo, -.25, .6) * .62); yy, xx = np.mgrid[0:h, 0:w]; u = xx / w; face = smooth((u - .7) / .06); gain = 1 + (gain - 1) * face
    mean = a[:, :, :3].reshape(-1, 3).mean(0); a[:, :, :3] = np.clip(a[:, :, :3] * gain[:, :, None], 0, 1); g = a[:, :, :3] @ np.array([.3, .59, .11], 'f4'); a[:, :, :3] += (g[:, :, None] - a[:, :, :3]) * (.12 * face)[:, :, None]
    o = bpy.data.images.new('even', w, h, alpha=False); o.pixels.foreach_set(a.reshape(-1)); f = os.path.join(TMP, 'even_' + os.path.basename(path)); o.filepath_raw = f; o.file_format = 'PNG'; o.save(); bpy.data.images.remove(o); return f
png = lambda d, inc='': [os.path.join(d, x) for x in sorted(os.listdir(d)) if x.endswith('.png') and inc in x][0]
for s in sorted({c['skin'] for c in PEOPLE}): image(s, even_out(png(S1 + 'skins/' + s), 2048) if WHAT != 'fans' else '', 2048, 76)
for h in ('short01', 'short02', 'short04', 'ponytail01', 'afro01'): image(h, png(S1 + 'hair/' + h, 'diffuse'), 1024, 70)
image('bun', png(K + 'hair01/hair/rehmanpolanski_hair_bun_brown'), 1024, 70)
for e in ('eyebrow001', 'eyebrow002', 'eyebrow006', 'eyebrow010'): image(e, png(S1 + 'eyebrows/' + e), 512, 75)
image('teeth', png(S1 + 'teeth/teeth_base'), 512, 75); image('lashes', png(S1 + 'eyelashes/eyelashes01'), 512, 75); [image('eyes' + k, S1 + 'eyes/materials/' + f + '_eye.png', 512, 84) for k, f in (('', 'brown'), ('Hazel', 'brownlight'), ('Blue', 'lightblue'), ('Grey', 'grey'))]
# The average hair colour, for shading the scalp where the hair thins out.
meta['tint'] = {}
for h, f in [(x, png(S1 + 'hair/' + x, 'diffuse')) for x in ('short01', 'short02', 'short04', 'ponytail01', 'afro01')] + [('bun', png(K + 'hair01/hair/rehmanpolanski_hair_bun_brown'))]: a = pixels(f); meta['tint'][h] = (a[a[:, :, 3] > .6][:, :3].mean(0)).round(3).tolist() if WHAT != 'fans' else 0
image('shirtN', K + 'shirts01/clothes/namuhekam_male_polo_shirt/Polo_Normal_OpenGL.png', 1024, 78); image('shortsN', K + 'pants03/clothes/mindfront_male_swimming_trunks_01/M_Swimming_trunks_01_NRM.png', 512, 75)
image('shoes', K + 'shoes02/clothes/punkduck_tennis_shoes/tennisshoes.png', 1024, 75); image('shoesN', K + 'shoes02/clothes/punkduck_tennis_shoes/tennisshoes_normals.png', 1024, 72)

# ---- spectators: dressed, seated, coloured per vertex, then simplified
def sample(a, uv): h, w = a.shape[:2]; return a[np.clip((uv[:, 1] % 1 * h).astype(int), 0, h - 1), np.clip((uv[:, 0] % 1 * w).astype(int), 0, w - 1)]
def seat(v, arms):
    m = {}
    def chain(names, M):
        for n in names:
            for b in MB:
                if b == n: m[MI[b]] = M
    for s in 'LR':
        sg = 1 if s == 'L' else -1; hp, kn = head(v, 'upperleg01.' + s), head(v, 'lowerleg01.' + s); A = about(hp, rotm(np.array([1., 0, 0]), math.radians(-84)) @ rotm(np.array([0, 0, 1.]), math.radians(sg * 3))); KN = A @ about(kn, rotm(np.array([1., 0, 0]), math.radians(82)))
        chain([f'upperleg01.{s}', f'upperleg02.{s}'], A); chain([b for b in MB if b.endswith('.' + s) and (b.startswith('lowerleg') or b.startswith('foot') or b.startswith('toe'))], KN)
        sh, el, wr = head(v, 'upperarm01.' + s), head(v, 'lowerarm01.' + s), head(v, 'wrist.' + s); d = norm(el - sh); want = norm(np.array([sg * (.18 if arms != 1 else .3), -1, .38 if arms == 0 else .5])); ax = np.cross(d, want); U = about(sh, rotm(ax, math.acos(np.clip(d @ want, -1, 1))))
        d2 = norm(U[:3, :3] @ (wr - el)); w2 = norm(np.array([-sg * (.12 if s == 'R' else .3), -.5, 1.]) if arms == 0 else np.array([-sg * 1.1, .12, .6]) if arms == 1 else np.array([-sg * (.7 if s == 'L' else .5), -.12 if s == 'L' else -.22, .9])); ax = np.cross(d2, w2); e2 = (U @ np.r_[el, 1])[:3]; F = about(e2, rotm(ax, math.acos(np.clip(d2 @ w2, -1, 1)))) @ U
        chain([f'upperarm01.{s}', f'upperarm02.{s}'], U); chain([b for b in MB if b.endswith('.' + s) and (b.startswith('lowerarm') or b.startswith('wrist') or b.startswith('finger') or b.startswith('metacarpal'))], F)
    return m
FANS = [('m', {'caucasian': 1}, .15, .62, 'young_caucasian_male', 'short02', 'shirt', 0), ('f', {'caucasian': 1}, .1, .5, 'young_caucasian_female', 'bun', 'sweater', 1), ('m', {'asian': 1}, .1, .5, 'young_asian_male', 'short04', 'sweater', 2), ('f', {'asian': 1}, .2, .45, 'young_asian_female', 'ponytail01', 'shirt', 0), ('m', {'african': 1}, .1, .55, 'young_african_male', 'afro01', 'shirt', 1), ('m', {'caucasian': 1}, .5, .75, 'middleage_caucasian_male', 'short04', 'sweater', 0), ('f', {'african': 1}, .1, .55, 'young_african_female', 'bun', 'sweater', 2), ('f', {'caucasian': 1}, .4, .62, 'middleage_caucasian_female', 'ponytail01', 'shirt', 0)]
for fi, (sex, race, old, wt, skin, hair, top, arms) in enumerate(FANS if WHAT == 'fans' else []):
    c = dict(sex=sex, race=race, old=old, muscle=.5, weight=wt, height=1.76 if sex == 'm' else 1.66); v = shape(c); mats = seat(v, arms); X = world(v, c, [v[BF].reshape(-1, 3)]); hid = set(ASSET[top]['c']['dele']) | set(ASSET['pants']['c']['dele'])
    V, Fc, C, off = [], [], [], 0
    def add(p, f, ft, vt, tex, region, mw):
        global off
        q = lbs(p, mw, mats); uv = np.zeros((len(p), 2)); uv[f.reshape(-1)] = vt[ft.reshape(-1)]; col = sample(tex, uv)[:, :3] if tex is not None else np.ones((len(p), 3)); lum = col @ [.3, .59, .11]
        if region > 0: col = np.repeat(np.clip(lum / max(lum[f.reshape(-1)].mean(), .02), .55, 1.45)[:, None] * .6, 3, 1)
        V.append(q); Fc.append(f + off); C.append(np.c_[col, np.full(len(p), region / 3)]); off += len(p)
    off = 0; kb = np.array([not all(int(i) in hid for i in t) for t in BF]); # Skin under the clothes is drawn in and dyed like them, so none of it shows through at the elbows and waist.
    fn = np.cross(v[BF[:, 1]] - v[BF[:, 0]], v[BF[:, 2]] - v[BF[:, 0]]); vn = np.zeros_like(v); [np.add.at(vn, BF[:, q], fn) for q in range(3)]; vn /= np.linalg.norm(vn, axis=1)[:, None] + 1e-9; r0 = np.zeros(len(v), bool); r0[[i for i in hid if i < len(v)]] = True; kc = np.vstack([fit(ASSET[q], v) for q in (top, 'pants', 'shoes')]); kt = kdtree.KDTree(len(kc)); [kt.insert(q, i) for i, q in enumerate(kc)]; kt.balance(); bare = RW[:, [RI[b] for b in ('N', 'H', 'hdR', 'hdL')]].sum(1) > .3
    r0 |= np.array([not b and kt.find(q)[2] < .28 for q, b in zip(v, bare)]); r1 = r0.copy(); r1[BF[r0[BF].any(1)]] = True
    add(v - vn * (.22 * r0 + .1 * (r1 & ~r0))[:, None], BF[kb], BFT[kb], BVT, pixels(png(S1 + 'skins/' + skin)), 0, W); leg = RW[:, [RI[b] for b in ('P', 'thR', 'thL', 'shR', 'shL', 'ftR', 'ftL')]].sum(1) > .5; C[-1][r0, :3] = .55; C[-1][r0, 3] = np.where(leg[r0], 1, 2 / 3)
    for n, reg, tx in ((hair, 1, None), (top, 2, None), ('pants', 3, None), ('shoes', 3, None), (('eyebrow001'), 1, None)): a = ASSET[n]; add(fit(a, v), a['f'], a['ft'], a['vt'], None, reg, a['mw'])
    V, Fc, C = np.vstack(V), np.vstack(Fc), np.vstack(C); us = np.unique(Fc); rm = np.full(len(V), -1); rm[us] = np.arange(len(us)); V, C, Fc = X(V[us]), C[us], rm[Fc]; me = bpy.data.meshes.new('f'); me.from_pydata(V.tolist(), [], Fc.tolist()); at = me.color_attributes.new('c', 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', C.astype('f4').reshape(-1)); ob = bpy.data.objects.new('f', me); bpy.context.collection.objects.link(ob)
    for tag, tris in (('hi', 3400), ('lo', 1300)):
        md = ob.modifiers.new('d', 'DECIMATE'); md.ratio = tris / len(Fc); md.use_collapse_triangulate = True
        ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()); em = ev.to_mesh(); n = len(em.vertices); p = np.zeros(n * 3, 'f4'); em.vertices.foreach_get('co', p); nr = np.zeros(n * 3, 'f4'); em.vertices.foreach_get('normal', nr); co = np.zeros(n * 4, 'f4'); em.color_attributes['c'].data.foreach_get('color', co); em.calc_loop_triangles(); ix = np.zeros(len(em.loop_triangles) * 3, 'i4'); em.loop_triangles.foreach_get('vertices', ix); p = p.reshape(-1, 3)
        hipy = X(head(v, 'upperleg01.L'))[1]
        meta['fans'].append(dict(tag=tag, n=n, i=len(ix), hip=round(float(hipy), 3), pos=put(np.round(p * 16000).astype('<i2')), nor=put(np.round(nr * 127).astype('i1')), col=put(np.round(np.clip(co, 0, 1) * 255).astype('u1')), idx=put(ix.astype('<u2')))); print('fan', fi, tag, n, len(ix) // 3, 'y', p[:, 1].min().round(3), p[:, 1].max().round(3)); ev.to_mesh_clear(); ob.modifiers.remove(md)
    bpy.data.objects.remove(ob)
open(OUT, 'w').write('// Generated by tools/bake_people.py from MakeHuman CC0 assets. Do not edit.\nexport const META: any = ' + json.dumps(meta, separators=(',', ':')) + ';\nexport const BLOB = "' + base64.b64encode(bytes(blob)).decode() + '";\n')
print('geometry', len(blob), 'file', os.path.getsize(OUT))
