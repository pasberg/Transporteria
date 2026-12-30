import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize, shapeOf } from '../src/world.js';
import * as sim from '../src/sim.js';

const smooth = S => { const m = S.size + 1; for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) for (const [a, b] of [[1, 0], [0, 1], [1, 1], [-1, 1]]) if (x + a >= 0 && x + a < m && y + b < m) assert.ok(Math.abs(S.hgt[y * m + x] - S.hgt[(y + b) * m + x + a]) <= 1); };

test('plana mark: ytan blir plan, omgivningen följer med och inget byggt rubbas', () => {
  const S = createWorld({ seed: 'h128' }), n = S.size; S.money = 1e9; let done = 0, no = 0, blasted = 0;
  sim.build(S, 'road', S.towns[0].y * n + S.towns[0].x, S.towns[1].y * n + S.towns[1].x);
  for (let k = 0; k < 4000; k++) {
    const a = (k * 7919) % (n * n), b = a + (k % 6) + (k % 5) * n; if (a % n + k % 6 >= n || b >= n * n) continue;
    const before = S.hgt, money = S.money, old = shapeOf(S), rock = S.terrain[b] === 3, r = sim.levelLand(S, a, b);
    if (!r.ok) { no++; assert.equal(S.hgt, before); assert.equal(S.money, money); continue; }
    done++; if (rock) blasted++; const s = shapeOf(S); assert.ok(r.cost > 0 && S.money === money - r.cost);
    for (const i of r.tiles) { assert.equal(s.slope[i], 0); assert.equal(s.base[i], r.goal); assert.notEqual(S.terrain[i], 3); }
    for (let i = 0; i < n * n; i++) if (S.occ[i] || S.road[i] || !S.terrain[i]) assert.ok(s.base[i] === old.base[i] && s.slope[i] === old.slope[i]);
  }
  smooth(S); assert.ok(done > 100 && no > 100 && blasted > 5, `${done} ${no} ${blasted}`);
  assert.deepEqual(deserialize(serialize(S)).hgt, S.hgt);
});

test('hållplats går att bygga i en backe efter planing, och en tunnel skyddas', () => {
  const S = createWorld({ seed: 'h128' }), n = S.size; S.money = 1e9; let ok = false;
  for (let i = 0; i < n * n && !ok; i++) if (shapeOf(S).slope[i] && S.terrain[i] === 1 && !sim.canStation(S, 'road', i).ok && sim.levelLand(S, i, i).ok) ok = sim.placeStation(S, 'road', i).ok;
  assert.ok(ok);
  let t; for (let i = 0; i < n * n && !t; i++) { const p = sim.planTunnel(S, 'rail', i, true); if (p.ok && p.mid.length > 3) t = sim.buildTunnel(S, 'rail', i, true); }
  assert.ok(!sim.planLevel(S, t.a, t.mid[2]).ok);
  const low = S.terrain.findIndex((q, i) => q === 1 && shapeOf(S).base[i] === 0 && !shapeOf(S).slope[i]);
  assert.ok(!sim.planLevel(S, low, low).ok, 'redan plan');
});
