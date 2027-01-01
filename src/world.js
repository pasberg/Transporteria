import { INDUSTRY, WATER, GRASS, FOREST, MOUNTAIN, SAND, FIELD, BOG, ROCK, HOUSE_POP, levelOf } from './data.js';
import { hashSeed, rand, randInt } from './rng.js';
import { townName } from './names.js';
import { cleanFirm } from './firm.js';
import { addRivals } from './rivals.js';
import { stationAt, Heap, growTown, refreshStations, upgradeSave, ensurePumps } from './sim.js';

export const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];

function noiseGrid(S, n) { const g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = rand(S); return g; }
function fbm(S, size, base, oct) {
  const out = new Float32Array(size * size); let amp = 1, tot = 0, f = base;
  for (let o = 0; o < oct; o++) {
    const n = f + 2, g = noiseGrid(S, n);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = x / size * f, v = y / size * f, i = u | 0, j = v | 0;
      const s = t => t * t * (3 - 2 * t), a = s(u - i), b = s(v - j);
      const top = g[j * n + i] * (1 - a) + g[j * n + i + 1] * a, bot = g[(j + 1) * n + i] * (1 - a) + g[(j + 1) * n + i + 1] * a;
      out[y * size + x] += amp * (top * (1 - b) + bot * b);
    }
    tot += amp; amp *= 0.5; f *= 2;
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}
const quantile = (arr, q) => { const s = Float32Array.from(arr).sort(); return s[Math.floor(q * (s.length - 1))]; };

export function neighbor(S, i, d) {
  const x = i % S.size + DX[d], y = (i / S.size | 0) + DY[d];
  return x < 0 || y < 0 || x >= S.size || y >= S.size ? -1 : y * S.size + x;
}

// --- Höjder. S.hgt har en nivå per ruthörn, (size + 1)². Intilliggande hörn skiljer högst en nivå. ---
const SHAPE = new WeakMap();
/** base = lägsta hörnet, slope = vilka hörn som är en nivå högre (1 N, 2 O, 4 S, 8 V). */
export function shapeOf(S) {
  let r = SHAPE.get(S.hgt); if (r) return r;
  const n = S.size, m = n + 1, base = new Uint8Array(n * n), slope = new Uint8Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const v = y * m + x, c = [S.hgt[v], S.hgt[v + 1], S.hgt[v + m + 1], S.hgt[v + m]], b = Math.min(...c);
    base[y * n + x] = b; slope[y * n + x] = c.reduce((a, h, k) => a | (h > b ? 1 << k : 0), 0);
  }
  r = { base, slope }; SHAPE.set(S.hgt, r); return r;
}
/** Markens höjd i en punkt, i nivåer. */
export function heightAt(S, u, v) {
  const n = S.size, x = Math.max(0, Math.min(n - 1, Math.floor(u))), y = Math.max(0, Math.min(n - 1, Math.floor(v)));
  const a = Math.max(0, Math.min(1, u - x)), b = Math.max(0, Math.min(1, v - y)), m = n + 1, k = y * m + x, H = S.hgt;
  return (H[k] * (1 - a) + H[k + 1] * a) * (1 - b) + (H[k + m] * (1 - a) + H[k + m + 1] * a) * b;
}
function blur(a, n, r) {
  for (const [p, q] of [[1, n], [n, 1]]) { const o = Float32Array.from(a); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { let s = 0, c = 0; for (let k = Math.max(0, i - r); k <= Math.min(n - 1, i + r); k++) { s += o[j * q + k * p]; c++; } a[j * q + i * p] = s / c; } }
}
function makeHeights(S, h, water) {
  const n = S.size, m = n + 1, f = Float32Array.from(h), hills = fbm(S, n, Math.max(3, Math.round(n / 18)), 2);
  blur(f, n, 3); blur(f, n, 3);
  const top = quantile(f, 0.995);
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) {
    const t = Math.min(y, n - 1) * n + Math.min(x, n - 1), a = Math.max(0, (f[t] - water) / (top - water));
    S.hgt[y * m + x] = Math.max(0, Math.min(8, Math.round(a * a * 6 + a * 1.5 + (hills[t] - 0.5) * 7 * Math.min(1, a * 4))));
  }
  for (let i = 0; i < n * n; i++) if (S.terrain[i] === WATER) { const v = (i / n | 0) * m + i % n; for (const k of [v, v + 1, v + m, v + m + 1]) S.hgt[k] = 0; }
  // Sänk tills alla grannhörn skiljer högst ett steg
  const lower = (v, x, y, list) => { for (const [a, b] of list) if (x + a >= 0 && x + a < m && y + b >= 0 && y + b < m) S.hgt[v] = Math.min(S.hgt[v], S.hgt[v + b * m + a] + 1); };
  for (let y = 0; y < m; y++) for (let x = 0; x < m; x++) lower(y * m + x, x, y, [[-1, 0], [-1, -1], [0, -1], [1, -1]]);
  for (let y = m - 1; y >= 0; y--) for (let x = m - 1; x >= 0; x--) lower(y * m + x, x, y, [[1, 0], [1, 1], [0, 1], [-1, 1]]);
}

/** Åar från inlandet till närmaste sjö eller hav. De söker sig genom låglänt mark, flyter ihop och blir bredare nedströms. */
function rivers(S, h, water, hi) {
  const n = S.size, N = n * n, R = { rs: hashSeed(S.seed + '/åar') }, bend = fbm(R, n, Math.max(5, Math.round(n / 9)), 2), want = Math.max(2, Math.round(N / 3300)); S.rivers = 0;
  for (let k = 0; k < want; k++) {
    const dist = new Int32Array(N).fill(-1), q = []; for (let i = 0; i < N; i++) if (S.terrain[i] === WATER) { dist[i] = 0; q.push(i); }
    for (let a = 0; a < q.length; a++) for (let d = 0; d < 4; d++) { const m = neighbor(S, q[a], d); if (m >= 0 && dist[m] < 0) { dist[m] = dist[q[a]] + 1; q.push(m); } }
    let src = -1, best = 0; for (let t = 0; t < 60; t++) { const i = randInt(R, N), v = dist[i] * (0.7 + rand(R) * 0.6); if (S.terrain[i] !== MOUNTAIN && v > best) { best = v; src = i; } }
    if (src < 0 || dist[src] < 7) break;
    const g = new Float32Array(N).fill(Infinity), from = new Int32Array(N).fill(-1), heap = new Heap(); g[src] = 0; heap.push(0, src); let end = -1;
    while (heap.size) {
      const c = heap.pop(); if (S.terrain[c] === WATER) { end = c; break; }
      for (let d = 0; d < 4; d++) { const m = neighbor(S, c, d); if (m < 0) continue; const w = g[c] + 0.4 + 9 * Math.max(0, h[m] - water) / (hi - water) + 7 * Math.abs(bend[m] - 0.5) + (S.terrain[m] === MOUNTAIN ? 25 : 0); if (w < g[m]) { g[m] = w; from[m] = c; heap.push(w, m); } }
    }
    if (end < 0) continue; const path = []; for (let i = from[end]; i >= 0; i = from[i]) path.push(i); // från mynningen till källan
    const wide = path.length > 24 ? path.length * 0.4 : 0; S.rivers++;
    path.forEach((i, j) => { S.terrain[i] = WATER; if (j < wide) for (const m of [i + 1, i + n]) if (m % n && m < N && S.terrain[m] !== MOUNTAIN) S.terrain[m] = WATER; });
  }
}

/** Ungefär hur många byar och industrier en kartstorlek får. */
export function worldPlan(size) {
  const scale = size * size / (128 * 128);
  return { towns: Math.max(4, Math.round(11 * scale)), industries: Object.fromEntries(Object.entries(INDUSTRY).filter(([, D]) => D.n).map(([t, D]) => [t, Math.max(1, Math.round(D.n * scale))])) };
}

function mainland(S) { // största sammanhängande landmassan
  const seen = new Uint8Array(S.terrain.length); let best = [];
  for (let s = 0; s < seen.length; s++) {
    if (seen[s] || S.terrain[s] === WATER) continue;
    const comp = [s]; seen[s] = 1;
    for (let k = 0; k < comp.length; k++) for (let d = 0; d < 4; d++) {
      const n = neighbor(S, comp[k], d);
      if (n >= 0 && !seen[n] && S.terrain[n] !== WATER) { seen[n] = 1; comp.push(n); }
    }
    if (comp.length > best.length) best = comp;
  }
  return best;
}

export function createWorld({ seed = 'transporteria', size = 128, rivals = 0, diff = 'latt', money = levelOf({ diff }).money, firm } = {}) {
  const N = size * size;
  const S = {
    v: 1, ver: 7, seed: String(seed), size, rs: hashSeed(seed), day: 0, diff, money, loan: 0,
    terrain: new Uint8Array(N), shade: new Uint8Array(N), road: new Uint8Array(N), rail: new Uint8Array(N),
    own: new Uint8Array(N), who: new Uint8Array(N), cross: new Uint8Array(N), occ: new Uint8Array(N), sig: new Uint8Array(N), hgt: new Uint8Array((size + 1) ** 2),
    portal: new Uint8Array(N), tun: new Uint8Array(N), // portal: riktning in i berget + 1. tun: tunnel under rutan // own: 1 spelare, 2 by. occ: 1 hus, 2 industri. sig: signalens färdriktning + 1
    towns: [], industries: [], stations: [], depots: [], vehicles: [], rivals: [], cars: [], lights: [], nextId: 1,
    ledger: [{ year: 1950 }], delivered: {}, flags: {}, netv: { road: 1, rail: 1 }, events: [], firm: cleanFirm(firm),
  };
  const h = fbm(S, size, 5, 5), f = fbm(S, size, 9, 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { // lägre mot kanterna => hav runt om
    const e = Math.min(x, y, size - 1 - x, size - 1 - y) / size;
    h[y * size + x] -= Math.max(0, 0.09 - e) * 3.2;
  }
  const hi = quantile(h, 0.93), fo = quantile(f, 0.68);
  let land = [], water = 0;
  for (let q = 0.26; q >= 0; q -= 0.04) {
    const w = water = quantile(h, q);
    for (let i = 0; i < N; i++) S.terrain[i] = h[i] < w ? WATER : h[i] < w + 0.012 ? SAND : h[i] > hi ? MOUNTAIN : f[i] > fo ? FOREST : GRASS;
    land = mainland(S);
    if (land.length > N * 0.55) break;
  }
  for (let i = 0; i < N; i++) S.shade[i] = randInt(S, 256);
  rivers(S, h, water, hi); land = land.filter(i => S.terrain[i] !== WATER);
  makeHeights(S, h, water);
  const slope = shapeOf(S).slope;
  const onLand = new Uint8Array(N); for (const i of land) onLand[i] = 1;
  const free = (x, y, w, hh, m) => {
    for (let b = y - m; b < y + hh + m; b++) for (let a = x - m; a < x + w + m; a++) {
      if (a < 1 || b < 1 || a >= size - 1 || b >= size - 1) return false;
      const i = b * size + a;
      if (S.occ[i] || S.road[i] || !onLand[i] || S.terrain[i] === MOUNTAIN) return false;
    }
    return true;
  };
  const plan = worldPlan(size), used = new Set();

  // Byar
  const nTowns = plan.towns; // några få stora orter och många små
  const goals = Array.from({ length: nTowns }, (_, k) => Math.round(45 + 1250 * (1 - (k + rand(S) * 0.6) / nTowns) ** 3 + rand(S) * 60));
  let minD = size / Math.sqrt(nTowns) * 0.75;
  for (let k = 0; S.towns.length < nTowns && k < 6000; k++) {
    if (k % 500 === 499) minD *= 0.85;
    const c = land[randInt(S, land.length)], x = c % size, y = c / size | 0;
    if (slope[c] || !free(x, y, 1, 1, 2) || S.towns.some(t => Math.hypot(t.x - x, t.y - y) < minD)) continue;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) S.terrain[c + b * size + a] = GRASS;
    const t = { id: S.nextId++, name: townName(S, used), x, y, houses: [], roads: [c], g: 0, pop: 0, recv: {}, hist: [] };
    S.own[c] = 2;
    const d = randInt(S, 2);
    for (const e of [d, d + 2]) { const n = neighbor(S, c, e); link(S, 'road', c, e); S.own[n] = 2; t.roads.push(n); }
    S.towns.push(t);
    const goal = goals[S.towns.length - 1];
    for (let g = 0; g < 1500 && t.pop < goal; g++) growTown(S, t);
    t.g = 0;
  }

  // Industrier (2x2 rutor), minst en av varje sort
  for (const [type, D] of Object.entries(INDUSTRY)) if (D.n) {
    for (let c = 0; c < plan.industries[type]; c++) for (let k = 0; k < 9000; k++) {
      const p = land[randInt(S, land.length)], x = p % size, y = p / size | 0;
      const near = k < 2500 ? size / 14 : k < 6000 ? 4 : 2.5;
      if (!free(x, y, 2, 2, k < 3000 ? 2 : 1)) continue;
      if (slope[p] || slope[p + 1] || slope[p + size] || slope[p + size + 1]) continue;
      if (S.industries.some(o => Math.hypot(o.x - x, o.y - y) < near * (o.type === type ? 3 : 1))) continue;
      if (k < 1500 && type === 'skogsbruk' && S.terrain[p] !== FOREST) continue;
      if (k < 1500 && type === 'bondgard' && S.terrain[p] !== GRASS) continue;
      const near2 = S.towns.reduce((a, t) => Math.hypot(t.x - x, t.y - y) < Math.hypot(a.x - x, a.y - y) ? t : a);
      const ind = { id: S.nextId++, type, x, y, name: `${D.name} ${near2.name}`, stock: {}, input: {}, made: 0, moved: 0, last: { made: 0, moved: 0 }, activeDay: -99 };
      if (D.prod) { ind.prod = Math.round(D.prod * (0.7 + rand(S) * 0.7)); ind.stock[D.out] = 60; }
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const i = (y + b) * size + x + a; S.occ[i] = 2; if (S.terrain[i] !== SAND) S.terrain[i] = GRASS; }
      S.industries.push(ind); addYard(S, ind);
      break;
    }
  }
  for (const t of S.towns) ensurePumps(S, t);
  varyLand(S);
  S.events = [];
  refreshStations(S); addRivals(S, rivals);
  return S;
}

/** Åkrar, myrar och hällmark. Egen slumpserie, så att orter och industrier ligger kvar där de alltid legat för ett visst namn. */
function varyLand(S) {
  const n = S.size, N = n * n, R = { rs: hashSeed(S.seed + '/mark') }, { base, slope } = shapeOf(S);
  const wet = fbm(R, n, Math.max(4, Math.round(n / 14)), 3), bare = fbm(R, n, Math.max(4, Math.round(n / 11)), 3), wq = quantile(wet, 0.83), bq = quantile(bare, 0.87);
  const near = new Uint8Array(N); // hällmark är vanligast runt bergen
  for (let i = 0; i < N; i++) if (S.terrain[i] === MOUNTAIN) for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) { const x = i % n + a, y = (i / n | 0) + b; if (x >= 0 && y >= 0 && x < n && y < n) near[y * n + x] = 1; }
  const free = i => !S.occ[i] && !S.road[i], open = i => free(i) && (S.terrain[i] === GRASS || S.terrain[i] === FOREST);
  for (let i = 0; i < N; i++) if (open(i)) {
    if (bare[i] > bq - (near[i] ? 0.1 : 0)) S.terrain[i] = ROCK;
    else if (wet[i] > wq && base[i] <= 2 && !slope[i]) S.terrain[i] = BOG;
  }
  for (const o of S.industries) if (o.type === 'bondgard') for (let b = -6; b <= 6; b++) for (let a = -6; a <= 6; a++) { // odlingsbar mark runt gårdarna
    const x = o.x + a, y = o.y + b, i = y * n + x; if (x >= 0 && y >= 0 && x < n && y < n && Math.hypot(a, b) <= 6.5 && (S.terrain[i] === ROCK || S.terrain[i] === BOG)) S.terrain[i] = GRASS;
  }
  const fields = (x, y, r, share) => { // åkerlappar på två gånger tre rutor
    for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) {
      const u = x + a, v = y + b, i = v * n + u; if (u < 1 || v < 1 || u >= n - 1 || v >= n - 1 || Math.hypot(a, b) > r + 0.5) continue;
      const k = hashSeed(`${S.seed}/${u >> 1}/${v / 3 | 0}`);
      if (free(i) && S.terrain[i] === GRASS && (k >>> 8) % 100 < share) { S.terrain[i] = FIELD; S.shade[i] = k & 255; }
    }
  };
  for (const o of S.industries) if (o.type === 'bondgard') fields(o.x, o.y, 6, 75);
  for (const t of S.towns) fields(t.x, t.y, 9, 32);
}

/** Lagerrutan bredvid en industri, där färdigt gods syns. */
export function addYard(S, o) {
  if (INDUSTRY[o.type].size === 1) return;
  const i = yardSpot(S, o); if (i === undefined) return;
  o.yard = i; S.occ[i] = 3; if (S.terrain[i] !== SAND) S.terrain[i] = GRASS;
}
export function yardSpot(S, o, taken = []) {
  const n = S.size, slope = shapeOf(S).slope, spots = [[2, 1], [1, 2], [2, 0], [0, 2], [-1, 1], [1, -1], [-1, 0], [0, -1]];
  const open = spots.map(([a, b]) => [o.x + a, o.y + b]).filter(([x, y]) => x > 0 && y > 0 && x < n - 1 && y < n - 1).map(([x, y]) => y * n + x)
    .filter(i => !taken.includes(i) && !S.occ[i] && !S.road[i] && !S.rail[i] && S.terrain[i] !== WATER && S.terrain[i] !== MOUNTAIN && !stationAt(S, i));
  return open.find(k => !slope[k]) ?? open[0];
}

export function link(S, kind, i, d) {
  const n = neighbor(S, i, d);
  S[kind][i] |= 1 << d; S[kind][n] |= 1 << ((d + 2) % 4);
}

// --- Spara / ladda ---
const ARR = ['who', 'cross', 'terrain', 'shade', 'road', 'rail', 'own', 'occ', 'sig', 'hgt', 'portal', 'tun'];
export function serialize(S) {
  const o = { ...S, events: [] };
  for (const k of ARR) { let s = ''; for (const b of S[k]) s += String.fromCharCode(b); o[k] = btoa(s); }
  return JSON.stringify(o);
}
export function deserialize(str) {
  const S = JSON.parse(str);
  if (S.v !== 1) throw new Error('Okänd sparfilsversion');
  for (const k of ARR) S[k] = S[k] === undefined ? new Uint8Array(k === 'hgt' ? (S.size + 1) ** 2 : S.size * S.size) : Uint8Array.from(atob(S[k]), c => c.charCodeAt(0));
  if (!Array.isArray(S.rivals)) S.rivals = []; for (const r of S.rivals) r.firm = cleanFirm(r.firm);
  upgradeSave(S); S.firm = cleanFirm(S.firm);
  return S;
}
/** Läser en sparfil utifrån. Tecken som kan bli HTML tas bort, och kartans delar måste ha rätt storlek. */
export function openFile(str) {
  const S = deserialize(JSON.stringify(JSON.parse(str, (_, v) => (typeof v === 'string' ? v.replace(/[<>"]/g, '') : v)))), n = S.size * S.size;
  if (!Number.isInteger(S.size) || !S.towns.length || !Number.isFinite(S.money) || ARR.some(k => S[k].length !== (k === 'hgt' ? (S.size + 1) ** 2 : n))) throw new Error('Trasig sparfil');
  return S;
}
export const housePop = l => HOUSE_POP[l];
