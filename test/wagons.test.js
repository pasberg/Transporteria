import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize } from '../src/world.js';
import * as sim from '../src/sim.js';
import { WAGON } from '../src/data.js';

const N = 96, at = (x, y) => y * N + x;
function pair(len = 4) {
  const S = createWorld({ seed: 'vagnar', size: N }); for (const k of ['road', 'rail', 'own', 'occ', 'sig', 'portal', 'tun']) S[k].fill(0); S.hgt = new Uint8Array(S.hgt.length); S.terrain.fill(1); S.industries = []; S.cars = []; S.lights = []; S.money = 1e7; S.towns = [];
  for (const x of [12, 50]) { const t = { id: S.nextId++, name: `By${x}`, x, y: 44, roads: [at(x, 44)], houses: [0, 1, 2, 3].map(k => ({ i: at(x + k - 2, 42), l: 5, v: 0 })), g: -1e9, pop: 480, recv: {}, hist: [] }; t.houses.forEach(h => { S.occ[h.i] = 1; }); S.towns.push(t); }
  const st = [12, 50].map(x => sim.placeStation(S, 'rail', at(x, 46), { len, dir: 1 }).station); assert.ok(sim.build(S, 'rail', st[0].i, st[1].i).ok); const depot = sim.placeDepot(S, 'rail', at(30, 48)).depot; assert.ok(sim.build(S, 'rail', depot.i, at(24, 46)).ok); return { S, st, depot, v: sim.addVehicle(S, 'lok1', ['pass', 'pass'], st.map(s => s.id), false).vehicle };
}
const until = (S, f, max = 400) => { const e = S.day + max; while (S.day < e && !f()) { sim.tick(S); S.events = []; } assert.ok(f(), 'hann inte'); };

test('vagnar byts i servicecentret, till rätt pris', () => {
  const { S, depot, v } = pair(), sell = sim.sellValue(v); assert.deepEqual(sim.setWagons(S, v, ['pass', 'pass', 'post', 'post']), { ok: true, done: false }); assert.equal(v.cargos.length, 2);
  const L = S.ledger.at(-1), m = L.fordon; until(S, () => !v.refit); assert.equal(v.trail.at(-1), depot.i); assert.equal(m - L.fordon, 2 * WAGON.price); assert.equal(sim.sellValue(v) - sell, WAGON.price); assert.deepEqual(v.holds.map(h => [h.c, h.cap]), [['pass', 80], ['post', 60]]); assert.equal(L.service || 0, 0, 'ingen service så långt i förväg');
  sim.setWagons(S, v, ['pass', 'post', 'post']); until(S, () => !v.refit); assert.equal(m - L.fordon, 1.5 * WAGON.price); assert.equal(v.cargos.length, 3);
  assert.match(sim.setWagons(S, v, Array(7).fill('pass')).msg, /högst 6/); assert.ok(!sim.setWagons(S, v, []).ok); S.money = 0; assert.match(sim.setWagons(S, v, Array(5).fill('pass')).msg, /råd/);
});

test('perrongen sätter gränsen, och ett vägfordon har inga vagnar', () => {
  const { S, v } = pair(2); assert.equal(sim.wagonLimit(S, v), 4); assert.match(sim.setWagons(S, v, Array(5).fill('pass')).msg, /rymmer bara 4/); assert.ok(!sim.setWagons(S, { kind: 'road' }, ['pass']).ok);
});

test('bytet klarar en sparfil, och tåget kör vidare som förut', () => {
  const { S, v } = pair(); until(S, () => v.state === 'move' && v.trail.length > 8 && !sim.stationAt(S, v.trail.at(-1))); sim.setWagons(S, v, Array(6).fill('pass'));
  const Z = deserialize(serialize(S)), w = Z.vehicles[0]; until(Z, () => !w.refit); assert.equal(w.cargos.length, 6); assert.equal(w.holds[0].cap, 240);
  let trips = 0, was = ''; const e = Z.day + 300; while (Z.day < e) { sim.tick(Z); Z.events = []; if (w.state === 'load') { if (was === 'move') trips++; assert.equal(w.pull, 0, 'hela tåget syns vid perrongen'); assert.deepEqual(sim.ownedTiles(Z, w), []); } was = w.state; } assert.ok(trips > 4, String(trips)); assert.ok(!w.lost);
});

test('last som inte får plats lämnas kvar och försvinner inte', () => {
  const { S, st, v } = pair(); st[0].wait.pass = 200; v.full = true; v.svc = 1e9; until(S, () => v.holds[0].n >= 70 && v.state === 'load'); const a = v.holds[0].n + st[0].wait.pass; sim.setWagons(S, v, ['pass']); sim.tick(S);
  assert.ok(v.svcAt); assert.ok(Math.abs(v.holds[0].n + st[0].wait.pass - a) < 1); assert.equal(v.holds[0].n, 40); until(S, () => !v.refit); assert.deepEqual(v.cargos, ['pass']); assert.equal(v.holds[0].n, 40);
  until(S, () => v.state === 'load'); const s = sim.stationAt(S, v.trail.at(-1));
  v.holds = [{ c: 'kol', cap: 40, n: 40, src: 1, from: st[1].i, day: S.day - 5, paid: 80 }]; v.cargos = ['kol', 'kol']; s.lots = [{ c: 'kol', n: 390, from: s.i, day: 0, paid: 0 }]; sim.setWagons(S, v, ['kol']); sim.tick(S); assert.equal(v.holds[0].n, 40, 'fullt lager: vänta'); assert.ok(!v.svcAt);
  s.lots[0].n = 0; v.svcTry = 0; if (v.state === 'load') { sim.tick(S); assert.equal(v.holds[0].n, 20); assert.equal(s.lots[0].n, 20); assert.ok(s.lots[0].paid >= 40); }
});
