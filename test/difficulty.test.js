import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize } from '../src/world.js';
import * as sim from '../src/sim.js';
import { CARGO, LEVELS, levelOf, PRICE } from '../src/data.js';

const IDS = Object.keys(LEVELS), up = L => L.every((x, k) => !k || x > L[k - 1]);
const flat = diff => { const S = createWorld({ seed: 'x', size: 64, diff }); for (const k of ['road', 'rail', 'own', 'occ']) S[k].fill(0); S.terrain.fill(1); S.hgt = new Uint8Array(S.hgt.length); S.towns = []; S.industries = []; S.cars = []; S.lights = []; return S; };

test('nivån ger startkapital och samma karta, och följer med när spelet sparas', () => {
  const W = IDS.map(diff => createWorld({ seed: 'h128', size: 64, diff }));
  assert.deepEqual(W.map(S => S.money), IDS.map(k => LEVELS[k].money)); assert.ok(W.every(S => Buffer.compare(S.terrain, W[0].terrain) === 0));
  for (const S of W) { S.money = 12345; const Z = deserialize(serialize(S)); assert.equal(Z.diff, S.diff); assert.equal(Z.money, 12345); assert.equal(levelOf(Z), LEVELS[S.diff]); }
});

test('gamla spel och okända nivåer får dagens balans', () => {
  const S = createWorld({ seed: 'h128', size: 64, diff: 'svar' }); delete S.diff; assert.equal(levelOf(deserialize(serialize(S))), LEVELS.latt);
  for (const diff of ['constructor', '__proto__', 'x', null]) assert.equal(levelOf({ diff }), LEVELS.latt);
  assert.ok(['pay', 'run', 'build', 'svc'].every(k => LEVELS.latt[k] === 1));
});

test('högre nivå ger mindre betalt och dyrare väg, räls, tunnel, signal, drift och service', () => {
  const a = 20 * 64 + 10, W = IDS.map(flat);
  assert.ok(up(W.map(S => -sim.payment(S, 'pass', 100, a, a + 20, 0, 'road')))); assert.ok(up(W.map(S => sim.runCost(S, 20000)))); assert.ok(up(W.map(S => sim.serviceCost(S, { price: 140000 }))));
  for (const S of W) { const v = levelOf(S); assert.equal(sim.payment(S, 'kol', 10, a, a, 0), 10 * CARGO.kol.cost, 'inköpspriset är detsamma'); 
    for (const kind of ['road', 'rail']) { S.money = 1e6; if (kind === 'rail') sim.placeStation(S, 'rail', a + 640); S.money = 1e6; const r = sim.build(S, kind, a + (kind === 'rail' ? 640 : 0), a + 5 + (kind === 'rail' ? 640 : 0)); assert.ok(r.ok, r.msg); assert.equal(r.cost, Math.round(6 * PRICE[kind] * v.build)); assert.equal(S.money, 1e6 - r.cost); }
    S.money = 1e6; assert.ok(sim.toggleSignal(S, a + 642).ok); assert.equal(S.money, 1e6 - PRICE.signal * v.build);
  }
});

test('driften som dras under ett år följer nivån', () => {
  const run = IDS.map(diff => { const S = flat(diff); S.money = 1e6; const [a, b] = [10, 40].map(x => sim.placeStation(S, 'road', 13 * 64 + x).station); sim.build(S, 'road', a.i, b.i); sim.addVehicle(S, 'buss1', ['pass'], [a.id, b.id], false); while (S.day < 100) sim.tick(S); return -S.ledger[0].drift; });
  run.forEach((r, k) => assert.ok(Math.abs(r / run[0] - LEVELS[IDS[k]].run) < 0.02, run.join(' ')));
});
