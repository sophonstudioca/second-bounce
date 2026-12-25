import * as T from 'three';
import '@fontsource/barlow/500.css'; import '@fontsource/barlow-condensed/500.css'; import '@fontsource/barlow-condensed/600.css'; import '@fontsource/barlow-condensed/700.css';
import './style.css';
import { buildArena } from './view/arena.ts';
import { Human } from './view/human.ts';
import { Umpire } from './view/umpire.ts';
import { createPost, createTrailMaterial, enhanceBall } from './view/shaders.ts';
import { World, DRILLS, TOSS_TIME, type Drill, type GameEvent } from './sim/world.ts';
import { OPPONENTS, HERO, type Profile } from './sim/players.ts';
import { RUBBERS } from './sim/gear.ts';
import { SERVES, SERVE_STYLES, STYLES, STROKES, type Key } from './sim/strokes.ts';
import { TABLE_Y, R } from './sim/physics.ts';
import type { ShotInfo } from './sim/avatar.ts';
import { clamp } from './sim/vec.ts';
import { Audio } from './audio.ts';
import { Input } from './input.ts';
import { allowed, assign, defaults, find, keyName, merged, type Action, type Group } from './binds.ts';
import { Mouse } from './mouse.ts';
import { loadPeople } from './view/people.ts';
import { Closeups } from './view/closeups.ts';
import { Easy, MERCY } from './sim/easy.ts';
import { Full, HELP } from './sim/full.ts';
import { TIP, WEAK, type Weak } from './sim/tactics.ts';
import { save, store, setLevel, hero, LEVELS, type Controls, type Level } from './save.ts';

const $ = <E extends HTMLElement>(s: string) => document.querySelector(s) as E;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
const audio = new Audio(), input = new Input(); audio.volume = save.volume; audio.voice = save.voice;

const mouse = new Mouse($('#gl')); mouse.sens = save.sens; mouse.onButton = (c, on) => (on ? input.press(c) : input.release(c)); input.onSwing = (w, on) => mouse.swing(w, on);
const easy = new Easy(), full = new Full(), simple = () => save.controls === 'easy', whole = () => save.controls === 'full';
const group = (): Group => (whole() ? 'full' : simple() ? 'easy' : 'strokes');
/** The name of the key on an action, for hints and help. first: prefer a mouse button or a key. */
function k(a: Action, first?: 'mouse' | 'key') { const c = input.binds[a]?.filter(Boolean) ?? []; return keyName(c.find((x) => !first || x.startsWith('Mouse') === (first === 'mouse')) ?? c[0] ?? '') || 'Not set'; }
/** The same name inside a sentence: "left click", but "Space". */
const kk = (a: Action, first?: 'mouse' | 'key') => k(a, first).replace(/^(Left|Right|Middle) click$/, (s) => s.toLowerCase()).replace('Not set', '(not set)');
/** The four run keys in one word where possible: WASD, Arrows, or a list. */
function runKeys() {
  const set = ([0, 1] as const).map((i) => (['up', 'left', 'down', 'right'] as const).map((a) => input.binds[a]![i])), name = (c: string[]) => (c.every((x) => x.startsWith('Arrow')) ? 'Arrows' : c.every((x) => keyName(x).length === 1) ? c.map(keyName).join('') : c.filter(Boolean).map(keyName).join(' '));
  return { main: name(set[0].map((c, i) => c || set[1][i])) || 'Not set', all: set.filter((c) => c.every(Boolean)).map(name).join(' or ').replace('or Arrows', 'or arrows') || name(set[0]) || 'Not set' };
}
function useBinds() { input.binds = merged(group(), save.scheme, save.binds?.[group()]); input.down.clear(); }
function useControls() { useBinds(); mouse.enabled = save.controls !== 'keys'; mouse.point = input.easy = simple(); mouse.hit = mouse.brush = false; document.body.classList.toggle('easy', simple()); document.body.classList.toggle('full', whole()); }
useControls();
let lostAt = 0; mouse.onLockLost = () => { if (!menuOpen && mode !== 'demo') { lostAt = performance.now(); screens.pause(); } };

// ---------------------------------------------------------------- renderer
const gl = new T.WebGLRenderer({ canvas: $<HTMLCanvasElement>('#gl'), antialias: true, powerPreference: 'high-performance' });
gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap;
const scene = new T.Scene(), cam = new T.PerspectiveCamera(40, 1, 0.1, 60), arena = buildArena(scene, gl), post = createPost(gl, scene, cam);
const resize = () => { gl.setPixelRatio(Math.min(devicePixelRatio, save.quality === 'high' ? 2 : 1)); gl.setSize(innerWidth, innerHeight, false); cam.aspect = innerWidth / innerHeight; cam.updateProjectionMatrix(); post.setQuality(save.quality); post.resize(innerWidth, innerHeight, gl.getPixelRatio()); };
addEventListener('resize', resize); resize();

const ballTex = (() => { const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d')!; g.fillStyle = '#fdfcf7'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#1b3f8c'; g.fillRect(40, 54, 52, 20); g.fillStyle = '#c2322b'; g.fillRect(170, 50, 36, 28); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; })();
const ball = new T.Mesh(new T.SphereGeometry(R, 24, 18), enhanceBall(new T.MeshStandardMaterial({ map: ballTex, roughness: 0.42, emissive: '#fff6e0', emissiveIntensity: 0.34 }))); ball.castShadow = true; scene.add(ball);
// Drawn for reading, not for scale: a dark rim lifts it off white lines and shirts, and a shadow straight below shows how high it is.
const rim = new T.Mesh(new T.SphereGeometry(R * 1.2, 20, 14), new T.MeshBasicMaterial({ color: '#0a1020', side: T.BackSide, transparent: true, opacity: 0.75, depthWrite: false })); ball.add(rim);
const spot = new T.Mesh(new T.CircleGeometry(1, 28), new T.MeshBasicMaterial({ color: '#02060f', transparent: true, opacity: 0, depthWrite: false })); spot.rotation.x = -Math.PI / 2; spot.renderOrder = 1; scene.add(spot); let ballSize = 1, veil = 1;
const TR = 30, trailPos = new Float32Array(TR * 6), trailCol = new Float32Array(TR * 8), trailGeo = new T.BufferGeometry();
trailGeo.setAttribute('position', new T.BufferAttribute(trailPos, 3)); trailGeo.setAttribute('color', new T.BufferAttribute(trailCol, 4)); { const i: number[] = []; for (let k = 0; k < TR - 1; k++) i.push(k * 2, k * 2 + 1, k * 2 + 2, k * 2 + 1, k * 2 + 3, k * 2 + 2); trailGeo.setIndex(i); }
const trail = new T.Mesh(trailGeo, createTrailMaterial()); trail.frustumCulled = false; scene.add(trail);
const pts: T.Vector3[] = [];
const ring = (r: number, w: number, c: string, o: number) => { const m = new T.Mesh(new T.RingGeometry(r - w, r, 40), new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.visible = false; scene.add(m); return m; };
const aimRing = ring(0.095, 0.017, '#f59331', 0.95), cueRing = ring(1, 0.09, '#f3ecdd', 0.8), landRing = ring(0.09, 0.016, '#f3ecdd', 0.85), marks = Array.from({ length: 6 }, () => { const m = new T.Mesh(new T.CircleGeometry(0.034, 20), new T.MeshBasicMaterial({ color: '#dfeaf2', transparent: true, opacity: 0, depthWrite: false })); m.rotation.x = -Math.PI / 2; scene.add(m); return m; });
let markI = 0;

// ---------------------------------------------------------------- game state
type Mode = 'demo' | 'match' | 'ladder' | 'drill';
let world: World, humans: { near: Human; far: Human | null }, mode: Mode = 'demo', paused = false, menuOpen = true, shown: ShotInfo | null = null;
let callT = 0, hold: Key | null = null, touched = false, squeak = 0, swinging = false, commit = 0, offAim = 0, wantToss = false; const aim = { x: 0, z: -0.95 };
const rnd = <X,>(a: X[]) => a[(Math.random() * a.length) | 0];

function begin(m: Mode, near: Profile, far: Profile, o: { bestOf?: number; drill?: Drill } = {}) {
  const old = humans; old?.near.root.removeFromParent(); old?.far?.root.removeFromParent();
  mode = m; paused = false; shown = null; hold = null; swinging = false; commit = 0; easy.reset(); full.reset(); aim.x = 0; aim.z = -0.95; pts.length = 0;
  world = new World({ near, far, human: m !== 'demo', bestOf: o.bestOf ?? 5, drill: o.drill ?? null }); world.style.near = m === 'demo' ? world.style.near : full.pick;
  humans = { near: new Human(near, 1), far: m === 'drill' ? null : new Human(far, -1) };
  scene.add(humans.near.root); if (humans.far) scene.add(humans.far.root);
  warm(); old?.near.dispose(); old?.far?.dispose(); last = performance.now(); // the old players go last, so the shaders they share are kept instead of built again
  applyAssist(); call('', '');
  $('#hud').classList.toggle('hidden', m === 'demo'); $('#read').innerHTML = ''; $('#incoming').classList.add('hidden');
  if (m !== 'demo') { closeMenu(); drawScore(); drawKeys(); audio.start(); mine = null; if (m !== 'drill') call(`Against ${esc(far.name)}`, tip(far), 3.2); }
}
/** Draw the player solid and see-through once, so the graphics card has built both before the first ball. Otherwise the game freezes for a second right then. */
function warm() { const c = CAMS[0]; cam.position.set(0, c[0], c[1]); cam.lookAt(0, c[2], -0.35); cam.updateMatrixWorld(); const seen = cueRing.visible; cueRing.visible = true; for (const o of [0.5, 1]) { humans.near.setOpacity(o); post.render(0); } cueRing.visible = seen; }
function applyAssist() { const I = world.near.intent, a = save.custom; if (mode === 'demo') return; I.auto = simple() ? 1 : whole() ? 0 : a.feet; I.help = whole() ? HELP : 0; I.stance = null; I.mercy = MERCY[save.level].miss; I.guard = simple() ? 0.45 : whole() ? 1 : 0.7; full.arc = 0; I.read = simple() ? 1 : a.read; I.steady = simple() ? MERCY[save.level].steady : a.steady; I.effort = null; I.free = null; world.near.frozen = null; }
const demo = () => { const a = rnd(OPPONENTS.slice(3)), b = rnd(OPPONENTS.slice(3).filter((x) => x !== a)); begin('demo', a, b); };

// ---------------------------------------------------------------- player control
let byKeys = false; const REACH = { x: 0.62, z0: -1.2, z1: -0.45 }; // the marker stops a little inside the lines, so pointing past them is safe
/** Simple controls: the marker sits under the cursor (or is pushed by the keys), a click hits, a right click plays it soft. */
function controlEasy(dt: number) {
  input.poll();
  const x = input.x, z = input.z, st = !!(x || z), click = mouse.pressed > 0, key = input.act; mouse.pressed = mouse.released = 0; mouse.dx = mouse.dy = 0;
  const skip = !!cuts.now; if (skip && ((st && !steering) || click || key)) cuts.stop(); steering = st;
  const was = byKeys; if (st || key) byKeys = true; if (mouse.moved || click) byKeys = false; mouse.moved = false; if (was !== byKeys) drawKeys();
  if (!byKeys && mouse.x + mouse.y > 0) {
    tmp.set((mouse.x / innerWidth) * 2 - 1, 1 - (mouse.y / innerHeight) * 2, 0.5).unproject(playCam).sub(playCam.position);
    if (tmp.y < -1e-3) { const k = (TABLE_Y - playCam.position.y) / tmp.y; aim.x = playCam.position.x + tmp.x * k; aim.z = playCam.position.z + tmp.z * k; } else aim.z = -9;
  } else { aim.x += x * dt * 1.6; aim.z += z * dt * 1.3; }
  aim.x = clamp(aim.x, -REACH.x, REACH.x); aim.z = clamp(aim.z, REACH.z0, REACH.z1);
  const press = skip ? null : click ? (mouse.soft ? 'soft' : 'hit') : key;
  if (press && world.phase === 'rally') touched = true;
  easy.update(world, dt, { press, held: mouse.held || input.acting, aimX: aim.x, aimZ: aim.z }, MERCY[save.level]); input.clear();
}
/** Full control: WASD runs, left button forehand, right button backhand, moving the mouse after the click is the brush, holding Space is the power. */
function controlFull(dt: number) {
  input.poll(); const x = input.x, z = input.z, st = !!(x || z), press = mouse.pressed > 0, now = performance.now(), skip = !!cuts.now, was = full.side; if (skip && ((st && !steering) || press || input.pressed.length)) cuts.stop(); steering = st; mouse.pressed = mouse.released = 0;
  // Until the click the mouse aims. After it, the same movement is the brush, so the target stays put.
  if (full.side || world.phase === 'toss') offAim = now + 220;
  if (now > offAim) { aim.x = clamp(aim.x + mouse.dx * 0.0017 * mouse.sens, -0.73, 0.73); aim.z = clamp(aim.z + mouse.dy * 0.0019 * mouse.sens, -1.3, -0.34); } mouse.dx = mouse.dy = 0;
  if (press && !skip && world.phase === 'rally') touched = true;
  full.update(world, dt, { press: press && !skip ? mouse.side : null, space: input.held('power') && !skip, mx: x, mz: z, aimX: aim.x, aimZ: aim.z, brush: mouse.readBrush() }, MERCY[save.level], save.custom.steady); if (full.side && !was && !press) mouse.fresh(); input.clear();
}
function control(dt: number) {
  if (whole()) { controlFull(dt); return; }
  if (simple()) { controlEasy(dt); return; }
  const a = world.near, I = a.intent, serving = world.server === 1 && (world.phase === 'ready' || world.phase === 'toss');
  input.poll();
  const x = input.x, z = input.z, st = !!(x || z); if (cuts.now && ((st && !steering) || input.pressed.length || mouse.pressed)) cuts.stop(); steering = st;
  I.mx = I.mz = 0; I.side = 0;
  // With no button down the mouse moves the target. The follow-through of a swing does not count.
  const now = performance.now(), press = mouse.pressed > 0, rel = mouse.released > 0; mouse.pressed = mouse.released = 0; if (world.phase !== 'ready') wantToss = false; if (mouse.held || rel) offAim = now + 160;
  if (now > offAim) { aim.x = clamp(aim.x + mouse.dx * 0.0017 * mouse.sens, -0.73, 0.73); aim.z = clamp(aim.z + mouse.dy * 0.0019 * mouse.sens, -1.32, -0.35); } mouse.dx = mouse.dy = 0;
  if (serving) {
    if (world.phase === 'ready') {
      I.mx = x;
      wantToss = press || (wantToss && mouse.held); // a press that comes a touch early still counts
      if (wantToss && world.time - world.phaseT > 0.25) { wantToss = false; world.startToss('push'); swinging = true; if (world.toss) { world.toss.swing = 0; world.toss.aimX = aim.x; } }
      else if (input.pressed.length && world.time - world.phaseT > 0.25) { hold = input.pressed[input.pressed.length - 1]; world.startToss(hold, input.side); input.released.length = 0; }
    } else if (world.toss) {
      const t = world.toss;
      if (swinging) {
        const s = mouse.serve(); t.key = s.key; t.swing = s.free.amount; t.aimX = clamp(aim.x + x * 0.3, -0.7, 0.7); t.aimZ = clamp(SERVES[s.key].z + (aim.z + 0.95) * 0.35, -1.28, -0.34); t.rev = Math.abs(s.free.side) > 0.1 && s.free.side * a.hand * SERVE_STYLES[t.style].break < 0;
        const y = world.ball.p.y, down = world.ball.v.y < 0;
        if (rel && !down) { t.release = world.time - 9; t.auto = 0.8; } // let go on the way up: the body times it
        else if (down && y < 0.99 && (s.free.settled || rel || (y < 0.94 && s.free.amount > 0.1) || y < 0.895)) { t.auto = s.free.amount < 0.03 ? 0.75 : s.free.early ? 0.7 : 0.96; t.release = world.time - 9; }
        input.clear(); return;
      }
      t.aimX = clamp(t.aimX + x * dt * 1.7, -0.7, 0.7); t.aimZ = clamp(t.aimZ + z * dt * 1.2, -1.29, -0.33);
      if (hold && input.released.includes(hold)) { world.releaseToss(); hold = null; }
    }
    input.clear(); return;
  }
  if (world.phase !== 'rally') { swinging = false; commit = 0; I.free = null; I.key = null; I.now = false; a.frozen = null; hold = null; if (world.phase === 'dead' || world.phase === 'ready') { I.mx = x; I.mz = z; } input.clear(); return; }
  const incoming = world.lastHitter === -1;
  if (press && !(a.swing && !a.swing.done)) { swinging = true; commit = 0; I.now = false; a.frozen = null; hold = null; touched = true; if (a.swing?.done) { a.swing = null; a.prepT = -1; } }
  if (swinging) {
    const over = { casual: 0.15, club: 0.35, pro: 0.6 }[save.level];
    if (!commit) I.free = mouse.free(over); else if (now - commit > 320 && I.free && !I.free.early) { I.free.early = true; I.free.pace *= 0.6; I.free.spin *= 0.6; I.free.amount *= 0.6; }
    I.key = mouse.brush && !mouse.hit ? 'loop' : commit ? I.key : 'drive'; I.aimX = aim.x; I.aimZ = aim.z; I.mx = x; I.mz = z;
    if (rel && !commit) { if (incoming && I.free && I.free.amount > 0.03) { commit = now; I.free.settled = true; I.now = true; } else if (!a.swing) { swinging = false; I.key = null; I.free = null; a.prepT = -1; } }
    if (a.swing?.done && !incoming) { swinging = false; commit = 0; I.key = null; I.free = null; I.now = false; }
    input.clear(); return;
  }
  I.free = null;
  for (const k of input.pressed) { if (a.swing && !a.swing.done) continue; if (!I.key) { I.aimX = 0; I.aimZ = -0.95; } I.key = k; hold = k; I.now = false; a.frozen = null; touched = true; if (a.swing?.done) { a.swing = null; a.prepT = -1; } }
  if (hold && input.released.includes(hold)) { if (incoming) { a.frozen = a.charge(world.time); I.now = true; } else { I.key = null; a.prepT = -1; } hold = null; }
  if (a.swing?.done && !incoming && I.key && !hold) { I.key = null; I.now = false; a.frozen = null; }
  if (I.key) { I.aimX = clamp(I.aimX + x * dt * 2.3, -0.73, 0.73); I.aimZ = clamp(I.aimZ + z * dt * 1.7, -1.32, -0.35); if (input.side) I.side = x || -a.hand * 0.8; }
  else { I.mx = x; I.mz = z; }
  input.clear();
}

// ---------------------------------------------------------------- HUD
const kmh = (v: number) => Math.round(v * 3.6);
function spinWords(top: number, side: number) {
  const a = Math.abs(top), s = Math.abs(side), w = (v: number) => (v > 65 ? 'Very heavy ' : v > 38 ? 'Heavy ' : v > 16 ? '' : 'Light ');
  if (a < 7 && s < 10) return 'No spin'; if (s > a * 1.2) return cap(`${w(s)}sidespin${a > 8 ? (top > 0 ? ' and top' : ' and back') : ''}`); return cap(w(a) + (top > 0 ? 'topspin' : 'backspin'));
}
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
function drawScore() {
  const w = world, el = $('#score');
  if (w.drill) { const d = w.drillStats; el.innerHTML = `<div class="row" style="grid-template-columns:6px 1fr 66px"><div class="chip" style="background:var(--ball)"></div><div class="nm">${w.drill.name}</div><div class="pt">${d.fed ? Math.round((100 * d.on) / Math.max(1, d.fed - (w.phase === 'rally' && !w.drill.serve ? 1 : 0))) : 0}%</div></div><div class="row" style="grid-template-columns:6px 1fr 66px"><div></div><div class="nm" style="font-size:18px">In a row (best ${d.best})</div><div class="gm">${d.streak}</div></div>`; return; }
  arena.setScore(w.points[0], w.points[1], w.games[0], w.games[1]);
  const row = (i: 0 | 1, p: Profile) => `<div class="row"><div class="chip" style="background:${p.shirt}"></div><div class="nm">${esc(p.name)}${(i === 0 ? 1 : -1) === w.server ? '<i title="serving"></i>' : ''}</div><div class="gm">${w.games[i]}</div><div class="pt">${w.points[i]}</div></div>`;
  const [a, b] = w.points, need = Math.floor(w.bestOf / 2), gp = (x: number, y: number) => x >= 10 && x > y;
  const note = a >= 10 && b >= 10 && a === b ? 'Deuce' : gp(a, b) ? (w.games[0] === need ? 'Match point' : 'Game point') : gp(b, a) ? (w.games[1] === need ? 'Match point' : 'Game point') : '';
  el.innerHTML = row(0, w.near.prof) + row(1, w.far.prof) + (note ? `<div id="note">${note}</div>` : '');
}
function drawKeys() { keyMode = picked = ''; if (whole()) { $('#keys').innerHTML = [['', runKeys().main, 'Run'], ['F', k('hit'), 'Forehand'], ['P', k('power'), 'Power'], ['B', k('brush'), 'Backhand'], ['', 'Mouse', 'Aim'], ['S', 'Swipe', 'Spin'], ['L', k('low'), 'Low ball'], ['H', k('high'), 'High ball']].map(([a, k, l]) => `<div data-a="${a}"><kbd>${k}</kbd><span>${l}</span></div>`).join(''); return; } if (simple()) { $('#keys').innerHTML = [['', byKeys ? runKeys().main : 'Point', 'Aim'], ['hit', k('hit', byKeys ? 'key' : 'mouse'), 'Hit'], ['', 'Hold', 'Hit harder'], ['soft', k('brush', byKeys ? 'key' : 'mouse'), 'Soft shot']].map(([a, k, l]) => `<div data-a="${a}"><kbd>${k}</kbd><span>${l}</span></div>`).join(''); return; } $('#keys').innerHTML = (save.controls === 'swing' ? `<div><kbd>${esc(k('hit'))}</kbd><span>Hit</span></div><div><kbd>${esc(k('brush'))}</kbd><span>Brush</span></div>` : '') + (['drive', 'loop', 'push', 'smash', 'block', 'lob'] as const).map((s) => `<div data-k="${s}"><kbd>${esc(k(s))}</kbd><span></span></div>`).join(''); }
let keyMode = '';
function updateKeys() {
  if (whole()) { const on: Record<string, boolean> = { F: full.side === 'F', B: full.side === 'B', P: full.charging, S: !!full.side && full.brush.amount > 0.03, L: full.arc < 0, H: full.arc > 0 }, id = `full${on.F}${on.B}${on.P}${on.S}${full.arc}`; if (id !== keyMode) { keyMode = id; document.querySelectorAll<HTMLElement>('#keys div[data-a]').forEach((d) => d.classList.toggle('on', !!on[d.dataset.a!])); } return; }
  if (simple()) { const id = `easy${easy.act}`; if (id !== keyMode) { keyMode = id; document.querySelectorAll<HTMLElement>('#keys div[data-a]').forEach((d) => d.classList.toggle('on', !!easy.act && d.dataset.a === easy.act)); } return; }
  const sv = world.server === 1 && (world.phase === 'ready' || world.phase === 'toss'), k = world.near.intent.key ?? (world.phase === 'toss' && sv ? world.toss?.key : null), id = `${sv}${k}`;
  if (id === keyMode) return; keyMode = id;
  document.querySelectorAll<HTMLElement>('#keys div[data-k]').forEach((d) => { const q = d.dataset.k as Key; d.classList.toggle('on', q === k); d.querySelector('span')!.textContent = sv ? SERVES[q].label : STROKES[q].label; });
}
function call(big: string, small: string, t = 1.5) { $('#call').innerHTML = big ? `<b>${big}</b><span>${small}</span>` : ''; $('#call').style.opacity = big ? '1' : '0'; callT = t; }
function showShot(i: ShotInfo) {
  shown = i; if (i.label === 'Feed') return;
  $('#read').innerHTML = `<div class="who">${esc(i.by > 0 ? world.near.prof.name : world.far.prof.name)}, ${i.label.toLowerCase()}</div><div class="big">${kmh(i.speed)}<small>km/h</small></div><div class="sub">${Math.round(Math.hypot(i.top, i.side))} rev/s ${spinWords(i.top, i.side).toLowerCase().replace(/^(very heavy|heavy|light) /, '')}</div>${i.by > 0 && !i.serve && i.free && !whole() ? `<div class="who">${i.free.early ? 'Swung early' : i.free.amount < 0.03 ? 'No swipe, blocked' : `Swing ${Math.round(i.free.amount * 100)}%`}</div>` : ''}${i.by > 0 && !simple() ? `<div class="who">${i.timing}${i.q < 0.5 ? ', stretched' : ''}</div>` : ''}`;
}
let mine: ShotInfo | null = null; // the player's last shot in this point
/** What to try against an opponent. Simple controls have no spin to choose, so they get their own words. */
const tip = (p: Profile) => { const w: Weak = WEAK[p.id] ?? 'none'; return simple() && (w === 'spin' || w === 'short' || w === 'none') ? 'Mix soft shots with hard ones' : TIP[w]; };
/** Advice in the words of the controls in use: not everyone swipes. */
const plain = (n: string) => {
  if (whole()) return n;
  const m: [string, string][] = simple() ? [['Get there sooner, or play it high.', 'Play one soft to get back in.'], ['Play it high to get back in, or block it.', 'Play one soft to get back in.'], ['Change the spin, the side or the height.', 'Aim somewhere else, or play it soft.'], [/Swipe up.*|Block it, or.*/.exec(n)?.[0] ?? '-', 'Play it soft.']]
    : [['Swipe up to lift it.', 'Loop it, or push it.'], ['Swipe up or block it.', 'Loop it or block it.'], ['Swipe up, or take power off.', 'Loop it instead.'], ['or play it high.', 'or lob it.'], ['Play it high to get back in', 'Lob it to get back in'], ['the side or the height.', 'the side or the stroke.']];
  for (const [a, b] of m) n = n.replace(a, b); return n;
};
/** Why the other side cracked, so a good idea can be used again. */
const BROKE: Record<string, string> = { spin: 'They misread the spin.', wide: 'You moved them too far.', pace: 'Too fast for them.', short: 'You pulled them in and out.', backhand: 'You found their backhand.' };
function coachFull(l: ShotInfo | null, reason: string): string {
  if (l && l.by > 0 && !l.serve && l.good === false && l.note) return l.note;
  if (reason === 'missed' || !l || l.by < 0) return touched ? 'Out of reach. Get your feet there first, then swing.' : `No swing. ${cap(kk('hit'))} is forehand, ${kk('brush')} is backhand.`;
  if (l.serve) return reason === 'net' ? 'Serve into the net. Less spin, or aim deeper.' : `Serve missed. Hold ${kk('power')} for less time, or aim nearer the middle.`;
  const side = l.stance === 'F' ? 'forehand' : 'backhand', other = l.stance === 'F' ? 'backhand' : 'forehand', f = l.free;
  if (l.q < 0.45) return `Cramped or stretched for that ${side}. Move your feet, or play the ${other}.`;
  if (reason === 'net') return l.inTop < -14 && (f?.spin ?? 0) < 0.3 ? 'That ball had heavy backspin. Swipe up to lift it.' : 'Clipped low. Swipe up a little more, or aim deeper.';
  if (reason === 'long') return l.inTop > 14 && (f?.spin ?? 0) < -0.1 ? 'Cutting under topspin pops it up. Swipe up instead.' : (f?.pace ?? 0) > 0.7 ? `Too hard. Let go of ${kk('power')} sooner.` : 'Too deep. Aim shorter or add topspin.';
  if (reason === 'wide') return Math.abs(l.side) > 14 ? 'Your sidespin carried it wide. Aim against the curve.' : 'Aimed too close to the side line.';
  return 'Buried it into your own side.';
}
function coachEasy(l: ShotInfo | null, reason: string): string {
  if (reason === 'missed' || !l || l.by < 0) return touched ? 'Too far away to reach.' : `${hitWord()} when the ball comes over the net.`;
  if (l.serve) return 'Serve missed. Aim nearer the middle.';
  if (l.q < 0.45) return 'You were at full stretch.';
  if (easy.power > 0.75 && easy.act !== 'soft') return 'Too much power. Let go sooner.';
  if (l.charge < 0.65) return `${byKeys ? 'Pressed' : 'Clicked'} late. Do it as the ball crosses the net.`;
  return reason === 'net' ? 'Just clipped it. Aim a little deeper.' : reason === 'long' ? 'A little deep. Aim nearer the net.' : reason === 'wide' ? 'Aim further from the side line.' : 'That one got away.';
}
/** Simple controls: "Click" for the mouse, "Press Space" for a key. */
const hitWord = () => { const n = k('hit', byKeys ? 'key' : 'mouse'); return n === 'Left click' ? 'Click' : / click$/.test(n) ? n : `Press ${n}`; };
/** Say what actually went wrong, from the contact data. */
function coach(l: ShotInfo | null, reason: string): string {
  if (whole()) return coachFull(l, reason); if (l && l.by > 0 && !l.serve && l.good === false && l.note) return plain(l.note); if (simple()) return coachEasy(l, reason);
  if (reason === 'missed' || !l || l.by < 0) return touched ? 'Out of reach. Get there first, then swing.' : 'No stroke played. Press one as the ball comes over.';
  if (l.serve) return l.q < 0.6 ? 'Mistimed serve. Let go as the ball drops to net height.' : 'Serve missed. Aim a little less extreme.';
  const s = l.stroke, flat = s === 'drive' || s === 'flick' || s === 'smash';
  if (l.q < 0.45) return 'You were reaching for it. Move earlier.';
  if (reason === 'net') { if (flat && l.inTop < -14) return `A ${STROKES[s].label.toLowerCase()} will not lift that much backspin. Loop it or push it.`; if (l.charge < 0.35) return 'Late swing. Start the stroke sooner.'; if (l.read < 1 && l.inTop < -10) return 'More backspin than you allowed for. Aim deeper.'; if (s === 'smash' && l.height < 1.05) return 'Too low to smash.'; return 'Clipped low. Aim a little deeper.'; }
  if (reason === 'long') { if ((s === 'push' || s === 'chop') && l.inTop > 14) return 'Pushing topspin pops it up. Block or drive it instead.'; if (l.read < 1 && l.inTop > 25) return 'The topspin kicked off your rubber. Aim shorter.'; if (l.charge < 0.35) return 'Rushed contact. Start the stroke sooner.'; return 'Too deep. Aim shorter, or hold for less time.'; }
  if (reason === 'wide') return Math.abs(l.inSide) > 14 ? 'The sidespin carried it wide. Aim against the curve.' : 'Aimed too close to the side line.';
  return 'Buried it into your own side.';
}
const WHY: Record<string, string> = { net: 'Into the net', long: 'Long', wide: 'Wide', own: 'Own side', fault: 'Serve fault', ace: 'Ace', winner: 'Winner', missed: 'Missed', toss: 'Fault' };
const NUM = ['love', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

let umpire: Umpire | null = null, won: 1 | -1 = 1;
const cuts = new Closeups(); let cutting = false, hints = 3, steering = false;
const say = (t: string) => { audio.say(t); umpire?.face.talk(0.35 + t.length * 0.055); };

function handle(e: GameEvent) {
  const pan = (x: number) => clamp(x / 2.2, -0.8, 0.8), live = mode !== 'demo' || !menuOpen;
  switch (e.type) {
    case 'hit': if (live) audio.hit(e.info.speed, Math.hypot(e.info.top, e.info.side), pan(e.info.p.x), e.info.by < 0); if (mode === 'demo') return; showShot(e.info);
      if (e.info.by > 0) mine = e.info; else if (e.info.serve) mine = null;
      if (save.custom.spin && !e.info.serve && !world.drill) { // say what the choice was worth while there is still time to use it
        if (e.info.by > 0 && (e.info.clean ?? 1) < 0.72 && e.info.note) call('Weak ball', plain(e.info.note), 1.7); else if (e.info.by < 0 && (e.info.clean ?? 1) < 0.6) call('Attack this one', simple() ? 'Hold for power, aim away from them' : 'Hit it hard, away from them', 1.3); }
      if (e.info.by < 0) { touched = !!world.near.intent.key; if (save.custom.spin && !simple()) { const t = e.info.top, el = $('#incoming'); el.classList.remove('hidden'); el.innerHTML = `${spinWords(t, e.info.side)}<em>${whole() ? (t < -8 ? 'Swipe up hard, or cut under it' : t > 45 ? 'Keep it soft, or swipe up' : t > 8 ? 'Swipe up, or hit through it' : 'Hit through it') : t < -8 ? 'Loop or push' : t > 45 ? 'Block, or loop if set' : t > 8 ? 'Drive, loop or block' : 'Drive or loop'}</em>`; } } else $('#incoming').classList.add('hidden'); break;
    case 'bounce': { if (live) audio.bounce(e.vn, pan(e.p.x), e.p.z < 0, e.edge); const m = marks[markI++ % marks.length]; m.position.set(e.p.x, TABLE_Y + 0.0015 + (markI % 6) * 1e-4, e.p.z); (m.material as T.MeshBasicMaterial).opacity = 0.6; if (e.edge && mode !== 'demo') call('Edge', '', 0.8); break; }
    case 'net': arena.shake = Math.min(1, e.speed / 9); if (live) audio.net(e.speed, e.cord); break;
    case 'floor': if (live) audio.floor(e.vn, pan(e.p.x)); break;
    case 'whiff': if (mode !== 'demo' && e.side > 0) call('Missed it', 'Too far from the ball.', 1); break;
    case 'let': if (mode !== 'demo') { call('Let', 'Net on the serve. Play it again.'); say('Let'); } break;
    case 'ready': if (!world.drill) umpire?.signal(world.server, 'serve'); $('#incoming').classList.add('hidden'); if (mode !== 'demo') { drawScore(); } break;
    case 'drill': drawScore(); if (e.good) { call(world.drill!.serve ? 'Good serve' : 'In', shown ? `${kmh(shown.speed)} km/h, ${Math.round(Math.hypot(shown.top, shown.side))} rev/s` : '', 0.8); } else call(WHY[e.reason], coach(world.lastShot, e.reason), 1.7); break;
    case 'point': {
      const v = clamp(0.25 + e.rally * 0.07 + (e.reason === 'winner' ? 0.25 : 0), 0, 1); umpire?.signal(e.to, 'point'); humans.near.face.feel(e.to > 0 ? 'win' : 'lose', v + 0.15); humans.far?.face.feel(e.to < 0 ? 'win' : 'lose', v + 0.15); arena.excite(v); won = e.to; if (mode === 'demo') return; cuts.start({ kind: 'point', to: e.to, reason: e.reason, rally: e.rally }, save.cuts, save.custom.speed); audio.cheer(v); drawScore();
      const clean = e.reason === 'winner' || e.reason === 'ace';
      call(clean ? (won > 0 ? WHY[e.reason] : e.reason === 'ace' ? 'Ace against you' : 'Beaten') : WHY[e.reason], won > 0 ? (mine && !mine.serve ? BROKE[world.far.intent.beaten] : '') || `Point to ${esc(world.near.prof.name)}` : clean && touched && mine && mine.good === false && mine.note ? `Your shot before it was weak. ${plain(mine.note)}` : clean ? coach(null, 'missed') : coach(e.last, e.reason), won > 0 ? 1.7 : 2.6);
      const [a, b] = world.points, s = world.server > 0 ? [a, b] : [b, a]; if (Math.max(a, b) < 11 || Math.abs(a - b) < 2) say(a === b && a >= 10 ? 'Deuce' : a === b ? `${NUM[a] ?? a} all` : `${NUM[s[0]] ?? s[0]}, ${NUM[s[1]] ?? s[1]}`); break; }
    case 'game': if (mode !== 'demo') { cuts.start({ kind: 'game', to: e.to, reason: '', rally: 0 }, save.cuts, save.custom.speed); call(e.to > 0 ? 'Your game' : `Game, ${esc(world.far.prof.name)}`, `Games ${world.games[0]} to ${world.games[1]}`, 2.4); audio.cheer(1); say('Game'); } break;
    case 'match': if (mode === 'demo') { setTimeout(() => { if (mode === 'demo') demo(); }, 1500); return; }
      cuts.start({ kind: 'match', to: e.to, reason: '', rally: 0 }, save.cuts, save.custom.speed); drawScore(); audio.cheer(1); arena.excite(1); if (mode === 'ladder' && e.to > 0) { const i = OPPONENTS.findIndex((o) => o.id === world.far.prof.id); if (i === save.ladder) { save.ladder++; store(); } }
      call(e.to > 0 ? 'You win the match' : `${esc(world.far.prof.name)} wins`, '', 9); setTimeout(() => { if (world.phase === 'over' && mode !== 'demo') { call('', ''); screens.result(); } }, 2200); break;
  }
}

let faded = 0;
/** Which way and how hard the ball is being brushed, drawn on a ball: a dot above centre is topspin, below is backspin. */
function drawSpin() {
  const el = $('#spin'), live = !!full.side && !cuts.now, b = full.brush; if (live) faded = performance.now() + 900; el.style.opacity = live || performance.now() < faded ? '1' : '0'; if (!live) return;
  const dx = b.side * 34, dy = -b.spin * 34, l = Math.hypot(dx, dy); (el.querySelector('i') as HTMLElement).style.transform = `translate(${dx}px, ${dy}px)`; (el.querySelector('u') as HTMLElement).style.cssText = `width:${l}px;transform:rotate(${Math.atan2(dy, dx)}rad)`;
  el.querySelector('span')!.textContent = b.amount < 0.03 ? 'Flat' : Math.abs(b.side) > Math.abs(b.spin) * 1.2 ? (Math.abs(b.spin) > 0.12 ? (b.spin > 0 ? 'Side and top' : 'Side and back') : 'Sidespin') : (Math.abs(b.side) > 0.12 ? (b.spin > 0 ? 'Top and side' : 'Back and side') : b.spin > 0 ? 'Topspin' : 'Backspin') + (full.lift > 0 ? ', high' : full.lift < 0 ? ', low' : '');
}
let picked = '';
/** The four serves, shown while it is your turn to serve. One key each. */
function drawServes(on: boolean) {
  const el = $('#serves'), id = on ? world.style.near : ''; if (id === picked) return; picked = id; el.classList.toggle('hidden', !on); if (on) el.innerHTML = STYLES.map((s, i) => `<div class="${s === id ? 'on' : ''}"><kbd>${esc(k(`serve${i + 1}` as Action))}</kbd><b>${SERVE_STYLES[s].label}</b><small>${hint(s)}</small></div>`).join('');
}
const hint = (s: (typeof STYLES)[number]) => (save.hand > 0 ? SERVE_STYLES[s].hint : SERVE_STYLES[s].hint.replace(/left|right/, (d) => (d === 'left' ? 'right' : 'left')));
const mineHigh = () => (world.near.plan?.p.y ?? 0) > 1.12;
function updateBar() {
  const el = $('#bar'), a = world.near, T0 = world.toss, lab = el.querySelector('.lab') as HTMLElement, fill = el.querySelector('.fill') as HTMLElement, sweet = el.querySelector('.sweet') as HTMLElement;
  const wait = world.server === 1 && world.phase === 'ready' && !(world.drill && !world.drill.serve);
  el.style.visibility = wait || (T0 && world.server === 1) || a.intent.key ? 'visible' : 'hidden';
  (el.querySelector('.track') as HTMLElement).style.visibility = wait ? 'hidden' : 'inherit';
  drawServes(wait && !cuts.now);
  if (whole()) {
    drawSpin(); const on = !!full.side, coming = world.phase === 'rally' && world.lastHitter === -1; el.style.visibility = wait || on || coming || full.fill > 0 ? 'visible' : 'hidden'; (el.querySelector('.track') as HTMLElement).style.visibility = 'inherit';
    lab.textContent = full.fill > 0.72 ? (mineHigh() ? 'Full power' : 'Full power, best on a high ball') : wait ? `Your serve. Hold ${kk('power')} for power, ${kk('hit')} to toss` : world.phase === 'toss' && full.brush.amount < 0.03 ? 'Swipe now to spin it' : full.fill > 0 ? 'Power' : `Hold ${kk('power')} for power`; fill.style.width = `${full.fill * 100}%`; sweet.style.cssText = 'left:72%;width:28%'; return;
  }
  if (simple()) {
    const coming = world.phase === 'rally' && world.lastHitter === -1, on = !!easy.act && (coming || !!T0), w1 = hitWord();
    el.style.visibility = wait || on || (coming && save.level === 'casual') ? 'visible' : 'hidden'; (el.querySelector('.track') as HTMLElement).style.visibility = on && easy.act === 'hit' ? 'inherit' : 'hidden';
    lab.textContent = wait ? `Your serve. ${w1} to start` : on ? (easy.act === 'soft' ? 'Soft shot' : easy.power > 0.75 ? 'Full power, risky' : 'Hold for more power') : `${w1} to hit it back`;
    fill.style.width = `${easy.power * 100}%`; sweet.style.cssText = 'left:75%;width:25%'; return;
  }
  if (wait) { lab.textContent = mouse.used || (save.controls === 'swing' && !input.touched) ? `Your serve. Hold ${kk('hit')} to toss, swipe as it drops.` : 'Your serve. Hold a stroke key to toss, let go to hit.'; return; }
  if (swinging) { const s = clamp((mouse.swipe().v - 260) / 3140, 0, 1), f = commit && a.intent.free ? a.intent.free.amount : s; lab.textContent = T0 ? `${SERVES[T0.key].label}. Up for topspin, down for backspin, across for side` : mouse.hit && mouse.brush ? 'Power loop' : mouse.brush ? 'Brush: up lifts, down cuts, across curves' : 'Hit: swipe through the ball'; fill.style.width = `${f * 100}%`; sweet.style.cssText = 'left:55%;width:25%'; return; }
  if (T0 && world.server === 1) { const u = (world.time - T0.t0) / 0.72; lab.textContent = `${T0.rev ? 'Reverse ' + SERVES[T0.key].label.toLowerCase() : SERVES[T0.key].label}, ${SERVES[T0.key].hint}`; fill.style.width = `${clamp(u, 0, 1) * 100}%`; sweet.style.cssText = 'left:83%;width:10%'; return; }
  if (a.intent.key) { const c = a.charge(world.time), st = a.plan ? a.resolve(a.intent.key, a.plan.p, a.plan.w, a.plan.v) : a.intent.key; lab.textContent = STROKES[st].label + (a.intent.side ? ' with sidespin' : ''); fill.style.width = `${c * 100}%`; sweet.style.cssText = 'width:0'; }
}

// ---------------------------------------------------------------- menus
const panel = $('#panel');
function openMenu() { mouse.unlock(); menuOpen = true; $('#menu').classList.remove('hidden'); document.body.classList.add('menu'); }
function closeMenu() { menuOpen = false; $('#menu').classList.add('hidden'); document.body.classList.remove('menu'); (document.activeElement as HTMLElement)?.blur(); if (mouse.enabled) mouse.lock(); }
const html = (s: string) => { stopListen?.(); openMenu(); panel.innerHTML = s; panel.scrollTop = 0; panel.querySelectorAll<HTMLElement>('[data-go]').forEach((b) => b.addEventListener('click', () => { audio.start(); (screens as any)[b.dataset.go!](); })); };
const on = (s: string, f: (e: HTMLElement) => void) => panel.querySelectorAll<HTMLElement>(s).forEach((b) => b.addEventListener('click', () => f(b)));
const seg = (id: string, o: [string, string][], v: string) => `<div class="seg" role="group">${o.map(([k, l]) => `<button data-seg="${id}" data-v="${k}" class="${k === v ? 'on' : ''}" aria-pressed="${k === v}">${l}</button>`).join('')}</div>`;
const segs = (f: (id: string, v: string) => void, again: () => void) => on('[data-seg]', (b) => { f(b.dataset.seg!, b.dataset.v!); store(); const y = panel.scrollTop; again(); panel.scrollTop = y; });
const rating = (p: Profile) => Math.round((p.power + p.spin + p.fh + p.bh + p.touch + p.serve + p.speed + p.react + p.steady + p.read) / 10);
const EASY_NOTE: Record<Level, string> = { casual: 'Slower ball. Late clicks are forgiven.', club: 'Near full speed. Late clicks and hard hits miss more.', pro: 'Real speed, no aim marker, and no help with your timing.' };
const EASY_DRILL: Record<string, string> = { fh: 'Easy balls, always to the same spot. Start here.', bh: 'Quicker balls to your other side. Click early.', lift: 'Slow balls with heavy backspin.', short: 'Short balls near the net. Try soft shots.', switch: 'Left, right, left. Keep up.', smash: 'High balls. Click to smash them.', mixed: 'You never know what comes next.', serve: 'Aim and click. No opponent.' };
const controlSeg = () => `<div class="field"><label>Controls<small>${{ full: 'You run, choose the side, brush the spin and hold a key for power.', easy: 'Point, then click. The game picks the stroke.', swing: 'Swipe the mouse to swing, or press a key for each stroke.', keys: 'A key for each stroke. No mouse.' }[save.controls]}</small></label>${seg('controls', [['full', 'Full'], ['easy', 'Simple'], ['swing', 'Swipe'], ['keys', 'Stroke keys']], save.controls)}</div>`;
const setControls = (v: Controls) => { save.controls = v; useControls(); easy.reset(); full.reset(); $('#spin').style.opacity = '0'; swinging = false; commit = 0; hold = null; if (world) { world.near.intent.key = null; applyAssist(); } drawKeys(); };
const FULL_NOTE: Record<string, string> = { casual: 'Slower ball, and your racket corrects for their spin.', club: 'Near full speed. Heavy spin still bites.', pro: 'Real speed. You read the spin yourself, with no markers.' };
const levelSeg = () => `<div class="field"><label>Realism<small>${simple() ? EASY_NOTE[save.level] : whole() ? FULL_NOTE[save.level] : LEVELS[save.level].note}</small></label>${seg('level', [['casual', 'Casual'], ['club', 'Club'], ['pro', 'Pro']], save.level)}</div>`;
const bestSeg = () => `<div class="field"><label>Match length</label>${seg('best', [['1', '1 game'], ['3', 'Best of 3'], ['5', '5'], ['7', '7']], String(save.bestOf))}</div>`;
const common = (id: string, v: string) => { if (id === 'level') setLevel(v as Level); if (id === 'controls') setControls(v as Controls); if (id === 'best') save.bestOf = +v; };
let from: 'main' | 'pause' = 'main';

const ROW: Record<Action, string> = { up: 'Forward', left: 'Left', down: 'Back', right: 'Right', hit: 'Forehand', brush: 'Backhand', power: 'Power (hold)', low: 'Low ball', high: 'High ball', drive: 'Drive', loop: 'Loop', push: 'Push', smash: 'Smash', block: 'Block', lob: 'Lob', side: 'Sidespin (hold)', serve1: SERVE_STYLES[STYLES[0]].label, serve2: SERVE_STYLES[STYLES[1]].label, serve3: SERVE_STYLES[STYLES[2]].label, serve4: SERVE_STYLES[STYLES[3]].label, cam: 'Change camera', mute: 'Mute' };
/** The two swing buttons mean something else in each way of playing. */
const rowName = (a: Action) => (a === 'hit' && !whole() ? 'Hit' : a === 'brush' && !whole() ? (simple() ? 'Soft shot' : 'Brush') : ROW[a]);
let stopListen: (() => void) | null = null;
/** Wait for the next key or mouse button. Nothing else in the game or the page sees it. */
function listen(el: HTMLElement, got: (code: string) => void, say: (s: string) => void) {
  stopListen?.(); const text = el.textContent; el.classList.add('wait'); el.textContent = 'Press a key'; say('Press a key or click here. Esc cancels, Delete clears.');
  const eat = (e: Event) => { e.preventDefault(); e.stopImmediatePropagation(); }, T = ['keydown', 'mousedown', 'contextmenu'] as const;
  const stop = () => { stopListen = null; T.forEach((t) => removeEventListener(t, h, true)); if (el.isConnected) { el.classList.remove('wait'); el.textContent = text; say(''); } };
  const take = (code: string) => { stop(); const quiet = (e: Event) => { if (code.startsWith('Mouse') || e.type === 'keyup' || (e as MouseEvent).detail === 0) eat(e); }, U = ['keyup', 'mouseup', 'click', 'auxclick', 'contextmenu'] as const; U.forEach((t) => addEventListener(t, quiet, true)); setTimeout(() => U.forEach((t) => removeEventListener(t, quiet, true)), 350); got(code); };
  const h = (e: Event) => {
    if (e.type === 'contextmenu') { eat(e); return; }
    if (e instanceof MouseEvent) { if (e.button === 0 && !el.contains(e.target as Node)) { stop(); return; } /* a left click elsewhere means never mind */ eat(e); take('Mouse' + e.button); return; }
    const q = e as KeyboardEvent; eat(q); if (q.repeat) return;
    if (q.code === 'Escape') stop(); else if (q.code === 'Delete' || q.code === 'Backspace') take(''); else if (allowed(q.code)) take(q.code); else say(`The browser needs ${q.key || 'that key'} for itself. Try another one.`);
  };
  T.forEach((t) => addEventListener(t, h, true)); stopListen = stop;
}

const screens = {
  main() {
    from = 'main'; if (mode !== 'demo') demo();
    html(`<h1>Second<br>Bounce</h1><p style="margin-top:14px">Table tennis with real spin. What comes off your rubber depends on what went into it.</p><div class="nav">
      <button data-go="match">Play a match<span>Pick an opponent</span></button><button data-go="ladder">Ladder<span>${save.ladder >= OPPONENTS.length ? 'Champion' : `${save.ladder} of ${OPPONENTS.length} beaten`}</span></button><button data-go="train">Training<span>Ball robot and serves</span></button>
      <button data-go="you">Your player<span>${esc(RUBBERS[save.fh].name)}</span></button><button data-go="help">How to play<span>Start here</span></button><button data-go="settings">Settings<span>${LEVELS[save.level].name}</span></button></div>`);
  },
  match() {
    html(`<button class="back" data-go="main">Back</button><h2>Play a match</h2><div class="list">${OPPONENTS.map((p) => `<button class="opp ${p.id === save.opp ? 'sel' : ''}" data-id="${p.id}"><i class="c" style="background:${p.shirt}"></i><span><b>${p.name}</b><small>${p.tag}. ${p.blurb}</small><small class="tip">${tip(p)}</small></span><span class="lv">${rating(p)}</span></button>`).join('')}</div>${bestSeg()}${levelSeg()}<button class="go" id="go">Start match</button>`);
    on('.opp', (b) => { save.opp = b.dataset.id!; store(); const y = panel.scrollTop; screens.match(); panel.scrollTop = y; }); segs(common, screens.match);
    on('#go', () => begin('match', hero(false), OPPONENTS.find((o) => o.id === save.opp)!, { bestOf: save.bestOf }));
  },
  ladder() {
    const n = save.ladder, nx = OPPONENTS[Math.min(n, OPPONENTS.length - 1)];
    html(`<button class="back" data-go="main">Back</button><h2>Ladder</h2><p>${n >= OPPONENTS.length ? 'You beat everyone. Defend it as often as you like.' : `You are rated ${46 + n * 7}. Each win raises every part of your game.`}</p><div class="list">${OPPONENTS.map((p, i) => `<div class="opp ${i === n ? 'sel' : i > n ? 'lock' : ''}" style="cursor:default"><i class="c" style="background:${p.shirt}"></i><span><b>${p.name}</b><small>${i < n ? 'Beaten' : p.tag}${i === n ? `. ${tip(p)}` : ''}</small></span><span class="lv">${rating(p)}</span></div>`).reverse().join('')}</div>${bestSeg()}${levelSeg()}<button class="go" id="go">Play ${nx.name}</button>`);
    segs(common, screens.ladder); on('#go', () => begin('ladder', hero(true), nx, { bestOf: save.bestOf }));
  },
  train() {
    html(`<button class="back" data-go="main">Back</button><h2>Training</h2><div class="list">${DRILLS.map((d) => `<button class="opp" data-d="${d.id}"><i class="c" style="background:var(--table)"></i><span><b>${d.name}</b><small>${simple() ? EASY_DRILL[d.id] ?? d.note : d.note}</small></span><span></span></button>`).join('')}</div>${levelSeg()}`);
    segs(common, screens.train); on('[data-d]', (b) => begin('drill', hero(false), HERO, { drill: DRILLS.find((d) => d.id === b.dataset.d)! }));
  },
  you() {
    const pick = (id: string, v: string) => `<select id="${id}">${Object.values(RUBBERS).map((r) => `<option value="${r.id}" ${r.id === v ? 'selected' : ''}>${r.name}</option>`).join('')}</select>`;
    html(`<button class="back" data-go="main">Back</button><h2>Your player</h2><div style="margin-top:12px"><div class="field"><label for="nm">Name</label><input id="nm" type="text" maxlength="16" value="${esc(save.name)}"></div>
      <div class="field"><label>Playing hand</label>${seg('hand', [['1', 'Right'], ['-1', 'Left']], String(save.hand))}</div>
      <div class="field"><label for="fh">Forehand rubber<small>${RUBBERS[save.fh].note}</small></label>${pick('fh', save.fh)}</div><div class="field"><label for="bh">Backhand rubber<small>${RUBBERS[save.bh].note}</small></label>${pick('bh', save.bh)}</div>
      <div class="field"><label for="sh">Shirt</label><input id="sh" type="color" value="${save.shirt}"></div></div>`);
    segs((_i, v) => { save.hand = +v as 1 | -1; }, screens.you);
    ($('#nm') as HTMLInputElement).oninput = (e) => { save.name = (e.target as HTMLInputElement).value; store(); }; ($('#sh') as HTMLInputElement).oninput = (e) => { save.shirt = (e.target as HTMLInputElement).value; store(); };
    ($('#fh') as HTMLSelectElement).onchange = (e) => { save.fh = (e.target as HTMLSelectElement).value; store(); screens.you(); }; ($('#bh') as HTMLSelectElement).onchange = (e) => { save.bh = (e.target as HTMLSelectElement).value; store(); screens.you(); };
  },
  settings() {
    const c = save.custom, sl = (id: string, l: string, n: string, v: number, a: number, b: number) => `<div class="field"><label for="${id}">${l}<small>${n}</small></label><input type="range" id="${id}" min="${a}" max="${b}" value="${Math.round(v * 100)}"></div>`, yn = (id: string, l: string, n: string, v: boolean) => `<div class="field"><label>${l}<small>${n}</small></label>${seg(id, [['1', 'On'], ['', 'Off']], v ? '1' : '')}</div>`;
    html(`<button class="back" id="bk">Back</button><h2>Settings</h2>${controlSeg()}<div class="field"><label>Keys and buttons<small>Put any action on the key or mouse button you like</small></label><div class="seg"><button data-go="keys">Change keys</button></div></div>${levelSeg()}
      ${sl('speed', 'Game speed', `<output>${Math.round(c.speed * 100)}</output>% of real time`, c.speed, 50, 100)}${simple() || whole() ? '' : `<div class="field"><label>Footwork</label>${seg('feet', [['1', 'Auto'], ['0.8', 'Assisted'], ['0', 'Manual']], String(c.feet))}</div>`}
      ${simple() ? yn('aim', 'Aim marker', '', c.aim) : `${sl('spinread', 'Spin help', `Your player corrects for <output>${Math.round(c.read * 100)}</output>% of the spin`, c.read, 40, 100)}${yn('aim', 'Aim marker', '', c.aim)}${yn('spin', 'Spin call and coloured trail', 'Red is topspin, blue is backspin', c.spin)}${yn('land', 'Landing marker', 'Shows where their ball will bounce', c.land)}`}
      ${save.controls !== 'swing' && !whole() ? '' : sl('sens', 'Mouse sensitivity', '<output>' + Math.round(save.sens * 100) + '</output>%', save.sens, 40, 250)}
      <div class="field"><label>Camera<small>${esc(cap(kk('cam')))} switches it in play</small></label>${seg('cam', [['0', 'Behind'], ['1', 'High'], ['2', 'Low']], String(save.cam))}</div>
      <div class="field"><label>Close-ups<small>Short cuts to faces and the umpire between points. Any key or click skips one.</small></label>${seg('cuts', [['2', 'Every point'], ['1', 'Big points'], ['0', 'Off']], String(save.cuts))}</div>
      ${yn('ghost', 'See-through player', 'Fades you when you block the view', save.ghost)}${yn('voice', 'Umpire voice', '', save.voice)}${sl('vol', 'Volume', '', save.volume, 0, 100)}<div class="field"><label>Graphics</label>${seg('quality', [['high', 'High'], ['low', 'Low']], save.quality)}</div>`);
    on('#bk', () => (from === 'pause' ? screens.pause() : screens.main()));
    segs((id, v) => { common(id, v); if (id === 'feet') c.feet = +v; if (id === 'aim' || id === 'spin' || id === 'land') c[id] = !!v; if (id === 'cam') save.cam = +v; if (id === 'cuts') save.cuts = +v; if (id === 'ghost') save.ghost = !!v; if (id === 'voice') audio.voice = save.voice = !!v; if (id === 'quality') { save.quality = v as any; resize(); } applyAssist(); }, screens.settings);
    const rg = (id: string, f: (v: number) => void) => { const i = $('#' + id) as HTMLInputElement | null; if (i) i.oninput = () => { f(+i.value / 100); const o = i.parentElement!.querySelector('output'); if (o) o.textContent = i.value; store(); applyAssist(); }; };
    rg('speed', (v) => (c.speed = v)); rg('sens', (v) => (save.sens = mouse.sens = v)); rg('spinread', (v) => (c.read = v)); rg('vol', (v) => { save.volume = v; audio.setVolume(v); });
  },
  /** Every action with its two places. Click one, then press the key or mouse button for it. */
  keys(focus = '', note = '') {
    const g = group(), b = input.binds, same = JSON.stringify(b) === JSON.stringify(defaults(g, save.scheme));
    const slot = (a: Action, i: 0 | 1) => `<button class="slot${b[a]![i] ? '' : ' none'}" data-a="${a}" data-i="${i}" aria-label="${rowName(a)}, ${i ? 'second' : 'first'} key: ${esc(keyName(b[a]![i])) || 'none'}">${esc(keyName(b[a]![i])) || (i ? 'Add' : 'Not set')}</button>`;
    const row = (a: Action) => `<div class="field bind"><label>${rowName(a)}</label><div>${slot(a, 0)}${slot(a, 1)}</div></div>`, part = (t: string, l: Action[]) => `<h3>${t}</h3>${l.map(row).join('')}`;
    html(`<button class="back" data-go="settings">Back</button><h2>Keys and buttons</h2><p>Click a box, then press the key or mouse button you want. Each action has room for two.</p><div id="bn" role="status">${esc(note)}</div>${controlSeg()}
      ${g === 'strokes' ? `<div class="field"><label>Start from<small>Puts the keys back to one of these</small></label>${seg('scheme', [['wasd', 'WASD + JKL UIO'], ['arrows', 'Arrows + ZXC ASD']], same ? save.scheme : '')}</div>` : ''}
      ${part(g === 'easy' ? 'Aim without the mouse' : 'Run', ['up', 'left', 'down', 'right'])}${part('Hit the ball', g === 'full' ? ['hit', 'brush', 'power', 'low', 'high'] : g === 'easy' ? ['hit', 'brush'] : [...(save.controls === 'swing' ? (['hit', 'brush'] as Action[]) : []), 'drive', 'loop', 'push', 'smash', 'block', 'lob', 'side'])}${part('Pick a serve', ['serve1', 'serve2', 'serve3', 'serve4'])}${part('Other', ['cam', 'mute'])}
      <div class="field"><label>Pause<small>Always Esc, so you can never lock yourself out</small></label></div><p style="margin-top:16px">${save.controls === 'keys' ? '' : `The mouse always does the ${g === 'easy' ? 'pointing' : 'aiming and the spin'}. `}Controller buttons cannot be changed yet.</p>${same ? '' : '<button class="go" id="rst">Reset to standard keys</button>'}`);
    const say = (s: string) => { $('#bn').textContent = s; }, redo = (f: string, n: string) => { const y = panel.scrollTop; screens.keys(f, n); panel.scrollTop = y; };
    segs((id, v) => { common(id, v); if (id === 'scheme') { save.scheme = v as any; if (save.binds) delete save.binds[g]; useBinds(); drawKeys(); } }, screens.keys);
    on('#rst', () => { if (save.binds) delete save.binds[g]; store(); useBinds(); drawKeys(); redo('', 'Standard keys are back.'); });
    const set = (a: Action, i: 0 | 1, code: string) => {
      const was = b[a]![i], other = assign(b, a, i, code); (save.binds ??= {})[g] = b; store(); input.down.clear(); drawKeys();
      redo(`${a}${i}`, !code ? `${rowName(a)}: key removed.` : other ? `${keyName(code)} was ${rowName(other)}. ${was ? `${rowName(other)} is now ${keyName(was)}.` : input.binds[other]!.some(Boolean) ? `${rowName(other)} still has ${kk(other)}.` : `${rowName(other)} has no key now.`}` : `${rowName(a)} is now ${keyName(code)}.`);
    };
    on('.slot', (el) => listen(el, (code) => set(el.dataset.a as Action, +el.dataset.i! as 0 | 1, code), say));
    if (focus) panel.querySelector<HTMLElement>(`.slot[data-a="${focus.slice(0, -1)}"][data-i="${focus.slice(-1)}"]`)?.focus({ preventScroll: true });
  },
  help() {
    const n = (a: Action, f?: 'mouse' | 'key') => esc(k(a, f)), nn = (a: Action, f?: 'mouse' | 'key') => esc(kk(a, f)), mv = esc(runKeys().all), sv = ([1, 2, 3, 4] as const).map((i) => k(`serve${i}`)), more = '<p style="margin-top:18px">Every key and button can be changed.</p><div class="seg" style="margin-top:8px"><button data-go="keys">Change keys</button></div>', other = `Esc pauses, ${nn('cam')} changes the camera, ${nn('mute')} mutes.`;
    const winning = '<h2 style="font-size:30px;margin-top:20px">To win points</h2><p>If you reach the ball it nearly always goes in. A poor choice comes off slow and high instead, and your opponent attacks it.</p><dl><dt>Answer the spin</dt><dd>Against backspin, swipe up to lift it or down to keep it low. Against topspin, swipe up or hit through it. Cutting under topspin floats up.</dd><dt>Never the same ball twice</dt><dd>Opponents read a repeat and attack it. Change the spin, the side or the depth.</dd><dt>Move them, then finish</dt><dd>Aim away from where they stand. When a slow, high ball comes back, hit it hard into the gap.</dd><dt>Under pressure, go high</dt><dd>A high ball is the safest way out when you are stretched.</dd><dt>Know who you play</dt><dd>Everyone has a weak spot. It is written under their name.</dd></dl>';
    const credits = '<p style="margin-top:26px;font-size:14px">Players and crowd are built from MakeHuman (CC0). Shorts by mindfront and shoes by punkduck, both CC BY. Polo shirt by namuhekam, bun hair by rehmanpolanski, trousers and sweater by toigo (CC0). Standing and walking are motion capture: the data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding from NSF EIA-0196217.</p>';
    const wire = () => { on('#bk', () => (from === 'pause' ? screens.pause() : screens.main())); on('#tr', () => begin('drill', hero(false), HERO, { drill: DRILLS[0] })); segs(common, screens.help); };
    if (whole()) {
      html(`<button class="back" id="bk">Back</button><h2>How to play</h2><p>Run to the ball, choose forehand or backhand, and brush the spin you want. Your player only times the contact and takes the last small step.</p>
      <dl><dt><kbd>${mv}</kbd>Run</dt><dd>Get in position before the ball arrives.</dd><dt><kbd>Mouse</kbd>Aim</dt><dd>Until you swing, the mouse moves the orange ring. That is your target.</dd><dt><kbd>${n('hit')}</kbd>Forehand</dt><dt><kbd>${n('brush')}</kbd>Backhand</dt><dd>One tap, no holding. You can press early, even before they hit. You always get the side you pick. If you are badly placed for it, the shot is weak or misses. The ring around the ball shows which side suits where you stand: orange for forehand, blue for backhand, white when you need to run.</dd>
      <dt><kbd>Swipe</kbd>Spin</dt><dd>After that press, move the mouse to brush the ball. The target stays where you left it. Up is topspin, down is backspin, across is sidespin, and diagonals mix them. A faster swipe gives more spin. You are brushing the ball, so a swipe to the right makes it curve left. No swipe is a flat hit.</dd><dt><kbd>Hold ${nn('power')}</kbd>Power</dt><dd>The longer you hold it, the harder you hit. You can hold it before or after you pick a side, and letting go keeps that power for the shot. Press again to start over. Without it you play a soft, safe shot. Save full power for high balls. Cuts stay slow however long you hold.</dd>
      <dt><kbd>${n('low')}</kbd>Low ball</dt><dt><kbd>${n('high')}</kbd>High ball</dt><dd>Tap before the ball reaches you to pick the height of your next shot. Low is quick and hard to attack, but only works on balls above the net. High gives you time to get back in position. Tap again to cancel.</dd></dl>
      ${winning}
      <h2 style="font-size:30px;margin-top:20px">Serving</h2><p>Pick a serve with <b>${esc(sv.join() === '1,2,3,4' ? '1 to 4' : sv.join(', '))}</b>. ${nn('left')} and ${nn('right')} move you along the table. Hold ${nn('power')} for power, ${nn('hit')} to toss, then swipe before the racket meets the ball. A harder serve lands deeper, and the ring shows where.</p><dl>${STYLES.map((s, i) => `<dt><kbd>${esc(sv[i])}</kbd>${SERVE_STYLES[s].label}</dt><dd>${cap(hint(s))}.${s === 'backhand' ? ` ${cap(nn('brush'))} plays this one at any time.` : ''}</dd>`).join('')}</dl><p>Each serve helps the sidespin it is made for and resists the other way. Repeat one and your opponent reads it. The pendulum and its reverse look alike, so mix those two.</p>
      <h2 style="font-size:30px;margin-top:20px">Rather keep it simple?</h2><p>Simple controls run for you and pick the stroke. ${other}</p>${more}<button class="go" id="tr">Try it on easy balls</button><div style="margin-top:26px">${controlSeg()}</div>${credits}`); wire(); return;
    }
    if (simple()) {
      html(`<button class="back" id="bk">Back</button><h2>How to play</h2><p>Point where you want the ball to go, then press to hit it. Your player runs, swings and picks the right stroke for you.</p>
      <dl><dt><kbd>Point</kbd>Aim</dt><dd>The orange ring on their side of the table is your target.</dd><dt><kbd>${n('hit', 'mouse')}</kbd>Hit</dt><dd>Press as the ball comes over the net. Too late and the shot gets shaky.</dd><dt><kbd>Hold</kbd>Hit harder</dt><dd>Keep the button down for more power. Full power often misses.</dd><dt><kbd>${n('brush', 'mouse')}</kbd>Soft shot</dt><dd>Slow and safe. Good when you are in trouble, or to drop it short.</dd><dt><kbd>Your serve</kbd></dt><dd>${n('hit', 'mouse')} for a fast serve, ${nn('brush', 'mouse')} for a short one with backspin.</dd></dl>
      <h2 style="font-size:30px;margin-top:20px">To win points</h2><p>If you reach the ball it nearly always goes in. What counts is the choice. The same shot twice is easy to read, so change the side, and mix soft shots with hard ones. Move them around until a slow, high ball comes back, then hold for a hard one into the gap.</p>
      <h2 style="font-size:30px;margin-top:20px">No mouse?</h2><p>${mv} move the ring, ${nn('hit', 'key')} hits, ${nn('brush', 'key')} is the soft shot. On a controller: left stick, A and B. ${other}</p>${more}<button class="go" id="tr">Try it on easy balls</button>
      <div style="margin-top:26px">${controlSeg()}</div>${credits}`); wire(); return;
    }
    html(`<button class="back" id="bk">Back</button><h2>How to play</h2>${controlSeg()}<p style="margin-top:12px">There are two ways to hit the ball. Swap between them whenever you like, even mid-rally.</p>
      <h2 style="font-size:30px;margin-top:20px">Mouse: swing it yourself</h2><p>Move the mouse to place the target. Hold a button to take your racket back, then swipe as the ball arrives. How fast you swipe is how hard you swing. The closing circle shows when.</p>
      <dl><dt><kbd>${n('hit')}</kbd>Hit</dt><dd>Your swipe goes into speed. Swipe through a high ball for a smash.</dd><dt><kbd>${n('brush')}</kbd>Brush</dt><dd>Your swipe goes into spin. Up for topspin, down for backspin, across for a curve. Diagonals mix them.</dd><dt><kbd>Both</kbd>Power loop</dt><dd>Speed and spin together. Hard to control.</dd><dt><kbd>Hold still</kbd>Block</dt><dd>No swipe gives a soft block, or a drop shot on a slow ball.</dd><dt><kbd>${mv}</kbd>Footwork</dt><dd>Moves you while you swing.</dd></dl>
      <h2 style="font-size:30px;margin-top:20px">Keys: pick a stroke</h2><p>Hold a stroke key as the ball comes to you. Your player swings at the right moment. The longer you hold before contact, the more power you get. Let go early to take the ball off the bounce.</p>
      <dl><dt><kbd>${mv}</kbd>Move, then aim</dt><dd>Before you press a stroke they move you. While you hold one they aim: left, right, deeper, shorter.</dd>
      <dt><kbd>${n('drive')}</kbd>Drive</dt><dd>Fast with some topspin. Becomes a flick on short balls. Will not lift heavy backspin.</dd><dt><kbd>${n('loop')}</kbd>Loop</dt><dd>Heavy topspin. The answer to backspin.</dd><dt><kbd>${n('push')}</kbd>Push</dt><dd>Low with backspin. Becomes a chop far from the table. Pops up against topspin.</dd>
      <dt><kbd>${n('smash')}</kbd>Smash</dt><dd>Flat out. Only for high balls.</dd><dt><kbd>${n('block')}</kbd>Block</dt><dd>Uses their pace. Becomes a drop shot on slow balls.</dd><dt><kbd>${n('lob')}</kbd>Lob</dt><dd>High and deep to buy time.</dd><dt><kbd>${n('side')}</kbd>Sidespin</dt><dd>Curves the shot toward your aim. On serve it reverses the break.</dd></dl>
      ${winning}<h2 style="font-size:30px;margin-top:20px">Serving</h2><p>With the mouse: hold a button to toss, then swipe as the ball drops. The swipe makes the spin.</p><p style="margin-top:12px">With keys: each stroke is a different serve. Hold to toss, aim while the ball is up, and let go when the bar reaches the light band. A quick tap lets your player time it.</p><p style="margin-top:12px">Controller: left stick, face buttons, bumpers. Trigger for sidespin. ${other}</p>${more}<p style="margin-top:12px">Between points the picture cuts to a player or the umpire. Any key or click takes you straight back. You can turn this down or off in Settings.</p><button class="go" id="tr">Try the forehand drill</button>${credits}`); wire();
  },
  pause() { from = 'pause'; paused = true; html(`<h2 style="font-size:64px">Paused</h2><div class="nav"><button id="rs">Resume</button><button data-go="settings">Settings</button><button data-go="help">How to play</button><button data-go="main">Quit to menu</button></div>`); on('#rs', () => { paused = false; closeMenu(); }); },
  result() {
    const w = world, a = w.stats.near, b = w.stats.far, won = w.games[0] > w.games[1], r = (l: string, x: number | string, y: number | string) => `<tr><td>${x}</td><td>${l}</td><td>${y}</td></tr>`;
    html(`<h2 style="font-size:58px">${won ? 'You won' : 'You lost'}</h2><p>${w.history.map((g) => `${g[0]}-${g[1]}`).join(', ')}</p><table class="st"><tr><th>${esc(w.near.prof.name)}</th><th></th><th>${w.far.prof.name}</th></tr>${r('Points', a.points, b.points)}${r('Won on own serve', a.servePts, b.servePts)}${r('Winners', a.winners, b.winners)}${r('Errors', a.errors, b.errors)}${r('Fastest shot, km/h', kmh(a.fastest), kmh(b.fastest))}${r('Most spin, rev/s', Math.round(a.maxSpin), Math.round(b.maxSpin))}${r('Longest rally', a.longest, b.longest)}</table><button class="go" id="ag">${mode === 'ladder' ? 'Back to the ladder' : 'Play again'}</button><button class="back" data-go="main" style="margin-top:22px">Main menu</button>`);
    const m = mode; on('#ag', () => (m === 'ladder' ? screens.ladder() : begin('match', hero(false), w.far.prof, { bestOf: save.bestOf })));
  },
};
input.onKey = (c) => {
  const a = find(input.binds, c), cut = !!cuts.now && a !== 'mute'; if (cut) cuts.stop();
  if (c === 'Escape') { if (performance.now() - lostAt < 400) return; if (menuOpen) { if (paused && from === 'pause') { paused = false; closeMenu(); } else if (mode === 'demo') screens.main(); } else screens.pause(); }
  const n = /^serve([1-4])$/.exec(a ?? ''); if (n && !menuOpen && world.phase !== 'toss') { full.pick = STYLES[+n[1] - 1]; world.style.near = full.pick; }
  if ((a === 'low' || a === 'high') && !menuOpen && whole()) { const v = a === 'low' ? -1 : 1; full.arc = full.arc === v ? 0 : v; }
  if (a === 'cam' && !menuOpen) { save.cam = (save.cam + 1) % 3; store(); }
  if (a === 'mute' && !(document.activeElement instanceof HTMLInputElement)) { audio.setVolume(audio.volume > 0 ? 0 : save.volume || 0.8); }
  return cut;
};
document.addEventListener('visibilitychange', () => { if (document.hidden && !menuOpen && mode !== 'demo') screens.pause(); });

// ---------------------------------------------------------------- frame
const camP = new T.Vector3(0, 2.7, 5.2), camL = new T.Vector3(0, 0.8, 0), CAMS = [[2.95, 4.95, 0.58], [3.7, 4.9, 0.55], [1.95, 4.75, 0.9]], tmp = new T.Vector3(), axis = new T.Vector3(), eye = new T.Vector3(), dq = new T.Quaternion();
const red = new T.Color('#ff5a3c'), blue = new T.Color('#4aa8ff'), white = new T.Color('#fff4dc'), tc = new T.Color();
let served = -9; let last = performance.now(), clock = 0; const playCam = cam.clone(); // the playing view, even while a close-up is on screen
function view(dt: number, sdt: number) {
  const w = world, b = w.ball; ball.position.set(b.p.x, b.p.y, b.p.z);
  axis.set(b.w.x, b.w.y, b.w.z); const om = axis.length(); if (om > 0.1) ball.quaternion.premultiply(dq.setFromAxisAngle(axis.divideScalar(om), Math.min(om * sdt, 1.3)));
  // trail
  const fast = !w.held && w.phase !== 'toss'; if (!fast) pts.length = 0; else if (sdt > 0) { pts.unshift(ball.position.clone()); if (pts.length > TR) pts.pop(); }
  trail.visible = pts.length > 2;
  if (trail.visible) {
    const v = Math.hypot(b.v.x, b.v.z) || 1, top = (b.w.x * b.v.z - b.w.z * b.v.x) / v / 6.283, k = clamp(Math.abs(top) / 55, 0, 1); tc.copy(white); if (save.custom.spin || mode === 'demo') tc.lerp(top > 0 ? red : blue, k);
    for (let i = 0; i < TR; i++) { const p = pts[Math.min(i, pts.length - 1)], q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(Math.min(i, pts.length - 1) - 1, 0)], s = R * 1.15 * ballSize * (1 - i / TR); tmp.subVectors(o, q).cross(axis.subVectors(cam.position, p)).normalize().multiplyScalar(s); trailPos.set([p.x + tmp.x, p.y + tmp.y, p.z + tmp.z, p.x - tmp.x, p.y - tmp.y, p.z - tmp.z], i * 6); const a = i < pts.length ? 0.68 * (1 - i / TR) ** 1.3 : 0; trailCol.set([tc.r, tc.g, tc.b, a, tc.r, tc.g, tc.b, a], i * 8); }
    trailGeo.attributes.position.needsUpdate = trailGeo.attributes.color.needsUpdate = true;
  }
  for (const m of marks) { const q = m.material as T.MeshBasicMaterial; q.opacity = Math.max(0, q.opacity - dt * 0.22); }
  // players
  const sv = (side: number) => { if (w.server !== side || (w.phase !== 'ready' && w.phase !== 'toss') || (w.drill && !w.drill.serve)) return null; return { ball: new T.Vector3(b.p.x * side, b.p.y, b.p.z * side), tossT: w.toss ? w.time - w.toss.t0 : 0, style: w.styleOf(side as 1 | -1), due: TOSS_TIME }; };
  const live = w.phase === 'rally' || w.phase === 'toss', rest = !w.drill && !w.letServe && !!humans.far && (w.phase === 'over' || (w.phase === 'dead' && w.time - w.phaseT > 0.3 && w.time - w.phaseT < 1.5));
  // Between points they stand easy and look at each other; the loser takes it in with lowered eyes.
  const gaze = (me: Human, you: Human | null, side: number) => { if (!rest || !you) return ball.position; you.headAt(eye); if (won !== side) eye.y -= 0.42; return eye; };
  humans.near.rest = rest; if (humans.far) humans.far.rest = rest; const recv = (side: number) => !w.drill && w.server !== side && (w.phase === 'ready' || w.phase === 'toss');
  humans.near.update(w.near, sdt, w.time, gaze(humans.near, humans.far, 1), sv(1), live, recv(1)); humans.far?.update(w.far, sdt, w.time, gaze(humans.far, humans.near, -1), sv(-1), live, recv(-1));
  const sh = w.held && w.phase === 'ready' ? (w.server === 1 ? humans.near : humans.far) : null; if (sh && sh.inHand.k > 0.01) ball.position.lerp(sh.inHand.at, sh.inHand.k);
  umpire?.tick(sdt, w.time, rest ? (won > 0 ? humans.near : humans.far!).headAt(eye) : ball.position, live);
  // markers
  const I = w.near.intent, me = mode !== 'demo', serveAim = w.toss && w.server === 1; aimRing.visible = me && save.custom.aim && (simple() || whole() ? !paused && (w.phase === 'rally' || (w.server === 1 && (w.phase === 'ready' || w.phase === 'toss'))) : !!serveAim || ((!!I.key || (mouse.enabled && mouse.used)) && w.phase === 'rally'));
  aimRing.scale.setScalar(simple() || whole() ? 1.35 : 1); if (aimRing.visible && (simple() || whole())) aimRing.position.set(aim.x, TABLE_Y + 0.004, whole() && w.server === 1 && (w.phase === 'ready' || w.phase === 'toss') ? full.depth(aim.z) : aim.z); else if (aimRing.visible) aimRing.position.set(serveAim ? w.toss!.aimX : I.key ? I.aimX : aim.x, TABLE_Y + 0.004, serveAim ? w.toss!.aimZ : I.key ? I.aimZ : aim.z);
  if (w.phase === 'toss') served = w.time + TOSS_TIME; if (w.time < served - 9) served = -9;
  const cp = w.near.plan, left = cp ? cp.t - w.time : 9; cueRing.visible = me && save.custom.aim && swinging && !commit && w.phase === 'rally' && w.lastHitter === -1 && left > -0.02 && left < 0.5 && !!cp;
  if (cueRing.visible) { cueRing.position.set(cp!.p.x, cp!.p.y, cp!.p.z); cueRing.quaternion.copy(cam.quaternion); cueRing.scale.setScalar(0.035 + Math.max(0, left) * 0.42); }
  if (whole()) { // the ring closes on the ball where it can be met, in the colour of the side that suits where you stand
    const r = me && save.custom.aim && !cuts.now ? full.read(w) : null, m = cueRing.material as T.MeshBasicMaterial, k = r ? r.at.t - w.time : 9; cueRing.visible = !!r && !w.near.swing?.done && k > -0.02; if (cueRing.visible) { const s = full.side ?? r!.side; m.color.set(s === 'F' ? '#ff9a3c' : s === 'B' ? '#58b4ff' : '#f3ecdd'); cueRing.position.set(r!.at.p.x, r!.at.p.y, r!.at.p.z); cueRing.quaternion.copy(cam.quaternion); cueRing.scale.setScalar(0.04 + clamp(k, 0, 0.9) * 0.3); }
  } else (cueRing.material as T.MeshBasicMaterial).color.set('#f3ecdd');
  const p = w.path; landRing.visible = me && save.custom.land && !simple() && !!p?.bouncePos && p.bounceSide === 1 && w.lastHitter === -1 && w.need !== 'return'; if (landRing.visible) landRing.position.set(p!.bouncePos!.x, TABLE_Y + 0.003, p!.bouncePos!.z);
  // The far ball is drawn bigger than life, so it never shrinks to a few pixels. In a hand or a close-up it is its real size.
  { const far = playCam.position.distanceTo(ball.position), want = cuts.now || w.held || (menuOpen && mode === 'demo') ? 1 : clamp(far / 3.3, 1.15, 2.3); ballSize = cuts.now ? 1 : ballSize + (want - ballSize) * (1 - Math.exp(-9 * dt)); ball.scale.setScalar(ballSize);
    const over = Math.abs(ball.position.x) < 0.7625 + R && Math.abs(ball.position.z) < 1.37 + R && ball.position.y > TABLE_Y, y0 = over ? TABLE_Y : 0, up = ball.position.y - y0; if (over) ball.position.y = Math.max(ball.position.y, TABLE_Y + R * ballSize);
    spot.visible = !cuts.now && !w.held && up < 1.6; spot.position.set(ball.position.x, y0 + 0.0035, ball.position.z); spot.scale.setScalar(R * ballSize * (0.95 + up * 0.9)); (spot.material as T.MeshBasicMaterial).opacity = 0.62 * clamp(1 - up / 1.7, 0.2, 1); }
  // camera
  if (menuOpen && mode === 'demo') { const a = clock * 0.05 + 0.5; tmp.set(Math.sin(a) * 4.6 , 2.15, Math.cos(a) * 5.2); camP.lerp(tmp, 1 - Math.exp(-2 * dt)); axis.set(-0.9 * Math.cos(a), 0.85, 0.9 * Math.sin(a)); camL.lerp(axis, 1 - Math.exp(-3 * dt)); humans.near.setOpacity(1); }
  else { const c = CAMS[save.cam] ?? CAMS[0], nx = w.near.x, wide = Math.sign(nx) * Math.max(0, Math.abs(nx) - 0.8); /* running wide pulls the view along, so you never leave the picture */ tmp.set(nx * 0.34 + wide * 0.5, c[0], c[1] + Math.max(0, w.near.z - 2.2) * 0.75); camP.lerp(tmp, 1 - Math.exp(-4 * dt)); axis.set(nx * 0.16 + wide * 0.45 + clamp(b.p.x, -1, 1) * 0.05, c[2], -0.35); camL.lerp(axis, 1 - Math.exp(-5 * dt)); // Your player thins out in a rally, and more so whenever the ball or the place it will land is behind them.
    const live = me && save.ghost && (w.phase === 'rally' || w.phase === 'dead') && w.time - served > 0.55, behind = (p: { x: number; y: number; z: number }) => { if (p.z > w.near.z) return false; tmp.set(p.x, p.y, p.z).project(playCam); axis.set(w.near.x, 1.0, w.near.z).project(playCam); return Math.abs(tmp.x - axis.x) * playCam.aspect < 0.3 && tmp.y < axis.y + 0.5; }, hid = live && w.phase === 'rally' && (behind(ball.position) || (w.lastHitter === -1 && !!w.path?.bouncePos && w.path.bounceSide === 1 && behind(w.path.bouncePos)));
    veil = live ? veil + ((hid ? 0.3 : 0.5) - veil) * (1 - Math.exp(-14 * dt)) : 1; humans.near.setOpacity(veil); }
  cam.position.copy(camP); cam.lookAt(camL); cam.fov = cam.aspect < 1.2 ? 58 : 40; cam.updateProjectionMatrix(); cam.updateMatrixWorld(); playCam.copy(cam);
  // Close-ups between points. The playing camera keeps running underneath, so coming back is instant.
  cuts.update(dt, !paused && !menuOpen && mode !== 'demo' && (w.phase === 'dead' || w.phase === 'over'));
  const f = cuts.now && (cuts.now.who === 'umpire' ? umpire : humans[cuts.now.who]);
  if (f) { cuts.frame(cam, f, dt); humans.near.setOpacity(1); aimRing.visible = landRing.visible = cueRing.visible = trail.visible = false; }
  if (!f) cuts.lamp.intensity = 0;
  if (!!f !== cutting) { cutting = !!f; document.body.classList.toggle('cut', cutting); if (cutting) $('#skip').classList.toggle('hidden', hints-- <= 0); }
  arena.update(dt, clock);
}
function advance(dt: number) {
  clock += dt; let sdt = 0;
  if (!paused) {
    sdt = dt * (mode === 'demo' ? 0.8 : save.custom.speed); if (mode !== 'demo') control(dt); else input.clear();
    world.step(sdt); const ev = world.events.splice(0); for (const e of ev) handle(e);
    if (mode !== 'demo' && Math.abs(world.near.vx) > 2.2 && (squeak -= dt) < 0) { audio.squeak(0); squeak = 0.5 + Math.random(); }
  } else input.clear();
  if (callT > 0 && (callT -= dt) <= 0) $('#call').style.opacity = '0';
  view(dt, sdt); if (mode !== 'demo') { updateBar(); updateKeys(); }
}
function frame(t: number) { requestAnimationFrame(frame); const dt = Math.min((t - last) / 1000, 0.05); last = t; if ((window as any).__manual || !loaded) return; advance(dt); post.render(dt); }
let loaded = false; panel.innerHTML = '<h1>Second<br>Bounce</h1><p style="margin-top:14px">Warming up...</p>';
setTimeout(async () => { await Promise.all([loadPeople((t) => gl.initTexture(t)), document.fonts.ready]); umpire = new Umpire(); scene.add(umpire.root, cuts.lamp, cuts.lamp.target); screens.main(); if (!world) demo(); loaded = true; last = performance.now(); requestAnimationFrame(frame); }, 30);
if (import.meta.env.DEV) Object.assign(window, { __g: { get world() { return world; }, get humans() { return humans; }, begin, advance, render: () => post.render(), save, setLevel, input, screens, OPPONENTS, HERO, DRILLS, hero, cam, easy, full, setControls, get umpire() { return umpire; }, mouse, aim, post, cuts, get touched() { return touched; }, gl } });
