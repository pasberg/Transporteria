import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize } from '../src/world.js';
import * as sim from '../src/sim.js';

/** Platt värld med två byar och ett rakt spår mellan stationerna i kolumn 10 och 10 + len. */
function line(len, trains, wagons = 3, more = 0) {
  const S = createWorld({ seed: 'räls', size: 96 }), n = S.size, at = (x, y) => y * n + x;
  for (const k of ['road', 'rail', 'own', 'occ', 'sig', 'portal', 'tun']) S[k].fill(0);
  S.hgt = new Uint8Array(S.hgt.length); S.terrain.fill(1); S.industries = []; S.stations = []; S.money = 1e8; S.towns = S.towns.slice(0, 2);
  const ends = [10, 10 + len];
  S.towns.forEach((t, q) => { t.x = ends[q]; t.y = 44; t.roads = [at(ends[q], 44)]; t.houses = [0, 1, 2, 3].map(k => ({ i: at(ends[q] + k - 2, 43), l: 5, v: 0 })); t.houses.forEach(h => { S.occ[h.i] = 1; }); t.pop = 480; t.g = -1e9; });
  const st = ends.map(x => sim.placeStation(S, 'rail', at(x, 46), { len: Math.ceil(wagons / 2) }).station);
  assert.ok(sim.build(S, 'rail', st[0].i, st[1].i).ok);
  const buy = () => { for (let k = 0; k < trains; k++) { const o = k % 2 ? [st[1].id, st[0].id] : [st[0].id, st[1].id]; assert.ok(sim.addVehicle(S, 'lok1', Array(wagons).fill('pass'), o, false).ok); } };
  if (!more) buy();
  return { S, at, st, buy };
}
/** Kör och kontrollera i varje tidssteg att inget spår delas av två tåg. */
function run(S, days) {
  const end = S.day + days, trips = new Map(S.vehicles.map(v => [v.id, 0])), prev = new Map(); let side = 0;
  while (S.day < end) {
    sim.tick(S); const own = new Map();
    for (const v of S.vehicles) {
      for (const i of sim.ownedTiles(S, v)) { assert.ok(!own.has(i) || own.get(i) === v.id, `krock dag ${S.day}`); own.set(i, v.id); }
      if (v.state === 'load' && prev.get(v.id) === 'move') trips.set(v.id, trips.get(v.id) + 1); prev.set(v.id, v.state);
      if (v.since && !sim.stationAt(S, v.trail.at(-1))) side++;
    }
    S.events = [];
  }
  return { trips: [...trips.values()], side };
}
const sum = a => a.reduce((x, y) => x + y, 0);

test('enkelspår utan signaler: ett tåg i taget, ingen låser sig', () => {
  const { S } = line(30, 5), r = run(S, 1000);
  assert.ok(Math.min(...r.trips) >= 5, r.trips.join());
});

test('mötesspår och dubbelspår ger fler resor', () => {
  const single = run(line(40, 6).S, 800);
  const A = line(40, 6); const p = sim.buildSiding(A.S, A.at(18, 46), A.at(30, 46));
  assert.ok(p.ok, p.msg); assert.ok(p.wagons >= 6);
  const loop = run(A.S, 800);
  const B = line(40, 6); const q = sim.buildSiding(B.S, B.st[0].i, B.st[1].i); assert.ok(q.ok, q.msg);
  const dbl = run(B.S, 800);
  console.log('resor: enkel', single.trips.join(), 'möte', loop.trips.join(), 'dubbel', dbl.trips.join());
  assert.ok(sum(loop.trips) > sum(single.trips) * 1.2); assert.ok(sum(dbl.trips) > sum(loop.trips));
  assert.ok(loop.side > 0, 'tåg väntar vid signal ute på linjen');
  for (const r of [loop, dbl]) assert.ok(Math.min(...r.trips) >= 5);
});

test('två mötesspår och många långa tåg låser sig inte', () => {
  const { S, at } = line(60, 12, 6);
  for (const x of [22, 45]) { const p = sim.buildSiding(S, at(x, 46), at(x + 11, 46)); assert.ok(p.ok, p.msg); assert.ok(p.wagons >= 6); }
  const r = run(S, 1500); assert.ok(Math.min(...r.trips) >= 4, r.trips.join());
});

test('signaler: riktning, borttagning och varning', () => {
  const { S, at, st } = line(20, 0), i = at(20, 46), ids = st.map(s => s.id);
  assert.ok(!sim.toggleSignal(S, st[0].i).ok); assert.ok(!sim.toggleSignal(S, at(3, 3)).ok);
  assert.equal(sim.toggleSignal(S, i).state, 2);
  assert.ok(sim.findPath(S, 'rail', st[0].i, st[1].i)); assert.equal(sim.findPath(S, 'rail', st[1].i, st[0].i), null);
  assert.match(sim.checkRoute(S, 'rail', ids, ['pass']).join(), /Signalerna stoppar/);
  assert.equal(sim.toggleSignal(S, i).state, 4); assert.equal(sim.toggleSignal(S, i).state, 0);
  assert.deepEqual(sim.checkRoute(S, 'rail', ids, ['pass']), []);
});

test('bygga om under trafik krockar inte, och spara/ladda är identiskt', () => {
  const { S, at } = line(40, 5); run(S, 47);
  assert.ok(sim.buildSiding(S, at(24, 46), at(36, 46)).ok); run(S, 33);
  sim.setOrders(S, S.vehicles[0], [...S.vehicles[0].orders].reverse()); run(S, 11);
  const Z = deserialize(serialize(S)); run(S, 100); run(Z, 100); assert.equal(serialize(S), serialize(Z));
  assert.ok(Math.min(...run(S, 600).trips) >= 3);
});

test('sparfil från version utan signaler laddas och tågen kommer igång', () => {
  const { S } = line(30, 4); run(S, 25);
  const o = JSON.parse(serialize(S)); delete o.sig; for (const v of o.vehicles) for (const k of ['clr', 'pull', 'since', 'warned']) delete v[k];
  const Z = deserialize(JSON.stringify(o)); assert.ok(Math.min(...run(Z, 600).trips) >= 2);
});
