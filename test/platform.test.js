import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize, neighbor } from '../src/world.js';
import * as sim from '../src/sim.js';
import { PRICE, HOUSE_POP } from '../src/data.js';

const flat = () => { const S = createWorld({ seed: 'perrong', size: 96 }); for (const k of ['road', 'rail', 'own', 'occ', 'sig', 'portal', 'tun']) S[k].fill(0); S.hgt = new Uint8Array(S.hgt.length); S.terrain.fill(1); S.industries = []; S.cars = []; S.lights = []; S.money = 1e8; S.towns = []; return S; };
const at = (x, y) => y * 96 + x;
/** Två stationer med en liten by vid varje, i kolumn 12 och 50. */
function pair(len, dir = 1) {
  const S = flat(); for (const x of [12, 50]) { const t = { id: S.nextId++, name: `By${x}`, x, y: 44, roads: [at(x, 44)], houses: [0, 1, 2, 3].map(k => ({ i: at(x + k - 2, 42), l: 5, v: 0 })), g: -1e9, pop: 480, recv: {}, hist: [] }; t.houses.forEach(h => { S.occ[h.i] = 1; }); S.towns.push(t); }
  const st = [12, 50].map(x => sim.placeStation(S, 'rail', at(x, 46), { len, dir }).station); return { S, st, ids: st.map(s => s.id) };
}

test('perrongens längd avgör pris, yta och antal vagnar', () => {
  const { S, st, ids } = pair(3); assert.ok(sim.build(S, 'rail', st[0].i, st[1].i).ok);
  assert.deepEqual(st[0].tiles, [at(11, 46), at(12, 46), at(13, 46)]); for (const i of st[0].tiles) assert.equal(sim.stationAt(S, i), st[0]);
  const c = [1, 3].map(len => sim.canStation(S, 'rail', at(30, 20), { len }).cost); assert.equal(c[1] - c[0], 2 * (PRICE.platform + PRICE.rail));
  assert.ok(sim.addVehicle(S, 'lok1', Array(6).fill('pass'), ids, false).ok);
  const no = sim.addVehicle(S, 'lok2', Array(7).fill('pass'), ids, false); S.day = 366 * 6; assert.ok(!no.ok);
  assert.match(sim.addVehicle(S, 'lok2', Array(7).fill('pass'), ids, false).msg, /rymmer bara 6/);
  const m = S.money, p = sim.planExtend(S, st[0]); assert.ok(sim.extendStation(S, st[0]).ok); assert.equal(m - S.money, p.cost); assert.equal(sim.wagonsAt(st[0]), 8);
  assert.ok(!sim.addVehicle(S, 'lok2', Array(7).fill('pass'), ids, false).ok, 'kortaste perrongen gäller'); assert.ok(sim.extendStation(S, st[1]).ok);
  assert.ok(sim.addVehicle(S, 'lok2', Array(7).fill('pass'), ids, false).ok);
  while (sim.extendStation(S, st[0]).ok); assert.equal(st[0].tiles.length, 6);
});

test('perrongen följer spåret, ansluts i ändarna och rivs hel', () => {
  const S = flat(); sim.placeStation(S, 'rail', at(20, 10)); assert.ok(sim.build(S, 'rail', at(20, 10), at(20, 30)).ok);
  const r = sim.placeStation(S, 'rail', at(20, 20), { len: 4, dir: 1 }); assert.ok(r.ok, r.msg); assert.ok(r.station.tiles.every(i => i % 96 === 20));
  const mid = r.station.tiles[1]; assert.ok(!sim.canLink(S, 'rail', mid, 1)); const b = sim.build(S, 'rail', mid, at(40, 20)); assert.ok(b.ok); assert.equal(S.rail[mid], 5);
  assert.ok(sim.findPath(S, 'rail', mid, at(40, 20)));
  const Z = deserialize(serialize(S)); assert.deepEqual(Z.stations[1].tiles, r.station.tiles);
  assert.ok(sim.demolish(S, r.station.tiles[3]).ok); for (const i of r.station.tiles) { assert.equal(S.rail[i], 0); assert.equal(sim.stationAt(S, i), undefined); }
});

test('tåget står utmed perrongen och går fram och tillbaka', () => {
  const { S, st, ids } = pair(3); sim.build(S, 'rail', st[0].i, st[1].i); const v = sim.addVehicle(S, 'lok1', Array(6).fill('pass'), ids, false).vehicle; let seen = 0, trips = 0, was = '';
  while (S.day < 400) { sim.tick(S); S.events = []; if (v.state === 'load' && was === 'move') { trips++; } if (v.state === 'load' && trips) { seen++; assert.equal(v.pull, 0, 'alla vagnar syns'); assert.deepEqual(sim.ownedTiles(S, v), []); assert.ok(v.trail.slice(-3).every(i => sim.stationAt(S, i))); } was = v.state; }
  assert.ok(trips > 6 && seen > 10, `${trips} ${seen}`);
});

test('hus kan rivas: dyrt, färre invånare och tomten står tom', () => {
  const S = createWorld({ seed: 'h128', money: 1e6 }), t = S.towns[0], h = t.houses.find(q => q.l === 3), p = t.pop, m = S.money, n = t.houses.length;
  assert.ok(!sim.demolish(S, h.i).ok); const r = sim.razeHouse(S, h.i); assert.ok(r.ok, r.msg);
  assert.equal(m - S.money, PRICE.house.base + PRICE.house.pop * HOUSE_POP[3]); assert.equal(p - t.pop, HOUSE_POP[3]); assert.equal(t.houses.length, n - 1); assert.equal(S.occ[h.i], 0);
  for (let k = 0; k < 80; k++) sim.growTown(S, t); assert.equal(S.occ[h.i], 0);
  S.money = 10; assert.match(sim.razeHouse(S, t.houses[0].i).msg, /råd/); S.money = 1e7; while (t.houses.length > 3) assert.ok(sim.razeHouse(S, t.houses[0].i).ok); assert.ok(!sim.razeHouse(S, t.houses[0].i).ok);
});

test('orter växer mot hållplatser och industrier, och hus stänger sällan gator', () => {
  const lean = dx => { const S = flat(), t = { id: S.nextId++, name: 'Mitt', x: 48, y: 48, roads: [at(48, 48)], houses: [], g: 0, pop: 0, recv: {}, hist: [] }; S.towns = [t]; S.own[t.roads[0]] = 2; sim.build(S, 'road', at(47, 48), at(49, 48)); S.own[at(47, 48)] = S.own[at(49, 48)] = 2; t.roads.push(at(47, 48), at(49, 48));
    for (let k = 0; k < 25; k++) sim.growTown(S, t); if (dx) for (const y of [46, 50]) assert.ok(sim.placeStation(S, 'road', at(48 + dx, y)).ok); const old = new Set(t.houses.map(h => h.i)); for (let k = 0; k < 70; k++) sim.growTown(S, t);
    const L = t.houses.filter(h => !old.has(h.i)); return L.reduce((a, h) => a + h.i % 96 - 48, 0) / L.length; };
  const [w, o, e] = [-13, 0, 13].map(lean); console.log('tyngdpunkt för nya hus: väst', w.toFixed(1), 'inget', o.toFixed(1), 'öst', e.toFixed(1)); assert.ok(e > o + 0.8 && w < o - 0.8);
  let ends = 0, shut = 0; for (const seed of ['a', 'b']) { const S = createWorld({ seed }); for (const t of S.towns) for (const r of t.roads) for (let d = 0; d < 4; d++) if (S.road[r] === 1 << d) { ends++; if (S.occ[neighbor(S, r, (d + 2) % 4)] === 1) shut++; } }
  console.log(`återvändsgator: ${ends}, stängda av hus: ${shut}`); assert.ok(shut < ends * 0.15);
});
