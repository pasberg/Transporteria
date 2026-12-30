import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize, openFile } from '../src/world.js';
import * as sim from '../src/sim.js';
import { close } from '../src/rivals.js';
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
    assert.ok(L.some(l => l.frakt > 0)); assert.ok(of(S.vehicles, r).every(v => v.kind === 'road' && v.orders.every(id => sim.byId(S.stations, id)?.co === r.id)));
  }
  assert.ok(S.vehicles.every(v => v.co)); for (const s of S.stations) for (const id of [...s.links, ...s.hub]) assert.equal(sim.byId(S.stations, id).co, s.co, 'ingen delar lager eller nav med ett annat bolag');
});

test('spelet går att spara och ladda mitt i, och fortsätter likadant', () => {
  const A = copy(), B = copy(); run(A, 40); run(B, 40); assert.equal(serialize(A), serialize(B)); assert.ok(openFile(serialize(old)).rivals.length === 3);
  const Z = JSON.parse(serialize(createWorld({ seed: 'x', size: 64 }))); delete Z.rivals; delete Z.who; const S = deserialize(JSON.stringify(Z)); assert.deepEqual(S.rivals, []); run(S, 40);
});

test('spelaren kan köra på motspelarnas vägar men inte riva dem eller använda deras hållplatser och servicecenter', () => {
  const S = copy(); S.money = 1e7; const r = S.rivals.find(q => S.who.some((w, i) => w === q.id && !sim.stationAt(S, i))), i = S.who.findIndex((w, k) => w === r.id && S.road[k] && !S.rail[k] && !sim.stationAt(S, k)), m = S.money;
  assert.equal(sim.roadOwner(S, i), r); for (const k of [i, of(S.stations, r)[0].i, of(S.depots, r)[0].i]) { const q = sim.demolish(S, k); assert.ok(!q.ok); assert.match(q.msg, new RegExp(r.firm.name)); } assert.equal(S.money, m); assert.ok(S.road[i]);
  const ends = r.lines[0].ends, no = sim.buyVehicle(S, 'last1', ['kol'], ends, true); assert.ok(!no.ok); assert.match(no.msg, /servicecenter/); assert.equal(sim.lines(S).length, 0);
});

test('spelarens vägar rivs aldrig, och ett bolag som förlorar vägen hittar en ny eller säljer', () => {
  const S = copy(); S.money = 1e7; const l = S.rivals[0].lines[0], v = S.vehicles.find(q => q.id === l.cars[0]), [a, b] = l.ends.map(id => sim.byId(S.stations, id)), P = sim.findPath(S, 'road', a.i, b.i);
  for (const i of P.slice(1, -1)) if (S.own[i] === 1 && !sim.stationAt(S, i)) { S.own[i] = 1; S.who[i] = 0; sim.demolish(S, i); } run(S, 260); assert.ok(!S.vehicles.some(q => q.co === 1 && q.lost && q.id === v.id)); assert.ok(S.money > 0);
});

test('ett bolag i konkurs försvinner men vägen ligger kvar och får rivas', () => {
  const S = copy(), r = S.rivals[1]; r.money = -900000; r.loan = 400000; const msgs = []; for (let k = 0; k < 20 * 900 && !r.closed; k++) { sim.tick(S); r.money = Math.min(r.money, -400000); for (const e of S.events.splice(0)) if (e.type === 'toast') msgs.push(e.text); }
  assert.ok(r.closed); assert.ok(msgs.some(t => t.includes('konkurs') && t.includes(r.firm.name))); for (const L of [S.vehicles, S.stations, S.depots]) assert.equal(of(L, r).length, 0);
  const i = S.who.findIndex((w, k) => w === r.id && S.road[k] && !S.rail[k] && !sim.stationAt(S, k)); assert.ok(i >= 0 && sim.demolish(S, i).ok); run(S, 60);
});

test('konkurrens: bolag som når samma hus delar på resenärerna', () => {
  const S = copy(); close(S, S.rivals[2]); S.money = 1e7; const t = S.towns.find(q => S.stations.some(s => s.cat.towns[0]?.id === q.id && s.share > 20)), s = S.stations.find(q => q.cat.towns[0]?.id === t.id && q.share > 20), before = s.share;
  const near = t.roads.filter(i => sim.canStation(S, 'road', i).ok).sort((a, b) => sim.manhattan(S, a, s.i) - sim.manhattan(S, b, s.i))[0]; const mine = sim.placeStation(S, 'road', near).station; assert.equal(mine.co, undefined); assert.ok(s.share < before && mine.share > 0);
});
