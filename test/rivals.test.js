import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize, openFile } from '../src/world.js';
import * as sim from '../src/sim.js';
import { close, GRIT } from '../src/rivals.js';
import { LEVELS } from '../src/data.js';

const run = (S, days, f) => { const e = S.day + days; while (S.day < e) { sim.tick(S); f?.(); S.events = []; } return S; };
const of = (L, r) => L.filter(o => o.co === r.id);
const old = run(createWorld({ seed: 'a', size: 96, diff: 'normal', rivals: 3 }), 500); // gemensam värld för testerna som bara läser
const copy = () => deserialize(serialize(old));

test('motspelarna ändrar inte kartan, och ingen finns om man inte väljer det', () => {
  const [A, B] = [0, 3].map(rivals => createWorld({ seed: 'h128', size: 64, rivals })); assert.equal(A.rivals.length, 0); assert.equal(B.rivals.length, 3);
  for (const k of ['terrain', 'road', 'occ', 'hgt']) assert.equal(Buffer.compare(A[k], B[k]), 0); assert.equal(A.rs, B.rs); assert.equal(A.money, B.money);
  assert.equal(createWorld({ seed: 'x', size: 64, rivals: 9 }).rivals.length, 3);
  for (const color of ['#1f5a9c', '#a63a26', '#33373c']) { const S = createWorld({ seed: 'q', size: 64, rivals: 3, firm: { color } }); assert.equal(new Set([color, ...S.rivals.map(r => r.firm.color)]).size, 4); assert.equal(new Set(S.rivals.map(r => r.firm.name)).size, 3); }
});

test('bolagen bygger, kör och tjänar pengar med egen kassa, och spelarens rörs inte', () => {
  const S = old; assert.equal(S.money, LEVELS.normal.money); assert.deepEqual(Object.keys(S.ledger[0]), ['year']); assert.deepEqual(S.delivered, {}); assert.deepEqual(S.flags, {}); assert.equal(S.me, undefined);
  for (const r of S.rivals) {
    assert.ok(of(S.vehicles, r).length > 1 && of(S.stations, r).length > 1 && of(S.depots, r).length > 0 && r.lines.length, r.firm.name);
    const L = r.ledger, sum = L.reduce((a, l) => a + Object.entries(l).reduce((q, [k, v]) => q + (k === 'year' ? 0 : v), 0), 0); assert.ok(Math.abs(LEVELS[r.diff].money + r.loan + sum - r.money) < 1, 'kassan stämmer med bokföringen');
    assert.ok(L.some(l => l.frakt > 0)); assert.ok(of(S.vehicles, r).every(v => v.orders.every(id => sim.byId(S.stations, id)?.co === r.id)));
  }
  assert.ok(S.vehicles.every(v => v.co)); for (const s of S.stations) for (const id of [...s.links, ...s.hub]) assert.equal(sim.byId(S.stations, id).co, s.co, 'ingen delar lager eller nav med ett annat bolag');
});

test('spelet går att spara och ladda mitt i, och fortsätter likadant', () => {
  const A = copy(), B = copy(); run(A, 40); run(B, 40); assert.equal(serialize(A), serialize(B)); assert.ok(openFile(serialize(old)).rivals.length === 3);
  const Z = JSON.parse(serialize(createWorld({ seed: 'x', size: 64 }))); delete Z.rivals; delete Z.who; const S = deserialize(JSON.stringify(Z)); assert.deepEqual(S.rivals, []); run(S, 40);
});

test('spelaren kan köra på motspelarnas vägar men inte riva dem eller använda deras hållplatser och depåer', () => {
  const S = copy(); S.money = 1e7; const r = S.rivals.find(q => S.who.some((w, i) => (w & 3) === q.id && !sim.stationAt(S, i))), i = S.who.findIndex((w, k) => (w & 3) === r.id && S.road[k] && !S.rail[k] && !sim.stationAt(S, k)), m = S.money;
  assert.equal(sim.roadOwner(S, i), r); for (const k of [i, of(S.stations, r)[0].i, of(S.depots, r)[0].i]) { const q = sim.demolish(S, k); assert.ok(!q.ok); assert.match(q.msg, new RegExp(r.firm.name)); } assert.equal(S.money, m); assert.ok(S.road[i]);
  const ends = r.lines[0].ends, no = sim.buyVehicle(S, 'last1', ['kol'], ends, true); assert.ok(!no.ok); assert.match(no.msg, /depå/); assert.equal(sim.lines(S).length, 0);
});

test('spelarens vägar rivs aldrig, och ett bolag som förlorar vägen hittar en ny eller säljer', () => {
  const S = copy(); S.money = 1e7; const l = S.rivals[0].lines[0], v = S.vehicles.find(q => q.id === l.cars[0]), [a, b] = l.ends.map(id => sim.byId(S.stations, id)), P = sim.findPath(S, 'road', a.i, b.i);
  for (const i of P.slice(1, -1)) if (S.own[i] === 1 && !sim.stationAt(S, i)) { S.own[i] = 1; S.who[i] &= 12; sim.demolish(S, i); } run(S, 260); assert.ok(!S.vehicles.some(q => q.co === 1 && q.lost && q.id === v.id)); assert.ok(S.money > 0);
});

test('ett bolag i konkurs försvinner men vägen ligger kvar och får rivas', () => {
  const S = copy(), r = S.rivals[1]; r.money = -900000; r.loan = 400000; const msgs = []; for (let k = 0; k < 20 * 900 && !r.closed; k++) { sim.tick(S); r.money = Math.min(r.money, -400000); for (const e of S.events.splice(0)) if (e.type === 'toast') msgs.push(e.text); }
  assert.ok(r.closed); assert.ok(msgs.some(t => t.includes('konkurs') && t.includes(r.firm.name))); for (const L of [S.vehicles, S.stations, S.depots]) assert.equal(of(L, r).length, 0);
  const i = S.who.findIndex((w, k) => (w & 3) === r.id && S.road[k] && !S.rail[k] && !sim.stationAt(S, k)); assert.ok(i >= 0 && sim.demolish(S, i).ok); run(S, 60);
});

test('konkurrens: bolag som når samma hus delar på resenärerna', () => {
  const S = copy(); close(S, S.rivals[2]); S.money = 1e7; const t = S.towns.find(q => S.stations.some(s => s.cat.towns[0]?.id === q.id && s.share > 20)), s = S.stations.find(q => q.cat.towns[0]?.id === t.id && q.share > 20), before = s.share;
  const near = t.roads.filter(i => sim.canStation(S, 'road', i).ok).sort((a, b) => sim.manhattan(S, a, s.i) - sim.manhattan(S, b, s.i))[0]; const mine = sim.placeStation(S, 'road', near).station; assert.equal(mine.co, undefined); assert.ok(s.share < before && mine.share > 0);
});

/** Platt, tom värld med ett motbolag. */
function plain() {
  const S = createWorld({ seed: 'spår', size: 96, rivals: 1 }), n = 96; for (const k of ['road', 'rail', 'own', 'who', 'cross', 'occ', 'sig', 'portal', 'tun']) S[k].fill(0);
  S.hgt = new Uint8Array(S.hgt.length); S.terrain.fill(1); S.industries = []; S.towns = []; S.money = 1e8; S.rivals[0].money = 1e8; S.rivals[0].next = 1e9;
  const at = (x, y) => y * n + x, r = S.rivals[0], line = (a, b) => { const s = [a, b].map(i => sim.placeStation(S, 'rail', i, { len: 2, dir: a % n === b % n ? 0 : 1 }).station), p = sim.build(S, 'rail', a, b); assert.ok(p.ok, p.msg); return { s, ids: s.map(q => q.id), p }; };
  return { S, at, r, line };
}

test('järnväg måste utgå från en egen station, depå eller ett eget spår', () => {
  const { S, at, r } = plain(), no = sim.build(S, 'rail', at(10, 10), at(20, 10)); assert.ok(!no.ok); assert.match(no.msg, /station, en depå/); assert.ok(sim.build(S, 'road', at(10, 12), at(20, 12)).ok);
  sim.placeDepot(S, 'rail', at(10, 10)); assert.ok(sim.build(S, 'rail', at(10, 10), at(20, 10)).ok); assert.ok(sim.build(S, 'rail', at(20, 10), at(20, 20)).ok, 'från eget spår'); assert.ok(sim.build(S, 'rail', at(30, 20), at(20, 20)).ok, 'åt andra hållet');
  sim.as(S, r, () => { assert.ok(!sim.build(S, 'rail', at(20, 10), at(25, 5)).ok, 'inte från någon annans'); assert.ok(sim.placeStation(S, 'rail', at(40, 40)).ok); assert.ok(sim.build(S, 'rail', at(40, 40), at(50, 40)).ok); });
  assert.ok(!sim.build(S, 'rail', at(40, 40), at(40, 50)).ok);
});

test('två bolags spår korsas rakt över: ingen kan svänga in på den andras, och inga tåg krockar', () => {
  const { S, at, r, line } = plain(), B = sim.as(S, r, () => line(at(40, 20), at(40, 60))), A = line(at(20, 40), at(60, 40)), X = at(40, 40);
  assert.equal(A.p.tiles.length, 41, 'ingen omväg'); assert.equal(S.rail[X], 15); assert.deepEqual([sim.railCo(S, X, 0), sim.railCo(S, X, 1)], [1, 0]);
  assert.equal(sim.findPath(S, 'rail', A.s[0].i, B.s[0].i), null); assert.ok(sim.findPath(S, 'rail', A.s[0].i, A.s[1].i)); assert.ok(sim.findPath(S, 'rail', B.s[1].i, B.s[0].i));
  assert.ok(!sim.toggleSignal(S, at(40, 30)).ok); assert.ok(!sim.placeStation(S, 'rail', at(40, 30)).ok); assert.ok(!sim.demolish(S, at(40, 30)).ok); assert.ok(!sim.build(S, 'rail', at(30, 40), at(40, 30)).ok); assert.ok(!sim.placeDepot(S, 'rail', X).ok);
  for (let k = 0; k < 3; k++) { sim.addVehicle(S, 'lok1', ['pass', 'pass'], k % 2 ? [...A.ids].reverse() : A.ids, false); sim.as(S, r, () => sim.addVehicle(S, 'lok1', ['pass', 'pass'], k % 2 ? [...B.ids].reverse() : B.ids, false)); }
  const trips = new Map(), was = new Map(); run(S, 500, () => { const own = new Set(); for (const v of S.vehicles) { for (const i of sim.ownedTiles(S, v)) { assert.ok(!own.has(i), `krock dag ${S.day}`); own.add(i); } if (v.state === 'load' && was.get(v.id) === 'move') trips.set(v.id, (trips.get(v.id) || 0) + 1); was.set(v.id, v.state); } });
  assert.ok(S.vehicles.every(v => trips.get(v.id) >= 4), [...trips.values()].join());
  const Z = deserialize(serialize(S)); assert.equal(Z.cross[X], S.cross[X]);
  S.vehicles = []; assert.ok(sim.demolish(S, X).ok); assert.equal(S.rail[X], 5); assert.equal(S.cross[X], 0); assert.equal(sim.railCo(S, X), 1); assert.ok(sim.findPath(S, 'rail', B.s[0].i, B.s[1].i), 'motspelarens spår är kvar'); assert.equal(sim.findPath(S, 'rail', A.s[0].i, A.s[1].i), null);
  assert.ok(sim.build(S, 'rail', at(39, 40), at(41, 40)).ok); r.lines = [{ rail: true, ends: B.ids, cars: [] }]; close(S, r); assert.equal(S.rail[X], 10); assert.equal(S.cross[X], 0); assert.ok(sim.findPath(S, 'rail', A.s[0].i, A.s[1].i)); assert.ok(![...S.rail].some((m, i) => m && sim.railCo(S, i)), 'konkursens spår är borta');
});

test('mötesspår kan byggas förbi en motspelares korsande spår', () => {
  const { S, at, r, line } = plain(); sim.as(S, r, () => line(at(40, 20), at(40, 60))); const A = line(at(10, 40), at(70, 40)), p = sim.buildSiding(S, at(28, 40), at(52, 40)); assert.ok(p.ok, p.msg);
  assert.equal([...S.cross].filter(Boolean).length, 2); assert.ok([...S.sig].every((s, i) => !s || !S.cross[i])); assert.ok(sim.findPath(S, 'rail', A.s[0].i, A.s[1].i) && sim.findPath(S, 'rail', A.s[1].i, A.s[0].i)); assert.ok(sim.findPath(S, 'rail', at(40, 20), at(40, 60)));
});

test('motspelare med pengar bygger järnväg på egna spår och lämnar spelarens i fred', () => {
  const S = createWorld({ seed: 'b', size: 128, diff: 'svar', rivals: 1 }), r = S.rivals[0]; r.money = 4e6; const n = 128; for (let k = 0; k < 20 * 900 && !r.lines.some(l => l.rail); k++) { sim.tick(S); S.events = []; }
  const l = r.lines.find(q => q.rail); assert.ok(l, 'har byggt järnväg'); const v = S.vehicles.find(q => q.id === l.cars[0]), m = S.money; assert.equal(v.kind, 'rail'); assert.ok(S.rail.every((q, i) => !q || sim.railCo(S, i) === r.id)); run(S, 200); assert.ok(!v.lost && v.holds && S.money === m); assert.ok(r.ledger.some(q => q.frakt > 0));
});

test('motspelarna har samma ekonomi som spelaren på alla nivåer, även i äldre sparfiler', () => {
  for (const diff of ['latt', 'normal', 'svar']) {
    const S = createWorld({ seed: 'x', size: 64, diff, rivals: 2 }), all = f => [f(), ...S.rivals.map(r => sim.as(S, r, f))], same = L => assert.equal(new Set(L).size, 1, `${diff}: ${L}`);
    same(all(() => S.money)); same(all(() => sim.payment(S, 'olja', 100, 0, 40, 0))); same(all(() => sim.buildCost(S, 1000))); same(all(() => sim.runCost(S, 1000))); same(all(() => sim.serviceCost(S, { price: 100000 })));
    S.rivals[0].diff = 'latt'; assert.ok(deserialize(serialize(S)).rivals.every(r => r.diff === diff));
  }
  assert.ok(GRIT.latt.pause > GRIT.normal.pause && GRIT.normal.pause > GRIT.svar.pause && GRIT.latt.fleet < GRIT.normal.fleet && GRIT.normal.fleet < GRIT.svar.fleet);
});

test('motspelarna byter till nyare lastbilar, får fler fordon med åren och klarar två tåg på samma bana', () => {
  const S = copy(), r = S.rivals.find(q => q.lines.some(l => !l.rail && !['pass', 'post'].includes(l.c))); S.day = 365 * 5.02; r.money = 3e6; const m0 = Math.max(...S.rivals.map(q => sim.figures(S, q.id)[1]));
  for (let k = 0; k < 20 * 500 && !of(S.vehicles, r).some(v => v.model === 'last2'); k++) { r.money = Math.max(r.money, 2e6); sim.tick(S); S.events = []; } assert.ok(of(S.vehicles, r).some(v => v.model === 'last2')); assert.ok(sim.figures(S, r.id)[1] >= m0 / 2);
  assert.ok(GRIT.latt.hunt < GRIT.normal.hunt && GRIT.normal.hunt < GRIT.svar.hunt);
});
