// Spelregler. Ingen DOM här, så allt kan köras i Node-testerna.
import { TRADE, isOutlet, DEPOT_POP, DEPOT_ACCEPTS, SERVICE, CARGO, INDUSTRY, MODELS, WAGON, PRICE, RADIUS, TILE_WAGONS, PLATFORM_MAX, PROD_GROW, TRIPS, radiusOf, STOCK_MAX, GLUT, TRANSFER_MAX, LINK_RADIUS, TOWN_ACCEPTS, SHOP_ACCEPTS, PUMP_POP, SEASON, sizeOfIndustry, TERRAIN, WATER, MOUNTAIN, FOREST, FIELD, GRASS, HOUSE_POP, START_DATE, LOCAL, levelOf } from './data.js';
import { rand, randInt } from './rng.js';
import { neighbor, link, shapeOf, addYard, yardSpot } from './world.js';
import { think } from './rivals.js';
import { offer, deliver, expire } from './deals.js';

const opp = d => (d + 2) % 4;
const other = k => (k === 'road' ? 'rail' : 'road');
export const dateOf = S => new Date(START_DATE + Math.floor(S.day) * 86400000);
export const yearOf = S => dateOf(S).getUTCFullYear();
let sDay = -1, sVal = 0;
export const seasonOf = S => { const d = Math.floor(S.day); if (d !== sDay) { sDay = d; sVal = ((dateOf(S).getUTCMonth() + 1) % 12) / 3 | 0; } return sVal; };
/** Dagar sedan årstiden började, för mjuka övergångar i bild. */
export const seasonAge = S => { const d = dateOf(S), m = d.getUTCMonth(); return ((m + 1) % 3) * 30.4 + d.getUTCDate() - 1; };
/** Hur mycket råvaruproduktionen påverkas av årstiden. */
export const seasonFactor = (S, c) => SEASON[seasonOf(S)].prod[c] ?? 1;
export const modelOf = id => MODELS.find(m => m.id === id);
export const byId = (list, id) => list.find(o => o.id === id);
/** Rutorna en station täcker. Hållplatser täcker en, järnvägsstationer lika många som perrongen är lång. */
export const tilesOf = s => s.tiles || [s.i];
const INDEX = new WeakMap();
/** Karta från ruta till station eller depåer (depot: true). Räknas om när någon av listorna byts ut eller växer. */
export function stTiles(S) { let c = INDEX.get(S.stations); if (!c || c.n !== S.stations.length || c.d !== S.depots) INDEX.set(S.stations, c = { n: S.stations.length, d: S.depots, m: new Map([...S.stations, ...(S.depots || [])].flatMap(s => tilesOf(s).map(i => [i, s]))) }); return c.m; }
export const stationAt = (S, i) => stTiles(S).get(i);
export const wagonsAt = s => tilesOf(s).length * TILE_WAGONS;
export const industryAt = (S, i) => { const x = i % S.size, y = i / S.size | 0; return S.industries.find(o => o.yard === i || x >= o.x && x < o.x + sizeOfIndustry(o) && y >= o.y && y < o.y + sizeOfIndustry(o)); };
export const sizeOf = S => S.size * S.size;
export const townOfHouse = (S, i) => S.towns.find(t => t.houses.some(h => h.i === i));
export const manhattan = (S, a, b) => Math.abs(a % S.size - b % S.size) + Math.abs((a / S.size | 0) - (b / S.size | 0));

// --- Bolag. Spelaren är bolag 0 och motspelarna har nummer 1 till 3. Stationer, depåer och fordon bär ägarens nummer i co. ---
export const mine = (S, o) => (o.co || 0) === (S.me || 0);
export const rivalOf = (S, co) => (co ? S.rivals.find(r => r.id === co) : undefined);
/** Motspelaren som äger vägen på rutan, om den finns kvar. */
export const roadOwner = (S, i) => { const r = S.own[i] === 1 && rivalOf(S, S.who[i] & 3); return r && !r.closed ? r : undefined; };
const PURSE = ['money', 'loan', 'ledger', 'flags', 'delivered', 'diff'];
/** Gör något som en motspelare: samma regler gäller, men med dennes kassa och utan meddelanden till spelaren. */
export function as(S, r, fn) {
  const keep = PURSE.map(k => S[k]), events = S.events; PURSE.forEach(k => { S[k] = r[k]; }); S.events = []; S.me = r.id;
  try { return fn(); } finally { PURSE.forEach((k, q) => { r[k] = S[k]; S[k] = keep[q]; }); S.events = events; delete S.me; }
}
const BUILT = new WeakMap();
/** Halva byggpriset för vägar, spår, stationer och depåer, per bolag. Räknas om högst en gång per dag och ändring. */
export function built(S, co = 0) {
  const key = [Math.floor(S.day), S.netv.road, S.netv.rail, S.stations.length, S.depots.length, S.stations.reduce((a, s) => a + (s.lvl || 1) + tilesOf(s).length, 0)].join(); let c = BUILT.get(S); if (c?.key === key) return c.sum[co];
  const sum = [0, 0, 0, 0], k = levelOf(S).build; BUILT.set(S, c = { key, sum });
  for (let i = 0; i < S.road.length; i++) { if (S.road[i] && S.own[i] === 1) sum[S.who[i] & 3] += tileCost(S, 'road', i); if (S.rail[i]) sum[railCo(S, i)] += tileCost(S, 'rail', i); if (S.tun[i]) sum[0] += PRICE.tunnel.road * k; }
  for (const s of S.stations) sum[s.co || 0] += PRICE.station[s.kind] + PRICE.platform * (tilesOf(s).length - 1) + PRICE.upgrade[s.kind].slice(0, (s.lvl || 1) - 1).reduce((a, b) => a + b, 0);
  for (const d of S.depots) sum[d.co || 0] += PRICE.depot[d.kind];
  for (let q = 0; q < 4; q++) sum[q] = Math.round(sum[q] / 2); return sum[co];
}
/** Bolagets värde: kassan minus lån, plus vad fordon och egna fabriker går att sälja för och halva byggpriset för det som är byggt. */
export const worth = (S, co = 0) => { const o = rivalOf(S, co) || S; return o.money - o.loan + S.vehicles.reduce((a, v) => a + ((v.co || 0) === co ? sellValue(v) : 0), 0) + S.industries.reduce((a, q) => a + (ownerOf(q) === co ? industryValue(q) : 0), 0) + built(S, co); };
// S.who: bit 0–1 är vägens ägare och bit 2–3 spårets. Där två bolags spår korsas är S.cross 1 + ägaren i nord-syd × 2 + ägaren i öst-väst × 8.
const claim = (S, i) => { S.own[i] = 1; S.who[i] = S.who[i] & 12 | (S.me || 0); };
const claimRail = (S, i, co = S.me || 0) => { S.who[i] = S.who[i] & 3 | co << 2; };
/** Bolaget som äger spåret på rutan, i en korsning det som går åt håll d. */
export const railCo = (S, i, d = 0) => (S.cross[i] ? S.cross[i] >> (d % 2 ? 3 : 1) & 3 : S.who[i] >> 2);
/** Är hela rutans spår någon annans än den som är i tur? */
const alien = (S, i) => S.rail[i] > 0 && [0, 1].every(d => railCo(S, i, d) !== (S.me || 0));
const alienMsg = (S, i) => `Spåret tillhör ${rivalOf(S, railCo(S, i))?.firm.name || (railCo(S, i) ? 'ett annat bolag' : S.firm.name)}.`;
/** Får ett annat bolags spår korsa här, åt håll d? Bara rakt över ett rakt spår utan växel, signal, väg, tunnel eller station. */
const crossable = (S, i, d) => S.rail[i] === (d % 2 ? 5 : 10) && !S.road[i] && !S.sig[i] && !S.portal[i] && !stationAt(S, i);
const brand = S => (S.me ? { co: S.me } : {});
/** Bolaget som äger industrin, eller -1 när den är ortens eller fristående. */
export const ownerOf = o => (o.own ? 0 : o.co || -1);
const myOwn = (S, o) => ownerOf(o) === (S.me || 0);

// --- Ekonomi ---
export function book(S, cat, amount) {
  S.money += amount;
  const L = S.ledger[S.ledger.length - 1];
  L[cat] = (L[cat] || 0) + amount;
}
export function borrow(S, dir) {
  if (dir > 0 && S.loan + PRICE.loanStep > PRICE.loanMax) return fail('Banken lånar inte ut mer.');
  if (dir < 0 && S.loan <= 0) return fail('Du har inget lån att betala av.');
  if (dir < 0 && S.money < PRICE.loanStep) return fail('Du har inte råd att amortera nu.');
  S.loan += dir * PRICE.loanStep; S.money += dir * PRICE.loanStep;
  return { ok: true };
}
const fail = msg => ({ ok: false, msg });

// --- Bygga vägar och järnväg ---
export class Heap {
  constructor() { this.a = []; }
  push(k, v) { const a = this.a; let i = a.push([k, v]) - 1; while (i) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a, r = a[0], l = a.pop();
    if (a.length) { a[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= a.length) break; if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c++; if (a[i][0] <= a[c][0]) break;[a[i], a[c]] = [a[c], a[i]]; i = c; } }
    return r[1];
  }
  get size() { return this.a.length; }
}
/** Går kanten d in från sidan mitt på en perrong? Spår ansluts bara i ändarna. */
const midPlatform = (S, i, d) => { const T = stTiles(S).get(i)?.tiles; return !!T && T.length > 2 && i !== T[0] && i !== T[T.length - 1] && (T[1] - T[0] === 1 ? d % 2 === 0 : d % 2 === 1); };
/** Får två grannrutor kopplas ihop? Nätens kanter får inte krocka och en tunnelmynning nås bara utifrån. */
export function canLink(S, kind, i, d, over = false) { // over: spåret får korsa ett annat bolags spår
  const n = neighbor(S, i, d), oth = S[other(kind)];
  if (n < 0 || oth[i] & (1 << d) || oth[n] & (1 << opp(d))) return false;
  if (kind === 'rail' && (midPlatform(S, i, d) || midPlatform(S, n, d))) return false;
  if (kind === 'rail') for (const t of [i, n]) if (S.rail[t] && railCo(S, t, d) !== (S.me || 0) && !(over && !S.cross[t] && crossable(S, t, d))) return false;
  return (!S.portal[i] || S.portal[i] - 1 === opp(d)) && (!S.portal[n] || S.portal[n] - 1 === d);
}
// --- Diagonaler ---
// En diagonal är en trappa av svängar som ritas och körs som en rak linje. Rutnätet och alla regler är desamma.
export const BEND = { 3: [0, 1], 6: [1, 2], 9: [0, 3], 12: [2, 3] };
/** Bit 0 och 1: fortsätter svängen diagonalt i sin första respektive andra kant? */
export function diagBits(S, kind, i) {
  const net = S[kind], e = BEND[net[i]]; if (!e) return 0; let r = 0;
  for (let k = 0; k < 2; k++) { const n = neighbor(S, i, e[k]); if (n >= 0 && net[n] === (1 << opp(e[0]) | 1 << opp(e[1]))) r |= 1 << k; }
  return r;
}
const LEN = [0.8, 0.75, 0.75, 0.7072];
/** Spårets längd genom en ruta: kortare i en sväng och på diagonalen. */
const LENS = new WeakMap(); // räknas om när nätet ändras
export function tileLen(S, kind, i) {
  if (i >= S.size * S.size) return 1;
  let c = LENS.get(S[kind]); if (!c || c.v !== S.netv[kind]) LENS.set(S[kind], c = { v: S.netv[kind], a: new Float32Array(S.size * S.size) });
  return c.a[i] || (c.a[i] = BEND[S[kind][i]] ? LEN[diagBits(S, kind, i)] : 1);
}
/** Läget en viss sträcka bakom fordonets front, räknat i rutor längs v.trail. */
export function behind(S, v, dist) {
  let s = v.trail.length - 1 + v.p;
  while (dist > 1e-9) {
    const k = Math.ceil(s - 0.5 - 1e-9), i = v.trail[k] ?? v.path?.[k - v.trail.length]; if (i === undefined || s < -0.5) return s - dist;
    const L = tileLen(S, v.kind, i), room = (s - (k - 0.5)) * L; if (room >= dist) return s - dist / L; dist -= room; s = k - 0.5;
  }
  return s;
}
const onDiag = (S, kind, a, b) => (2 / (tileLen(S, kind, a) + tileLen(S, kind, b)));
/** Lägger om en ruta i en diagonal så att det andra nätet kan korsa rakt över. f är kanten från x till y som är i vägen. */
function flip(S, kind, x, y, f, busy) {
  const oth = S[other(kind)], net = S[kind];
  for (const [B, C, q] of [[x, y, f], [y, x, opp(f)]]) {
    const m = BEND[oth[B]]; if (!m || !m.includes(q) || net[B] || net[C]) continue;
    const e = m.find(k => k !== q); if (oth[C] !== (1 << opp(q) | 1 << opp(e))) continue;
    const D = neighbor(S, C, opp(e)), C2 = neighbor(S, B, opp(e)); if (D < 0 || C2 < 0 || net[D] || oth[D] & (1 << opp(q))) continue;
    if (oth[C2] || net[C2] || S.occ[C2] || S.portal[C2] || S.terrain[C2] === WATER || stationAt(S, C2) || [B, C, D].some(i => busy.has(i) || S.portal[i] || S.sig[i] || stationAt(S, i))) continue;
    if (kind === 'rail' && S.own[C] !== 1) continue;
    return { B, C, D, C2, q, e, cost: tileCost(S, other(kind), C2) };
  }
  return null;
}
function applyFlip(S, kind, p) {
  const k = other(kind), net = S[k]; net[p.B] &= ~(1 << p.q); net[p.D] &= ~(1 << p.e); net[p.C] = 0;
  if (k === 'road') { S.own[p.C] = 0; S.own[p.C2] = 1; S.who[p.C2] = S.who[p.C2] & 12 | S.who[p.C] & 3; S.who[p.C] &= 12; } else { claimRail(S, p.C2, S.who[p.C] >> 2); claimRail(S, p.C, 0); } if (S.terrain[p.C2] === 2) S.terrain[p.C2] = GRASS;
  link(S, k, p.B, opp(p.e)); link(S, k, p.C2, p.q); S.netv[k]++;
}
const occupied = S => { const s = new Set(), st = stTiles(S); for (const v of S.vehicles) { if (v.kind === 'rail') for (const i of ownedTiles(S, v, st)) s.add(i); for (const i of v.trail.slice(-2)) s.add(i); if (v.path?.length) s.add(v.path[0]); } return s; };

/** Byggpris på spelets svårighetsnivå. */
export const buildCost = (S, kr) => Math.round(kr * levelOf(S).build);
/** Driftkostnad per år för en modell eller en vagn på spelets nivå. */
export const runCost = (S, kr) => Math.round(kr * levelOf(S).run);
export const rateOf = (S, c) => CARGO[c].rate * levelOf(S).pay;
export const tileCost = (S, kind, i) => levelOf(S).build * PRICE[kind] * PRICE.terrain[TERRAIN[S.terrain[i]]] * (shapeOf(S).slope[i] ? PRICE.slope : 1);
const usable = (S, kind, i, blocked) => !S.occ[i] && !blocked.has(i);

/** Billigaste sträckning mellan två rutor. Undviker hus och korsar det andra nätet bara rakt över. */
export function planBuild(S, kind, a, b, avoid, flips = true) {
  const oth = S[other(kind)], net = S[kind];
  const blocked = new Set([...S.stations, ...(S.depots || [])].filter(s => s.kind !== kind || (kind === 'rail' && !mine(S, s))).flatMap(tilesOf)), slope = shapeOf(S).slope;
  if (S.portal.some((p, i) => p && oth[i])) for (let i = 0; i < oth.length; i++) if (S.portal[i] && oth[i]) blocked.add(i);
  if (avoid) for (const i of avoid) blocked.add(i);
  if (!usable(S, kind, a, blocked) || !usable(S, kind, b, blocked)) return fail('Platsen är upptagen.');
  if (kind === 'rail') for (const i of [a, b]) if (S.cross[i] || alien(S, i)) return fail(alien(S, i) ? `${alienMsg(S, i)} Du kan bara korsa det rakt över.` : 'Spår kan inte börja eller sluta i en korsning.');
  const straight = kind === 'rail' && S.me; // motspelarna undviker diagonaler, som inte går att korsa
  const g = new Float32Array(net.length).fill(Infinity), from = new Int8Array(net.length).fill(-1), done = new Uint8Array(net.length);
  const busy = flips ? occupied(S) : null, over = (c, n, d) => flips && c !== a && n !== b && oth[c] & (1 << d) && from[c] === d && flip(S, kind, c, n, d, busy);
  const heap = new Heap(); g[a] = 0; heap.push(0, a);
  while (heap.size) {
    const c = heap.pop();
    if (done[c]) continue; done[c] = 1;
    if (c === b) break;
    for (let d = 0; d < 4; d++) {
      const n = neighbor(S, c, d);
      if (n < 0 || done[n] || !usable(S, kind, n, blocked)) continue;
      const free = canLink(S, kind, c, d, true), turnover = free ? null : over(c, n, d); if (!free && !turnover) continue;
      if (kind === 'rail' && c !== a && from[c] !== d && (S.cross[c] || alien(S, c))) continue; // rakt över andras spår
      if (oth[c] && c !== a && from[c] !== d) continue; // sväng inte i en plankorsning
      const w = net[c] & (1 << d) ? 0.4 : PRICE.terrain[TERRAIN[S.terrain[n]]] * (slope[n] ? PRICE.slope : 1);
      const p = from[c], turn = p >= 0 && p !== d, zig = turn && from[neighbor(S, c, opp(p))] === d; // två svängar åt var sitt håll blir en diagonal
      const k = g[c] + w * (zig && !straight ? 0.72 : 1) + (straight ? (turn ? 2.5 : 0) : turn && !zig ? 0.35 : 0) + (turnover ? 2 : 0);
      if (k < g[n]) { g[n] = k; from[n] = d; heap.push(k + 0.28 * manhattan(S, n, b), n); }
    }
  }
  if (a !== b && from[b] < 0) return fail('Det går inte att bygga hela vägen dit.');
  const tiles = [b], dirs = [];
  for (let c = b; c !== a;) { const d = from[c]; dirs.unshift(d); c = neighbor(S, c, opp(d)); tiles.unshift(c); }
  const moves = []; dirs.forEach((d, k) => { if (oth[tiles[k]] & (1 << d)) moves.push(flip(S, kind, tiles[k], tiles[k + 1], d, busy)); });
  const used = moves.flatMap(m => (m ? [m.B, m.C, m.D, m.C2] : [-1]));
  if (moves.length && (used.includes(-1) || new Set(used).size !== used.length || moves.some(m => tiles.includes(m.C2) || tiles.includes(m.D)))) return planBuild(S, kind, a, b, avoid, false);
  let cost = moves.reduce((q, m) => q + m.cost, 0);
  for (const i of tiles) if (!net[i] || (kind === 'rail' && alien(S, i))) cost += tileCost(S, kind, i);
  dirs.forEach((d, k) => { if (net[tiles[k]] && net[tiles[k + 1]] && !(net[tiles[k]] & (1 << d))) cost += buildCost(S, PRICE.link); });
  return { ok: true, tiles, dirs, moves, cost: Math.round(cost) };
}
/** Som planBuild, men ny järnväg måste hänga ihop med en egen station, en egen depå eller ett eget spår. */
export function planLine(S, kind, a, b, avoid) {
  const p = planBuild(S, kind, a, b, avoid, !S.me); if (!p.ok || kind !== 'rail') return p;
  return p.tiles.some(i => rooted(S, i)) ? p : fail('Järnvägen måste utgå från en station, en depå eller ett eget spår.');
}
const rooted = (S, i) => { const s = stationAt(S, i); return s ? s.kind === 'rail' && mine(S, s) : S.rail[i] > 0 && !S.cross[i] && !alien(S, i); };
export function build(S, kind, a, b, avoid) {
  if (a === b) return fail('Dra till en annan ruta.');
  return lay(S, kind, planLine(S, kind, a, b, avoid)); // motspelare lägger aldrig om spelarens spår
}
function lay(S, kind, p) {
  if (!p.ok) return p;
  if (p.cost > S.money) return fail('Du har inte råd.');
  if (kind === 'road') for (const i of p.tiles) if (!S.road[i] && !S.own[i]) claim(S, i);
  if (kind === 'rail') p.tiles.forEach((i, k) => { // nytt spår får en ägare, och över andras spår blir det en korsning
    if (!S.rail[i]) claimRail(S, i); else if (alien(S, i)) { const co = S.me || 0, old = railCo(S, i), ew = p.dirs[k] % 2; S.cross[i] = 1 + 2 * (ew ? old : co) + 8 * (ew ? co : old); }
  });
  for (const m of p.moves) applyFlip(S, kind, m);
  p.dirs.forEach((d, k) => link(S, kind, p.tiles[k], d));
  for (const i of p.tiles) if (S.terrain[i] === 2) S.terrain[i] = GRASS;
  if (kind === 'rail') for (const i of p.tiles) if (S.sig[i] && !plain(S, i)) S.sig[i] = 0; // en signal kan inte stå i en växel
  if (p.cost) book(S, 'bygge', -p.cost);
  S.netv[kind]++; S.flags[kind] = true;
  return p;
}

// --- Signaler och mötesspår ---
const PLAIN = { ...BEND, 5: [0, 2], 10: [1, 3] }; // spår utan växel: rakt, sväng eller diagonal
const plain = (S, i) => !!PLAIN[S.rail[i]];
const canSignal = (S, i) => plain(S, i) && !S.portal[i] && !S.road[i] && !stationAt(S, i);
/** Sätter en signal, vänder den vid nästa klick och tar bort den vid det tredje. */
export function toggleSignal(S, i) {
  if (!S.rail[i]) return fail('Signaler sätts på järnvägsspår.');
  if (alien(S, i)) return fail(alienMsg(S, i));
  if (!canSignal(S, i)) return fail('Signalen måste stå på spåret mellan växlar, inte i en växel, plankorsning eller station.');
  const [d, e] = PLAIN[S.rail[i]]; // norr eller öster först
  if (!S.sig[i]) { const kr = buildCost(S, PRICE.signal); if (S.money < kr) return fail('Du har inte råd.'); S.sig[i] = d + 1; book(S, 'bygge', -kr); }
  else S.sig[i] = S.sig[i] === d + 1 ? e + 1 : 0;
  S.netv.rail++;
  return { ok: true, state: S.sig[i] };
}
const SPACING = 7; // spårlängd mellan signaler, rymmer det längsta tåget
const bend = (T, k) => k > 0 && k < T.length - 1 && T[k + 1] - T[k] !== T[k] - T[k - 1];
const runLen = (T, a, b) => { let s = 0; for (let k = a; k < b; k++) s += bend(T, k) ? 0.7 : 1; return s; };
/** Var signalerna ska stå för tåg som kör genom rutorna T (från och med in- till och med utfartsväxeln). */
function signalSpots(S, T, mask) {
  const out = []; let last = -1;
  for (let k = T.length - 2; k >= 1; k--) if ((last < 0 || runLen(T, k, last) >= SPACING) && (runLen(T, 0, k) >= SPACING || !out.length) && mask(T[k], k)) { out.push([T[k], k]); last = k; }
  return out;
}
const dirTo = (S, a, b) => [0, 1, 2, 3].find(d => neighbor(S, a, d) === b);
/** Planerar ett parallellt spår mellan två rutor på samma spår, med enkelriktade signaler. */
export function planSiding(S, a, b) {
  if (!S.rail[a] || !S.rail[b]) return fail('Dra längs ett spår som redan finns.');
  const mid = findPath({ ...S, sig: null }, 'rail', a, b);
  if (!mid) return fail('Rutorna sitter inte ihop med spår.');
  const old = [a, ...mid], same = (i, j) => stationAt(S, i) && stationAt(S, i) === stationAt(S, j);
  while (old.length > 2 && same(old[0], old[1])) old.shift(); while (old.length > 2 && same(old.at(-1), old.at(-2))) old.pop(); // börja vid perrongens ände
  a = old[0]; b = old.at(-1);
  if (old.length < 5) return fail('Dra en längre sträcka, minst fem rutor.');
  if (old.some(i => i >= sizeOf(S) || S.portal[i])) return fail('Mötesspår kan inte byggas genom tunnlar.');
  if (old.some(i => alien(S, i))) return fail(alienMsg(S, old.find(i => alien(S, i))));
  const inner = old.slice(1, -1);
  if (inner.some(i => stationAt(S, i))) return fail('Dra högst från en station till nästa.');
  if (inner.some(i => ![3, 5, 6, 9, 10, 12].includes(S.rail[i]) && !S.cross[i])) return fail('Det får inte finnas växlar på sträckan.');
  const rails = new Set(); for (let i = 0; i < S.rail.length; i++) if (S.rail[i] && i !== a && i !== b && !alien(S, i)) rails.add(i);
  const p = planBuild(S, 'rail', a, b, rails);
  if (!p.ok || p.tiles.length > old.length * 1.6 + 8) return fail('Det finns inte plats för ett spår bredvid.');
  // Vänstertrafik, som på svensk järnväg
  const x = i => i % S.size, y = i => i / S.size | 0, avg = (T, f) => T.reduce((s, i) => s + f(i), 0) / T.length;
  const right = (x(b) - x(a)) * (avg(p.tiles, y) - avg(old, y)) - (y(b) - y(a)) * (avg(p.tiles, x) - avg(old, x)) > 0;
  const oldRun = right ? old : [...old].reverse(), newRun = right ? [...p.tiles].reverse() : p.tiles;
  const runs = [oldRun, newRun].map(T => ({ T, spots: signalSpots(S, T, i => !S.road[i] && !S.cross[i] && !alien(S, i)) }));
  if (runs.some(r => !r.spots.length)) return fail('Det finns inte plats för signaler på sträckan.');
  const wagons = Math.min(...runs.map(r => (stationAt(S, r.T[0]) ? 12 : Math.floor((runLen(r.T, 0, r.spots[0][1]) - 1.3) / 0.42) + 1)));
  if (wagons < 1) return fail('Dra en längre sträcka så att ett tåg får plats.');
  const n = runs.reduce((s, r) => s + r.spots.length, 0);
  return { ...p, cost: p.cost + n * buildCost(S, PRICE.signal), signals: runs, inner, wagons: Math.min(12, wagons) };
}
export function buildSiding(S, a, b) {
  const p = planSiding(S, a, b), r = lay(S, 'rail', p);
  if (!r.ok) return r;
  for (const i of p.inner) S.sig[i] = 0;
  for (const { T, spots } of p.signals) for (const [i, k] of spots) S.sig[i] = dirTo(S, i, T[k + 1]) + 1;
  S.netv.rail++; S.flags.siding = true;
  return p;
}

// --- Plana mark ---
export const LEVEL_MAX = 24;
/** Planar rektangeln mellan a och b till höjden vid a. Marken utanför följer med så att inget steg blir högre än en nivå. */
export function planLevel(S, a, b) {
  const n = S.size, m = n + 1, { base, slope } = shapeOf(S), x = i => i % n, y = i => i / n | 0;
  const x0 = Math.min(x(a), x(b)), x1 = Math.max(x(a), x(b)), y0 = Math.min(y(a), y(b)), y1 = Math.max(y(a), y(b));
  if (x1 - x0 >= LEVEL_MAX || y1 - y0 >= LEVEL_MAX) return fail(`Dra över högst ${LEVEL_MAX} × ${LEVEL_MAX} rutor.`);
  const tiles = []; for (let v = y0; v <= y1; v++) for (let u = x0; u <= x1; u++) tiles.push(v * n + u);
  if (tiles.some(i => S.terrain[i] === WATER)) return fail('Vatten kan inte planas ut.');
  const up = [1, 2, 4, 8].filter(k => slope[a] & k).length, goal = base[a] + (up > 2 ? 1 : 0);
  const hgt = Uint8Array.from(S.hgt), moved = []; let steps = 0;
  for (let v = 0; v < m; v++) for (let u = 0; u < m; u++) {
    const far = Math.max(x0 - u, u - x1 - 1, y0 - v, v - y1 - 1, 0), k = v * m + u, h = Math.max(goal - far, Math.min(goal + far, hgt[k]));
    if (h !== hgt[k]) { steps += Math.abs(h - hgt[k]); hgt[k] = h; moved.push(k); }
  }
  const st = stTiles(S);
  for (const k of moved) for (const [p, q] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
    const u = k % m + p, v = (k / m | 0) + q; if (u < 0 || v < 0 || u >= n || v >= n) continue;
    const i = v * n + u;
    if (S.occ[i]) return fail(S.occ[i] === 1 ? 'Ett hus står i vägen.' : 'En industri står i vägen.');
    if (S.road[i] || S.rail[i] || S.portal[i] || st.has(i)) return fail('En väg, ett spår eller en hållplats ligger i vägen, eller för nära kanten.');
    if (S.tun[i] && hgt[k] < S.hgt[k]) return fail('Det går en tunnel under marken här.');
    if (S.terrain[i] === WATER) return fail('Ytan ligger för nära vatten.');
  }
  const rock = tiles.filter(i => S.terrain[i] === MOUNTAIN);
  if (!steps && !rock.length) return fail('Marken är redan plan här.');
  return { ok: true, tiles, hgt, rock, goal, cost: buildCost(S, steps * PRICE.level + rock.length * PRICE.blast) };
}
export function levelLand(S, a, b) {
  const p = planLevel(S, a, b); if (!p.ok) return p;
  if (p.cost > S.money) return fail('Du har inte råd.');
  S.hgt = p.hgt; for (const i of p.rock) S.terrain[i] = GRASS;
  book(S, 'bygge', -p.cost); S.flags.level = true;
  return p;
}

// --- Tunnlar ---
// Under marken har varje ruta en egen nod: rutans nummer + antal rutor. Vägvalet går via step().
/** Nästa nod åt håll d, eller -1. */
export function step(S, kind, node, d) {
  const N = sizeOf(S);
  if (node < N) { if (!(S[kind][node] & (1 << d))) return -1; const n = neighbor(S, node, d); return S.portal[node] === d + 1 ? n + N : n; }
  const t = node - N, v = S.tun[t]; if (!v || ((v - 1) >> 1) !== d % 2) return -1;
  const n = neighbor(S, t, d); if (n < 0) return -1;
  if (S.portal[n] === opp(d) + 1 && S[kind][n]) return n;
  return S.tun[n] === v ? n + N : -1;
}
const CORNER = [[0, 1], [1, 2], [3, 2], [0, 3]]; // hörnen vid varje kant
/** Höjden mitt på en kant, i nivåer. */
export function edgeHeight(S, i, d) { const { base, slope } = shapeOf(S), [a, b] = CORNER[d]; return base[i] + ((slope[i] >> a & 1) + (slope[i] >> b & 1)) / 2; }
const TUNNEL_MAX = 40;
/** Hittar den kortaste tunneln rakt in i sluttningen från ruta a. */
export function planTunnel(S, kind, a, loose = false) { // loose: även utan spår fram till berget
  const { base } = shapeOf(S), oth = S[other(kind)];
  const mouth = (i, d) => i >= 0 && edgeHeight(S, i, d) > edgeHeight(S, i, opp(d));
  const free = (i, d) => !S.occ[i] && !S.portal[i] && !S.tun[i] && !oth[i] && !stationAt(S, i) && S.terrain[i] !== WATER && !(S[kind][i] & ~(1 << opp(d))) && S.own[i] !== 2 && !(kind === 'rail' && alien(S, i));
  const dirs = [0, 1, 2, 3].filter(d => mouth(a, d));
  if (!dirs.length) return fail('Peka på en sluttning. Tunneln går rakt in i berget och ut på andra sidan.');
  if (!dirs.some(d => free(a, d))) return fail('Platsen är upptagen.');
  let best = null;
  for (const d of dirs) if (free(a, d)) {
    const za = edgeHeight(S, a, opp(d)), mid = [];
    for (let i = neighbor(S, a, d), L = 1; i >= 0 && L <= TUNNEL_MAX; i = neighbor(S, i, d), L++) {
      if (L > 1 && mouth(i, opp(d)) && free(i, opp(d))) {
        const zb = edgeHeight(S, i, d);
        if (Math.abs(zb - za) / L <= 0.5 && mid.every((t, k) => base[t] >= za + (zb - za) * (k + 1) / L + 0.9)) { if (!best || mid.length < best.mid.length) best = { d, b: i, mid: [...mid] }; break; }
      }
      if (S.tun[i] || S.portal[i] || base[i] < za + 0.5) break;
      mid.push(i);
    }
  }
  if (!best) return fail('Ingen tunnel får plats här. Berget måste gå ner igen på andra sidan.');
  const tiles = [a, ...best.mid, best.b];
  if (kind === 'rail' && !loose && ![a, best.b].some(i => [i, ...[0, 1, 2, 3].map(d => neighbor(S, i, d))].some(q => q >= 0 && rooted(S, q)))) return fail('Dra först ett spår fram till berget från en station, en depå eller ett eget spår.');
  return { ok: true, tiles, ...best, a, cost: buildCost(S, PRICE.tunnel[kind] * tiles.length) };
}
export function buildTunnel(S, kind, a, loose) {
  const p = planTunnel(S, kind, a, loose); if (!p.ok) return p;
  if (p.cost > S.money) return fail('Du har inte råd.');
  for (const i of p.mid) S.tun[i] = 1 + (kind === 'rail' ? 1 : 0) + 2 * (p.d % 2);
  for (const [i, d] of [[p.a, p.d], [p.b, opp(p.d)]]) { S.portal[i] = d + 1; if (kind === 'road') claim(S, i); else claimRail(S, i); S[kind][i] |= 1 << d; if (S.terrain[i] === 2) S.terrain[i] = GRASS; }
  // tun: 1 väg, 2 järnväg i nord-syd. 3 väg, 4 järnväg i öst-väst
  book(S, 'bygge', -p.cost); S.netv[kind]++; S.flags.tunnel = true;
  return p;
}

// --- Stationer ---
/** Ger en funktion som svarar om en punkt ligger högst r rutor från någon av rutorna, som ligger på rad. */
function within(S, tiles, r) {
  const n = S.size, a = tiles[0], b = tiles[tiles.length - 1], x0 = Math.min(a % n, b % n) - r, x1 = Math.max(a % n, b % n) + r, y0 = (Math.min(a, b) / n | 0) - r, y1 = (Math.max(a, b) / n | 0) + r;
  return (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
}
/** Resenav: en station och en hållplats som ligger kant i kant eller hörn i hörn delar på allt. Ger dem som en station på rutorna hör ihop med, även via varandra. */
export function hubOf(S, kind, tiles, self = null) {
  const co = (self ? self.co : S.me) || 0, out = [], q = [{ kind, tiles }];
  for (const a of q) { const near = within(S, a.tiles, 1); for (const o of S.stations) if (o !== self && (o.co || 0) === co && o.kind !== a.kind && !out.includes(o) && tilesOf(o).some(i => near(i % S.size, i / S.size | 0))) { out.push(o); q.push({ kind: o.kind, tiles: tilesOf(o) }); } }
  return out;
}
/** Stationen själv och resten av navet. */
export const hubMates = (S, s) => [s, ...(s.hub || []).map(id => byId(S.stations, id)).filter(Boolean)];
/** hub är andra stationer vars räckvidd räknas med. */
export function catchment(S, kind, i, lvl = 1, tiles = [i], hub = []) {
  const all = [within(S, tiles, RADIUS[kind][lvl - 1]), ...hub.map(o => within(S, tilesOf(o), radiusOf(o)))], near = (x, y) => all.some(f => f(x, y));
  const inds = S.industries.filter(o => { const e = sizeOfIndustry(o) - 1; return near(o.x, o.y) || near(o.x + e, o.y) || near(o.x, o.y + e) || near(o.x + e, o.y + e); });
  let pop = 0, houses = 0, shops = 0, shopTown = 0; const towns = [];
  for (const t of S.towns) { let n = 0; for (const h of t.houses) if (near(h.i % S.size, h.i / S.size | 0)) { n++; pop += HOUSE_POP[h.l]; if (h.s === 1) { shops++; shopTown ||= t.id; } } if (n) { houses += n; towns.push({ id: t.id, n }); } }
  towns.sort((a, b) => b.n - a.n);
  const supply = new Set(), accept = new Set();
  for (const o of inds) { const D = INDUSTRY[o.type]; if (D.out) supply.add(D.out); else { Object.keys(D.recipe.out).forEach(c => supply.add(c)); Object.keys(D.recipe.in).forEach(c => accept.add(c)); } }
  if (houses) { supply.add('pass'); supply.add('post'); }
  if (houses >= 3) TOWN_ACCEPTS.forEach(c => accept.add(c));
  if (shops) SHOP_ACCEPTS.forEach(c => accept.add(c));
  const depots = (S.depots || []).filter(d => near(d.i % S.size, d.i / S.size | 0)).map(d => d.id); // de som arbetar i depån reser, och verkstaden behöver varor
  if (depots.length) { supply.add('pass'); DEPOT_ACCEPTS.forEach(c => accept.add(c)); }
  return { inds: inds.map(o => o.id), towns, depots, pop, houses, shops, shopTown, supply: [...supply], accept: [...accept] };
}
export function refreshStations(S) {
  const cover = new Map();
  const sz = S.size, area = new Map(S.stations.map(s => [s, within(S, tilesOf(s), radiusOf(s))])), covers = (s, i) => area.get(s)(i % sz, i / sz | 0);
  for (const s of S.stations) { const hub = hubOf(S, s.kind, tilesOf(s), s); s.hub = hub.map(o => o.id); s.cat = catchment(S, s.kind, s.i, s.lvl, tilesOf(s), hub); s.share = s.crew = 0; }
  if (S.stations.length) for (const t of S.towns) for (const h of t.houses) {
    const c = S.stations.filter(s => covers(s, h.i));
    for (const s of c) s.share += HOUSE_POP[h.l] / c.length; // invånarna delas mellan överlappande hållplatser
  }
  for (const d of S.depots || []) { const c = S.stations.filter(s => covers(s, d.i)); for (const s of c) s.crew += DEPOT_POP / c.length; }
  for (const s of S.stations) s.links = S.stations.filter(o => o !== s && o.co === s.co && (s.hub.includes(o.id) || Math.abs(o.i % sz - s.i % sz) <= LINK_RADIUS && Math.abs((o.i / sz | 0) - (s.i / sz | 0)) <= LINK_RADIUS)).map(o => o.id);
  refreshDrops(S);
  return cover;
}
// --- Omlastning. Gods som lastas av för omlastning ligger i s.lots och nås från alla stationer i s.links. ---
function refreshDrops(S) { // vilka sorter som lastas om vid eller intill varje station
  for (const s of S.stations) { const near = [s.id, ...(s.links || [])], c = new Set(); for (const v of S.vehicles) if (v.drop.some(id => near.includes(id))) for (const h of v.holds) c.add(h.c); s.xin = [...c]; }
}
const lotsNear = (S, s, c) => [s, ...(s.links || []).map(id => byId(S.stations, id))].flatMap(o => (o ? o.lots.filter(l => l.c === c && l.n > 0) : []));
/** Det som väntar vid en hållplats, som på hållplatskortet: resande, post, industrins lager inom räckhåll och omlastat gods. Ett nav räknas som en enda hållplats. */
export function waitingAt(S, s) {
  const n = {}, H = hubMates(S, s); for (const c of s.cat.supply) n[c] = c === 'pass' || c === 'post' ? Math.floor(H.reduce((a, o) => a + o.wait[c], 0)) : 0;
  for (const id of s.cat.inds) { const o = byId(S.industries, id); if (o) for (const c in o.stock) if (c in n) n[c] += Math.floor(o.stock[c]); }
  for (const o of H) for (const l of o.lots) if (l.n >= 1) n[l.c] = (n[l.c] || 0) + Math.floor(l.n);
  return Object.entries(n);
}
/** Allt som kan hämtas vid stationen, även omlastat gods. */
export const supplyOf = (S, s) => [...new Set([...s.cat.supply, ...(s.xin || []), ...[s, ...(s.links || []).map(id => byId(S.stations, id))].flatMap(o => (o ? o.lots.filter(l => l.n >= 0.5).map(l => l.c) : []))])];
export const transferStock = (S, s, c) => lotsNear(S, s, c).reduce((a, l) => a + l.n, 0);
/** Lägger av så mycket som får plats. Betalningen kommer först när godset når sin mottagare. */
function dropOff(S, v, s, h) {
  let l = s.lots.find(x => x.c === h.c); if (!l) s.lots.push(l = { c: h.c, n: 0, from: h.from, day: h.day, paid: 0 });
  const n = Math.min(h.n, TRANSFER_MAX[s.kind] - l.n); if (n <= 1e-6) return;
  const share = payment(S, h.c, n, h.from, s.i, S.day - h.day) - h.paid * n / h.n, w = n / (l.n + n), z = S.size, mix = (a, b) => Math.round(a * (1 - w) + b * w);
  l.from = mix(l.from / z | 0, h.from / z | 0) * z + mix(l.from % z, h.from % z); l.day = l.day * (1 - w) + h.day * w;
  l.paid += h.paid * n / h.n + share; l.n += n; h.paid -= h.paid * n / h.n; h.n -= n; v.year += share; // fordonet får sin del av värdet i sin egen statistik
  if (h.n < 1e-6) { h.n = 0; h.src = 0; h.paid = 0; }
  if (!S.flags.transfer) { S.flags.transfer = true; S.events.push({ type: 'toast', good: true, text: `Första omlastningen vid ${s.name}. Låt ett annat fordon hämta godset där.` }); }
}
/** Vad hindrar en hållplats på rutan? axis: 0 nord-syd, 1 öst-väst för en perrong på flera rutor. */
function spotFault(S, kind, i, axis = -1) {
  if (i < 0) return 'Perrongen går utanför kartan.';
  if (S.occ[i]) return 'Platsen är upptagen.';
  if (stationAt(S, i)) return stationAt(S, i).depot ? 'Här ligger en depå.' : 'Här finns redan en hållplats.';
  if (S.terrain[i] === WATER || S.terrain[i] === MOUNTAIN) return 'Hållplatsen måste ligga på plan mark.';
  if (shapeOf(S).slope[i]) return 'Hållplatsen måste ligga på plan mark. Använd Plana mark först.';
  if (S.portal[i]) return 'Här ligger en tunnelmynning.';
  if (kind === 'rail' && S.cross[i]) return 'Stationen kan inte ligga i en korsning.';
  if (kind === 'rail' && alien(S, i)) return alienMsg(S, i);
  if (S[other(kind)][i]) return kind === 'road' ? 'Hållplatsen kan inte ligga på ett spår.' : 'Stationen kan inte ligga på en väg.';
  if (axis >= 0 && S.rail[i] & (axis ? 5 : 10)) return 'Perrongen måste ligga längs ett rakt spår utan växlar.';
  return '';
}
/** Rutorna för en perrong runt i. Följer spåret som finns där, annars dir (0 nord-syd, 1 öst-väst). Glider längs spåret när mitten inte går. */
function platformAt(S, i, len, dir) {
  if (len < 2) return { tiles: [i], msg: spotFault(S, 'rail', i) };
  const m = S.rail[i], axis = m & 5 && !(m & 10) ? 0 : m & 10 && !(m & 5) ? 1 : dir, n = S.size, line = k => { const x = i % n + (axis ? k : 0), y = (i / n | 0) + (axis ? 0 : k); return x < 0 || y < 0 || x >= n || y >= n ? -1 : y * n + x; };
  const mid = (len - 1) >> 1, tries = Array.from({ length: len }, (_, k) => k).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid));
  let first; for (const back of tries) {
    const tiles = Array.from({ length: len }, (_, k) => line(k - back)), msg = tiles.map(q => spotFault(S, 'rail', q, axis)).find(Boolean) || '';
    if (!msg) return { tiles, msg }; first ??= { tiles: tiles.filter(q => q >= 0), msg };
  }
  return first;
}
/** opt: { len, dir } gäller järnvägsstationer. len är perrongens längd i rutor. */
export function canStation(S, kind, i, { len = 1, dir = 1 } = {}) {
  const p = kind === 'rail' ? platformAt(S, i, Math.max(1, Math.min(PLATFORM_MAX, len)), dir) : { tiles: [i], msg: spotFault(S, kind, i) };
  if (p.msg) return { ...fail(p.msg), tiles: p.tiles };
  const cost = PRICE.station[kind] + PRICE.platform * (p.tiles.length - 1) + p.tiles.reduce((a, q) => a + (S[kind][q] ? 0 : Math.round(tileCost(S, kind, q))), 0);
  return cost > S.money ? { ok: false, msg: 'Du har inte råd.', cost, tiles: p.tiles } : { ok: true, cost, tiles: p.tiles };
}
/** Lägger spår under perrongen och kopplar ihop det med spår som fortsätter i ändarna. */
function layPlatform(S, T) {
  const n = S.size, d = T[1] - T[0] === 1 ? 1 : 2; for (const i of T) if (!S.rail[i]) claimRail(S, i);
  for (let k = 0; k + 1 < T.length; k++) link(S, 'rail', T[k], d);
  for (const [i, e] of [[T[0], opp(d)], [T[T.length - 1], d]]) { const q = neighbor(S, i, e); if (q >= 0 && S.rail[q] && canLink(S, 'rail', i, e)) { link(S, 'rail', i, e); if (S.sig[q] && !plain(S, q)) S.sig[q] = 0; } }
  for (const i of T) { S.sig[i] = 0; if (S.terrain[i] === 2) S.terrain[i] = GRASS; }
}
/** Var perrongen kan förlängas med en ruta, och vad det kostar. */
export function planExtend(S, s) {
  if (s.kind !== 'rail') return fail('Bara järnvägsstationer har perronger.');
  const T = tilesOf(s), n = S.size, m = S.rail[s.i]; if (T.length >= PLATFORM_MAX) return fail('Perrongen har redan största längden.');
  if (T.length === 1 && m & 5 && m & 10) return fail('Perrongen kan inte förlängas, för spåret svänger eller delar sig på stationen.');
  let msg; for (const axis of T.length > 1 ? [T[1] - T[0] === 1 ? 1 : 0] : m & 5 ? [0] : m & 10 ? [1] : [1, 0]) for (const end of [1, 0]) {
    const q = neighbor(S, end ? T[T.length - 1] : T[0], axis ? (end ? 1 : 3) : (end ? 2 : 0)), no = spotFault(S, 'rail', q, axis); if (no) { msg ??= no; continue; }
    const cost = PRICE.platform + (S.rail[q] ? 0 : Math.round(tileCost(S, 'rail', q)));
    return { ok: true, cost, tiles: end ? [...T, q] : [q, ...T] };
  }
  return fail(`Perrongen kan inte förlängas. ${msg}`);
}
function setTiles(S, s, tiles) { s.tiles = tiles; S.stations = [...S.stations]; layPlatform(S, tiles); if (S.netv) S.netv.rail++; } // ny lista, så att rutindexet räknas om
export function extendStation(S, s) {
  const p = planExtend(S, s); if (!p.ok) return p; if (p.cost > S.money) return fail('Du har inte råd.');
  setTiles(S, s, p.tiles); book(S, 'bygge', -p.cost); refreshStations(S); return p;
}
const COMPASS = ['norra', 'nordöstra', 'östra', 'sydöstra', 'södra', 'sydvästra', 'västra', 'nordvästra'];
const compass = (dx, dy) => COMPASS[Math.round(Math.atan2(dx, -dy) / (Math.PI / 4) + 8) % 8];
const PLACE = { kolgruva: 'gruvan', jarngruva: 'gruvan', skogsbruk: 'skogsbruket', bondgard: 'bondgården', oljekalla: 'oljekällan', stalverk: 'stålverket', sagverk: 'sågverket', livsmedel: 'livsmedelsfabriken', raffinaderi: 'raffinaderiet', fabrik: 'fabriken', bensin: 'macken', butik: 'affären' };
/** Namn efter det som finns intill och var i orten hållplatsen ligger. Det som passar bäst och är ledigt vinner. */
export function stopName(S, kind, i, tiles = [i], others = S.stations) {
  const n = S.size, x = i % n, y = i / n | 0, T = tiles.map(q => [q % n, q / n | 0]), taken = new Set(others.map(s => s.name));
  const far = (a, b, e = 0) => Math.min(...T.map(([u, v]) => Math.max(a - u, u - a - e, b - v, v - b - e, 0))); // rutor till en byggnad med sidan e + 1
  const first = (L, base) => { const hit = L.find(q => !taken.has(q)); if (hit) return hit; for (let k = 2; ; k++) if (!taken.has(`${base} ${k}`)) return `${base} ${k}`; };
  const cat = catchment(S, kind, i, 1, tiles), town = cat.towns.length ? byId(S.towns, cat.towns[0].id) : null, inds = S.industries.map(o => ({ o, d: far(o.x, o.y, sizeOfIndustry(o) - 1) })).sort((a, b) => a.d - b.d);
  const work = inds.find(q => cat.inds.includes(q.o.id) && (!isOutlet(q.o) || !town)), home = town ? Math.min(...town.houses.map(h => far(h.i % n, h.i / n | 0))) : Infinity;
  if (work && (cat.houses < 3 || work.d <= home)) { const o = work.o, m = (sizeOfIndustry(o) - 1) / 2, dir = compass(x - o.x - m, y - o.y - m); return first([o.name, `${o.name} ${dir}`], `${o.name} ${dir}`); }
  if (!town) { const t = S.towns.reduce((a, q) => (Math.hypot(q.x - x, q.y - y) < Math.hypot(a.x - x, a.y - y) ? q : a), S.towns[0] || { name: '' }), base = `${kind === 'road' ? 'Hållplats' : 'Station'} ${t.name}`.trim(); return first([base], base); }
  const H = town.houses, sum = H.reduce((a, h) => a + HOUSE_POP[h.l], 0), mid = f => H.reduce((a, h) => a + f(h.i) * HOUSE_POP[h.l], 0) / sum, cx = mid(q => q % n), cy = mid(q => q / n | 0); // tyngdpunkten, där de stora husen står
  const out = H.map(h => Math.hypot(h.i % n - cx, (h.i / n | 0) - cy)).sort((a, b) => a - b)[Math.floor(H.length * 0.9)] || 1, off = Math.hypot(x - cx, y - cy), core = Math.max(1.6, out * 0.4);
  const C = [], add = (score, ...names) => names.forEach((q, k) => C.push([score + k * 0.05, `${town.name} ${q}`])), near = (L, r) => { const d = Math.min(99, ...L); return d <= r ? (d - 1) / r : null; }, at = f => H.filter(f).map(h => far(h.i % n, h.i / n | 0));
  if (kind === 'rail') C.push([-1, `${town.name} C`]);
  else { const r = hubOf(S, kind, tiles).find(o => o.kind === 'rail'); if (r) C.push([-1, `${r.name.replace(/ C$/, '')} station`]); }
  const church = near(at(h => h.s === 2), 3); if (church !== null) add(church, 'kyrka');
  if (off <= core) { if (H.length < 7) C.push([off / core * 0.6 - 0.2, town.name]); else add(off / core * 0.6 - 0.2, 'torg', 'centrum'); }
  for (const { o, d } of inds) if (d <= 3) add(0.3 + (d - 1) / 3, PLACE[o.type]);
  if (at(h => h.s === 1).filter(d => d <= 2).length >= 3) add(0.65, 'affärerna');
  const tower = near(at(h => h.l >= 6), 2); if (tower !== null) add(0.65 + tower / 2, 'höghusen');
  const land = t => { let c = 0; for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) if (x + a >= 0 && y + b >= 0 && x + a < n && y + b < n && t.includes(S.terrain[(y + b) * n + x + a])) c++; return c / 49; };
  if (land([WATER]) >= 0.12) add(0.6, 'strand'); if (land([MOUNTAIN]) >= 0.12) add(0.65, 'berget'); if (land([FOREST]) >= 0.25) add(0.7, 'skogsbrynet'); if (land([FIELD]) >= 0.3) add(0.75, 'åkrarna');
  const dir = compass(x - cx, y - cy); if (off > 0.8) add(off > core ? 0.72 : 1.2, dir);
  return first(C.sort((a, b) => a[0] - b[0]).map(c => c[1]), off > 0.8 ? `${town.name} ${dir}` : town.name);
}
export function placeStation(S, kind, i, opt) {
  const c = canStation(S, kind, i, opt);
  if (!c.ok) return c;
  if (c.tiles.length > 1) layPlatform(S, c.tiles);
  else if (!S[kind][i]) {
    if (kind === 'road') claim(S, i); else claimRail(S, i);
    for (let d = 0; d < 4; d++) { const n = neighbor(S, i, d); if (n >= 0 && S[kind][n] && canLink(S, kind, i, d)) link(S, kind, i, d); }
  }
  if (S.terrain[i] === 2) S.terrain[i] = GRASS;
  const name = stopName(S, kind, i, c.tiles);
  const s = { id: S.nextId++, ...brand(S), kind, i, name, wait: { pass: 0, post: 0 }, lots: [], lvl: 1, tiles: c.tiles };
  S.stations.push(s); book(S, 'bygge', -c.cost);
  S.netv[kind]++; S.flags.station = (S.flags.station || 0) + 1;
  refreshStations(S);
  return { ok: true, station: s, cost: c.cost };
}
/** Större hållplats eller station: når längre åt alla håll. */
export function upgradeCost(s) { return PRICE.upgrade[s.kind][(s.lvl || 1) - 1]; }
export function upgradeStation(S, s) {
  const cost = upgradeCost(s); if (!cost) return fail('Den har redan högsta nivån.');
  if (cost > S.money) return fail('Du har inte råd.');
  s.lvl = (s.lvl || 1) + 1; book(S, 'bygge', -cost); refreshStations(S); return { ok: true, cost };
}
/** Vad det kostar att lösa in och riva ett hus. Större hus kostar mer. */
export const houseCost = h => PRICE.house.base + PRICE.house.pop * HOUSE_POP[h.l];
/** River ett av ortens hus. De som bodde där flyttar. */
export function razeHouse(S, i) {
  const t = townOfHouse(S, i), h = t?.houses.find(q => q.i === i); if (!h) return fail('Här står inget hus.');
  if (t.houses.length <= 3) return fail('Orten måste ha minst tre hus kvar.');
  const cost = houseCost(h), pop = t.pop; if (cost > S.money) return fail('Du har inte råd.');
  t.houses = t.houses.filter(q => q !== h); S.occ[i] = 0; (t.razed ??= {})[i] = S.day; countPop(S, t);
  book(S, 'bygge', -cost); refreshStations(S); return { ok: true, cost, town: t, lost: pop - t.pop };
}
/** River bolagets spår på rutan. I en korsning ligger det andra bolagets spår kvar. */
export function razeRail(S, i) {
  const co = S.me || 0;
  for (let d = 0; d < 4; d++) if (S.rail[i] & 1 << d && railCo(S, i, d) === co) { const n = neighbor(S, i, d); S.rail[i] &= ~(1 << d); S.rail[n] &= ~(1 << opp(d)); uncross(S, n); }
  if (S.cross[i]) uncross(S, i, co); else { S.rail[i] = 0; claimRail(S, i, 0); }
  S.sig[i] = 0; S.netv.rail++;
}
/** En korsning där ena spåret är borta blir ett vanligt spår igen. */
function uncross(S, i) { if (!S.cross[i]) return; for (const d of [0, 1]) if (!(S.rail[i] & (d ? 10 : 5))) { const co = railCo(S, i, 1 - d); S.cross[i] = 0; claimRail(S, i, co); return; } }
/** River allt spår som hänger ihop med rutan och tillhör den som är i tur. */
export function razeTrack(S, i) {
  const q = [i], seen = new Set(q); for (const c of q) for (let d = 0; d < 4; d++) { let n = step(S, 'rail', c, d); while (n >= 0 && S.cross[n] && railCo(S, n, d) === (S.me || 0)) { seen.add(n); n = step(S, 'rail', n, d); } if (n >= 0 && n < sizeOf(S) && !seen.has(n)) { seen.add(n); q.push(n); } }
  for (const c of seen) if (S.rail[c]) razeRail(S, c);
}
export function demolish(S, i) {
  if (S.occ[i]) return fail(S.occ[i] === 1 ? 'Husen tillhör byn.' : S.occ[i] === 3 ? 'Lagret tillhör industrin.' : industryAt(S, i)?.own ? 'Klicka på fabriken med Titta och välj Sälj.' : 'Industrier kan inte rivas.');
  const st = stationAt(S, i), boss = roadOwner(S, i), own = S.road[i] && S.own[i] === 1 && !boss;
  if (st && !mine(S, st)) return fail(`${st.name} tillhör ${rivalOf(S, st.co)?.firm.name || 'ett annat bolag'}.`);
  const isRail = S.rail[i] > 0 && !alien(S, i); if (!st && !own && !isRail && S.rail[i]) return fail(alienMsg(S, i));
  if (!st && !own && !S.rail[i] && boss) return fail(`Vägen tillhör ${boss.firm.name}.`);
  if (!st && !own && !S.rail[i]) return fail(S.road[i] ? 'Byns gator kan inte rivas.' : 'Det finns inget att riva här.');
  if (st?.depot) {
    if (S.vehicles.some(v => v.trail[v.trail.length - 1] === i)) return fail('Ett fordon är i depån. Vänta tills det har åkt.');
    S.depots = S.depots.filter(d => d !== st);
  } else if (st) {
    S.stations = S.stations.filter(s => s !== st);
    for (const v of S.vehicles) {
      const cur = v.orders[v.cur]; v.orders = v.orders.filter(o => o !== st.id); v.drop = v.drop.filter(o => o !== st.id);
      v.cur = Math.max(0, v.orders.indexOf(cur)); if (v.state === 'load') { v.state = 'move'; v.path = null; v.clr = 0; } v.netv = -1;
    }
  }
  const clear = kind => { for (let d = 0; d < 4; d++) if (S[kind][i] & (1 << d)) S[kind][neighbor(S, i, d)] &= ~(1 << opp(d)); S[kind][i] = 0; S.netv[kind]++; };
  const all = st ? [...tilesOf(st)] : [i];
  if (S.portal[i]) { // riv hela tunneln
    const d = S.portal[i] - 1, back = opp(d) + 1; let t = neighbor(S, i, d);
    while (S.tun[t] && S.portal[t] !== back) { S.tun[t] = 0; t = neighbor(S, t, d); }
    all.push(t); S.portal[i] = S.portal[t] = 0;
  }
  const isRoad = own;
  for (const j of all) { i = j; if (isRail && S.rail[j]) razeRail(S, j); if (isRoad && S.own[j] === 1) { clear('road'); S.own[j] = 0; S.who[j] &= 12; } }
  book(S, 'bygge', -PRICE.demolish * (st ? all.length : 1)); refreshStations(S);
  return { ok: true };
}

// --- Fordon ---
let SEEN = new Int32Array(0);
/** Kortaste vägen. Tåg följer enkelriktade signaler. notTo = ruta som första steget inte får gå till. */
export function findPath(S, kind, a, b, notTo = -1) {
  if (a === b) return [];
  const sigs = kind === 'rail', sig = sigs ? S.sig : null, M = 2 * sizeOf(S), from = SEEN.length === M ? SEEN.fill(-1) : (SEEN = new Int32Array(M).fill(-1)), q = [a]; from[a] = a;
  for (let k = 0; k < q.length; k++) for (let d = 0; d < 4; d++) {
    const c = q[k], n = step(S, kind, c, d);
    if (n < 0 || from[n] !== -1 || (k === 0 && n === notTo)) continue;
    if (sigs && c < sizeOf(S) && S.cross[c] && (k ? neighbor(S, c, opp(d)) !== from[c] : railCo(S, c, d) !== (S.me || 0))) continue; // rakt fram i en korsning
    if (sig && ((sig[n] && sig[n] === opp(d) + 1) || (sig[c] && sig[c] !== d + 1))) continue;
    from[n] = c;
    if (n === b) { const p = []; for (let x = b; x !== a; x = from[x]) p.push(x); return p.reverse(); }
    q.push(n);
  }
  return null;
}
export function vehiclePrice(modelId, wagons) {
  const m = modelOf(modelId);
  return m.price + (m.kind === 'rail' ? wagons.length * WAGON.price : 0);
}
/** Säger till om tåget är längre än en perrong på rutten. */
export function shortPlatform(S, orders, wagons) {
  const s = orders.map(id => byId(S.stations, id)).filter(Boolean).sort((a, b) => wagonsAt(a) - wagonsAt(b))[0];
  return s && wagons > wagonsAt(s) ? `Perrongen vid ${s.name} rymmer bara ${wagonsAt(s)} vagnar. Förläng den eller välj färre vagnar.` : '';
}
/** wagons: lista med godsslag. För vägfordon exakt ett. */
export function checkRoute(S, kind, orders, cargos, drop = []) {
  const w = [], st = orders.map(id => byId(S.stations, id));
  if (orders.length < 2) return ['Välj minst två hållplatser.'];
  st.forEach((s, k) => { const n = st[(k + 1) % st.length]; if (s === n || findPath(S, kind, s.i, n.i)) return; const back = kind === 'rail' && findPath({ ...S, sig: null }, kind, s.i, n.i); if (!back && st.length === 2 && k === 1) return; w.push(back ? `Signalerna stoppar tåg från ${s.name} till ${n.name}.` : `${kind === 'road' ? 'Ingen väg' : 'Inget spår'} mellan ${s.name} och ${n.name}.`); });
  for (const c of new Set(cargos)) {
    const sup = st.filter(s => !drop.includes(s.id) && supplyOf(S, s).includes(c)), acc = st.filter(s => drop.includes(s.id) || s.cat.accept.includes(c));
    if (!sup.length) w.push(`Ingen hållplats på rutten lämnar ${CARGO[c].name.toLowerCase()}.`);
    else if (!acc.length || !sup.some(s => acc.some(a => a !== s))) w.push(`Ingen annan hållplats på rutten tar emot ${CARGO[c].name.toLowerCase()}. Välj Omlasta vid stoppet om ett annat fordon ska ta godset vidare.`);
  }
  return w;
}
/** Första lediga numret, så att två fordon inte får samma namn när ett har sålts eller döpts om. */
function freeName(S, base) { const used = new Set(S.vehicles.filter(v => mine(S, v)).map(v => v.name)); let k = 1; while (used.has(`${base} ${k}`)) k++; return `${base} ${k}`; }
export const NAME_MAX = 30;
export function renameVehicle(v, name) { const n = String(name).replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim(); if (!n) return fail('Skriv ett namn.'); v.name = n; return { ok: true }; }

// --- Linjer: alla fordon med samma stopp i samma ordning, oavsett vilket stopp de började vid ---
const loop = o => { let n = o.length; while (n > 1 && o[n - 1] === o[0]) n--; return o.slice(0, n); };
const spin = (o, k) => [...o.slice(k), ...o.slice(0, k)];
export function lineKey(v) { const o = loop(v.orders); return o.length < 2 ? '' : v.kind + ':' + o.map((_, k) => spin(o, k).join()).sort()[0]; }
/** Ändstationerna och stoppen däremellan. Kör linjen samma väg tillbaka är vändplatsen slutstation. */
function ends(orders) {
  const o = loop(orders), n = o.length, back = n % 2 ? null : o.map((_, k) => spin(o, k)).find(p => p.every((id, k) => id === p[(n - k) % n]));
  const p = back ? back.slice(0, n / 2 + 1) : o; return [p[0], p[p.length - 1], p.slice(1, -1)];
}
export function lines(S) {
  const by = new Map(), name = id => byId(S.stations, id).name;
  for (const v of S.vehicles) { const key = mine(S, v) && lineKey(v); if (!key) continue; if (!by.has(key)) by.set(key, { key, kind: v.kind, orders: v.orders, vehicles: [] }); by.get(key).vehicles.push(v); }
  const L = [...by.values()], short = l => { const [a, b] = ends(l.orders); return `${name(a)} – ${name(b)}`; }, used = new Set(), count = {};
  for (const l of L) { const n = short(l); count[n] = (count[n] || 0) + 1; }
  for (const l of L) { // fler linjer med samma ändar skiljs åt med stoppen på vägen
    const n = short(l), via = ends(l.orders)[2]; const base = count[n] > 1 && via.length ? `${n} via ${[...new Set(via)].map(name).join(', ')}` : n;
    l.name = base; for (let k = 2; used.has(l.name); k++) l.name = `${base} (${k})`; used.add(l.name);
  }
  return L;
}
function makeHolds(m, cargos) {
  const holds = [];
  for (const c of cargos) {
    const cap = m.kind === 'rail' ? WAGON.cap(c) : m.cap, h = holds.find(x => x.c === c);
    if (h) h.cap += cap; else holds.push({ c, cap, n: 0, src: 0, day: 0, paid: 0 });
  }
  return holds;
}
// --- Byta vagnar på ett tåg som redan går. Bytet görs och betalas i en depå. ---
/** Nya vagnar kostar fullt pris, borttagna ger halva tillbaka. */
export function refitCost(v, cargos) {
  const left = [...v.cargos]; let add = 0; for (const c of cargos) { const k = left.indexOf(c); if (k < 0) add++; else left.splice(k, 1); }
  return { add, remove: left.length, cost: Math.round(WAGON.price * (add - left.length * 0.5)) };
}
/** Hur många vagnar tåget får ha: lokets gräns och kortaste perrongen. Ett tåg som redan är längre får behålla sin längd. */
export function wagonLimit(S, v) {
  const st = v.orders.map(id => byId(S.stations, id)).filter(Boolean); return Math.min(modelOf(v.model).wagons, Math.max(v.cargos.length, Math.min(99, ...st.map(wagonsAt))));
}
export function setWagons(S, v, cargos) {
  if (v.kind !== 'rail') return fail('Bara tåg har vagnar.');
  if (!cargos.length) return fail('Tåget måste ha minst en vagn.');
  if (cargos.length > wagonLimit(S, v)) return fail(cargos.length > modelOf(v.model).wagons ? `Loket drar högst ${modelOf(v.model).wagons} vagnar.` : shortPlatform(S, v.orders, cargos.length));
  const { add, remove, cost } = refitCost(v, cargos); if (!add && !remove) { delete v.refit; return { ok: true, done: true }; }
  const no = depotFault(S, 'rail', v.orders); if (no) return fail(no);
  if (cost > S.money) return fail('Du har inte råd.');
  v.refit = [...cargos]; v.svcTry = 0; return { ok: true, done: false };
}
const tooMuch = (v, holds) => v.holds.map(h => ({ h, n: Math.max(0, h.n - (holds.find(q => q.c === h.c)?.cap || 0)) })).filter(o => o.n > 1e-6);
/** Lämnar det som inte får plats efter ett vagnbyte på stationen. Returnerar false när lagret är fullt. */
function shed(S, v, s) {
  const over = tooMuch(v, makeHolds(modelOf(v.model), v.refit)), queue = o => (o.h.c === 'pass' || o.h.c === 'post') && o.h.src === s.id && !o.h.lot;
  if (over.some(o => !queue(o) && (s.lots.find(l => l.c === o.h.c)?.n || 0) + o.n > TRANSFER_MAX[s.kind])) return false;
  for (const o of over) {
    const h = o.h, paid = h.paid * o.n / h.n, day = h.src === s.id && !h.lot ? S.day : h.day; // det som just lastats har inte varit på väg
    if (queue(o)) s.wait[h.c] += o.n; else { const f = S.flags.transfer; S.flags.transfer = true; dropOff(S, v, s, { ...h, n: o.n, paid, day }); S.flags.transfer = f; h.paid -= paid; }
    h.n -= o.n; if (h.n < 1e-6) { h.n = 0; h.src = 0; h.paid = 0; }
  }
  return true;
}
/** Byter vagnarna när tåget står i depån. */
function refit(S, v) {
  const z = v.refit, { add, remove, cost } = refitCost(v, z), holds = makeHolds(modelOf(v.model), z), drop = msg => { delete v.refit; S.events.push({ type: 'toast', text: `${v.name} kunde inte byta vagnar. ${msg}` }); };
  if (tooMuch(v, holds).length) return; // beställningen ändrades på vägen hit: lämna godset på en station först
  if (z.length > wagonLimit(S, v)) return drop(shortPlatform(S, v.orders, z.length)); if (cost > 0 && cost > S.money) return drop('Du har inte råd.');
  for (const q of holds) { const h = v.holds.find(o => o.c === q.c); if (h?.n) Object.assign(q, h, { cap: q.cap }); }
  v.holds = holds; v.cargos = [...z]; v.price += WAGON.price * (add - remove); delete v.refit; book(S, 'fordon', -cost); refreshDrops(S);
  S.events.push({ type: 'toast', good: true, text: `${v.name} har nu ${v.cargos.length} ${v.cargos.length === 1 ? 'vagn' : 'vagnar'}.` });
}

// --- Depå: här köps fordonen, och hit åker de en gång om året ---
const KIND = { road: 'vägfordon', rail: 'tåg' };
export function canDepot(S, kind, i) {
  const msg = spotFault(S, kind, i); if (msg) return fail(msg.replace('Hållplatsen', 'Depån').replace('Stationen', 'Depån'));
  if (kind === 'rail' && S.rail[i] && !plain(S, i) && ![1, 2, 4, 8].includes(S.rail[i])) return fail('Depån kan inte ligga i en växel.');
  const cost = PRICE.depot[kind] + (S[kind][i] ? 0 : Math.round(tileCost(S, kind, i))); return cost > S.money ? { ...fail('Du har inte råd.'), cost } : { ok: true, cost };
}
export function placeDepot(S, kind, i) {
  const c = canDepot(S, kind, i); if (!c.ok) return c;
  if (!S[kind][i]) { if (kind === 'road') claim(S, i); else claimRail(S, i); for (let d = 0; d < 4; d++) { const n = neighbor(S, i, d); if (n >= 0 && S[kind][n] && canLink(S, kind, i, d)) { link(S, kind, i, d); if (kind === 'rail' && S.sig[n] && !plain(S, n)) S.sig[n] = 0; } } }
  if (kind === 'rail') S.sig[i] = 0; if (S.terrain[i] === 2) S.terrain[i] = GRASS;
  const n = S.size, t = S.towns.reduce((a, b) => (!a || Math.hypot(b.x - i % n, b.y - (i / n | 0)) < Math.hypot(a.x - i % n, a.y - (i / n | 0)) ? b : a), null), base = `${kind === 'road' ? 'Bildepå' : 'Tågdepå'}${t ? ' ' + t.name : ''}`;
  let name = base; for (let k = 2; S.depots.some(d => d.name === name); k++) name = `${base} ${k}`;
  const depot = { id: S.nextId++, ...brand(S), depot: true, kind, i, name, lvl: 1 }; S.depots = [...S.depots, depot]; book(S, 'bygge', -c.cost);
  S.netv[kind]++; S.flags.depot = true; refreshStations(S); refreshLights(S); for (const v of S.vehicles) v.svcTry = 0; return { ok: true, depot, cost: c.cost };
}
const bothWays = (S, kind, a, b) => (kind === 'road' ? findPath(S, kind, a, b) : findPath(S, kind, b, a) && findPath(S, kind, a, b));
/** Depån som har väg eller spår till alla stopp, det närmaste första stoppet om det finns flera. */
export function depotFor(S, kind, orders) {
  let best = null, len = Infinity; const st = orders.map(id => byId(S.stations, id)).filter(Boolean);
  for (const d of S.depots) if (d.kind === kind && mine(S, d)) { const P = st.map(s => bothWays(S, kind, d.i, s.i)); if (P.every(Boolean) && (P[0]?.length ?? 0) < len) { best = d; len = P[0]?.length ?? 0; } }
  return best;
}
/** Vad som hindrar köp och service på en rutt, eller en tom sträng. */
export function depotFault(S, kind, orders) {
  if (!S.depots.some(d => d.kind === kind && mine(S, d))) return `Bygg en depå för ${KIND[kind]} först.`;
  return depotFor(S, kind, orders) ? '' : `Ingen depå för ${KIND[kind]} har ${kind === 'road' ? 'väg' : 'spår'} till alla stopp på rutten.${kind === 'rail' && depotFor({ ...S, sig: null }, kind, orders) ? ' Signalerna är i vägen.' : ''}`;
}
export const serviceCost = (S, v) => Math.round(v.price * SERVICE.cost * levelOf(S).svc / 100) * 100;
export const overdue = (S, v) => S.day - v.svc > SERVICE.grace;
/** Skickar iväg fordonet från stationen s om det är dags för service eller vagnbyte. Tomma fordon åker direkt, lastade först när det dragit ut på tiden. */
function sendToDepot(S, v, s) {
  const late = S.day - v.svc; if ((late < -SERVICE.early && !v.refit) || S.day < (v.svcTry || 0)) return false;
  const empty = v.holds.every(h => h.n < 1e-6); if (!v.refit && !empty && late < SERVICE.wait) return false;
  const here = v.trail[v.trail.length - 1]; let to = null, len = Infinity;
  for (const d of S.depots) if (d.kind === v.kind && d.co === v.co) { const p = findPath(S, v.kind, here, d.i); if (p && p.length < len && findPath(S, v.kind, d.i, s.i)) { to = d; len = p.length; } }
  if (!to) { v.svcTry = S.day + 5; if (!v.svcWarn && late >= 0) { v.svcWarn = true; S.events.push({ type: 'toast', text: `${v.name} behöver service men når ingen depå.` }); } return false; }
  if (v.refit && !shed(S, v, s)) { v.svcTry = S.day + 1; if (late < 0 || !empty) return false; }
  const more = v.holds.some(h => h.n > 1e-6 || (supplyOf(S, s).includes(h.c) && v.orders.some(id => id !== s.id && (v.drop.includes(id) || byId(S.stations, id)?.cat.accept.includes(h.c)))));
  if (!more) v.cur = (v.cur + 1) % v.orders.length; // inget att hämta här: fortsätt mot nästa stopp efteråt
  if (v.kind === 'rail') { if (v.pull) v.trail = v.trail.slice(-1); v.pull = 0; v.clr = 0; }
  Object.assign(v, { svcAt: to.id, state: 'move', dwell: 0, path: null, sp: 0, netv: -1 }); return true;
}
/** Avbryter resan till en depå som är borta eller inte går att nå. */
function skipDepot(S, v) { v.svcAt = 0; v.svcTry = S.day + 5; v.netv = -1; v.lost = false; if (v.state === 'service') { v.state = 'move'; v.path = null; v.dwell = 0; } }
function inDepot(S, v, dt) {
  v.dwell += dt; if (v.kind === 'rail') v.pull = Math.min(99, v.pull + dt * 6);
  if (v.dwell < SERVICE.days || (v.kind === 'rail' && v.pull < trainLength(v))) return;
  if (v.svc - S.day < 90) { const kr = serviceCost(S, v); book(S, 'service', -kr); v.year -= kr; v.svc = Math.max(v.svc + 365, S.day + 300); v.svcWarn = false; } // ett vagnbyte strax före servicen räknas som årets besök
  if (v.refit) refit(S, v);
  if (v.kind === 'rail') { v.trail = v.trail.slice(-1); v.pull = 99; v.clr = 0; }
  Object.assign(v, { svcAt: 0, state: 'move', dwell: 0, path: null, sp: 0, netv: -1 });
}

/** Köper ett fordon i den depå som når alla stopp. Det börjar sin första resa därifrån. */
export function buyVehicle(S, modelId, cargos, orders, full, drop = []) {
  if (orders.length < 2) return fail('Välj minst två hållplatser.');
  const kind = modelOf(modelId).kind, no = depotFault(S, kind, orders); if (no) return fail(no);
  return addVehicle(S, modelId, cargos, orders, full, drop, depotFor(S, kind, orders));
}
/** Skapar fordonet, i depån depot eller annars vid första stoppet. Spelaren köper alltid genom buyVehicle. */
export function addVehicle(S, modelId, cargos, orders, full, drop = [], depot = null) {
  const m = modelOf(modelId);
  if (yearOf(S) < m.year) return fail('Modellen finns inte ännu.');
  if (orders.length < 2) return fail('Välj minst två hållplatser.');
  if (!cargos.length || cargos.length > (m.wagons || 1)) return fail('Välj minst en vagn.');
  const short = shortPlatform(S, orders, cargos.length); if (m.kind === 'rail' && short) return fail(short);
  const price = vehiclePrice(modelId, cargos);
  if (price > S.money) return fail('Du har inte råd.');
  const holds = makeHolds(m, cargos);
  const s = byId(S.stations, orders[0]);
  const v = {
    id: S.nextId++, ...brand(S), model: modelId, kind: m.kind, name: freeName(S, m.name),
    cargos: [...cargos], holds, orders: [...orders], drop: [...drop], jam: 0, held: '', cur: 0, full: !!full, state: depot ? 'move' : 'load', arr: S.day, dwell: 0, svc: S.day + 365, svcAt: 0,
    trail: depot ? [depot.i] : [...tilesOf(s)], path: null, p: 0, sp: 0, netv: -1, lost: false, stopped: false, clr: 0, pull: 99, since: 0, warned: false, price, year: 0, lastYear: 0,
  };
  S.vehicles.push(v); refreshDrops(S); book(S, 'fordon', -price); S.flags.vehicle = true;
  return { ok: true, vehicle: v };
}
export const cloneVehicle = (S, v) => buyVehicle(S, v.model, v.cargos, v.orders, v.full, v.drop);
export const sellValue = v => Math.round(v.price * 0.5);
export function sellVehicle(S, v) { S.vehicles = S.vehicles.filter(x => x !== v); refreshDrops(S); book(S, 'fordon', sellValue(v)); }
export function setOrders(S, v, orders, drop = []) { 
  const old = v.orders, n = old.length; let next = 0, same = false;
  for (let k = 0; k < n; k++) { // fortsätt mot samma stopp, eller mot nästa som finns kvar
    const at = (v.cur + k) % n, prev = old[(at + n - 1) % n], hits = orders.flatMap((id, j) => (id === old[at] ? [j] : [])); if (!hits.length) continue;
    next = hits.find(j => orders[(j + orders.length - 1) % orders.length] === prev) ?? hits.sort((a, b) => Math.abs(a - at) - Math.abs(b - at))[0]; same = k === 0; break;
  }
  v.orders = [...orders]; v.drop = [...drop]; refreshDrops(S); v.cur = next; if (same) return;
  v.netv = -1; v.lost = false; if (v.state === 'load') { v.state = 'move'; v.path = null; v.clr = 0; }
}

// --- Tågtrafik: varje tåg äger spåret det står på och det som är reserverat framåt ---
export const trainLength = v => 0.7 + 0.42 * (v.cargos.length - 1);
/** Står hela tåget vid perrongen? st är kartan från ruta till station. */
function alongside(v, st) {
  const T = v.trail, s = st.get(T[T.length - 1]); if (!s) return false; let k = 0; while (k < T.length && st.get(T[T.length - 1 - k]) === s) k++;
  return k * TILE_WAGONS >= v.cargos.length;
}
/** Hur mycket av tåget som måste rulla in på ett sidospår: inget när det får plats vid en ledig perrong. */
function tuck(S, v, s) {
  const st = stTiles(S); if (!alongside(v, st)) return trainLength(v);
  return S.vehicles.some(o => o !== v && o.kind === 'rail' && st.get(o.trail[o.trail.length - 1]) === s && o.pull === 0 && o.state === 'load' && (o.arr < v.arr || (o.arr === v.arr && o.id < v.id))) ? trainLength(v) : 0;
}
/** Vägen till stationen s. Tåg kör fram till perrongens bortre ände. */
function pathTo(S, v, here, s, from) {
  const T = tilesOf(s); if (v.kind !== 'rail' || T.length < 2) return findPath(S, v.kind, here, s.i, from);
  const [a, b] = [T[0], T[T.length - 1]].map(i => findPath(S, 'rail', here, i, from)); if (!a || !b) return a || b;
  return b.includes(T[0]) ? b : a.includes(T[T.length - 1]) ? a : a.length <= b.length ? a : b;
}
/** Tåget ska tillbaka åt det håll det kom: loket byter ände, så att vagnarna står kvar vid perrongen. */
function changeEnds(S, v) {
  const T = v.trail, s = stationAt(S, T[T.length - 1]); if (!s || tilesOf(s).length < 2 || (T.length > 1 && T[T.length - 2] !== v.path[0])) return;
  let k = 0; while (k < v.path.length && stationAt(S, v.path[k]) === s) k++;
  if (!k || k === v.path.length) return; v.trail = [T[T.length - 1], ...v.path.slice(0, k)]; v.path = v.path.slice(k); v.pull = 0;
}
/** Rutor tåget äger. Stationer har gott om sidospår och ägs aldrig av någon. */
export function ownedTiles(S, v, st = stTiles(S)) {
  const last = v.trail.length - 1, rem = trainLength(v) - v.pull, out = [];
  if (!alongside(v, st) && (v.pull < trainLength(v) || !st.has(v.trail[last]))) for (let k = Math.max(0, Math.round(behind(S, v, Math.max(0, rem)))); k <= last; k++) if (!st.has(v.trail[k])) out.push(v.trail[k]);
  if (v.path) for (let k = 0; k < v.clr; k++) if (!st.has(v.path[k])) out.push(v.path[k]);
  return out;
}
/** Reserverar spåret till nästa signal eller station, allt eller inget. */
function reserve(S, v) {
  const st = stTiles(S), want = new Set(); let n = 0;
  for (const i of v.path) { n++; if (st.has(i)) break; want.add(i); if (S.sig[i]) break; }
  for (const o of S.vehicles) if (o !== v && o.kind === 'rail') for (const i of ownedTiles(S, o, st)) if (want.has(i)) return false;
  v.clr = n; return true;
}
const connected = (S, kind, a, b) => [0, 1, 2, 3].some(d => step(S, kind, a, d) === b);
const intact = (S, v) => { let a = v.trail[v.trail.length - 1]; for (let k = 0; k < v.clr; k++) { if (!connected(S, 'rail', a, v.path[k])) return false; a = v.path[k]; } return true; };
/** Betalningen för en leverans. kind är fordonet som lämnar: vägfordon får närtillägg. */
export function payment(S, cargo, n, a, b, days, kind, share = 1) { // share: hur stor del av frakten mottagaren betalar
  const D = CARGO[cargo], dist = manhattan(S, a, b), paid = dist + (kind === 'road' ? Math.min(dist, LOCAL.tiles) * (cargo === 'pass' || cargo === 'post' ? LOCAL.folk : LOCAL.gods) : 0);
  const late = Math.max(0, days - D.slack - dist * 0.75);
  return Math.round(n * (D.cost + paid * rateOf(S, cargo) * share) * Math.max(0.3, 1 - late / 150)); // inköpspriset tillbaka plus frakt
}
const useOf = (o, c) => o.dem?.[c] ?? INDUSTRY[o.type].cap * INDUSTRY[o.type].recipe.in[c]; // ton per dag vid full drift, eller det som orten köper i en egen bensinstation
const fill = (o, c) => (o.input[c] || 0) / useOf(o, c);
/** Hur stor del av frakten industrin betalar för godset just nu, från 1 till GLUT.min. */
export const appetite = (o, c) => { const k = (fill(o, c) - GLUT.full) / (GLUT.floor - GLUT.full); return 1 - Math.max(0, Math.min(1, k)) * (1 - GLUT.min); };
/** Industrin som tar emot godset vid stationen: den med minst i lager i förhållande till vad den gör av med. */
export const takerOf = (S, s, c) => { const first = o => (isOutlet(o) && myOwn(S, o) && appetite(o, c) === 1 ? 0 : 1); // den egna bensinstationen går före ortens tills den är full
  return s.cat.inds.map(id => byId(S.industries, id)).filter(o => o.type !== 'butik' && INDUSTRY[o.type].recipe?.in[c]).sort((a, b) => first(a) - first(b) || fill(a, c) - fill(b, c))[0]; };
// --- Försäljning i affärer och bensinstationer som ägs av ett bolag ---
/** Ton om dagen som orten köper här just nu. Andra som har varan inne tar sin del. */
export function demand(S, o, c) {
  const t = byId(S.towns, o.town), others = S.industries.filter(q => q !== o && q.town === o.town && q.type === o.type && (q.input[c] || 0) > 0.5).length;
  return Math.min(TRADE.max[c], TRADE.base[c] + (t ? t.pop : 0) * TRADE.need[c] / (1 + others));
}
/** Ägarens vinst per sålt ton. */
export const profitOf = (S, c) => Math.round(CARGO[c].cost * TRADE.margin[c] * levelOf(S).pay);
/** Så mycket som får plats på hyllorna i en affär. */
export const shelf = (S, o, c) => Math.max(TRADE.room, Math.round(demand(S, o, c) * TRADE.hold));
/** Affärerna vid stationen, den egna först. */
export const shopsAt = (S, s) => s.cat.inds.map(id => byId(S.industries, id)).filter(o => o?.type === 'butik').sort((a, b) => myOwn(S, b) - myOwn(S, a));
/** En dags försäljning. Ägaren får vinsten, och orten växer som vid en leverans så länge varan finns. */
function sell(S, o) {
  const t = byId(S.towns, o.town); let sum = 0; o.dem ??= {};
  for (const c of Object.keys(INDUSTRY[o.type].recipe.in)) { const n = Math.min(o.dem[c] = demand(S, o, c), o.input[c] || 0); if (n <= 0) continue; o.input[c] -= n; o.made += n; o.activeDay = S.day; sum += n * profitOf(S, c); if (t) t.recv[c] = S.day; }
  if (!sum) return; o.win = (o.win || 0) + sum; o.year = (o.year || 0) + sum; const r = rivalOf(S, o.co); r ? as(S, r, () => book(S, 'handel', sum)) : book(S, 'handel', sum);
}
export const shareAt = (S, s, c) => { const o = takerOf(S, s, c); return o ? appetite(o, c) : 1; };
/** Står industrin still för att ingen hämtar det den tillverkar? */
export const stuck = o => { const R = INDUSTRY[o.type].recipe; return !!R && Object.keys(R.out).some(c => (o.stock[c] || 0) >= STOCK_MAX - 1); };
/** Ton per månad som en fabrik kan tillverka av det som körs dit, även när den står still med fullt lager. */
export const potential = o => { const R = INDUSTRY[o.type].recipe, n = Math.min(INDUSTRY[o.type].cap * 30, ...Object.entries(R.in).map(([c, q]) => (o.avg?.[c] || 0) / q)); return n * (Object.values(R.out)[0] || 0); };
function unload(S, v, s) {
  let sum = 0;
  for (const h of v.holds) {
    if (!h.n || h.src === s.id || v.drop.includes(s.id) || !s.cat.accept.includes(h.c)) continue;
    const n = Math.round(h.n), ind = takerOf(S, s, h.c), share = ind ? appetite(ind, h.c) : 1, kr = payment(S, h.c, n, h.from, s.i, S.day - h.day, v.kind, share);
    if (ind) {
      ind.input[h.c] = Math.max(ind.input[h.c] || 0, Math.min(GLUT.floor * useOf(ind, h.c), (ind.input[h.c] || 0) + n)); ind.got ??= {}; ind.got[h.c] = (ind.got[h.c] || 0) + n;
      const f = `glut_${ind.id}_${h.c}`; if (share === 1) delete S.flags[f]; else if (share < 0.8 && !S.me && !S.flags[f]) { S.flags[f] = true; S.events.push({ type: 'toast', text: `${ind.name} har mer ${CARGO[h.c].name.toLowerCase()} än den hinner använda och betalar sämre.${stuck(ind) ? ' Hämta det den tillverkar så kommer den igång igen.' : ''}` }); }
    }
    else {
      const shops = SHOP_ACCEPTS.includes(h.c) ? shopsAt(S, s) : []; let rest = n; for (const o of shops) { const had = o.input[h.c] || 0, put = Math.min(rest, Math.max(0, shelf(S, o, h.c) - had)); o.input[h.c] = had + put; rest -= put; } // det som inte får plats går till ortens egna affärer
      const t = byId(S.towns, SHOP_ACCEPTS.includes(h.c) ? s.cat.shopTown || shops[0]?.town : s.cat.towns[0]?.id); if (t) t.recv[h.c] = S.day;
    }
    if (DEPOT_ACCEPTS.includes(h.c)) for (const id of s.cat.depots) (byId(S.depots, id).recv ??= {})[h.c] = S.day;
    S.delivered[h.c] = (S.delivered[h.c] || 0) + n;
    if (!S.flags['d_' + h.c]) { S.flags['d_' + h.c] = true; S.events.push({ type: 'toast', good: true, text: `Första leveransen av ${CARGO[h.c].name.toLowerCase()} till ${s.name}!` }); }
    if (!S.me) deliver(S, h, s, n);
    h.n = 0; h.src = 0; sum += kr; v.year += kr - h.paid; h.paid = 0;
  }
  if (sum) { book(S, 'frakt', sum); S.events.push({ type: 'income', i: s.i, amount: sum }); }
}
/** Vad ett ton kostar att hämta. Gods från egna fabriker är gratis. */
export const unitCost = (o, c) => (o?.own ? 0 : CARGO[c].cost);
export const stationCost = (S, s, c) => unitCost(sources(S, s, c)[0], c);
function sources(S, s, c) { return s.cat.inds.map(id => byId(S.industries, id)).filter(o => { const D = INDUSTRY[o.type]; return (!o.own || !S.me) && (D.out === c || D.recipe?.out[c]); }); } // spelarens fabriker säljer inte till motspelare
/** Först till kvarn: sant om ett annat fordon redan står och lastar samma gods här. */
function queued(S, v, s, c) {
  return S.vehicles.some(o => o !== v && o.state === 'load' && !o.stopped && o.orders[o.cur] === s.id && (o.arr < v.arr || (o.arr === v.arr && o.id < v.id)) && o.holds.some(h => h.c === c && h.n < h.cap && (!h.n || h.src === s.id)));
}
/** Lastar. Returnerar true när fordonet kan åka. */
function load(S, v, s, dt) {
  let done = true; const drop = v.drop.includes(s.id);
  for (const h of v.holds) {
    if (drop && h.n && h.src !== s.id) { dropOff(S, v, s, h); if (h.n) done = false; continue; }
    const direct = s.cat.supply.includes(h.c), lots = drop ? [] : lotsNear(S, s, h.c);
    if (h.n >= h.cap || (h.n && h.src !== s.id) || !(direct || lots.length || (!drop && s.xin?.includes(h.c)))) continue;
    if (!v.orders.some(id => id !== s.id && (v.drop.includes(id) || byId(S.stations, id)?.cat.accept.includes(h.c)))) continue;
    if (queued(S, v, s, h.c)) { if (v.full || v.dwell < 2) done = false; continue; }
    let want = Math.min(h.cap - h.n, h.cap * dt / 1.5), got = 0;
    const z = S.size, had = h.n, old = had && h.lot; let fx = 0, fy = 0, dd = 0; // omlastat gods går först, så att det inte blir stående
    for (const l of lots) { const g = Math.min(want - got, l.n); if (g <= 0) continue; const paid = l.paid * g / l.n; l.n -= g; l.paid -= paid; h.paid += paid; fx += g * (l.from % z); fy += g * (l.from / z | 0); dd += g * l.day; got += g; }
    const moved = got;
    if (h.c === 'pass' || h.c === 'post') for (const o of hubMates(S, s)) { const g = Math.min(want - got, o.wait[h.c]); o.wait[h.c] -= g; got += g; }
    else for (const o of sources(S, s, h.c)) { const g = Math.min(want - got, o.stock[h.c] || 0); o.stock[h.c] = (o.stock[h.c] || 0) - g; o.moved += g; got += g; if (g > 0) { const kr = g * unitCost(o, h.c); if (kr) book(S, 'inkop', -kr); v.year -= kr; } } // godset köps av industrin
    if (got > 0 && (moved > 0 || old)) { // väg ihop varifrån lasten kommer och hur länge den varit på väg
      const t = had + got, here = got - moved, f = had ? h.from : s.i; h.day = (had * (old ? h.day : S.day) + here * S.day + dd) / t; h.lot = true;
      h.from = Math.round((had * (f / z | 0) + here * (s.i / z | 0) + fy) / t) * z + Math.round((had * (f % z) + here * (s.i % z) + fx) / t);
    }
    else if (got > 0) { h.from = s.i; h.lot = false; }
    if (got > 0) { h.n = Math.min(h.cap, h.n + got); if (h.cap - h.n < 1e-6) h.n = h.cap; h.src = s.id; }
    if (h.n < h.cap && (v.full || v.dwell < 2)) done = false;
  }
  return done && v.dwell >= 1;
}
/** Fyller i det som saknas i sparfiler från äldre versioner. */
export function upgradeSave(S) {
  for (const v of S.vehicles) {
    v.drop ??= []; v.jam ??= 0; for (const h of v.holds) h.paid ??= 0;
    if (v.kind === 'rail' && v.clr === undefined) { // före signalerna: ställ tågen på en station så att inga delar spår
      const s = byId(S.stations, v.orders[(v.cur + v.orders.length - (v.state === 'load' ? 0 : 1)) % (v.orders.length || 1)]);
      Object.assign(v, { clr: 0, pull: 99, since: 0, warned: false, p: 0, path: null, netv: -1, sp: 0 }); if (s) v.trail = [s.i];
    }
  }
  for (const s of S.stations) { s.lots ??= []; s.lvl ??= s.kind === 'road' ? 2 : 1; } // hållplatser från tiden före nivåerna nådde fyra rutor och behåller det
  for (const o of S.industries) o.hist ??= [];
  if ((S.ver || 1) < 2) for (const t of S.towns) { countPop(S, t); ensurePumps(S, t); } // affärer och bensinstationer
  if ((S.ver || 1) < 3) { // lugnare produktion, och perronger som räcker till tågen som redan går
    for (const o of S.industries) if (INDUSTRY[o.type].out) { o.prod = Math.round(o.prod * 0.55); o.hist = o.hist.map(p => Math.round(p * 0.55)); }
    for (const s of S.stations) {
      s.tiles ??= [s.i]; if (s.kind !== 'rail' || !S.rail[s.i]) continue;
      const need = Math.max(2, ...S.vehicles.filter(v => v.kind === 'rail' && v.orders.includes(s.id)).map(v => v.cargos.length));
      while (wagonsAt(s) < need) { const p = planExtend(S, s); if (!p.ok) break; setTiles(S, s, p.tiles); }
    }
  }
  S.rivals ??= []; for (const r of S.rivals) r.diff = S.diff; // alla bolag har samma ekonomi
  const renamed = (S.ver || 1) < 4; S.depots ??= [];
  if ((S.ver || 1) < 5) { // fordon från tiden före depåerna får minst ett halvår på sig, utspritt så att inte alla åker samtidigt
    S.vehicles.forEach((v, k) => { v.svc ??= S.day + 180 + k * 53 % 185; v.svcAt ??= 0; });
    if (S.vehicles.length && !S.depots.length) S.events.push({ type: 'toast', text: 'Nytt: fordon köps i en depå och måste dit på service varje år. Bygg en för väg och en för järnväg inom ett halvår.' });
  }
  if ((S.ver || 1) < 7) for (const o of S.industries) for (const c of Object.keys(INDUSTRY[o.type].recipe?.in || {})) { // lager från tiden före mättnaden krymps till det som ger full betalning
    (o.avg ??= {})[c] = Math.min(60, (o.input[c] || 0) / 12); if (o.input[c]) o.input[c] = Math.min(o.input[c], GLUT.full * useOf(o, c));
  }
  const pumps = (S.ver || 1) < 6; S.ver = 7;
  for (const o of S.industries) if (o.yard === undefined) addYard(S, o);
  S.cars ??= [];
  if (!S.lights) { S.lights = []; refreshLights(S); }
  if (renamed) S.stations.forEach((s, k) => { s.name = stopName(S, s.kind, s.i, tilesOf(s), S.stations.slice(0, k)); }); // namnen följde förut bara en fast ordning
  refreshStations(S); if (pumps) { freeEnds(S); refreshStations(S); }
}

// --- Biltrafik: köer, trafikljus, bommar och ortsbornas bilar ---
const STOP = 0.36; // stopplinjens läge före nästa ruta
const LIGHT_POP = 500, CYCLE = 7;
const TMP = new WeakMap();
/** Trafikläget just nu, räknas om varje tidssteg: körfält, fällda bommar och bilar på spåret. */
export function traffic(S) { let t = TMP.get(S); if (!t) { t = { lanes: new Map(), gates: new Set(), on: new Set() }; TMP.set(S, t); } return t; }
const lane = (a, b) => a * 262144 + b;
const active = v => v.path && v.path.length && v.state !== 'load' && v.state !== 'service' && !v.lost && !v.stopped;
function scan(S) {
  const T = traffic(S), N = sizeOf(S); T.lanes.clear(); T.gates.clear(); T.on.clear();
  const add = v => {
    if (!active(v)) return;
    const a = v.trail[v.trail.length - 1], b = v.path[0], k = lane(a, b), l = T.lanes.get(k); l ? l.push(v) : T.lanes.set(k, [v]);
    if (v.p > 0.4 && b < N && S.rail[b]) T.on.add(b); if (v.p < 0.45 && a < N && S.rail[a]) T.on.add(a);
  };
  for (const v of S.vehicles) if (v.kind === 'road') add(v);
  for (const c of S.cars) add(c);
  const st = stTiles(S);
  for (const v of S.vehicles) if (v.kind === 'rail') { // bommarna fälls när tåget är fyra rutor bort
    const own = ownedTiles(S, v, st), far = new Set(v.path ? v.path.slice(4, v.clr) : []);
    for (const i of own) if (S.road[i] && !far.has(i)) T.gates.add(i);
  }
}
/** Grönt för riktning 0 (nord-syd) eller 1 (öst-väst)? Korsningarna är förskjutna i tid. */
export function isGreen(S, i, axis) { const t = (S.day + (i % 13) * 0.55) % CYCLE; return axis === 0 ? t < CYCLE / 2 - 0.6 : t >= CYCLE / 2 && t < CYCLE - 0.6; }
export function refreshLights(S) {
  const out = [];
  for (const t of S.towns) if (t.pop >= LIGHT_POP) for (const i of t.roads) {
    const m = S.road[i], n = (m & 1) + (m >> 1 & 1) + (m >> 2 & 1) + (m >> 3 & 1);
    if (n < 3 || S.rail[i] || stationAt(S, i) || [0, 1, 2, 3].some(d => out.includes(neighbor(S, i, d)))) continue;
    out.push(i);
  }
  S.lights = out;
}
/** Gör bilen synlig för andra så snart den kör in på en ny sträcka. */
function enter(S, v) { const T = traffic(S), k = lane(v.trail[v.trail.length - 1], v.path[0]), l = T.lanes.get(k); if (!l) T.lanes.set(k, [v]); else if (!l.includes(v)) l.push(v); }
/** Hur långt bilen får rulla innan den når bilen framför, ett rött ljus eller en fälld bom. */
function headroom(S, v) {
  const T = traffic(S), a = v.trail[v.trail.length - 1], n = v.path[0], nn = v.path[1], GAP = 0.44 / Math.min(1, tileLen(S, 'road', n) + 0.12); let room = 9, by = '';
  if (v.jam < 25) {
    for (const o of T.lanes.get(lane(a, n)) || []) if (o !== v && active(o) && o.path[0] === n && o.trail[o.trail.length - 1] === a && (o.p > v.p || (o.p === v.p && o.id < v.id)) && o.p - v.p - GAP < room) { room = o.p - v.p - GAP; by = 'car'; }
    if (nn !== undefined) for (const o of T.lanes.get(lane(n, nn)) || []) if (o !== v && active(o) && o.path[0] === nn && o.trail[o.trail.length - 1] === n && 1 - v.p + o.p - GAP < room) { room = 1 - v.p + o.p - GAP; by = 'car'; }
  }
  if (v.p <= STOP + 1e-6 && n < sizeOf(S)) {
    let halt = '';
    if (S.rail[n]) { // kör inte ut på spåret om bommen är fälld eller om det inte finns plats på andra sidan
      const onTrack = a < sizeOf(S) && S.rail[a] > 0; // står redan på ett spår: kör vidare även om nästa bom är fälld, annars blockeras tåget
      for (let k = 0; v.path[k] !== undefined && v.path[k] < sizeOf(S) && S.rail[v.path[k]] && !halt; k++) { // flera spår intill varandra räknas som en enda övergång
        const q = v.path[k], on = v.path[k + 1]; if (!onTrack && T.gates.has(q)) halt = 'gate'; else if (on !== undefined && (T.lanes.get(lane(q, on)) || []).some(o => o !== v && active(o) && o.path[0] === on && o.p < 0.9)) halt = 'car';
      }
    } else if (v.lights !== false && S.lights.includes(n)) { const d = [0, 1, 2, 3].find(k => step(S, 'road', a, k) === n); if (!isGreen(S, n, d % 2)) halt = 'light'; }
    if (halt && STOP - v.p < room) { room = STOP - v.p; by = halt; }
  }
  return [Math.max(0, room), by];
}
const slopeSpeed = (S, a, b, k) => { const N = sizeOf(S); if (a >= N || b >= N) return 1; const { base, slope } = shapeOf(S), z = i => base[i] + [1, 2, 4, 8].reduce((s, q) => s + (slope[i] & q ? 0.25 : 0), 0); return Math.max(0.4, 1 - Math.max(0, z(b) - z(a)) * k); };

export const CAR_TYPES = [{ kmh: 70 }, { kmh: 70 }, { kmh: 62, van: true }, { kmh: 78 }];
const CAR_COLORS = ['#c9d2d6', '#7e2f2a', '#2f5f86', '#e5dfcf', '#3f6b4a', '#d6a63a', '#4a4d52', '#8fb0bd'];
export const carColor = c => CAR_COLORS[c.col];
/** Invånare per hus. Ju tätare ort, desto fler bilar per invånare. */
export const density = t => t.pop / Math.max(1, t.houses.length);
export const carsWanted = t => Math.min(60, Math.ceil(t.pop / 55 * Math.max(0.5, Math.min(2, density(t) / 18))));
const MAX_CARS = 360;
function spawnCars(S) {
  const count = new Map(); for (const c of S.cars) count.set(c.town, (count.get(c.town) || 0) + 1);
  const near = new Set(); for (const l of [S.cars, S.vehicles]) for (const v of l) { near.add(v.trail[v.trail.length - 1]); if (v.path?.length) near.add(v.path[0]); }
  let tries = 12; const first = Math.floor(S.day) % (S.towns.length || 1);
  for (let q = 0; q < S.towns.length; q++) for (let k = 0, t = S.towns[(first + q) % S.towns.length]; k < 3 && tries > 0; k++) {
    if (S.cars.length >= MAX_CARS || (count.get(t.id) || 0) >= carsWanted(t)) continue;
    const ok = i => !S.rail[i] && !stationAt(S, i) && !S.lights.includes(i), a = t.roads[randInt(S, t.roads.length)];
    const u = rand(S) < 0.6 ? t : S.towns[randInt(S, S.towns.length)], b = u.roads[randInt(S, u.roads.length)];
    if (a === b || !ok(a) || !ok(b)) continue;
    if (near.has(a)) continue; tries--;
    const path = findPath(S, 'road', a, b);
    if (path && path.length > 3) near.add(a), count.set(t.id, (count.get(t.id) || 0) + 1), S.cars.push({ id: S.nextId++, town: t.id, kind: 'road', k: randInt(S, CAR_TYPES.length), col: randInt(S, CAR_COLORS.length), trail: [a], path, p: 0, sp: 0, jam: 0 });
  }
}
/** Kör en bil framåt i kö. Returnerar false när den är framme eller vägen är borta. */
function stepCar(S, c, dt) {
  const max = CAR_TYPES[c.k].kmh / 30 * SEASON[seasonOf(S)].road * (c.path.length ? onDiag(S, 'road', c.trail[c.trail.length - 1], c.path[0]) : 1); c.sp = Math.min(max, c.sp + max * dt * 1.5);
  let move = c.sp * dt;
  while (move > 1e-9) {
    if (!c.path.length) return false;
    if (c.p === 0 && !connected(S, 'road', c.trail[c.trail.length - 1], c.path[0])) return false;
    if (c.p === 0) enter(S, c);
    const [room, by] = headroom(S, c), s = Math.min(move, 1 - c.p, room);
    if (s <= 1e-9) { c.sp = 0; if (by === 'car') c.jam += dt; return c.jam < 25; }
    c.p += s; move -= s;
    if (c.p >= 1 - 1e-9) { c.p = 0; c.jam = 0; c.trail.push(c.path.shift()); if (c.trail.length > 3) c.trail.shift(); }
  }
  return true;
}
function stepVehicle(S, v, dt) {
  if (v.stopped || v.orders.length < 2) return;
  const rail = v.kind === 'rail', len = rail ? trainLength(v) : 0;
  if (v.svcAt && !byId(S.depots, v.svcAt)) skipDepot(S, v);
  const s = byId(v.svcAt ? S.depots : S.stations, v.svcAt || v.orders[v.cur]);
  if (v.state === 'service') return inDepot(S, v, dt);
  if (v.state === 'load') {
    if (v.dwell === 0) unload(S, v, s);
    v.dwell += dt;
    const hide = rail ? tuck(S, v, s) : 0; if (v.pull < hide) v.pull = Math.min(99, v.pull + dt * 6); // vagnar som inte får plats rullar in på ett sidospår
    if ((!rail || v.pull >= hide) && sendToDepot(S, v, s)) return;
    if (load(S, v, s, dt) && v.pull >= hide) {
      if (rail) { if (v.pull) v.trail = v.trail.slice(-1); v.pull = 0; v.clr = 0; }
      for (const h of v.holds) if (h.src === s.id) { h.n = Math.floor(h.n + 1e-6); if (!h.lot) h.day = S.day; if (!h.n) { h.src = 0; h.paid = 0; } }
      v.state = 'move'; v.dwell = 0; v.cur = (v.cur + 1) % v.orders.length; v.path = null; v.sp = 0; v.netv = -1;
    }
    return;
  }
  const here0 = v.trail[v.trail.length - 1], max = modelOf(v.model).kmh / 30 * (rail ? 1 : SEASON[seasonOf(S)].road) * (v.path?.length ? slopeSpeed(S, here0, v.path[0], rail ? 0.45 : 0.3) * onDiag(S, v.kind, here0, v.path[0]) : 1) * (!v.svcAt && overdue(S, v) ? 0.5 : 1);
  v.sp = Math.min(max, v.sp + max * dt * 1.2);
  let move = v.sp * dt;
  while (move > 0) {
    if (v.p === 0) {
      const here = v.trail[v.trail.length - 1];
      if (rail && v.clr && v.netv !== S.netv.rail && v.netv !== -1 && !intact(S, v)) v.clr = 0;
      if (v.co && !rail && !v.lost && v.netv !== -1 && v.netv !== S.netv.road && v.path?.length && v.path.every((q, k) => connected(S, 'road', k ? v.path[k - 1] : here, q))) v.netv = S.netv.road; // vägen håller: räkna inte om i onödan
      if (v.netv !== S.netv[v.kind] && !(rail && v.clr)) {
        const from = rail && v.trail.length > 1 && !stationAt(S, here) ? v.trail[v.trail.length - 2] : -1; // vänd inte ute på linjen i onödan
        v.path = pathTo(S, v, here, s, from) || (from >= 0 ? pathTo(S, v, here, s) : null); v.netv = S.netv[v.kind]; const l = !v.path; if (l && v.svcAt) return skipDepot(S, v); if (l && !v.lost) S.events.push({ type: 'toast', text: `${v.name} hittar inte till ${s.name}.` }); v.lost = l; }
      if (v.lost) return;
      if (rail && v.path.length && !v.clr) changeEnds(S, v);
      if (rail && v.path.length && !v.clr) {
        const inSt = v.trail.length > 1 && stationAt(S, here);
        if (v.pull > 0 && v.pull < len) { v.pull += dt * 6; return; }
        if (!reserve(S, v)) {
          if (!v.since) v.since = S.day;
          if (inSt && !v.pull && !alongside(v, stTiles(S))) v.pull = dt * 6; // väntar på en station: dra in vagnarna från linjen
          v.sp = 0;
          if (!v.warned && S.day - v.since > 120) { v.warned = true; S.events.push({ type: 'toast', text: `${v.name} har väntat länge på ledigt spår. Bygg ett mötesspår eller se över signalerna.` }); }
          return;
        }
        if (v.pull) { v.trail = [here]; v.pull = 0; }
        v.since = 0; v.warned = false;
        if (S.road[v.path[0]]) return; // låt bommarna fällas först
      }
      if (rail && v.path.length && S.road[v.path[0]] && traffic(S).on.has(v.path[0])) { v.sp = 0; return; } // en bil står på spåret
      if (!v.path.length) { v.state = v.svcAt ? 'service' : 'load'; if (rail) v.pull = 0;  v.arr = S.day; v.dwell = 0; v.sp = 0; return; }
    }
    if (!rail && v.p === 0) enter(S, v);
    const [room, by] = rail ? [9, ''] : headroom(S, v), s2 = Math.min(move, 1 - v.p, room);
    v.held = s2 <= 1e-9 ? by : '';
    if (v.held) { v.sp = 0; if (by === 'car') v.jam += dt; return; }
    v.p += s2; move -= s2;
    if (v.p >= 1 - 1e-9) { v.p = 0; v.jam = 0; v.trail.push(v.path.shift()); if (rail) v.clr--; if (v.trail.length > 13) v.trail.shift(); }
  }
}

/** Utveckling i procent det senaste året: invånare för orter, produktion för industrier. null innan det finns något att jämföra med. */
export function trend(o) {
  const h = o.hist || [], n = h.length, town = o.pop !== undefined; if (n < 2) return null;
  if (town || INDUSTRY[o.type].out) return (((town ? o.pop : o.prod) / h[0]) - 1) * 100;
  const q = Math.min(3, n >> 1), mean = a => a.reduce((x, y) => x + y, 0) / a.length, a = mean(h.slice(0, q)), b = mean(h.slice(-q)); // förädling hoppar mellan månader, jämför snitt
  return a ? (b / a - 1) * 100 : b ? 100 : 0;
}

// --- Byar ---
/** Höghus är hus på nivå 5 och uppåt. De får vara högst en tredjedel av ortens hus. */
export const HIGH = 5, HIGH_MAX = 1 / 3;
export const highShare = t => t.houses.filter(h => h.l >= HIGH).length / Math.max(1, t.houses.length);
/** Högsta husnivån på ett visst avstånd: högst i centrum, lägre utåt. Skalan följer ortens yta. */
function levelCap(S, t, h) {
  const far = i => Math.hypot(i % S.size - t.x, (i / S.size | 0) - t.y), radius = Math.max(2.5, Math.sqrt(t.houses.length) * 0.95);
  return Math.min(7, Math.floor(1.9 + Math.sqrt(t.pop) / 9.5 * Math.max(0, 1 - far(h.i) / radius)));
}
/** Orten bygger en gatubro över en å, högst tre rutor bred, för att kunna växa på andra sidan. */
function townBridge(S, t, r, d, open) {
  const n = S.size, span = []; let i = neighbor(S, r, d); if (S.rail[r] || S.portal[r] || t.pop < 150) return false;
  while (i >= 0 && S.terrain[i] === WATER && !S.road[i] && !S.rail[i] && span.length < 4) { span.push(i); i = neighbor(S, i, d); }
  if (i < 0 || span.length > 3 || !open(i)) return false;
  const [a, b] = [span[0] % n, span[0] / n | 0]; if (t.roads.some(q => S.terrain[q] === WATER && Math.hypot(q % n - a, (q / n | 0) - b) < 7)) return false; // glest mellan broarna
  if ([...span, i].some(q => [1, 3].some(e => { const s = neighbor(S, q, (d + e) % 4); return s >= 0 && S.road[s]; }))) return false;
  let at = r; for (const q of [...span, i]) { link(S, 'road', at, d); S.own[q] = 2; t.roads.push(q); at = q; }
  if (S.terrain[i] !== 4) S.terrain[i] = GRASS; S.netv.road++; return true;
}
/** Gator orten kan bygga längs: de egna, och spelarens vägar några rutor ut från dem. */
function frontage(S, t) {
  const seen = new Set(t.roads), out = [...t.roads]; let q = t.roads;
  for (let k = 0; k < 7 && q.length; k++) { const next = []; for (const r of q) for (let d = 0; d < 4; d++) if (S.road[r] & 1 << d) { const n = neighbor(S, r, d); if (n >= 0 && n < sizeOf(S) && S.own[n] === 1 && !seen.has(n) && !S.portal[n]) { seen.add(n); next.push(n); out.push(n); } } q = next; }
  return out;
}
/** Hur gärna orten växer vid en ruta: nära hållplatser, industrier och spelarens vägar. null när inget finns i närheten. */
function pullOf(S, t) {
  const n = S.size, reach = 14, L = [...S.stations.map(s => [s.i % n, s.i / n | 0, 1]), ...S.industries.filter(o => o.type !== 'bensin').map(o => [o.x + 0.5, o.y + 0.5, 0.8])].filter(([x, y]) => Math.hypot(x - t.x, y - t.y) < reach + 8);
  return L.length || t.roads.some(r => S.own[r] === 1) ? i => L.reduce((a, [x, y, w]) => a + w * Math.max(0, 1 - Math.hypot(x - i % n, y - (i / n | 0)) / reach), S.own[i] === 1 ? 0.4 : 0) : null;
}
/** Ett växtsteg: ny gata, nytt hus eller större hus. Orten växer främst på ytan. */
export function growTown(S, t) {
  const clear = i => i >= 0 && !S.road[i] && !S.rail[i] && S.terrain[i] !== WATER && S.terrain[i] !== MOUNTAIN && !stationAt(S, i);
  const open = i => clear(i) && !S.occ[i];
  const straightEnd = (r, d) => S.road[r] === 1 << opp(d); // återvändsgata som pekar åt d
  const caps = i => capsRoad(S, i);
  const onward = i => [0, 1, 2, 3].some(d => { const q = neighbor(S, i, d), f = neighbor(S, i, opp(d)); return q >= 0 && S.road[q] === 1 << d && f >= 0 && open(f); });
  const streets = frontage(S, t), pull = pullOf(S, t), fresh = i => t.razed?.[i] === undefined || S.day - t.razed[i] > 365;
  const pick = () => { const a = streets[randInt(S, streets.length)]; if (!pull || rand(S) < 0.2) return a; let best = a; for (let q = 0; q < 3; q++) { const b = streets[randInt(S, streets.length)]; if (pull(b) > pull(best)) best = b; } return best; };
  const up = rand(S) < 0.3; // annars byggs det större bara när det inte finns plats utåt
  for (let k = 0; k < 90; k++) {
    const taller = up ? k < 30 : k >= 80;
    const r = pick(), d = randInt(S, 4), n = neighbor(S, r, d), roll = rand(S);
    if (!taller && roll < 0.45) {
      if (n >= 0 && S.terrain[n] === WATER && k > 10 && townBridge(S, t, r, d, open)) return true;
      if (t.roads.length > 5 + t.houses.length * (k > 40 ? 1.4 : 0.75) || /* fler gator när tomterna tagit slut */ S.rail[r] || S.portal[r] || !clear(n) || !fresh(n)) continue;
      const old = t.houses.findIndex(h => h.i === n); // en småstuga får ge plats för en gata
      if (S.occ[n] && (old < 0 || t.houses[old].l > 2 || t.houses[old].s || k < 20)) continue;
      const l = neighbor(S, n, (d + 1) % 4), m = neighbor(S, n, (d + 3) % 4), side = [l, m];
      if (!straightEnd(r, d)) for (const [a, q] of [[l, 1], [m, 3]]) if (a >= 0) side.push(neighbor(S, a, (d + q) % 4)); // kvarter minst två hus breda
      if (side.some(a => a >= 0 && S.road[a])) continue;
      if (old >= 0) { t.houses.splice(old, 1); S.occ[n] = 0; countPop(S, t); }
      link(S, 'road', r, d); S.own[n] = 2; S.terrain[n] = GRASS; t.roads.push(n); S.netv.road++;
      const f = neighbor(S, n, d); // koppla ihop med en väg rakt fram
      if (f >= 0 && S.road[f] && !S.rail[f] && canLink(S, 'road', n, d)) link(S, 'road', n, d);
      return true;
    }
    if (!taller) {
      if (!open(n) || !fresh(n) || S.portal[r] || (caps(n) && (k < 70 || onward(n)))) continue; // gator ska kunna fortsätta
      S.occ[n] = 1; S.terrain[n] = GRASS;
      t.houses.push({ i: n, l: rand(S) < 0.25 ? 2 : 1, v: randInt(S, 4) }); countPop(S, t);
      return true;
    }
    if (!t.houses.length) continue;
    const h = t.houses[randInt(S, t.houses.length)];
    if (h.s === 2 || h.l >= levelCap(S, t, h)) continue;
    if (h.l === HIGH - 1 && t.houses.filter(q => q.l >= HIGH).length + 1 > t.houses.length * HIGH_MAX) continue;
    h.l++; t.g -= (HOUSE_POP[h.l] - HOUSE_POP[h.l - 1]) / 12; countPop(S, t); return true;
  }
  return false;
}
/** h.s: 1 affär, 2 kyrka. Det bor folk ovanpå affärerna också. */
export const shopsOf = t => t.houses.filter(h => h.s === 1).length;
/** Öppnar affärer och bygger en kyrka nära centrum allt eftersom orten får fler hus. */
function ensureShops(S, t) {
  const n = t.houses.length, score = h => Math.hypot(h.i % S.size - t.x, (h.i / S.size | 0) - t.y) + (h.i * 7919 % 97) / 97 * 4;
  const pick = f => t.houses.filter(h => !h.s && f(h)).sort((a, b) => score(a) - score(b) || a.i - b.i)[0];
  for (let k = shopsOf(t); k < (n >= 3 ? 1 + Math.floor(n / 7) : 0); k++) { const h = pick(() => true); if (!h) break; h.s = 1; }
  if (n >= 9 && !t.houses.some(h => h.s === 2)) { const h = pick(q => q.l <= 2); if (h) { h.s = 2; h.l = 2; } }
}
function countPop(S, t) { ensureShops(S, t); t.pop = t.houses.reduce((a, h) => a + HOUSE_POP[h.l], 0); }
/** Ligger rutan rakt framför en vägände, så att en byggnad där hindrar vägen från att fortsätta? */
export const capsRoad = (S, i) => [0, 1, 2, 3].some(d => { const q = neighbor(S, i, d); return q >= 0 && S.road[q] === 1 << d; });
/** Bästa platsen för en bensinstation: vid ortens gator, helst i utkanten, men aldrig framför en vägände. */
function pumpSpot(S, t) {
  const { slope } = shapeOf(S), spots = new Set(t.roads.flatMap(r => [0, 1, 2, 3].map(d => neighbor(S, r, d))).filter(i => i >= 0 && canPump(S, i) && !slope[i] && !capsRoad(S, i)));
  const far = i => Math.hypot(i % S.size - t.x, (i / S.size | 0) - t.y), pumps = S.industries.filter(o => o.type === 'bensin');
  return [...spots].filter(q => !pumps.some(o => Math.hypot(o.x - q % S.size, o.y - (q / S.size | 0)) < 4)).sort((a, b) => far(b) - far(a) || a - b)[0];
}
/** Flyttar bensinstationer som blockerar en vägände i äldre sparfiler, om ingen av spelarens hållplatser når dem. */
function freeEnds(S) {
  for (const o of S.industries) if (o.type === 'bensin' && !o.own && o.town && capsRoad(S, o.y * S.size + o.x) && !S.stations.some(s => s.cat?.inds.includes(o.id))) {
    const t = byId(S.towns, o.town), i = t && pumpSpot(S, t); if (i === undefined) continue;
    S.occ[o.y * S.size + o.x] = 0; o.x = i % S.size; o.y = i / S.size | 0; S.occ[i] = 2; if (S.terrain[i] !== 4) S.terrain[i] = GRASS;
  }
}
/** Orten får fler bensinstationer när den växer. */
export function ensurePumps(S, t) {
  const want = PUMP_POP.filter(p => t.pop >= p).length;
  for (let have = S.industries.filter(o => o.type === 'bensin' && o.town === t.id && !o.own).length; have < want; have++) {
    const i = pumpSpot(S, t); if (i === undefined) return; addIndustry(S, 'bensin', i, { town: t.id });
  }
}
const canPump = (S, i, over = false) => (over || !S.occ[i]) && !S.road[i] && !S.rail[i] && !S.portal[i] && S.terrain[i] !== WATER && S.terrain[i] !== MOUNTAIN && !stationAt(S, i) && [0, 1, 2, 3].some(d => { const n = neighbor(S, i, d); return n >= 0 && S.road[n] && !S.portal[n]; });

// --- Industrier som tillkommer under spelet ---
function addIndustry(S, type, i, more) {
  const D = INDUSTRY[type], n = S.size, x = i % n, y = i / n | 0, e = D.size || 2, near = S.towns.reduce((a, t) => (Math.hypot(t.x - x, t.y - y) < Math.hypot(a.x - x, a.y - y) ? t : a), S.towns[0]);
  let name = `${D.name} ${near?.name ?? ''}`.trim(); for (let k = 2; S.industries.some(o => o.name === name); k++) name = `${D.name} ${near?.name ?? ''} ${k}`;
  const o = { id: S.nextId++, type, x, y, name, stock: {}, input: {}, made: 0, moved: 0, last: { made: 0, moved: 0 }, activeDay: -99, ...more };
  if (D.size === 1) { const t = townNear(S, i); if (t) o.town ??= t.id; else if (!o.town && near && Math.hypot(near.x - x, near.y - y) <= 12) o.town = near.id; }
  for (let b = 0; b < e; b++) for (let a = 0; a < e; a++) { const k = i + b * n + a; S.occ[k] = 2; if (S.terrain[k] !== 4) S.terrain[k] = GRASS; }
  S.industries.push(o); addYard(S, o); return o;
}
/** Orten som har ett hus så nära rutan att en affär får ligga där. */
function townNear(S, i) {
  const n = S.size, far = h => Math.max(Math.abs(h.i % n - i % n), Math.abs((h.i / n | 0) - (i / n | 0))); let best, d = TRADE.reach + 1;
  for (const t of S.towns) for (const h of t.houses) { const q = far(h); if (q < d) { d = q; best = t; } } return best;
}
/** Får spelaren bygga en fabrik med översta hörnet på ruta i? */
export function canIndustry(S, type, i) {
  const D = INDUSTRY[type], n = S.size, e = D.size || 2, plot = type === 'butik' && S.occ[i] === 1 ? townOfHouse(S, i)?.houses.find(h => h.i === i) : null, cost = PRICE.industry[type] + (plot ? houseCost(plot) : 0), { base, slope } = shapeOf(S), tiles = [];
  if (i < 0 || i % n + e >= n || (i / n | 0) + e >= n || !(i % n) || i < n) return fail('Bygg inte vid kartans kant.');
  for (let b = 0; b < e; b++) for (let a = 0; a < e; a++) tiles.push(i + b * n + a);
  const no = msg => ({ ok: false, msg, tiles, cost });
  if (tiles.some(k => S.terrain[k] === WATER || S.terrain[k] === MOUNTAIN)) return no('Här går det inte att bygga. Välj plan mark.');
  if (plot && (plot.s === 2 || plot.l > TRADE.plot)) return no(plot.s === 2 ? 'Kyrkan får stå kvar.' : 'Huset är för stort för att lösa in. Välj ett lägre hus eller en ledig ruta.');
  if (plot && townOfHouse(S, i).houses.length <= 3) return no('Orten måste ha minst tre hus kvar.');
  if (tiles.some(k => (S.occ[k] && !plot) || S.road[k] || S.rail[k] || S.portal[k] || stationAt(S, k))) return no('Platsen är upptagen.');
  if (tiles.some(k => slope[k] || base[k] !== base[i])) return no('Marken måste vara plan. Använd Plana mark först.');
  if (D.size === 1 && !canPump(S, i, !!plot)) return no(`${type === 'butik' ? 'Affären' : 'Bensinstationen'} måste ligga intill en väg.`);
  if (type === 'butik' && !townNear(S, i)) return no('Affären måste ligga i en ort, nära husen.');
  if (D.size !== 1 && !yardSpot(S, { x: i % n, y: i / n | 0 }, tiles)) return no('Det behövs också en ledig ruta bredvid för lagret.');
  return cost > S.money ? no('Du har inte råd.') : { ok: true, tiles, cost, ...(plot ? { plot } : {}) };
}
export function buildIndustry(S, type, i) {
  const c = canIndustry(S, type, i); if (!c.ok) return c;
  if (c.plot) { const r = razeHouse(S, i); if (!r.ok) return r; } // huset på tomten löses in
  const o = addIndustry(S, type, i, S.me ? { co: S.me } : { own: 1 }); book(S, 'bygge', -PRICE.industry[type]); S.flags.factory = true; refreshStations(S);
  return { ok: true, industry: o, cost: c.cost };
}
export const industryValue = o => PRICE.industry[o.type] * PRICE.industrySell;
export function sellIndustry(S, o) {
  if (!myOwn(S, o)) return fail('Industrin är inte din.');
  for (let i = 0; i < S.occ.length; i++) if (S.occ[i] >= 2 && industryAt(S, i) === o) S.occ[i] = 0;
  S.industries = S.industries.filter(q => q !== o); book(S, 'bygge', industryValue(o)); refreshStations(S); return { ok: true };
}
const GROW = [['pass', 0.012], ['post', 0.007], ['mat', 0.013], ['varor', 0.015], ['bransle', 0.01]]; // byggsteg per dag
export const sizeFactor = t => 1 + Math.sqrt(t.pop) / 40;
export function growthRate(S, t) {
  let r = 0;
  for (const [c, w] of GROW) if (t.recv[c] !== undefined && S.day - t.recv[c] < 60) r += w;
  r = r ? r + 0.005 : 0.001; // utan transporter står orten nästan still
  return r * sizeFactor(t);
}
export const townKind = t => (t.pop < 250 ? 'By' : t.pop < 1000 ? 'Samhälle' : t.pop < 3000 ? 'Stad' : 'Storstad');

// --- Tid ---
function daily(S) {
  for (const o of S.industries) {
    const D = INDUSTRY[o.type];
    if (isOutlet(o) && ownerOf(o) >= 0) sell(S, o);
    else if (D.out) { const n = o.prod / 30 * seasonFactor(S, D.out); o.made += n; o.stock[D.out] = Math.min(STOCK_MAX, (o.stock[D.out] || 0) + n); }
    else {
      const R = D.recipe; let n = D.cap;
      for (const [c, q] of Object.entries(R.out)) n = Math.min(n, Math.max(0, STOCK_MAX - (o.stock[c] || 0)) / q); // fullt lager stoppar produktionen
      for (const [c, q] of Object.entries(R.in)) n = Math.min(n, (o.input[c] || 0) / q);
      if (n > 0) {
        for (const [c, q] of Object.entries(R.in)) o.input[c] -= n * q;
        for (const [c, q] of Object.entries(R.out)) { o.stock[c] = (o.stock[c] || 0) + n * q; o.made += n * q; }
        o.activeDay = S.day; if (o.type === 'bensin' && o.town) { const t = byId(S.towns, o.town); if (t) t.recv.bransle = S.day; } // orten har bränsle så länge pumparna gör det
      }
    }
  }
  for (const s of S.stations) for (const l of s.lots) l.day++; // väntan i omlastningslagret räknas inte som transporttid
  for (const s of S.stations) for (const [c, f, n] of [['pass', TRIPS.pass, s.share + s.crew], ['post', TRIPS.post, s.share]]) if (n) s.wait[c] = Math.min(20 + n * f * TRIPS.days, s.wait[c] + n * f * SEASON[seasonOf(S)].trips[c]);
  for (const t of S.towns) { t.g += growthRate(S, t); while (t.g >= 1) { t.g--; growTown(S, t); } }
  const pay = () => { let run = 0;
  for (const v of S.vehicles) if (mine(S, v)) { const r = runCost(S, modelOf(v.model).run + (v.kind === 'rail' ? v.cargos.length * WAGON.run : 0)) / 365; v.year -= r; run += r; }
  if (run) book(S, 'drift', -run); };
  pay(); for (const r of S.rivals) if (!r.closed) as(S, r, pay);
  if (Math.floor(S.day) % 5 === 0) { refreshStations(S); refreshLights(S); }
  spawnCars(S); expire(S);
  for (const r of S.rivals) if (!r.closed && Math.floor(S.day) % 12 === r.id * 4 - 1) think(S, r);
}
/** Månadens räkningar för bolaget som är i tur: underhåll, egna fabriker och ränta. */
function bills(S) {
  const co = S.me || 0; let road = 0, rail = 0;
  for (let i = 0; i < S.road.length; i++) { if (S.road[i] && S.own[i] === 1 && (S.who[i] & 3) === co) road++; if (S.rail[i]) { if (S.cross[i]) { for (const d of [0, 1]) if (railCo(S, i, d) === co) rail++; } else if (S.who[i] >> 2 === co) rail++; } }
  const U = PRICE.upkeep;
  let tun = 0; if (!co) for (const t of S.tun) if (t) tun++; // tunnlar byggs bara av spelaren
  const up = (tun * U.tunnel + road * U.road + rail * U.rail + S.stations.reduce((a, s) => a + (!mine(S, s) ? 0 : (s.kind === 'road' ? U.stationRoad : U.stationRail) * (s.lvl || 1) + U.platform * (tilesOf(s).length - 1)), 0) + S.depots.reduce((a, d) => a + (mine(S, d) ? U.depot[d.kind] : 0), 0)) / 12;
  if (up) book(S, 'underhall', -up);
  const own = S.industries.reduce((a, o) => a + (ownerOf(o) === co ? PRICE.industry[o.type] : 0), 0) * PRICE.industryRun / 12; if (own) book(S, 'drift', -own);
  if (S.loan) book(S, 'ranta', -S.loan * PRICE.interest / 12);
}
function turnYear(S) { S.ledger.push({ year: yearOf(S) }); if (S.ledger.length > 200) S.ledger.shift(); }
const LOG_MAX = 800; // 200 år
/** Nyckeltal för ett bolag just nu: värde, fordon och allt som levererats. */
export const figures = (S, co = 0) => [Math.round(worth(S, co)), S.vehicles.filter(v => (v.co || 0) === co).length, Object.values((rivalOf(S, co) || S).delivered).reduce((a, b) => a + b, 0)];
/** Sparar nyckeltalen för alla bolag, en gång i kvartalet. */
export function logNow(S) { (S.log ??= []).push({ d: Math.floor(S.day), v: [figures(S), ...S.rivals.map(r => (r.closed ? null : figures(S, r.id)))] }); if (S.log.length > LOG_MAX) S.log.shift(); }
function monthly(S, newYear) {
  bills(S); for (const r of S.rivals) if (!r.closed) as(S, r, () => { bills(S); if (newYear) turnYear(S); });
  for (const o of S.industries) {
    const D = INDUSTRY[o.type];
    o.last = { made: Math.round(o.made), moved: Math.round(o.moved) };
    if (D.out && o.moved > o.made * 0.6 && o.prod < D.prod * PROD_GROW && rand(S) < 0.12) {
      o.prod = Math.round(o.prod * 1.15);
      S.events.push({ type: 'toast', good: true, text: `${o.name} ökar produktionen till ${o.prod} ton per månad.` });
    }
    (o.hist ??= []).push(D.out ? o.prod : o.last.made); if (o.hist.length > 13) o.hist.shift();
    if (D.recipe) { o.avg ??= {}; for (const c of Object.keys(D.recipe.in)) o.avg[c] = (o.avg[c] || 0) * 0.7 + (o.got?.[c] || 0) * 0.3; o.got = {}; } // leveranser per månad, jämnat över tiden
    if (isOutlet(o) && ownerOf(o) >= 0) { o.last.win = Math.round(o.win || 0); o.win = 0; if (newYear) { o.lastYear = Math.round(o.year || 0); o.year = 0; } }
    o.made = 0; o.moved = 0;
  }
  for (const t of S.towns) {
    const k = townKind(t); if (t.kind && t.kind !== k) S.events.push({ type: 'toast', good: true, text: `${t.name} har vuxit till ${k.toLowerCase()} med ${t.pop} invånare.` });
    ensurePumps(S, t); t.kind = k; t.hist.push(t.pop); if (t.hist.length > 13) t.hist.shift();
  }
  if (S.money < 0) S.events.push({ type: 'toast', text: 'Kassan är på minus. Ta ett lån eller sälj fordon.' });
  if (newYear) {
    for (const v of S.vehicles) { v.lastYear = v.year; v.year = 0; }
    turnYear(S);
    for (const m of MODELS) if (m.year === yearOf(S)) S.events.push({ type: 'toast', good: true, text: `Ny modell att köpa: ${m.name}.` });
  }
  if (!S.log || dateOf(S).getUTCMonth() % 3 === 0) logNow(S);
  offer(S); S.events.push({ type: 'month' });
}
export const TICK = 0.05; // dagar
export function tick(S) {
  const before = Math.floor(S.day);
  S.day += TICK;
  scan(S);
  S.cars = S.cars.filter(c => stepCar(S, c, TICK));
  // Tåg som väntat längst får först chansen till ledigt spår
  const go = v => (v.co ? as(S, rivalOf(S, v.co), () => stepVehicle(S, v, TICK)) : stepVehicle(S, v, TICK)), waiting = S.vehicles.filter(v => v.since).sort((a, b) => a.since - b.since || a.id - b.id);
  for (const v of waiting) go(v);
  for (const v of S.vehicles) if (!v.co && !waiting.includes(v)) stepVehicle(S, v, TICK);
  for (const r of S.rivals) if (!r.closed) as(S, r, () => { for (const v of S.vehicles) if (v.co === r.id && !waiting.includes(v)) stepVehicle(S, v, TICK); });
  if (Math.floor(S.day) !== before) {
    const m0 = new Date(START_DATE + before * 86400000), m1 = dateOf(S);
    daily(S);
    if (m0.getUTCMonth() !== m1.getUTCMonth()) monthly(S, m0.getUTCFullYear() !== m1.getUTCFullYear());
  }
}
