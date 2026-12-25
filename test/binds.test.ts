import test from 'node:test';
import assert from 'node:assert/strict';
import { allowed, assign, defaults, find, keyName, merged, type Binds } from '../src/binds.ts';

const once = (b: Binds) => { const c = Object.values(b).flat().filter(Boolean); assert.equal(new Set(c).size, c.length, 'a key does two things'); };

test('the standard keys never double up', () => { for (const g of ['full', 'easy', 'strokes'] as const) for (const s of ['wasd', 'arrows'] as const) { const b = defaults(g, s); once(b); for (const c of Object.values(b).flat()) assert.ok(!c || allowed(c), c); } });
test('taking a key that is in use trades the two', () => {
  const b = defaults('full'); assert.equal(assign(b, 'hit', 0, 'Space'), 'power'); assert.deepEqual([b.hit![0], b.power![0]], ['Space', 'Mouse0']); once(b);
  assert.equal(assign(b, 'hit', 1, 'KeyJ'), null); assert.equal(find(b, 'KeyJ'), 'hit'); assign(b, 'hit', 0, 'KeyJ'); assert.deepEqual(b.hit, ['KeyJ', 'Space']); once(b);
});
test('saved keys survive, and damaged ones cannot break the game', () => {
  const b = defaults('full'); assign(b, 'power', 0, 'KeyQ'); assert.deepEqual(merged('full', 'wasd', JSON.parse(JSON.stringify(b))), b);
  const m = merged('full', 'wasd', { hit: ['Escape', 5], brush: ['KeyW', 'KeyW'], junk: 1, power: 'x' }); once(m); assert.deepEqual(m.hit, ['', '']); assert.equal(find(m, 'KeyW'), 'brush'); assert.equal(m.power![0], 'Space');
  assert.deepEqual(merged('easy', 'wasd', null), defaults('easy'));
});
test('keys the browser needs are refused, and names read well', () => { for (const c of ['Escape', 'ControlLeft', 'AltLeft', 'MetaLeft', 'F5', '']) assert.ok(!allowed(c), c); assert.deepEqual(['KeyJ', 'Digit4', 'Mouse0', 'ArrowUp', 'Space', 'Numpad2'].map(keyName), ['J', '4', 'Left click', 'Up arrow', 'Space', 'Num 2']); });
