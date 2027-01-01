import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize } from '../src/world.js';
import { PRICE, TRADE, CARGO } from '../src/data.js';
import { trade, close } from '../src/rivals.js';
import * as sim from '../src/sim.js';

const days = (S, n) => { const e = S.day + n; while (S.day < e - 1e-6) { sim.tick(S); S.events = []; } };
/** En värld med en egen affär i den största orten och en hållplats som når den. */
function shopTown(opt = {}) {
  const S = createWorld({ seed: 'h128', size: 96, diff: 'normal', ...opt }); S.money = 5e6; const n = S.size, t = [...S.towns].sort((a, b) => b.pop - a.pop)[0];
  const near = [...S.occ.keys()].sort((a, b) => Math.hypot(a % n - t.x, (a / n | 0) - t.y) - Math.hypot(b % n - t.x, (b / n | 0) - t.y)), i = near.find(q => !S.occ[q] && !sim.capsRoad(S, q) && sim.canIndustry(S, 'butik', q).ok);
  return { S, t, i, n };
}

test('en affär byggs vid en väg i en ort och går att sälja igen', () => {
  const { S, t, i } = shopTown(), m = S.money, far = [...S.occ.keys()].find(q => S.terrain[q] === 1 && /nära husen|väg/.test(sim.canIndustry(S, 'butik', q).msg || '')); assert.ok(far !== undefined);
  const r = sim.buildIndustry(S, 'butik', i); assert.ok(r.ok); assert.equal(m - S.money, PRICE.industry.butik); assert.equal(r.industry.town, t.id); assert.equal(sim.ownerOf(r.industry), 0); assert.ok(!sim.canIndustry(S, 'butik', i).ok);
  assert.ok(sim.sellIndustry(S, r.industry).ok); assert.equal(sim.industryAt(S, i), undefined); assert.equal(S.occ[i], 0);
});

test('varorna säljs efter hur många som bor i orten, ägaren får vinsten och orten växer', () => {
  const { S, t, i } = shopTown(), o = sim.buildIndustry(S, 'butik', i).industry; t.pop = 1000; assert.ok(Math.abs(sim.demand(S, o, 'mat') - 0.6) < 1e-9); t.pop = 1e6; assert.equal(sim.demand(S, o, 'mat'), TRADE.max.mat); t.pop = 1000;
  o.input.mat = 30; delete t.recv.mat; days(S, 10); const sold = 30 - o.input.mat, L = S.ledger.at(-1); assert.ok(sold > 5 && sold < 10, sold); assert.ok(Math.abs(L.handel - sold * sim.profitOf(S, 'mat')) < 1); assert.ok(S.day - t.recv.mat < 2);
  assert.equal(sim.profitOf(S, 'mat'), Math.round(CARGO.mat.cost * TRADE.margin.mat * 0.88)); o.input.mat = 0; const had = L.handel; days(S, 5); assert.equal(S.ledger.at(-1).handel, had, 'tom affär säljer inget');
  const two = { ...o, id: 9999, co: 1, own: undefined, input: { mat: 20 } }; const before = sim.demand(S, o, 'mat'); S.industries.push(two); assert.ok(sim.demand(S, o, 'mat') < before * 0.6, 'kunderna delas'); two.input.mat = 0; assert.equal(sim.demand(S, o, 'mat'), before);
});

test('en lastbil fyller hyllorna och får lika mycket betalt som utan affären', () => {
  const pay = own => {
    const { S, t, i, n } = shopTown(); if (own) sim.buildIndustry(S, 'butik', i);
    const s = [...t.roads].map(r => [r, sim.canStation(S, 'road', r).ok && sim.catchment(S, 'road', r)]).find(([r, c]) => c && c.shops && Math.max(Math.abs(r % n - i % n), Math.abs((r / n | 0) - (i / n | 0))) <= 3); assert.ok(s);
    const st = sim.placeStation(S, 'road', s[0]).station; assert.equal(sim.shareAt(S, st, 'mat'), 1); return { S, st, t };
  };
  const A = pay(false), B = pay(true); assert.deepEqual(sim.shopsAt(A.S, A.st), []); const o = sim.shopsAt(B.S, B.st)[0]; assert.ok(o.own); assert.ok(B.st.cat.accept.includes('mat') && B.st.cat.accept.includes('varor')); assert.ok(sim.shelf(B.S, o, 'mat') >= TRADE.room);
  assert.equal(sim.takerOf(B.S, B.st, 'mat'), undefined); // affären blir aldrig mätt, resten går till orten
  const far = B.S.industries.find(q => q.type === 'livsmedel'); far.stock.mat = 400; const S = B.S, L = far.y * S.size + far.x; let src; for (let k = 1; k < 4 && !src; k++) for (let y = -k; y <= k + 1 && !src; y++) for (let x = -k; x <= k + 1 && !src; x++) { const q = L + y * S.size + x; if (sim.canStation(S, 'road', q).ok) src = sim.placeStation(S, 'road', q).station; }
  assert.ok(src?.cat.supply.includes('mat')); assert.ok(sim.build(S, 'road', src.i, B.st.i).ok); let d; for (const q of B.t.roads) if (sim.canDepot(S, 'road', q).ok) { d = sim.placeDepot(S, 'road', q); break; } assert.ok(d.ok);
  const v = sim.buyVehicle(S, 'last1', ['mat'], [src.id, B.st.id], true); assert.ok(v.ok, v.msg); days(S, 150); assert.ok((S.delivered.mat || 0) >= 16); assert.ok((S.ledger.reduce((a, l) => a + (l.handel || 0), 0)) > 0); assert.ok(o.input.mat <= sim.shelf(S, o, 'mat') + 1);
});

test('en egen bensinstation ger vinst, ortens egna gör det inte', () => {
  const S = createWorld({ seed: 'h128', size: 96 }); S.money = 1e6; for (const o of S.industries) if (o.type === 'bensin') o.input.bransle = 50; days(S, 5); assert.ok(!S.ledger.at(-1).handel);
  const i = [...S.occ.keys()].find(q => sim.canIndustry(S, 'bensin', q).ok), o = sim.buildIndustry(S, 'bensin', i).industry; o.input.bransle = 50; days(S, 5); assert.ok(S.ledger.at(-1).handel > 0); assert.ok(o.input.bransle < 50);
});

test('en motspelare öppnar en affär där den levererar, tar emot vinsten själv och blir av med den i en konkurs', () => {
  const { S, t, i, n } = shopTown({ rivals: 1 }), r = S.rivals[0]; t.pop = 4000; S.day = 800; r.money = 2e6; r.loan = 0;
  const s = t.roads.map(q => [q, sim.catchment(S, 'road', q)]).find(([q, c]) => c.shopTown === t.id && sim.canStation(S, 'road', q).ok && Math.max(Math.abs(q % n - i % n), Math.abs((q / n | 0) - (i / n | 0))) <= 3)[0], st = sim.as(S, r, () => sim.placeStation(S, 'road', s)).station; r.lines.push({ key: 'x', c: 'varor', ends: [st.id, st.id], cars: [], name: 'x', grew: 0 });
  const mine = S.money, had = r.money, o = sim.as(S, r, () => trade(S, r)); assert.ok(o); assert.equal(sim.ownerOf(o), 1); assert.ok(had - r.money >= PRICE.industry.butik); assert.equal(sim.as(S, r, () => trade(S, r)), null, 'inte en till direkt');
  o.input.varor = 40; r.lines = []; for (let k = 0; k < 30; k++) sim.tick(S); assert.ok(r.ledger.at(-1).handel > 0); assert.equal(S.ledger.at(-1).handel, undefined); assert.ok(!sim.sellIndustry(S, o).ok, 'spelaren kan inte sälja den');
  const Z = deserialize(serialize(S)); assert.equal(Z.industries.find(q => q.id === o.id).co, 1); close(S, r); assert.ok(!S.industries.includes(o)); assert.equal(S.occ[o.y * n + o.x], 0);
});

test('en affär får ersätta ett lägre hus som löses in, men inte kyrkan eller ett högt hus', () => {
  const { S, t } = shopTown(), h = t.houses.find(q => q.s !== 2 && q.l <= TRADE.plot && sim.canIndustry(S, 'butik', q.i).ok); assert.ok(h); const m = S.money, pop = t.pop, price = PRICE.industry.butik + sim.houseCost(h);
  assert.equal(sim.canIndustry(S, 'butik', h.i).cost, price); assert.ok(!sim.canIndustry(S, 'bensin', h.i).ok); const l = h.l, s = h.s; h.l = TRADE.plot + 1; assert.match(sim.canIndustry(S, 'butik', h.i).msg, /för stort/); h.l = l; h.s = 2; assert.match(sim.canIndustry(S, 'butik', h.i).msg, /Kyrkan/); h.s = s;
  S.money = price - 1; assert.ok(!sim.buildIndustry(S, 'butik', h.i).ok); assert.ok(t.houses.includes(h)); S.money = m;
  const r = sim.buildIndustry(S, 'butik', h.i); assert.ok(r.ok, r.msg); assert.equal(m - S.money, price); assert.ok(!t.houses.includes(h) && t.pop < pop); assert.equal(S.occ[h.i], 2); assert.equal(r.industry.town, t.id);
});
