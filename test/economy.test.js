import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.js';
import * as sim from '../src/sim.js';
import { CARGO, INDUSTRY, PRICE, TERRAIN, REFINE, STOCK_MAX, LOCAL } from '../src/data.js';

const blank = () => { // plan gräsmark utan orter
  const S = createWorld({ seed: 'x', size: 64 }); for (const k of ['road', 'rail', 'own', 'occ']) S[k].fill(0);
  S.terrain.fill(1); S.hgt = new Uint8Array(S.hgt.length); S.towns = []; S.industries = []; S.cars = []; S.lights = []; S.money = 1e6; return S;
};
const put = (S, type, x, y) => { const o = { id: S.nextId++, type, x, y, name: type, stock: {}, input: {}, made: 0, moved: 0, last: { made: 0, moved: 0 }, activeDay: -99, prod: INDUSTRY[type].prod }; S.industries.push(o); return o; };
const days = (S, n) => { const e = S.day + n; while (S.day < e) sim.tick(S); };

test('alla marktyper finns, kostar olika och ändrar vad en väg kostar', () => {
  const S = createWorld({ seed: 'h128' }), seen = new Set(S.terrain); for (let t = 0; t < TERRAIN.length; t++) assert.ok(seen.has(t), TERRAIN[t]);
  assert.equal(new Set(TERRAIN.map(t => PRICE.terrain[t])).size, TERRAIN.length);
  for (const kind of ['road', 'rail']) for (let t = 0; t < TERRAIN.length; t++) {
    const B = blank(), a = 20 * 64 + 10; for (let k = 0; k < 6; k++) for (let y = 0; y < 64; y++) B.terrain[y * 64 + 10 + k] = t;
    if (kind === 'rail') { B.stations.push({ id: 1, kind, i: a, tiles: [a] }); } // järnväg måste börja vid en station
    const r = sim.build(B, kind, a, a + 5); assert.ok(r.ok, r.msg);
    assert.equal(r.cost, Math.round(6 * PRICE[kind] * PRICE.terrain[TERRAIN[t]])); assert.equal(B.money, 1e6 - r.cost);
  }
  const B = blank(); for (let y = 10; y < 30; y++) B.terrain[y * 64 + 15] = 6; // vägen går runt en myr när det lönar sig
  B.terrain[21 * 64 + 15] = 1; const p = sim.planBuild(B, 'road', 20 * 64 + 10, 21 * 64 + 20); assert.ok(p.tiles.every(i => B.terrain[i] === 1));
  assert.ok(PRICE.blast + PRICE.rail > PRICE.rail * PRICE.terrain.mountain, 'sprängning ska inte vara en genväg till billigt spår');
});

test('godspriser: dyrare gods ger mer betalt, förädlat kostar i proportion till råvarorna, passagerare är gratis', () => {
  const goods = Object.values(CARGO).filter(c => c.cost).sort((a, b) => a.cost - b.cost);
  for (let k = 1; k < goods.length; k++) assert.ok(goods[k].rate >= goods[k - 1].rate && (goods[k].cost === goods[k - 1].cost || goods[k].rate > goods[k - 1].rate));
  for (const D of Object.values(INDUSTRY)) if (D.recipe && D.n) {
    const [out, n] = Object.entries(D.recipe.out)[0], raw = Object.entries(D.recipe.in).reduce((a, [c, q]) => a + q * CARGO[c].cost, 0) / n;
    assert.ok(Math.abs(CARGO[out].cost - raw * REFINE) <= 0.5);
  }
  assert.equal(CARGO.pass.cost, 0); assert.ok(goods.every(c => c.rate > CARGO.pass.rate));
});

test('gods köps vid lastning och betalas tillbaka med frakt vid leverans', () => {
  const S = blank(), mine = put(S, 'oljekalla', 10, 10); put(S, 'raffinaderi', 40, 10); mine.stock.olja = STOCK_MAX;
  const [a, b] = [10, 40].map(x => sim.placeStation(S, 'road', 13 * 64 + x).station); assert.ok(sim.build(S, 'road', a.i, b.i).ok);
  const v = sim.addVehicle(S, 'last1', ['olja'], [a.id, b.id], true).vehicle, L = S.ledger[0];
  days(S, 5); assert.equal(v.state, 'move'); assert.ok(Math.abs(L.inkop + 16 * CARGO.olja.cost) < 0.01); assert.equal(L.frakt, undefined); assert.ok(v.year < -16 * CARGO.olja.cost);
  days(S, 20); assert.equal(S.delivered.olja, 16); assert.equal(L.frakt, Math.round(16 * (CARGO.olja.cost + (30 + LOCAL.tiles * LOCAL.gods) * CARGO.olja.rate)));
  assert.equal(sim.payment(S, 'olja', 10, a.i, a.i, 0), 10 * CARGO.olja.cost, 'utan sträcka finns ingen vinst');
  S.money = -50000; days(S, 40); assert.ok(S.delivered.olja >= 32, 'tom kassa stoppar inte trafiken');
});

test('vägfordon får närtillägg på de första rutorna, men inte tåg', () => {
  const S = blank(), a = 20 * 64 + 10, pay = (c, d, kind) => sim.payment(S, c, 100, a, a + d, 0, kind), near = (c, d) => pay(c, d, 'road') - pay(c, d, 'rail');
  for (const c of ['pass', 'post', 'kol', 'varor']) {
    assert.equal(pay(c, 30, 'rail'), pay(c, 30)); assert.equal(near(c, 0), 0); assert.ok(near(c, 6) > 0 && near(c, 6) < near(c, LOCAL.tiles)); assert.ok(Math.abs(near(c, LOCAL.tiles) - near(c, 45)) <= 1);
  }
  assert.ok(Math.abs(near('pass', 8) - 100 * 8 * CARGO.pass.rate * LOCAL.folk) <= 1); assert.ok(Math.abs(near('kol', 8) - 100 * 8 * CARGO.kol.rate * LOCAL.gods) <= 1);
});

test('vid omlastning betalas närtillägget en gång, till det fordon som lämnar hos mottagaren', () => {
  const S = blank(), mine = put(S, 'oljekalla', 10, 10); put(S, 'raffinaderi', 50, 10); mine.stock.olja = 16; mine.prod = 0;
  const [a, m, b] = [10, 30, 50].map(x => sim.placeStation(S, 'road', 13 * 64 + x).station); assert.ok(sim.build(S, 'road', a.i, b.i).ok);
  const one = sim.addVehicle(S, 'last1', ['olja'], [a.id, m.id], true, [m.id]).vehicle, two = sim.addVehicle(S, 'last1', ['olja'], [m.id, b.id], true, []).vehicle; days(S, 90);
  assert.equal(S.delivered.olja, 16); const whole = sim.payment(S, 'olja', 16, a.i, b.i, 0, 'road'); assert.ok(S.ledger[0].frakt <= whole && S.ledger[0].frakt > whole * 0.8, S.ledger[0].frakt + ' av ' + whole); assert.ok(two.year > 0 && one.year > 0);
});
