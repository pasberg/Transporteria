import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize, neighbor } from '../src/world.js';
import * as sim from '../src/sim.js';
import { CARGO, INDUSTRY, PRICE, SEASON, PUMP_POP } from '../src/data.js';

const days = (S, n, f) => { const e = S.day + n; while (S.day < e) { sim.tick(S); f?.(); } };
const feed = t => { for (const c of ['pass', 'post', 'mat', 'varor', 'bransle']) t.recv[c] = 1e9; };
const accepts = (S, i) => sim.catchment(S, 'road', i).accept;

test('livsmedel och varor tas bara emot vid affärer, bränsle bara vid bensinstationer', () => {
  const S = createWorld({ seed: 'h128' }); let shop = 0, none = 0;
  for (const t of S.towns) {
    if (t.houses.length >= 3) assert.ok(sim.shopsOf(t) >= 1, t.name);
    for (const r of t.roads) { const c = sim.catchment(S, 'road', r), a = c.accept; for (const g of ['mat', 'varor']) assert.equal(a.includes(g), c.shops > 0); c.shops ? shop++ : none++; assert.equal(a.includes('bransle'), c.inds.some(id => ['bensin'].includes(sim.byId(S.industries, id).type))); }
    for (const h of t.houses) delete h.s; assert.ok(!t.roads.some(r => accepts(S, r).includes('mat')));
  }
  assert.ok(shop > 20);
});

test('bensinstationer ligger vid väg och bränsle får orten att växa', () => {
  const S = createWorld({ seed: 'h128' }), P = S.industries.filter(o => o.type === 'bensin'), n = S.size;
  assert.ok(P.length >= 5); for (const o of P) assert.ok([0, 1, 2, 3].some(d => S.road[neighbor(S, o.y * n + o.x, d)]));
  for (const t of S.towns) assert.ok(P.filter(o => o.town === t.id).length <= PUMP_POP.filter(p => t.pop >= p).length);
  const o = P[0], t = sim.byId(S.towns, o.town), g = sim.growthRate(S, t); o.input.bransle = 30; days(S, 3);
  assert.ok(o.input.bransle < 30 && sim.growthRate(S, t) > g * 5);
});

test('när orten växer kommer höghus i centrum, fler resenärer och tätare trafik', () => {
  const S = createWorld({ seed: 'h128', size: 96 }), t = S.towns[0], p0 = t.pop, d0 = sim.density(t), top0 = Math.max(...t.houses.map(h => h.l));
  const n0 = t.houses.length;
  let k = 0; while (t.pop < 7000 && k++ < 3000) { sim.growTown(S, t); assert.ok(sim.highShare(t) <= 0.5, 'högst hälften höghus'); }
  assert.ok(t.houses.length > n0 + 15, `${n0} ${t.houses.length}`);
  const far = l => { const a = t.houses.filter(l).map(h => Math.hypot(h.i % S.size - t.x, (h.i / S.size | 0) - t.y)); return a.reduce((x, y) => x + y, 0) / a.length; };
  assert.ok(t.pop > p0 * 3, `${t.pop}`); assert.ok(t.houses.some(h => h.l === 7) && top0 < 6); assert.ok(far(h => h.l >= 6) < far(h => h.l <= 3), 'högst i mitten');
  assert.ok(sim.density(t) > d0); assert.equal(t.houses.filter(h => h.s === 2).length, 1); assert.ok(sim.shopsOf(t) >= t.houses.length / 7);
  const thin = { pop: 600, houses: Array(60) }, dense = { pop: 600, houses: Array(15) }; assert.ok(sim.carsWanted(dense) > sim.carsWanted(thin) * 1.8);
  console.log(`storstad: ${t.pop} inv, ${t.houses.length} hus, ${sim.carsWanted(t)} bilar, nivåer`, [1, 2, 3, 4, 5, 6, 7].map(l => t.houses.filter(h => h.l === l).length).join(' '));
});

test('egna fabriker: kostar, tillverkar gratis gods och kan säljas', () => {
  const S = createWorld({ seed: 'h128' }), n = S.size; assert.match(sim.canIndustry(S, 'fabrik', n * 40 + 40).msg || 'Du har inte råd', /./);
  S.money = 5e6; const find = type => { for (let i = 0; i < n * n; i++) if (sim.canIndustry(S, type, i).ok) return i; };
  for (const type of Object.keys(PRICE.industry)) {
    const i = find(type), m = S.money, occ = S.occ.slice(), r = sim.buildIndustry(S, type, i); assert.ok(r.ok, r.msg);
    assert.equal(m - S.money, PRICE.industry[type]); assert.ok(!sim.canIndustry(S, type, i).ok); assert.equal(sim.industryAt(S, i), r.industry);
    assert.match(sim.demolish(S, i).msg, /Sälj/); const [out] = Object.keys(INDUSTRY[type].recipe.out);
    if (out) { assert.equal(sim.unitCost(r.industry, out), 0); for (const c of Object.keys(INDUSTRY[type].recipe.in)) r.industry.input[c] = 100; days(S, 3); assert.ok(r.industry.stock[out] > 0); }
    const Z = deserialize(serialize(S)); assert.ok(Z.industries.some(o => o.own));
    assert.ok(sim.sellIndustry(S, r.industry).ok); assert.equal(sim.industryAt(S, i), undefined); assert.deepEqual(S.occ[i], occ[i]);
  }
  assert.ok(!sim.sellIndustry(S, S.industries[0]).ok);
  S.money = 1000; const i = find('sagverk'); assert.equal(i, undefined);
});

test('årstider: rätt månader, skörd på hösten och snittet över året är ett', () => {
  const S = createWorld({ seed: 'x', size: 64 }), at = d => { S.day = d; return SEASON[sim.seasonOf(S)].name; };
  assert.deepEqual([0, 58, 59, 150, 151, 242, 243, 333, 334].map(at), ['vinter', 'vinter', 'vår', 'vår', 'sommar', 'sommar', 'höst', 'höst', 'vinter']);
  for (const f of [s => s.prod.sad, s => s.prod.timmer, s => s.trips.pass, s => s.trips.post]) assert.ok(Math.abs(SEASON.reduce((a, s) => a + f(s), 0) / 4 - 1) < 1e-9);
  S.day = 0; const f = S.industries.find(o => o.type === 'bondgard'), made = m => { f.stock.sad = 0; const a = f.made; days(S, 20); return f.made; };
  f.made = 0; const w = made(); S.day = 245; f.made = 0; const h = made(); assert.ok(h > w * 5, `${w} ${h}`);
});

test('bensinstationer ställs aldrig framför en vägände', () => {
  for (const seed of ['a', 'b', 'c']) {
    const S = createWorld({ seed, size: 128 }), P = () => S.industries.filter(o => o.type === 'bensin'), i = o => o.y * S.size + o.x; assert.ok(P().length > 5); assert.ok(P().every(o => !sim.capsRoad(S, i(o))));
    const n = P().length; for (const t of S.towns) { for (let k = 0; k < 60; k++) sim.growTown(S, t); const had = new Set(P()); sim.ensurePumps(S, t); for (const o of P()) if (!had.has(o)) assert.ok(!sim.capsRoad(S, i(o))); } assert.ok(P().length > n);
  }
});

test('en station som blockerar en vägände i en gammal sparfil flyttas, men inte om spelaren använder den', () => {
  const S = createWorld({ seed: 'a', size: 128 }), o = S.industries.find(q => q.type === 'bensin'), n = S.size, end = [...S.road.keys()].flatMap(r => { const d = [1, 2, 4, 8].indexOf(S.road[r]), f = d < 0 ? -1 : neighbor(S, r, (d + 2) % 4); return f >= 0 && !S.occ[f] && !S.road[f] && S.terrain[f] === 1 && sim.canStation({ ...S, money: 1e7 }, 'road', r).ok && sim.byId(S.towns, o.town).roads.includes(r) ? [[r, f]] : []; })[0]; assert.ok(end);
  S.occ[o.y * n + o.x] = 0; o.x = end[1] % n; o.y = end[1] / n | 0; S.occ[end[1]] = 2; S.ver = 5; const get = Z => { const q = sim.byId(Z.industries, o.id); return q.y * n + q.x; };
  const Z = deserialize(serialize(S)); assert.notEqual(get(Z), end[1]); assert.equal(Z.occ[end[1]], 0); assert.equal(Z.occ[get(Z)], 2); assert.ok(!sim.capsRoad(Z, get(Z)));
  S.money = 1e7; const s = sim.placeStation(S, 'road', end[0]); assert.ok(s.ok, s.msg); S.ver = 5; assert.equal(get(deserialize(serialize(S))), end[1]);
});
