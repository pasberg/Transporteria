import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize } from '../src/world.js';
import * as sim from '../src/sim.js';

const N = 96, at = (x, y) => y * N + x;
/** En ort på 9 gånger 9 rutor runt (40, 40), med hus på varannan rad. */
const world = () => {
  const S = createWorld({ seed: 'namn', size: N }); for (const k of ['road', 'rail', 'own', 'occ', 'sig', 'portal', 'tun']) S[k].fill(0); S.hgt = new Uint8Array(S.hgt.length); S.terrain.fill(1); S.industries = []; S.cars = []; S.lights = []; S.money = 1e8;
  const t = { id: S.nextId++, name: 'Åby', x: 40, y: 40, roads: [], houses: [], g: -1e9, pop: 400, recv: {}, hist: [] }; for (let y = 36; y <= 44; y += 2) for (let x = 36; x <= 44; x++) { t.houses.push({ i: at(x, y), l: 2, v: 0 }); S.occ[at(x, y)] = 1; } S.towns = [t]; return { S, t };
};
const ind = (S, type, x, y, name) => { S.industries.push({ id: S.nextId++, type, x, y, name, stock: {}, input: {}, made: 0, moved: 0, last: {}, hist: [], prod: 50, activeDay: -99 }); };
const name = (S, x, y, kind = 'road') => sim.stopName(S, kind, at(x, y));

test('namnet följer läget och det som finns intill', () => {
  const { S, t } = world(); assert.equal(name(S, 40, 41), 'Åby torg'); assert.equal(name(S, 40, 45), 'Åby södra'); assert.equal(name(S, 45, 41), 'Åby östra'); assert.equal(name(S, 35, 35), 'Åby nordvästra');
  t.houses.find(h => h.i === at(44, 44)).s = 2; assert.equal(name(S, 43, 45), 'Åby kyrka'); assert.equal(name(S, 40, 41), 'Åby torg');
  ind(S, 'sagverk', 33, 40, 'Sågverk Åby'); assert.equal(name(S, 36, 39), 'Åby sågverket'); assert.equal(name(S, 32, 40), 'Sågverk Åby', 'närmast industrin');
  for (let x = 0; x < N; x++) for (let y = 0; y < 34; y++) S.terrain[at(x, y)] = 0; assert.equal(name(S, 40, 35), 'Åby strand');
});

test('upptagna namn ersätts med näst bästa, och stationer paras ihop', () => {
  const { S } = world(), a = sim.placeStation(S, 'road', at(40, 41)).station, b = sim.placeStation(S, 'road', at(41, 41)).station; assert.deepEqual([a.name, b.name], ['Åby torg', 'Åby centrum']);
  const r = sim.placeStation(S, 'rail', at(40, 46), { len: 3, dir: 1 }).station; assert.equal(r.name, 'Åby C'); assert.equal(sim.placeStation(S, 'road', at(40, 45)).station.name, 'Åby station');
  for (let k = 36; k < 45; k++) sim.placeStation(S, 'road', at(k, 37)); const L = S.stations.map(s => s.name); assert.equal(new Set(L).size, L.length, L.join());
});

test('gamla sparfiler får de nya namnen en gång', () => {
  const { S } = world(); sim.placeStation(S, 'road', at(40, 41)); sim.placeStation(S, 'road', at(40, 45)); S.stations.forEach((s, k) => { s.name = ['Åby', 'Åby torg'][k]; });
  assert.deepEqual(deserialize(serialize(S)).stations.map(s => s.name), ['Åby', 'Åby torg']); S.ver = 3; const Z = deserialize(serialize(S)); assert.deepEqual(Z.stations.map(s => s.name), ['Åby torg', 'Åby södra']); assert.equal(Z.ver, 6);
});
