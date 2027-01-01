import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize, shapeOf } from '../src/world.js';
import { CARGO } from '../src/data.js';
import * as sim from '../src/sim.js';

function flat(size = 64) { // tom, platt värld
  const S = createWorld({ seed: 'platt', size });
  for (const k of ['road', 'rail', 'own', 'occ', 'sig', 'portal', 'tun']) S[k].fill(0);
  S.hgt = new Uint8Array(S.hgt.length); S.terrain.fill(1); S.industries = []; S.stations = []; S.towns = []; S.cars = []; S.lights = []; S.money = 1e8;
  return { S, at: (x, y) => y * size + x };
}
const ind = (S, type, x, y) => { const o = { id: S.nextId++, type, x, y, name: type, stock: {}, input: {}, made: 0, moved: 0, last: {}, prod: 100, activeDay: -99 }; for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) S.occ[(y + b) * S.size + x + a] = 2; S.industries.push(o); return o; };
const town = (S, x, y, n = 6) => { const t = { id: S.nextId++, name: 'T' + x + y, x, y, houses: [], roads: [y * S.size + x], g: -1e9, pop: 0, recv: {}, hist: [] }; for (let k = 0; k < n; k++) { const i = (y - 1) * S.size + x + k - 2; t.houses.push({ i, l: 4, v: 0 }); S.occ[i] = 1; t.pop += 64; } S.towns.push(t); return t; };
const day = (S, n, f) => { const e = S.day + n; while (S.day < e) { sim.tick(S); f?.(); } S.events = []; };
const pos = c => { const a = c.trail.at(-1), b = c.path?.[0]; return [a, b, c.p]; };

test('bilar håller avstånd och köar bakom en långsammare', () => {
  const { S, at } = flat(); town(S, 6, 10); town(S, 50, 10);
  const a = sim.placeStation(S, 'road', at(6, 11)).station, b = sim.placeStation(S, 'road', at(50, 11)).station;
  assert.ok(sim.build(S, 'road', a.i, b.i).ok);
  for (let k = 0; k < 12; k++) assert.ok(sim.addVehicle(S, k % 3 ? 'post1' : 'buss1', [k % 3 ? 'post' : 'pass'], [a.id, b.id], false).ok);
  let held = 0;
  day(S, 400, () => {
    const L = new Map();
    for (const v of S.vehicles) if (v.state === 'move' && v.path?.length && v.p > 0) { const [x, y, p] = pos(v), k = x + '>' + y; L.set(k, [...(L.get(k) || []), p]); if (v.held) held++; }
    for (const l of L.values()) { l.sort((x, y) => x - y); for (let i = 1; i < l.length; i++) assert.ok(l[i] - l[i - 1] > 0.3, `avstånd ${l[i] - l[i - 1]}`); }
  });
  assert.ok(held > 0); assert.ok(S.delivered.pass > 200 && S.delivered.post > 50);
});

test('bommar: aldrig bil och tåg på samma plankorsning', () => {
  const { S, at } = flat(); S.money = 1e8;
  const T = [town(S, 6, 30), town(S, 54, 30), town(S, 30, 6), town(S, 30, 54)];
  const A = sim.placeStation(S, 'rail', at(6, 32), { len: 2 }).station, B = sim.placeStation(S, 'rail', at(54, 32), { len: 2 }).station;
  const C = sim.placeStation(S, 'road', at(30, 8)).station, D = sim.placeStation(S, 'road', at(30, 56)).station;
  S.occ[at(28, 53)] = 0; for (const h of T[3].houses) if (h.i === at(30, 53)) S.occ[h.i] = 0;
  assert.ok(sim.build(S, 'rail', A.i, B.i).ok); assert.ok(sim.build(S, 'road', C.i, D.i).ok);
  assert.ok(sim.buildSiding(S, A.i, B.i).ok);
  for (let k = 0; k < 4; k++) sim.addVehicle(S, 'lok1', ['pass', 'pass', 'post'], k % 2 ? [A.id, B.id] : [B.id, A.id], false);
  for (let k = 0; k < 14; k++) sim.addVehicle(S, 'buss1', ['pass'], k % 2 ? [C.id, D.id] : [D.id, C.id], false);
  const X = []; S.road.forEach((r, i) => { if (r && S.rail[i]) X.push(i); }); assert.equal(X.length, 2);
  let gate = 0; const trips = new Map();
  day(S, 700, () => {
    for (const x of X) {
      const car = S.vehicles.some(v => { if (v.kind !== 'road' || v.state !== 'move' || !v.path?.length) return false; const [a, b, p] = pos(v); return (a === x && p < 0.35) || (b === x && p > 0.65); });
      const train = S.vehicles.some(v => { if (v.kind !== 'rail' || v.state !== 'move') return false; const own = sim.ownedTiles(S, v); return own.includes(x) && (!v.path?.slice(0, v.clr).includes(x) || (v.path[0] === x && v.p > 0.3)); });
      assert.ok(!(car && train), 'kollision dag ' + S.day);
    }
    for (const v of S.vehicles) { if (v.held === 'gate') gate++; if (v.state === 'load' && v.dwell < 0.06) trips.set(v.id, (trips.get(v.id) || 0) + 1); }
  });
  assert.ok(gate > 0, 'någon väntar vid bommen'); assert.ok(S.vehicles.every(v => trips.get(v.id) > 4));
});

test('ortsbor kör, stannar för rött och trafiken flyter i en stor värld', () => {
  const S = createWorld({ seed: 'stad', size: 96 }); S.lights = []; sim.refreshLights(S);
  assert.ok(S.lights.length > 0, 'stora orter har trafikljus');
  let max = 0, seen = new Set(), red = 0;
  day(S, 200, () => { max = Math.max(max, S.cars.length); for (const c of S.cars) { seen.add(c.id); const [a, b, p] = pos(c); if (S.lights.includes(b) && Math.abs(p - 0.36) < 0.01 && c.sp === 0) red++; } });
  console.log('ortsbor: max', max, 'bilar, totalt', seen.size, 'resor'); assert.ok(max > 15 && seen.size > 100 && red > 0);
  assert.ok(S.cars.every(c => c.jam < 25));
});

test('omlastning: lastbil till tåg med full betalning vid målet', () => {
  const { S, at } = flat(96);
  const mine = ind(S, 'skogsbruk', 5, 10), mill = ind(S, 'sagverk', 80, 40);
  const P = (k, x, y) => { const r = sim.placeStation(S, k, at(x, y), { len: 2 }); assert.ok(r.ok, r.msg); return r.station; };
  const m = P('road', 8, 11), x = P('road', 30, 11), y = P('rail', 31, 13), z = P('rail', 78, 40);
  assert.ok(sim.build(S, 'road', m.i, x.i).ok && sim.build(S, 'rail', y.i, z.i).ok);
  assert.match(sim.checkRoute(S, 'road', [m.id, x.id], ['timmer']).join(), /Omlasta/);
  assert.deepEqual(sim.checkRoute(S, 'road', [m.id, x.id], ['timmer'], [x.id]), []);
  for (let k = 0; k < 3; k++) sim.addVehicle(S, 'last1', ['timmer'], [m.id, x.id], true, [x.id]);
  assert.ok(sim.supplyOf(S, y).includes('timmer')); assert.deepEqual(sim.checkRoute(S, 'rail', [y.id, z.id], ['timmer']), []);
  day(S, 250); assert.ok(x.lots[0].n <= 200 && x.lots[0].n > 100, 'lagret fylls men blir inte överfullt'); assert.equal(S.ledger[0].frakt, undefined);
  sim.addVehicle(S, 'lok1', Array(4).fill('timmer'), [y.id, z.id], true);
  day(S, 400); assert.ok(S.delivered.timmer >= 160); assert.ok((mill.stock.virke || 0) > 50);
  const perTon = (S.ledger[0].frakt + (S.ledger[1]?.frakt || 0)) / S.delivered.timmer, full = CARGO.timmer.cost + sim.manhattan(S, m.i, z.i) * CARGO.timmer.rate;
  assert.ok(perTon > full * 0.3 && perTon <= full * 1.01, `${perTon} av ${full}`);
  assert.ok(S.vehicles.every(v => v.year + v.lastYear > 0), 'alla i kedjan går med vinst');
});

test('fullt lager stoppar förädlingen', () => {
  const { S } = flat(); const o = ind(S, 'sagverk', 20, 20); o.input.timmer = 5000; day(S, 100);
  assert.equal(o.stock.virke, 500); assert.equal(Math.round(o.input.timmer), 4500);
});

test('tunnlar byggs, används, kostar mer och kan rivas', () => {
  for (const kind of ['road', 'rail']) {
    const S = createWorld({ seed: 'h128' }), N = S.size ** 2; S.money = 1e9; let plan;
    for (let i = 0; i < N && !plan; i++) { const p = shapeOf(S).slope[i] ? sim.planTunnel(S, kind, i, true) : {}; if (p.ok && p.tiles.length > 5) plan = p; }
    const r = sim.buildTunnel(S, kind, plan.a, true); assert.ok(r.ok, r.msg);
    assert.ok(r.cost > r.tiles.length * (kind === 'road' ? 5000 : 10000));
    const path = sim.findPath(S, kind, r.a, r.b); assert.equal(path.length, r.tiles.length - 1); assert.ok(path.slice(0, -1).every(n => n >= N));
    assert.ok(sim.findPath(S, kind, r.b, r.a)); assert.ok(!sim.buildTunnel(S, kind, plan.a).ok);
    const Z = deserialize(serialize(S)); assert.ok(sim.findPath(Z, kind, r.a, r.b));
    assert.ok(sim.demolish(S, r.b).ok); assert.equal(sim.findPath(S, kind, r.a, r.b), null); assert.ok(S.tun.every(t => !t) && S.portal.every(t => !t));
    assert.equal(S[kind][r.a], 0);
  }
});

test('trafik genom tunnel i kuperad terräng', () => {
  const S = createWorld({ seed: 'h128' }), n = S.size; S.money = 1e9; let done = 0;
  for (let i = 0; i < n * n && done < 3; i++) {
    if (!shapeOf(S).slope[i]) continue; const p = sim.planTunnel(S, 'rail', i, true); if (!p.ok || p.tiles.length < 5) continue;
    const out = (a, d) => { let t = a; const D = [-n, 1, n, -1][d]; for (let k = 1; k < 14; k++) { t += D; if (t < 0 || t >= n * n || S.portal[t]) return -1; if (k > 1 && sim.canStation(S, 'rail', t).ok) return t; } return -1; };
    const a = out(p.a, (p.d + 2) % 4), b = out(p.b, p.d); if (a < 0 || b < 0) continue;
    const t = sim.buildTunnel(S, 'rail', i, true); if (!t.ok) continue;
    const s = [a, b].map(q => sim.placeStation(S, 'rail', q)); if (!s[0].ok || !s[1].ok) continue;
    if (!sim.build(S, 'rail', a, p.a).ok || !sim.build(S, 'rail', p.b, b).ok) continue;
    const ids = s.map(q => q.station.id); for (let k = 0; k < 2; k++) sim.addVehicle(S, 'lok1', ['pass', 'pass'], k ? ids : [...ids].reverse(), false); done++;
  }
  assert.ok(done >= 1); let under = 0; const at = new Map();
  day(S, 150, () => { for (const v of S.vehicles) { if (v.trail.at(-1) >= n * n) under++; if (v.state === 'load') at.set(v.id, new Set([...(at.get(v.id) || []), v.cur])); } });
  assert.ok(under > 0); assert.ok(S.vehicles.every(v => at.get(v.id)?.size === 2));
});

test('två spår intill varandra: en bil som står på det första släpps över det andra, så att tåget inte blockeras', () => {
  const { S } = flat(), n = S.size, at = (x, y) => y * n + x; S.money = 1e8;
  const s = [[10, 25], [32, 25]].map(([x, y]) => sim.placeStation(S, 'road', at(x, y)).station); assert.ok(sim.build(S, 'road', s[0].i, s[1].i).ok);
  const rails = [20, 21].map(x => { const s = [5, 45].map(y => sim.placeStation(S, 'rail', at(x, y), { len: 2, dir: 0 }).station); for (let y = 5; y < 45; y++) assert.ok(sim.build(S, 'rail', at(x, y), at(x, y + 1)).ok); return s.map(q => q.id); }); assert.ok([20, 21].every(x => S.rail[at(x, 25)] && S.road[at(x, 25)]), 'två övergångar i rad');
  rails.forEach((ids, k) => sim.addVehicle(S, 'lok1', ['pass', 'pass'], k ? [...ids].reverse() : ids, false)); for (let k = 0; k < 14; k++) { sim.addVehicle(S, 'last1', ['kol'], k % 2 ? [s[1].id, s[0].id] : s.map(q => q.id), false); for (let q = 0; q < 30; q++) sim.tick(S); }
  let worst = 0; const still = new Map(); for (let k = 0; k < 20 * 500; k++) { sim.tick(S); S.events = []; for (const v of S.vehicles) { const p = v.trail.at(-1) + v.p; const o = still.get(v.id); if (!o || o[0] !== p || v.state !== 'move') still.set(v.id, [p, S.day]); else worst = Math.max(worst, S.day - o[1]); } } assert.ok(worst < 30, `stod still ${worst} dagar`);
});
