import { INDUSTRY, WATER, GRASS, FOREST, MOUNTAIN, SAND, HOUSE_POP } from './data.js';
import { hashSeed, rand, randInt } from './rng.js';
import { townName } from './names.js';
import { growTown, refreshStations, settleOldTrains } from './sim.js';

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

export function createWorld({ seed = 'transporteria', size = 128, money = 400000 } = {}) {
  const N = size * size;
  const S = {
    v: 1, seed: String(seed), size, rs: hashSeed(seed), day: 0, money, loan: 0,
    terrain: new Uint8Array(N), shade: new Uint8Array(N), road: new Uint8Array(N), rail: new Uint8Array(N),
    own: new Uint8Array(N), occ: new Uint8Array(N), sig: new Uint8Array(N), // own: 1 spelare, 2 by. occ: 1 hus, 2 industri. sig: signalens färdriktning + 1
    towns: [], industries: [], stations: [], vehicles: [], nextId: 1,
    ledger: [{ year: 1950 }], delivered: {}, flags: {}, netv: { road: 1, rail: 1 }, events: [],
  };
  const h = fbm(S, size, 5, 5), f = fbm(S, size, 9, 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) { // lägre mot kanterna => hav runt om
    const e = Math.min(x, y, size - 1 - x, size - 1 - y) / size;
    h[y * size + x] -= Math.max(0, 0.09 - e) * 3.2;
  }
  const hi = quantile(h, 0.93), fo = quantile(f, 0.68);
  let land = [];
  for (let q = 0.26; q >= 0; q -= 0.04) {
    const w = quantile(h, q);
    for (let i = 0; i < N; i++) S.terrain[i] = h[i] < w ? WATER : h[i] < w + 0.012 ? SAND : h[i] > hi ? MOUNTAIN : f[i] > fo ? FOREST : GRASS;
    land = mainland(S);
    if (land.length > N * 0.55) break;
  }
  for (let i = 0; i < N; i++) S.shade[i] = randInt(S, 256);
  const onLand = new Uint8Array(N); for (const i of land) onLand[i] = 1;
  const free = (x, y, w, hh, m) => {
    for (let b = y - m; b < y + hh + m; b++) for (let a = x - m; a < x + w + m; a++) {
      if (a < 1 || b < 1 || a >= size - 1 || b >= size - 1) return false;
      const i = b * size + a;
      if (S.occ[i] || S.road[i] || !onLand[i] || S.terrain[i] === MOUNTAIN) return false;
    }
    return true;
  };
  const scale = N / (128 * 128), used = new Set();

  // Byar
  const nTowns = Math.max(5, Math.round(11 * scale));
  let minD = size / Math.sqrt(nTowns) * 0.75;
  for (let k = 0; S.towns.length < nTowns && k < 6000; k++) {
    if (k % 500 === 499) minD *= 0.85;
    const c = land[randInt(S, land.length)], x = c % size, y = c / size | 0;
    if (!free(x, y, 1, 1, 2) || S.towns.some(t => Math.hypot(t.x - x, t.y - y) < minD)) continue;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) S.terrain[c + b * size + a] = GRASS;
    const t = { id: S.nextId++, name: townName(S, used), x, y, houses: [], roads: [c], g: 0, pop: 0, recv: {}, hist: [] };
    S.own[c] = 2;
    const d = randInt(S, 2);
    for (const e of [d, d + 2]) { const n = neighbor(S, c, e); link(S, 'road', c, e); S.own[n] = 2; t.roads.push(n); }
    S.towns.push(t);
    const goal = 90 + randInt(S, 260);
    for (let g = 0; g < 400 && t.pop < goal; g++) growTown(S, t);
    t.g = 0;
  }

  // Industrier (2x2 rutor), minst en av varje sort
  for (const [type, D] of Object.entries(INDUSTRY)) {
    const n = Math.max(1, Math.round(D.n * scale));
    for (let c = 0; c < n; c++) for (let k = 0; k < 4000; k++) {
      const p = land[randInt(S, land.length)], x = p % size, y = p / size | 0;
      const near = k < 2500 ? size / 14 : 3;
      if (!free(x, y, 2, 2, k < 3000 ? 2 : 1)) continue;
      if (S.industries.some(o => Math.hypot(o.x - x, o.y - y) < near * (o.type === type ? 3 : 1))) continue;
      if (k < 1500 && type === 'skogsbruk' && S.terrain[p] !== FOREST) continue;
      if (k < 1500 && type === 'bondgard' && S.terrain[p] !== GRASS) continue;
      const near2 = S.towns.reduce((a, t) => Math.hypot(t.x - x, t.y - y) < Math.hypot(a.x - x, a.y - y) ? t : a);
      const ind = { id: S.nextId++, type, x, y, name: `${D.name} ${near2.name}`, stock: {}, input: {}, made: 0, moved: 0, last: { made: 0, moved: 0 }, activeDay: -99 };
      if (D.prod) { ind.prod = Math.round(D.prod * (0.7 + rand(S) * 0.7)); ind.stock[D.out] = 60; }
      for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const i = (y + b) * size + x + a; S.occ[i] = 2; if (S.terrain[i] !== SAND) S.terrain[i] = GRASS; }
      S.industries.push(ind);
      break;
    }
  }
  S.events = [];
  refreshStations(S);
  return S;
}

export function link(S, kind, i, d) {
  const n = neighbor(S, i, d);
  S[kind][i] |= 1 << d; S[kind][n] |= 1 << ((d + 2) % 4);
}

// --- Spara / ladda ---
const ARR = ['terrain', 'shade', 'road', 'rail', 'own', 'occ', 'sig'];
export function serialize(S) {
  const o = { ...S, events: [] };
  for (const k of ARR) { let s = ''; for (const b of S[k]) s += String.fromCharCode(b); o[k] = btoa(s); }
  return JSON.stringify(o);
}
export function deserialize(str) {
  const S = JSON.parse(str);
  if (S.v !== 1) throw new Error('Okänd sparfilsversion');
  for (const k of ARR) S[k] = S[k] === undefined ? new Uint8Array(S.size * S.size) : Uint8Array.from(atob(S[k]), c => c.charCodeAt(0));
  settleOldTrains(S);
  refreshStations(S);
  return S;
}
export const housePop = l => HOUSE_POP[l];
