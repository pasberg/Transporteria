import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize, neighbor } from '../src/world.js';
import * as sim from '../src/sim.js';
import { RADIUS, PRICE } from '../src/data.js';

const run = (S, days, f) => { const e = S.day + days; while (S.day < e) { sim.tick(S); f?.(); } };

test('hållplatser täcker mindre än stationer och kan uppgraderas två gånger', () => {
  for (let k = 0; k < 3; k++) { assert.ok(RADIUS.road[k] < RADIUS.rail[k]); if (k) for (const q of ['road', 'rail']) assert.ok(RADIUS[q][k] > RADIUS[q][k - 1]); }
  const S = createWorld({ seed: 'h128', money: 1e7 }), t = S.towns[0], s = t.roads.map(i => sim.placeStation(S, 'road', i)).find(r => r.ok).station, seen = [s.cat.houses], share = s.share;
  for (let k = 0; k < 2; k++) { const m = S.money, c = sim.upgradeCost(s); assert.ok(sim.upgradeStation(S, s).ok); assert.equal(m - S.money, PRICE.upgrade.road[k]); assert.equal(c, PRICE.upgrade.road[k]); seen.push(s.cat.houses); }
  assert.ok(seen[2] > seen[1] && seen[1] > seen[0], seen.join()); assert.ok(s.share > share); assert.equal(s.lvl, 3); assert.ok(!sim.upgradeStation(S, s).ok);
  assert.equal(deserialize(serialize(S)).stations[0].cat.houses, seen[2]);
  const old = JSON.parse(serialize(S)); delete old.stations[0].lvl; assert.equal(deserialize(JSON.stringify(old)).stations[0].lvl, 2);
});

test('åar rinner från inlandet till hav eller sjö', () => {
  for (const [seed, size] of [['a', 64], ['h128', 128], ['b', 128], ['c', 224]]) {
    const S = createWorld({ seed, size }), n = size, W = i => i >= 0 && S.terrain[i] === 0; assert.ok(S.rivers >= 2, `${seed} ${S.rivers}`);
    let thin = 0; for (let i = 0; i < n * n; i++) if (W(i)) { const [a, b, c, d] = [0, 1, 2, 3].map(k => W(neighbor(S, i, k))); if ((!a && !c) || (!b && !d)) thin++; const v = (i / n | 0) * (n + 1) + i % n; assert.equal(S.hgt[v] + S.hgt[v + 1] + S.hgt[v + n + 1] + S.hgt[v + n + 2], 0); }
    assert.ok(thin > size / 6, `${seed} ${thin}`); console.log(seed, size, 'åar', S.rivers, 'smala rutor', thin, 'orter', S.towns.length, 'industrier', S.industries.length);
  }
});

test('stopp kan läggas till och tas bort utan att fordonet tappar sin resa', () => {
  const S = createWorld({ seed: 'x', size: 64 }), n = 64; for (const k of ['road', 'rail', 'own', 'occ']) S[k].fill(0); S.terrain.fill(1); S.hgt = new Uint8Array(S.hgt.length); S.towns = []; S.industries = []; S.cars = []; S.lights = []; S.money = 1e8;
  const st = [10, 20, 30, 40].map(x => sim.placeStation(S, 'road', 20 * n + x).station); sim.build(S, 'road', st[0].i, st[3].i); const [A, B, C, D] = st.map(s => s.id);
  const v = sim.addVehicle(S, 'buss1', ['pass'], [A, C, D], false).vehicle, goal = () => v.orders[v.cur];
  while (!(v.state === 'move' && goal() === C && v.trail.at(-1) % n > 13)) sim.tick(S);
  const pos = v.trail.at(-1), path = v.path; sim.setOrders(S, v, [A, B, C, D]); assert.equal(goal(), C); assert.equal(v.trail.at(-1), pos); assert.equal(v.path, path, 'samma färd fortsätter');
  sim.setOrders(S, v, [A, B, D]); assert.equal(goal(), D, 'borttaget mål: nästa stopp'); const seen = []; let was = v.state; run(S, 110, () => { if (v.state === 'load' && was === 'move') seen.push(goal()); was = v.state; });
  assert.ok(seen.join().includes([D, A, B, D, A, B].join()), seen.join());
  while (v.state !== 'load') sim.tick(S); const at = goal(); sim.setOrders(S, v, [C, ...v.orders]); assert.equal(goal(), at); assert.equal(v.state, 'load', 'lastningen avbryts inte');
});

test('trend: orter efter invånare, industrier efter produktion', () => {
  assert.equal(sim.trend({ pop: 100, hist: [90] }), null); assert.equal(Math.round(sim.trend({ pop: 110, hist: [100, 105, 110] })), 10);
  assert.equal(Math.round(sim.trend({ type: 'kolgruva', prod: 60, hist: [80, 60] })), -25); assert.equal(Math.round(sim.trend({ type: 'sagverk', hist: [10, 10, 10, 20, 20, 20] })), 100);
  const S = createWorld({ seed: 'x', size: 64 }); run(S, 70); assert.ok(S.industries.every(o => o.hist.length >= 2) && S.towns.every(t => sim.trend(t) !== null));
});

test('skylten räknar resande, post, industrins lager och omlastat gods', () => {
  const S = createWorld({ seed: 'h128', money: 1e7 }), o = S.industries.find(q => q.stock.timmer), n = S.size; let s;
  for (let b = -3; b < 5 && !s; b++) for (let a = -3; a < 5 && !s; a++) { const r = sim.placeStation(S, 'road', (o.y + b) * n + o.x + a); if (r.ok) s = r.station; }
  assert.ok(s.cat.inds.includes(o.id)); o.stock.timmer = 77.8; s.lots.push({ c: 'virke', n: 12.4 }); const w = Object.fromEntries(sim.waitingAt(S, s));
  assert.equal(w.timmer, s.cat.inds.reduce((a, id) => a + Math.floor(sim.byId(S.industries, id).stock.timmer || 0), 0)); assert.equal(w.virke, 12);
  const h = S.towns[0].roads.map(i => sim.placeStation(S, 'road', i)).find(r => r.ok).station; h.wait = { pass: 33.9, post: 4 }; const q = Object.fromEntries(sim.waitingAt(S, h)); assert.equal(q.pass, 33); assert.equal(q.post, 4);
});
