import test from 'node:test';
import assert from 'node:assert/strict';
import { Birds } from '../src/birds.js';

const rng = (a = 5) => () => { a = (a * 16807) % 2147483647; return a / 2147483647; }, view = { x: 100, y: 200, hw: 600, hh: 400 }, north = [0.9, -0.45];
/** Kör i sek sekunder och ger alla flockar som dykt upp. */
const fly = (season, sec = 1800) => { const B = new Birds(rng()), all = new Set(); let near = 0; for (let k = 0; k < sec * 10; k++) { B.update(0.1, season, view, north); for (const f of B.flocks) { all.add(f); if (Math.abs(f.x - view.x) < view.hw && Math.abs(f.y - view.y) < view.hh) f.seen = true; } near = Math.max(near, B.flocks.length); } return { all: [...all], near }; };

test('fåglar flyger förbi på vår, sommar och höst men inte på vintern', () => {
  assert.equal(fly(0).all.length, 0);
  for (const s of [1, 2, 3]) { const { all, near } = fly(s); assert.ok(all.length > 60 && all.length < 200, String(all.length)); assert.ok(near <= 3); assert.ok(all.every(f => f.seen || f.t < 15), 'alla passerar genom bilden'); assert.ok(new Set(all.map(f => f.kind)).size === 3); }
});

test('sträcken flyger norrut på våren och söderut på hösten', () => {
  for (const [s, k] of [[1, 1], [3, -1]]) { const L = fly(s).all.filter(f => f.kind === 'streck'); assert.ok(L.length > 20 && L.every(f => (f.dx * north[0] + f.dy * north[1]) * k > 0.8 && f.birds.length >= 7)); }
});

test('fåglar som är i luften när vintern kommer flyger klart', () => {
  const B = new Birds(rng()); while (!B.flocks.length) B.update(0.1, 3, view, north); B.update(0.1, 0, view, north); assert.equal(B.flocks.length, 1); for (let k = 0; k < 600; k++) B.update(0.1, 0, view, north); assert.equal(B.flocks.length, 0);
});
