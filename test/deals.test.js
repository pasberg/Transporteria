import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize } from '../src/world.js';
import * as sim from '../src/sim.js';
import { accept, drop, deliver, expire, offer, DEALS } from '../src/deals.js';
import { series, ticks } from '../src/compare.js';
import { GLUT, CARGO, INDUSTRY } from '../src/data.js';

const run = (S, days) => { const e = S.day + days; while (S.day < e) { sim.tick(S); S.events = []; } return S; };
function flat() {
  const S = createWorld({ seed: 'avtal', size: 64 }); for (const k of ['road', 'rail', 'own', 'who', 'cross', 'occ', 'sig', 'portal', 'tun']) S[k].fill(0);
  S.hgt = new Uint8Array(S.hgt.length); S.terrain.fill(1); S.industries = []; S.towns = []; S.money = 1e7;
  const ind = (type, x, y) => { const o = { id: S.nextId++, type, x, y, name: type + x, stock: {}, input: {}, made: 0, moved: 0, last: { made: 0, moved: 0 }, hist: [], activeDay: -99, prod: 200 }; S.industries.push(o); return o; };
  const a = ind('skogsbruk', 8, 20), b = ind('sagverk', 40, 20), s = [[10, 23], [42, 23]].map(([x, y]) => sim.placeStation(S, 'road', y * 64 + x).station); assert.ok(sim.build(S, 'road', s[0].i, s[1].i).ok); sim.refreshStations(S);
  return { S, a, b, s, ind };
}
const hold = (s, c = 'timmer') => ({ c, n: 16, src: s.id, from: s.i, lot: false });

test('mättnad: frakten sjunker när lagret växer, aldrig inköpspriset, och kommer tillbaka när det används', () => {
  const { S, b, s } = flat(), use = INDUSTRY.sagverk.cap; assert.equal(sim.appetite(b, 'timmer'), 1);
  b.input.timmer = use * GLUT.full; assert.equal(sim.appetite(b, 'timmer'), 1); b.input.timmer = use * (GLUT.full + GLUT.floor) / 2; assert.ok(Math.abs(sim.appetite(b, 'timmer') - (1 + GLUT.min) / 2) < 1e-9);
  b.input.timmer = use * 500; for (const v of [sim.appetite(b, 'timmer'), sim.shareAt(S, s[1], 'timmer')]) assert.ok(Math.abs(v - GLUT.min) < 1e-9); assert.equal(sim.shareAt(S, s[1], 'pass'), 1);
  const pay = k => sim.payment(S, 'timmer', 10, s[0].i, s[1].i, 0, 'road', k), cost = 10 * CARGO.timmer.cost; assert.ok(pay(GLUT.min) > cost && Math.abs((pay(GLUT.min) - cost) / (pay(1) - cost) - GLUT.min) < 0.01);
  b.stock.virke = 0; b.input.timmer = use * 40; run(S, 30); assert.equal(sim.appetite(b, 'timmer'), 1);
});

test('mättnad: lagret får ett tak, och spelaren varnas en gång', () => {
  const { S, a, b, s } = flat(), cap = INDUSTRY.sagverk.cap * GLUT.floor; b.stock.virke = 500; b.input.timmer = cap - 20; a.stock.timmer = 500; assert.ok(sim.stuck(b)); sim.placeDepot(S, 'road', s[0].i - 64) ;
  for (let k = 0; k < 3; k++) sim.addVehicle(S, 'last1', ['timmer'], s.map(q => q.id), true); const msgs = []; for (let k = 0; k < 20 * 90; k++) { sim.tick(S); for (const e of S.events.splice(0)) if (/betalar sämre/.test(e.text)) msgs.push(e.text); }
  assert.equal(b.input.timmer, cap); assert.equal(msgs.length, 1); assert.match(msgs[0], /Hämta det den tillverkar/); assert.ok(b.avg.timmer > 0 && sim.potential(b) > 0, 'fabriken räknas som en källa trots att den står still');
});

test('äldre sparfiler: överfulla lager krymps en gång till det som ger full betalning', () => {
  const { S, b } = flat(); S.towns = createWorld({ seed: 'avtal', size: 64 }).towns; b.input.timmer = 9000; S.ver = 6; const Z = deserialize(serialize(S)), o = sim.byId(Z.industries, b.id); assert.equal(o.input.timmer, INDUSTRY.sagverk.cap * GLUT.full); o.input.timmer = 900; assert.equal(sim.byId(deserialize(serialize(Z)).industries, b.id).input.timmer, 900);
});

test('kontrakt: rätt gods från rätt plats räknas, bonusen kommer en gång, och omlastning går bra', () => {
  const { S, a, b, s, ind } = flat(); S.deals = [{ id: 900, c: 'timmer', a: a.id, b: b.id, n: 40, got: 0, bonus: 25000, days: 300, until: 100 }]; deliver(S, hold(s[0]), s[1], 16); assert.equal(S.deals[0].got, 0, 'inte antaget');
  assert.ok(accept(S, 900).ok); assert.ok(!accept(S, 900).ok); assert.equal(S.deals[0].until, S.day + 300); const d = S.deals[0];
  deliver(S, hold(s[0], 'kol'), s[1], 16); deliver(S, hold(s[0]), s[0], 16); const c = ind('skogsbruk', 8, 50), far = sim.placeStation(S, 'road', 53 * 64 + 10).station; sim.refreshStations(S); const m = S.money; deliver(S, hold(far), s[1], 16); assert.equal(d.got, 0, `fel gods, mål eller källa ${c.id}`);
  deliver(S, hold(s[0]), s[1], 16); deliver(S, { ...hold(far), from: s[0].i, lot: true }, s[1], 16); assert.equal(d.got, 32); assert.equal(S.money, m);
  deliver(S, hold(s[0]), s[1], 16); assert.equal(S.money, m + 25000); assert.equal(S.ledger.at(-1).bonus, 25000); assert.equal(S.deals.length, 0); deliver(S, hold(s[0]), s[1], 16); assert.equal(S.money, m + 25000);
});

test('kontrakt: riktiga fordon uppfyller ett, och ett som går ut kostar inget', () => {
  const { S, a, b, s } = flat(); S.deals = [{ id: 1, c: 'timmer', a: a.id, b: b.id, n: 30, got: 0, bonus: 20000, days: 300, until: 100 }, { id: 2, c: 'kol', a: a.id, b: b.id, n: 30, got: 0, bonus: 20000, days: 5, until: 100 }]; accept(S, 1); accept(S, 2);
  a.stock.timmer = 200; for (let k = 0; k < 2; k++) sim.addVehicle(S, 'last1', ['timmer'], s.map(q => q.id), true); run(S, 120); assert.ok(!S.deals.some(d => d.id < 3)); assert.equal(S.ledger.reduce((t, l) => t + (l.bonus || 0), 0), 20000);
  S.deals = [{ id: 5, on: true, c: 'kol', a: a.id, b: b.id, n: 30, got: 0, bonus: 9, until: S.day - 1 }]; const m = S.money; S.events = []; expire(S); assert.equal(S.money, m); assert.equal(S.deals.length, 0); assert.match(S.events[0].text, /gick ut/);
});

test('kontrakt: erbjudanden är rimliga, högst tre åt gången, och ändrar inte kartans slump', () => {
  const S = createWorld({ seed: 'b', size: 128 }), rs = S.rs, seen = []; for (let k = 0; k < 60; k++) { const d = offer(S); S.day += 30; assert.ok(S.deals.length <= DEALS.offers); if (d) seen.push(d); } assert.equal(S.rs, rs); assert.ok(seen.length > 15 && new Set(seen.map(d => d.c)).size > 3);
  for (const d of seen) { const [a, b] = [d.a, d.b].map(id => sim.byId(S.towns, id) || sim.byId(S.industries, id)); assert.ok(a && b && a !== b && d.n >= 10 && d.bonus >= DEALS.min && d.days >= 240); if (!a.houses) assert.ok((INDUSTRY[a.type].out || Object.keys(INDUSTRY[a.type].recipe.out)[0]) === d.c); }
  S.deals = [1, 2, 3, 4].map(id => ({ id, c: 'pass', days: 9 })); for (const id of [1, 2, 3]) assert.ok(accept(S, id).ok); assert.ok(!accept(S, 4).ok); drop(S, 1); assert.ok(accept(S, 4).ok);
});

test('historik: nyckeltal sparas varje kvartal, bokföringen behålls länge och graferna får rätt serier', () => {
  const S = run(createWorld({ seed: 'a', size: 64, diff: 'normal', rivals: 2 }), 800); assert.ok(S.log.length >= 8 && S.log.every(e => e.v.length === 3)); for (let y = 0; y < 30; y++) S.ledger.push({ year: 1952 + y }); assert.ok(run(S, 400).ledger.length > 30);
  S.rivals[1].closed = S.day; const Z = deserialize(serialize(S)); assert.deepEqual(Z.log, S.log); sim.logNow(S); assert.equal(S.log.at(-1).v[2], null);
  const { cos, sets } = series(S, co => sim.figures(S, co)); assert.equal(cos.length, 3); const w = sets.find(s => s.id === 'worth'), inc = sets.find(s => s.id === 'income'); assert.equal(w.data[1].at(-1)[1], Math.round(sim.worth(S, 1))); assert.equal(inc.data[1][0][1], S.rivals[0].ledger[0].frakt);
  const T = ticks(-30, 170); assert.ok(T[0] <= -30 && T.at(-1) >= 170 && T.includes(0) && T.length < 9);
});

test('bolagsvärdet räknar med halva byggpriset och stämmer för rätt bolag', () => {
  const { S, s } = flat(), v = sim.built(S, 0); assert.ok(v > 20000); const w = sim.worth(S); assert.equal(w, S.money - S.loan + v); const m = S.money; assert.ok(sim.build(S, 'road', s[0].i, s[0].i + 64 * 10).ok); assert.ok(sim.worth(S) < w && w - sim.worth(S) < (m - S.money) * 0.6); assert.equal(sim.built(S, 1), 0);
});
