import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, neighbor } from '../src/world.js';
import * as sim from '../src/sim.js';

const blank = (size = 64) => { const S = createWorld({ seed: 'x', size }); for (const k of ['road', 'rail', 'own', 'occ']) S[k].fill(0); S.terrain.fill(1); S.hgt = new Uint8Array(S.hgt.length); S.towns = []; S.industries = []; S.cars = []; S.lights = []; S.money = 1e8; return S; };
const at = (S, x, y) => y * S.size + x;
const root = (S, kind, x, y) => { if (kind === 'rail') sim.placeStation(S, 'rail', at(S, x, y)); return S; }; // järnväg måste börja vid en station
const days = (S, n, f) => { const e = S.day + n; while (S.day < e) { sim.tick(S); f?.(); } };
const symmetric = S => { for (const k of ['road', 'rail']) for (let i = 0; i < S.road.length; i++) { assert.equal(S.road[i] & S.rail[i], 0); for (let d = 0; d < 4; d++) if (S[k][i] & (1 << d)) assert.ok(S[k][neighbor(S, i, d)] & (1 << ((d + 2) % 4))); } };

test('en sträcka snett över kartan blir en diagonal och går snabbare att köra', () => {
  for (const kind of ['road', 'rail']) {
    const S = root(blank(), kind, 10, 10), r = sim.build(S, kind, at(S, 10, 10), at(S, 40, 40)); assert.ok(r.ok);
    const diag = r.tiles.filter(i => sim.diagBits(S, kind, i) === 3).length; assert.ok(diag > r.tiles.length * 0.85, `${diag} av ${r.tiles.length}`); assert.equal(r.tiles.length, 61);
    const F = root(blank(), kind, 10, 10), q = sim.build(F, kind, at(F, 10, 10), at(F, 40, 25)); const d = q.tiles.filter(i => sim.diagBits(F, kind, i)).length; assert.ok(d > 20 && d < 34, `${d}`);
    symmetric(S);
  }
  const time = (x, y) => { const S = blank(), s = [at(S, 5, 5), at(S, x, y)].map(i => sim.placeStation(S, 'road', i).station); assert.ok(sim.build(S, 'road', s[0].i, s[1].i).ok); const v = sim.addVehicle(S, 'buss1', ['pass'], s.map(q => q.id), false).vehicle; days(S, 8); while (!(v.state === 'load' && v.cur === 1)) sim.tick(S); return S.day; };
  assert.ok(time(20, 20) < time(35, 5) * 0.85);
});

test('järnväg kan korsa en diagonal väg och tvärtom, även med trafik', () => {
  for (const [first, second] of [['road', 'rail'], ['rail', 'road']]) for (const [a, b] of [[[40, 10], [10, 40]], [[5, 25], [45, 25]], [[25, 5], [25, 45]]]) {
    const S = root(root(blank(), first, 10, 10), second, ...a); assert.ok(sim.build(S, first, at(S, 10, 10), at(S, 40, 40)).ok); const m = S.money, r = sim.build(S, second, at(S, ...a), at(S, ...b));
    assert.ok(r.ok, r.msg); assert.ok(r.tiles.length <= 63, 'ingen omväg'); assert.equal(m - S.money, r.cost); symmetric(S);
    assert.ok(sim.findPath(S, first, at(S, 10, 10), at(S, 40, 40))); assert.ok(sim.findPath(S, second, at(S, ...a), at(S, ...b))); assert.ok(S.road.some((v, i) => v && S.rail[i]));
  }
  const S = blank(), s = [[10, 10], [40, 40]].map(p => sim.placeStation(S, 'road', at(S, ...p)).station); sim.build(S, 'road', s[0].i, s[1].i);
  for (let k = 0; k < 6; k++) { sim.addVehicle(S, 'buss1', ['pass'], s.map(q => q.id), false); days(S, 7); }
  for (const y of [15, 22, 31]) { root(S, 'rail', 3, y); assert.ok(sim.build(S, 'rail', at(S, 3, y), at(S, 50, y)).ok); } symmetric(S); days(S, 80); assert.ok(S.vehicles.every(v => !v.lost));
});

test('signaler och mötesspår fungerar på diagonaler utan krockar', () => {
  const S = blank(96), s = [[10, 10], [60, 60]].map(p => sim.placeStation(S, 'rail', at(S, ...p), { len: 3 }).station); const r = sim.build(S, 'rail', s[0].i, s[1].i); assert.ok(r.ok);
  const mid = r.tiles[50]; assert.ok(sim.toggleSignal(S, mid).state); const f = (a, b) => sim.findPath(S, 'rail', s[a].i, s[b].i); assert.ok(!!f(0, 1) !== !!f(1, 0));
  const one = !!f(0, 1); assert.ok(sim.toggleSignal(S, mid).state); assert.equal(!!f(0, 1), !one); assert.equal(sim.toggleSignal(S, mid).state, 0);
  const p = sim.buildSiding(S, r.tiles[36], r.tiles[66]); assert.ok(p.ok, p.msg); assert.ok(p.wagons >= 6, `${p.wagons}`); assert.ok(f(0, 1) && f(1, 0));
  for (let k = 0; k < 5; k++) assert.ok(sim.addVehicle(S, 'lok1', Array(6).fill('pass'), k % 2 ? [s[1].id, s[0].id] : s.map(q => q.id), false).ok);
  const trips = new Map(), was = new Map();
  days(S, 900, () => { const own = new Map(); for (const v of S.vehicles) { for (const i of sim.ownedTiles(S, v)) { assert.ok(!own.has(i), `krock dag ${S.day}`); own.set(i, 1); } if (v.state === 'load' && was.get(v.id) === 'move') trips.set(v.id, (trips.get(v.id) || 0) + 1); was.set(v.id, v.state); } });
  assert.ok(S.vehicles.every(v => trips.get(v.id) >= 4), [...trips.values()].join());
});
