import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize, openFile } from '../src/world.js';
import * as sim from '../src/sim.js';

const world = () => { const S = createWorld({ seed: 'linjer', size: 64 }); S.stations = ['Alby', 'Boda', 'Ceby', 'Dala'].map((name, k) => ({ id: 9001 + k, kind: 'road', i: k, name, wait: { pass: 0, post: 0 }, lots: [], lvl: 1, tiles: [k] })); return S; };
const names = (S, ...routes) => { S.vehicles = routes.map((r, k) => ({ id: k + 1, kind: 'road', name: `F${k}`, orders: [...r].map(n => 9001 + 'ABCD'.indexOf(n)), cargos: ['pass'], drop: [] })); return sim.lines(S).map(l => `${l.name}:${l.vehicles.length}`); };

test('linjer får namn efter sina ändar och samlar fordon med samma stopp', () => {
  const S = world();
  assert.deepEqual(names(S, 'AB', 'BA', 'AB'), ['Alby – Boda:3'], 'startstoppet spelar ingen roll');
  assert.deepEqual(names(S, 'ABC'), ['Alby – Ceby:1']); assert.deepEqual(names(S, 'ABCB'), ['Alby – Ceby:1'], 'vändplatsen är slutstation');
  assert.deepEqual(names(S, 'ABA'), ['Alby – Boda:1']); assert.deepEqual(names(S, 'AC', 'ABC', 'ADC'), ['Alby – Ceby:1', 'Alby – Ceby via Boda:1', 'Alby – Ceby via Dala:1']);
  assert.deepEqual(names(S, 'ABC', 'ABCB'), ['Alby – Ceby via Boda:1', 'Alby – Ceby via Boda (2):1']); assert.deepEqual(names(S, 'A', ''), []);
});

test('fordon döps om och namnet följer med i sparfilen', () => {
  const S = createWorld({ seed: 'namn', size: 64 }), v = { name: 'Buss 1' };
  assert.ok(sim.renameVehicle(v, '  Röda   bussen ').ok); assert.equal(v.name, 'Röda bussen'); assert.ok(!sim.renameVehicle(v, '   ').ok); assert.equal(v.name, 'Röda bussen');
  sim.renameVehicle(v, 'x'.repeat(99)); assert.equal(v.name.length, sim.NAME_MAX);
  S.saveName = 'Min omgång'; assert.equal(deserialize(serialize(S)).saveName, 'Min omgång');
});

test('sparfiler utifrån kontrolleras', () => {
  const S = createWorld({ seed: 'fil', size: 64 }); S.towns[0].name = 'Å<img src="x">by'; const Z = openFile(serialize(S));
  assert.equal(Z.towns[0].name, 'Åimg src=xby'); assert.deepEqual(Z.terrain, S.terrain); assert.equal(Z.money, S.money);
  for (const bad of ['', '{}', 'hej', JSON.stringify({ ...JSON.parse(serialize(S)), road: 'AAAA' }), JSON.stringify({ ...JSON.parse(serialize(S)), size: 32 })]) assert.throws(() => openFile(bad));
});
