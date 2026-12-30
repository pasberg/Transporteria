import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize } from '../src/world.js';
import * as sim from '../src/sim.js';
import { PRICE, SERVICE } from '../src/data.js';

const N = 64, at = (x, y) => y * N + x;
function blank() {
  const S = createWorld({ seed: 'service', size: N }); for (const k of ['road', 'rail', 'own', 'occ', 'sig', 'portal', 'tun']) S[k].fill(0); S.hgt = new Uint8Array(S.hgt.length); S.terrain.fill(1); S.industries = []; S.cars = []; S.lights = []; S.money = 1e7; S.towns = [];
  for (const x of [10, 40]) { const t = { id: S.nextId++, name: `By${x}`, x, y: 24, roads: [at(x, 24)], houses: [0, 1, 2, 3].map(k => ({ i: at(x + k - 2, 22), l: 4, v: 0 })), g: -1e9, pop: 256, recv: {}, hist: [] }; t.houses.forEach(h => { S.occ[h.i] = 1; }); S.towns.push(t); }
  return S;
}
function line(kind) {
  const S = blank(), st = [10, 40].map(x => sim.placeStation(S, kind, at(x, 25), { len: 2, dir: 1 }).station); assert.ok(sim.build(S, kind, st[0].i, st[1].i).ok);
  const ids = st.map(s => s.id), buy = () => (kind === 'road' ? sim.buyVehicle(S, 'buss1', ['pass'], ids, false) : sim.buyVehicle(S, 'lok1', ['pass', 'pass', 'pass', 'pass'], ids, false)); return { S, st, ids, buy };
}
const run = (S, days, f = () => {}) => { const e = S.day + days; while (S.day < e) { sim.tick(S); f(); S.events = []; } };

for (const kind of ['road', 'rail']) {
  test(`köp kräver ett kopplat servicecenter (${kind})`, () => {
    const { S, buy } = line(kind); assert.match(buy().msg, /^Bygg ett servicecenter/); assert.equal(S.vehicles.length, 0);
    assert.ok(sim.placeDepot(S, kind === 'road' ? 'rail' : 'road', at(25, 40)).ok); assert.match(buy().msg, /^Bygg ett servicecenter/, 'fel slag');
    const m = S.money, d = sim.placeDepot(S, kind, at(25, 30)); assert.ok(d.ok); assert.equal(m - S.money, d.cost); assert.ok(d.cost >= PRICE.depot[kind]); assert.match(buy().msg, /alla stopp/);
    assert.ok(sim.build(S, kind, d.depot.i, at(25, 25)).ok); const r = buy(); assert.ok(r.ok, r.msg); assert.deepEqual(r.vehicle.trail, [d.depot.i]); assert.ok(sim.cloneVehicle(S, r.vehicle).ok);
  });

  test(`fordonen åker på service varje år och kör sedan vidare (${kind})`, () => {
    const { S, buy } = line(kind), d = sim.placeDepot(S, kind, at(25, 30)).depot; sim.build(S, kind, d.i, at(25, 25)); const V = [0, 1, 2].map(() => buy().vehicle), seen = new Map(), was = new Map(); let paid = 0;
    run(S, 365 * 4, () => { for (const v of V) { if (v.state === 'service' && was.get(v) !== 'service') { assert.equal(v.trail.at(-1), d.i); seen.set(v, [...(seen.get(v) || []), S.day]); assert.ok(v.holds.every(h => !h.n), 'åker tomt'); } was.set(v, v.state); } });
    for (const v of V) { const L = seen.get(v); assert.ok(L.length === 3 || L.length === 4, `${L}`); L.slice(1).forEach((x, k) => assert.ok(Math.abs(x - L[k] - 365) < 45, `${L}`)); assert.ok(!v.lost && S.day - v.svc < SERVICE.grace); paid += L.length * sim.serviceCost(S, v); }
    assert.equal(-S.ledger.reduce((a, l) => a + (l.service || 0), 0), paid); assert.ok(S.delivered.pass > 500, String(S.delivered.pass));
  });
}

test('utan servicecenter går fordonet till slut på halv fart, tills det får service', () => {
  const { S, buy } = line('road'), d = sim.placeDepot(S, 'road', at(25, 30)).depot; sim.build(S, 'road', d.i, at(25, 25)); const v = buy().vehicle; assert.match(sim.demolish(S, d.i).msg, /Vänta/); run(S, 20); assert.ok(sim.demolish(S, d.i).ok); assert.equal(S.depots.length, 0);
  let warned = 0, top = 0; run(S, 440, () => { warned += S.events.filter(e => /behöver service/.test(e.text)).length; }); assert.equal(warned, 1); assert.ok(sim.overdue(S, v)); run(S, 60, () => { top = Math.max(top, v.sp); }); assert.ok(top <= 1.01, String(top));
  const e = sim.placeDepot(S, 'road', at(25, 30)).depot; assert.ok(sim.build(S, 'road', e.i, at(25, 25)).ok); run(S, 120, () => { top = Math.max(top, v.sp); }); assert.ok(!sim.overdue(S, v) && v.svc > S.day + 200 && top > 1.7);
});

test('rivs centret medan fordonet är på väg dit fortsätter det sin rutt', () => {
  const { S, buy } = line('road'), d = sim.placeDepot(S, 'road', at(25, 40)).depot; sim.build(S, 'road', d.i, at(25, 25)); const v = buy().vehicle; run(S, 60); v.svc = S.day; while (!v.svcAt) sim.tick(S); run(S, 3); assert.ok(sim.demolish(S, d.i).ok); const n = S.delivered.pass; run(S, 120); assert.equal(v.svcAt, 0); assert.ok(!v.lost && S.delivered.pass > n);
});

test('servicecentret lämnar resande och tar emot passagerare och varor', () => {
  const S = blank(); S.towns = []; S.occ.fill(0); const s = sim.placeStation(S, 'road', at(20, 40)).station, far = sim.placeStation(S, 'road', at(40, 40)).station; assert.deepEqual(s.cat.supply, []);
  const d = sim.placeDepot(S, 'road', at(22, 40)).depot; sim.build(S, 'road', s.i, far.i); assert.deepEqual(s.cat.supply, ['pass']); assert.deepEqual(s.cat.accept, ['pass', 'varor']); assert.deepEqual(far.cat.supply, []);
  run(S, 30); assert.ok(s.wait.pass > 15 && s.wait.pass < 60, String(s.wait.pass)); assert.equal(s.wait.post, 0); assert.equal(far.wait.pass, 0);
  const v = sim.addVehicle(S, 'last1', ['varor'], [s.id, far.id], false).vehicle, m = S.ledger[0].frakt || 0; Object.assign(v.holds[0], { n: 10, src: far.id, from: far.i, day: S.day, paid: 0 }); sim.tick(S); assert.ok(S.ledger[0].frakt > m); assert.ok(d.recv.varor >= 30); assert.equal(v.holds[0].n, 0);
  assert.ok(sim.demolish(S, d.i).ok); assert.deepEqual(s.cat.accept, []);
});

test('gamla sparfiler: fordonen får tid på sig och ingen fastnar', () => {
  const { S, ids } = line('road'); for (let k = 0; k < 5; k++) sim.addVehicle(S, 'buss1', ['pass'], ids, false); run(S, 30); delete S.depots; S.ver = 4; for (const v of S.vehicles) { delete v.svc; delete v.svcAt; }
  const Z = deserialize(serialize(S)); assert.equal(Z.ver, 6); assert.deepEqual(Z.depots, []); assert.ok(Z.events.some(e => /servicecenter/.test(e.text))); assert.equal(new Set(Z.vehicles.map(v => v.svc)).size, 5); assert.ok(Z.vehicles.every(v => v.svc - Z.day >= 180 && v.svc - Z.day < 366)); const n = Z.delivered.pass; run(Z, 60); assert.ok(Z.delivered.pass > n);
  assert.deepEqual(deserialize(serialize(Z)).vehicles.map(v => v.svc), Z.vehicles.map(v => v.svc));
});
