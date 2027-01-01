import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld } from '../src/world.js';
import { INDUSTRY } from '../src/data.js';
import { mix, nearness, loop, LOOPS, PLACE, HALF, score, MUSIC, cleanPrefs } from '../src/sound.js';

const view = (z, u, v) => ({ z, w: 1200, h: 800, at: (a, b) => [600 + (a - u) * 60 * z, 400 + (b - v) * 60 * z], pose(o) { return this.at(o.x, o.y); } });
const world = () => { const S = createWorld({ seed: 'ljud', size: 64 }); S.cars = []; S.vehicles = []; S.towns = []; S.industries = []; return S; };
const car = (model, kind, x, y) => ({ model, kind, x, y, orders: [1, 2], sp: 2 });

test('orten hörs på nära håll, svagare längre ut och inte alls halvvägs', () => {
  const S = createWorld({ seed: 'ljud', size: 64 }), t = S.towns.sort((a, b) => b.pop - a.pop)[0], g = z => mix(S, view(z, t.x, t.y)).trafik?.g || 0;
  assert.ok(g(2.6) > 0.2 && g(1.9) > g(1.4) && g(1.4) > g(1) && g(1) > 0); assert.equal(g(HALF), 0);
  for (const z of [HALF, 0.6, 0.3]) assert.deepEqual(Object.keys(mix(S, view(z, t.x, t.y))), ['vind']);
  const w = [2.6, 1.5, 0.88, 0.3].map(z => mix(S, view(z, t.x, t.y)).vind.g); assert.ok(w[0] < w[1] && w[1] < w[2] && w[2] < w[3], String(w)); assert.equal(nearness(3), 1);
  assert.deepEqual(Object.keys(mix(S, view(2, t.x, t.y), false)), ['vind'], 'pausat');
});

test('fordon hörs där de är, från rätt håll', () => {
  const S = world(); S.vehicles = [car('last1', 'road', 34, 30)]; let m = mix(S, view(2, 30, 30)); assert.deepEqual(Object.keys(m), ['vind', 'last']); assert.ok(m.last.pan > 0.2); assert.equal(mix(S, view(2, 60, 60)).last, undefined);
  S.vehicles = [car('lok1', 'rail', 30, 30), car('lok2', 'rail', 26, 30)]; m = mix(S, view(2, 30, 30)); assert.ok(m.anglok.g > 0.4 && m.rals.g > 0 && m.diesel.pan < 0);
  S.vehicles.forEach(v => { v.stopped = true; }); assert.deepEqual(Object.keys(mix(S, view(2, 30, 30))), ['vind']);
});

test('varje industri har sitt ljud, och en som står still hörs knappt', () => {
  for (const type of Object.keys(INDUSTRY)) if (INDUSTRY[type].size !== 1) assert.ok(LOOPS[PLACE[type]], type);
  const S = world(), o = { type: 'sagverk', x: 29, y: 29, input: {}, stock: {}, activeDay: S.day }; S.industries = [o]; const a = mix(S, view(2, 30, 30)).sag.g; o.activeDay -= 30; assert.ok(mix(S, view(2, 30, 30)).sag.g < a / 3);
});

test('slingorna är lagom starka och har ingen hörbar skarv', () => {
  for (const k of Object.keys(LOOPS)) {
    const d = loop(k); let e = 0, top = 0, step = 0; for (let i = 0; i < d.length; i++) { e += d[i] ** 2; top = Math.max(top, Math.abs(d[i])); if (i) step = Math.max(step, Math.abs(d[i] - d[i - 1])); }
    const rms = Math.sqrt(e / d.length); assert.ok(rms > 0.04 && rms < 0.14 && top <= 0.851, `${k} ${rms} ${top}`); assert.ok(Math.abs(d[0] - d.at(-1)) <= step, k);
  }
});

test('musiken håller sig inom slingan, och trasiga inställningar får standardvärden', () => {
  const n = score(); assert.deepEqual(n, score()); assert.ok(n.every(q => q.t >= 0 && q.t < MUSIC)); const k = n.filter(q => q.kind === 'klang').length; assert.ok(k > 15 && k < 50, String(k));
  assert.deepEqual(cleanPrefs({ fx: 'x', music: 900 }), { on: true, fx: 70, music: 100 }); assert.deepEqual(cleanPrefs(null), { on: true, fx: 70, music: 45 });
});
