import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize } from '../src/world.js';
import * as sim from '../src/sim.js';

const N = 96, at = (x, y) => y * N + x;
const flat = () => { const S = createWorld({ seed: 'nav', size: N }); for (const k of ['road', 'rail', 'own', 'occ', 'sig', 'portal', 'tun']) S[k].fill(0); S.hgt = new Uint8Array(S.hgt.length); S.terrain.fill(1); S.industries = []; S.cars = []; S.lights = []; S.money = 1e8; S.towns = []; return S; };
const town = (S, x, y, n = 8) => { const t = { id: S.nextId++, name: `By${x}`, x, y, roads: [at(x, y)], houses: Array.from({ length: n }, (_, k) => ({ i: at(x + k % 4, y + (k / 4 | 0)), l: 3, v: 0 })), g: -1e9, pop: 400, recv: {}, hist: [] }; t.houses.forEach(h => { S.occ[h.i] = 1; }); S.towns.push(t); return t; };
const ind = (S, type, x, y) => { const o = { id: S.nextId++, type, x, y, name: type, stock: {}, input: {}, made: 0, moved: 0, last: { made: 0, moved: 0 }, hist: [], activeDay: -99, prod: 60, prod0: 60 }; for (const i of [at(x, y), at(x + 1, y), at(x, y + 1), at(x + 1, y + 1)]) S.occ[i] = 2; S.industries.push(o); return o; };
const P = (S, k, x, y, len = 3) => { const r = sim.placeStation(S, k, at(x, y), { len, dir: 1 }); assert.ok(r.ok, r.msg); return r.station; };
const run = (S, days) => { const e = S.day + days; while (S.day < e) { sim.tick(S); S.events = []; } };

test('nav bildas intill och hörn mot hörn, men inte med en ruta emellan', () => {
  const S = flat(), r = P(S, 'rail', 40, 40, 5); // rutorna 38-42
  const side = P(S, 'road', 38, 41), corner = P(S, 'road', 43, 39), off = P(S, 'road', 40, 42), other = P(S, 'rail', 40, 45, 2);
  assert.deepEqual([...r.hub].sort(), [side.id, corner.id].sort()); assert.ok(side.hub.includes(corner.id), 'två hållplatser vid samma station hör ihop'); assert.deepEqual(off.hub, []); assert.deepEqual(other.hub, []);
  const Z = deserialize(serialize(S)); assert.deepEqual(Z.stations.map(s => s.hub), S.stations.map(s => s.hub));
  sim.demolish(S, r.i); assert.deepEqual(side.hub, []); assert.deepEqual(corner.hub, []);
});

test('navet delar på resande, gods och mottagning', () => {
  const S = flat(); town(S, 20, 43); const mine = ind(S, 'skogsbruk', 24, 35), mill = ind(S, 'sagverk', 16, 35);
  const r = P(S, 'rail', 20, 40), b = P(S, 'road', 20, 41), alone = sim.catchment(S, 'road', b.i);
  assert.ok(!alone.inds.includes(mine.id), 'hållplatsen når inte skogen själv'); assert.ok(b.cat.inds.includes(mine.id));
  assert.deepEqual([...b.cat.supply].sort(), [...r.cat.supply].sort()); assert.deepEqual(b.cat.accept, r.cat.accept);
  mine.stock.timmer = 40; r.wait.pass = 10.4; b.wait.pass = 5.8; const w = s => Object.fromEntries(sim.waitingAt(S, s)); assert.deepEqual(w(r), w(b)); assert.equal(w(b).pass, 16); assert.equal(w(b).timmer, 40);
  assert.ok(Math.abs(r.share + b.share - sim.catchment(S, 'rail', r.i, 1, r.tiles, [b]).pop) < 1e-6, 'varje invånare räknas en gång');
  // bussen hämtar även dem som väntar på tågstationen
  town(S, 60, 46); const far = P(S, 'road', 60, 44); assert.ok(sim.build(S, 'road', b.i, far.i).ok); r.share = b.share = 0; r.wait.pass = 30; b.wait.pass = 0;
  const v = sim.addVehicle(S, 'buss1', ['pass'], [b.id, far.id], false).vehicle; let max = 0; for (let k = 0; k < 400; k++) { r.share = b.share = 0; sim.tick(S); max = Math.max(max, v.holds[0].n); } assert.ok(max >= 29, String(max)); assert.ok(r.wait.pass < 1);
  // lastbilen lämnar timmer vid hållplatsen till sågverket som bara stationen når
  assert.ok(!alone.inds.includes(mill.id)); ind(S, 'skogsbruk', 62, 40).stock.timmer = 200; sim.refreshStations(S); const l = sim.addVehicle(S, 'last1', ['timmer'], [far.id, b.id], true).vehicle;
  run(S, 90); assert.ok(l.year > 0 && S.delivered.timmer >= 16 && mill.made + mill.last.made + (mill.input.timmer || 0) + (mill.stock.virke || 0) > 0);
});

test('omlastat och eget gods hämtas av samma fordon, till rätt pris', () => {
  const S = flat(); ind(S, 'skogsbruk', 24, 35); ind(S, 'sagverk', 80, 41); const r = P(S, 'rail', 20, 40), b = P(S, 'road', 20, 41), z = P(S, 'rail', 78, 40); assert.ok(sim.build(S, 'rail', r.i, z.i).ok);
  b.lots.push({ c: 'timmer', n: 30, from: at(5, 41), day: S.day, paid: 0 }); const v = sim.addVehicle(S, 'lok1', Array(4).fill('timmer'), [r.id, z.id], true).vehicle, h = v.holds[0];
  let left = null; while (S.day < 200 && v.state === 'load') { sim.tick(S); S.events = []; left = { n: h.n, x: h.from % N }; }
  assert.equal(left.n, h.cap); assert.ok(b.lots[0].n < 1e-6, 'det omlastade godset blir inte stående'); assert.ok(left.x < 20 && left.x > 5, `ursprunget vägs ihop: ${left.x}`);
  run(S, 150); assert.ok(S.delivered.timmer >= h.cap);
});
