import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize, neighbor, worldPlan } from '../src/world.js';
import * as sim from '../src/sim.js';
import { INDUSTRY } from '../src/data.js';

const run = (S, days) => { const end = S.day + days; while (S.day < end) sim.tick(S); };
const byType = (S, t) => S.industries.filter(o => o.type === t);
function spot(S, kind, o) { // ledig ruta intill industrin eller byn
  for (let r = 1; r < 5; r++) for (let y = o.y - r; y <= o.y + r + 1; y++) for (let x = o.x - r; x <= o.x + r + 1; x++) {
    if (x < 0 || y < 0 || x >= S.size || y >= S.size) continue;
    if (sim.canStation(S, kind, y * S.size + x).ok) return y * S.size + x;
  }
}
function connect(S, kind, a, b) {
  const s = [a, b].map(o => sim.placeStation(S, kind, spot(S, kind, o), { len: 2 }));
  assert.ok(s[0].ok && s[1].ok);
  const r = sim.build(S, kind, s[0].station.i, s[1].station.i); assert.ok(r.ok, r.msg);
  return s.map(x => x.station.id);
}
const nearest = (list, o) => [...list].sort((a, b) => Math.hypot(a.x - o.x, a.y - o.y) - Math.hypot(b.x - o.x, b.y - o.y))[0];

test('världar har allt som behövs och samma frö ger samma värld', () => {
  for (const seed of ['a', 'b', 'c', 'd', 'e', 'f']) for (const size of [64, 128, 224]) {
    const S = createWorld({ seed, size });
    for (const t of Object.keys(INDUSTRY)) if (t !== 'butik') if (t !== 'bensin' || size > 64) assert.ok(byType(S, t).length, `${seed}/${size} saknar ${t}`);
    assert.ok(S.towns.length === worldPlan(size).towns);
    assert.equal(new Set(S.towns.map(t => t.name)).size, S.towns.length);
    for (const t of S.towns) assert.ok(t.pop > 30, `${t.name} ${t.pop}`);
    const pops = S.towns.map(t => t.pop); assert.ok(Math.max(...pops) > Math.min(...pops) * 4, pops.join());
    assert.ok(S.industries.every(o => o.type === 'bensin' || S.occ[o.yard] === 3));
  }
  assert.equal(serialize(createWorld({ seed: 'x' })), serialize(createWorld({ seed: 'x' })));
});

test('lastbilslinje: betalt, förädling och vinst', () => {
  const S = createWorld({ seed: 'lastbil' });
  const mill = byType(S, 'sagverk')[0], wood = nearest(byType(S, 'skogsbruk'), mill);
  const ids = connect(S, 'road', wood, mill);
  assert.deepEqual(sim.checkRoute(S, 'road', ids, ['timmer']), []);
  assert.ok(sim.checkRoute(S, 'road', ids, ['kol']).length);
  for (let i = 0; i < 4; i++) assert.ok(sim.addVehicle(S, 'last1', ['timmer'], ids, true).ok);
  run(S, 365);
  assert.ok(S.delivered.timmer > 100);
  assert.ok(mill.stock.virke > 50);
  const L = S.ledger[0];
  console.log('lastbil: intäkt', L.frakt | 0, 'drift', L.drift | 0, 'bygge', L.bygge | 0, 'avstånd', sim.manhattan(S, S.stations[0].i, S.stations[1].i));
  assert.ok(L.frakt + L.inkop > -L.drift, 'linjen ska gå med vinst efter godsinköp');
});

test('tåg med blandade vagnar mellan två byar', () => {
  const S = createWorld({ seed: 'tåg' });
  S.money = 2e6;
  const a = S.towns[0], b = nearest(S.towns.slice(1), a);
  const ids = connect(S, 'rail', a, b);
  assert.ok(sim.addVehicle(S, 'lok1', ['pass', 'pass', 'post'], ids, false).ok);
  run(S, 365);
  assert.ok(S.delivered.pass > 50 && S.delivered.post > 10);
  console.log('tåg: intäkt', S.ledger[0].frakt | 0, 'drift', S.ledger[0].drift | 0);
});

test('byar utan transporter står nästan still, med service växer de', () => {
  const S = createWorld({ seed: 'by' }), p0 = S.towns.map(t => t.pop);
  const t = S.towns[0], base = sim.growthRate(S, t); t.recv = { pass: 0, mat: 0 };
  assert.ok(sim.growthRate(S, t) > base * 1.5);
  t.recv = {}; const u = S.towns[4]; const end = S.day + 1095;
  while (S.day < end) { u.recv = { pass: S.day, post: S.day }; sim.tick(S); }
  S.towns.forEach((x, i) => { if (x !== u) assert.ok(x.pop >= p0[i] - 20 && x.pop < p0[i] * 1.3 + 50, `${x.name} ${p0[i]} ${x.pop}`); });
  assert.ok(u.pop > p0[4] * 1.15 && u.pop < p0[4] * 2, `${p0[4]} ${u.pop}`);
  console.log('byar:', S.towns.map((x, i) => `${x.name} ${p0[i]}→${x.pop}`).join(', '));
});

test('nätet är symmetriskt och spår/väg delar aldrig kant', () => {
  const S = createWorld({ seed: 'nät' }); S.money = 1e8;
  for (let k = 0; k < 40; k++) { const p = () => { const o = S.towns[k % S.towns.length], q = S.industries[(k * 7) % S.industries.length]; return [spot(S, 'road', o), spot(S, 'road', q)]; }; const [a, b] = p(); if (a && b && a !== b) sim.build(S, k % 2 ? 'road' : 'rail', a, b); }
  run(S, 200);
  for (let i = 0; i < S.road.length; i++) {
    assert.equal(S.road[i] & S.rail[i], 0);
    for (const k of ['road', 'rail']) for (let d = 0; d < 4; d++) if (S[k][i] & (1 << d)) assert.ok(S[k][neighbor(S, i, d)] & (1 << ((d + 2) % 4)));
  }
});

test('spara och ladda fortsätter identiskt, rivning stoppar fordon utan krasch', () => {
  const S = createWorld({ seed: 'spara' });
  const f = byType(S, 'livsmedel')[0], g = nearest(byType(S, 'bondgard'), f), ids = connect(S, 'road', g, f);
  const v = sim.addVehicle(S, 'last1', ['sad'], ids, true).vehicle;
  run(S, 40);
  const Z = deserialize(serialize(S)); S.events = [];
  run(S, 60); run(Z, 60); S.events = Z.events = [];
  assert.equal(serialize(S), serialize(Z));
  const p = sim.findPath(S, 'road', S.stations[0].i, S.stations[1].i);
  assert.ok(sim.demolish(S, p.find(i => S.own[i] === 1 && !sim.stationAt(S, i))).ok);
  run(S, 60); assert.ok(v.lost);
  assert.ok(sim.demolish(S, S.stations[0].i).ok); run(S, 10);
});
