// Spelregler. Ingen DOM här, så allt kan köras i Node-testerna.
import { CARGO, INDUSTRY, MODELS, WAGON, PRICE, RADIUS, TOWN_ACCEPTS, TERRAIN, WATER, MOUNTAIN, GRASS, HOUSE_POP, START_DATE } from './data.js';
import { rand, randInt } from './rng.js';
import { neighbor, link } from './world.js';

const opp = d => (d + 2) % 4;
const other = k => (k === 'road' ? 'rail' : 'road');
export const dateOf = S => new Date(START_DATE + Math.floor(S.day) * 86400000);
export const yearOf = S => dateOf(S).getUTCFullYear();
export const modelOf = id => MODELS.find(m => m.id === id);
export const byId = (list, id) => list.find(o => o.id === id);
export const stationAt = (S, i) => S.stations.find(s => s.i === i);
export const industryAt = (S, i) => { const x = i % S.size, y = i / S.size | 0; return S.industries.find(o => x >= o.x && x <= o.x + 1 && y >= o.y && y <= o.y + 1); };
export const townOfHouse = (S, i) => S.towns.find(t => t.houses.some(h => h.i === i));
export const manhattan = (S, a, b) => Math.abs(a % S.size - b % S.size) + Math.abs((a / S.size | 0) - (b / S.size | 0));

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
class Heap {
  constructor() { this.a = []; }
  push(k, v) { const a = this.a; let i = a.push([k, v]) - 1; while (i) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() {
    const a = this.a, r = a[0], l = a.pop();
    if (a.length) { a[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= a.length) break; if (c + 1 < a.length && a[c + 1][0] < a[c][0]) c++; if (a[i][0] <= a[c][0]) break;[a[i], a[c]] = [a[c], a[i]]; i = c; } }
    return r[1];
  }
  get size() { return this.a.length; }
}
const usable = (S, kind, i, blocked) => !S.occ[i] && !blocked.has(i);

/** Billigaste sträckning mellan två rutor. Undviker hus och korsar det andra nätet bara rakt över. */
export function planBuild(S, kind, a, b) {
  const oth = S[other(kind)], net = S[kind];
  const blocked = new Set(S.stations.filter(s => s.kind !== kind).map(s => s.i));
  if (!usable(S, kind, a, blocked) || !usable(S, kind, b, blocked)) return fail('Platsen är upptagen.');
  const g = new Float32Array(net.length).fill(Infinity), from = new Int8Array(net.length).fill(-1), done = new Uint8Array(net.length);
  const heap = new Heap(); g[a] = 0; heap.push(0, a);
  while (heap.size) {
    const c = heap.pop();
    if (done[c]) continue; done[c] = 1;
    if (c === b) break;
    for (let d = 0; d < 4; d++) {
      const n = neighbor(S, c, d);
      if (n < 0 || done[n] || !usable(S, kind, n, blocked)) continue;
      if (oth[c] & (1 << d) || oth[n] & (1 << opp(d))) continue;
      if (oth[c] && c !== a && from[c] !== d) continue; // sväng inte i en plankorsning
      const w = net[c] & (1 << d) ? 0.4 : PRICE.terrain[TERRAIN[S.terrain[n]]];
      const k = g[c] + w + (from[c] >= 0 && from[c] !== d ? 0.35 : 0);
      if (k < g[n]) { g[n] = k; from[n] = d; heap.push(k + 0.4 * manhattan(S, n, b), n); }
    }
  }
  if (a !== b && from[b] < 0) return fail('Det går inte att bygga hela vägen dit.');
  const tiles = [b], dirs = [];
  for (let c = b; c !== a;) { const d = from[c]; dirs.unshift(d); c = neighbor(S, c, opp(d)); tiles.unshift(c); }
  let cost = 0;
  for (const i of tiles) if (!net[i]) cost += PRICE[kind] * PRICE.terrain[TERRAIN[S.terrain[i]]];
  dirs.forEach((d, k) => { if (net[tiles[k]] && net[tiles[k + 1]] && !(net[tiles[k]] & (1 << d))) cost += PRICE.link; });
  return { ok: true, tiles, dirs, cost: Math.round(cost) };
}
export function build(S, kind, a, b) {
  if (a === b) return fail('Dra till en annan ruta.');
  const p = planBuild(S, kind, a, b);
  if (!p.ok) return p;
  if (p.cost > S.money) return fail('Du har inte råd.');
  if (kind === 'road') for (const i of p.tiles) if (!S.road[i] && !S.own[i]) S.own[i] = 1;
  p.dirs.forEach((d, k) => link(S, kind, p.tiles[k], d));
  for (const i of p.tiles) if (S.terrain[i] === 2) S.terrain[i] = GRASS;
  if (p.cost) book(S, 'bygge', -p.cost);
  S.netv[kind]++; S.flags[kind] = true;
  return p;
}

// --- Stationer ---
export function catchment(S, kind, i) {
  const r = RADIUS[kind], x = i % S.size, y = i / S.size | 0;
  const near = (a, b) => Math.abs(a - x) <= r && Math.abs(b - y) <= r;
  const inds = S.industries.filter(o => near(o.x, o.y) || near(o.x + 1, o.y) || near(o.x, o.y + 1) || near(o.x + 1, o.y + 1));
  let pop = 0, houses = 0; const towns = [];
  for (const t of S.towns) { let n = 0; for (const h of t.houses) if (near(h.i % S.size, h.i / S.size | 0)) { n++; pop += HOUSE_POP[h.l]; } if (n) { houses += n; towns.push({ id: t.id, n }); } }
  towns.sort((a, b) => b.n - a.n);
  const supply = new Set(), accept = new Set();
  for (const o of inds) { const D = INDUSTRY[o.type]; if (D.out) supply.add(D.out); else { Object.keys(D.recipe.out).forEach(c => supply.add(c)); Object.keys(D.recipe.in).forEach(c => accept.add(c)); } }
  if (houses) { supply.add('pass'); supply.add('post'); }
  if (houses >= 3) TOWN_ACCEPTS.forEach(c => accept.add(c));
  return { inds: inds.map(o => o.id), towns, pop, houses, supply: [...supply], accept: [...accept] };
}
export function refreshStations(S) {
  const cover = new Map();
  const r = s => RADIUS[s.kind], sz = S.size;
  const covers = (s, i) => Math.abs(s.i % sz - i % sz) <= r(s) && Math.abs((s.i / sz | 0) - (i / sz | 0)) <= r(s);
  for (const s of S.stations) { s.cat = catchment(S, s.kind, s.i); s.share = 0; }
  if (S.stations.length) for (const t of S.towns) for (const h of t.houses) {
    const c = S.stations.filter(s => covers(s, h.i));
    for (const s of c) s.share += HOUSE_POP[h.l] / c.length; // invånarna delas mellan överlappande hållplatser
  }
  return cover;
}
export function canStation(S, kind, i) {
  if (S.occ[i]) return fail('Platsen är upptagen.');
  if (stationAt(S, i)) return fail('Här finns redan en hållplats.');
  if (S.terrain[i] === WATER || S.terrain[i] === MOUNTAIN) return fail('Hållplatsen måste ligga på plan mark.');
  if (S[other(kind)][i]) return fail(kind === 'road' ? 'Hållplatsen kan inte ligga på ett spår.' : 'Stationen kan inte ligga på en väg.');
  const cost = PRICE.station[kind] + (S[kind][i] ? 0 : PRICE[kind]);
  return cost > S.money ? { ok: false, msg: 'Du har inte råd.', cost } : { ok: true, cost };
}
export function placeStation(S, kind, i) {
  const c = canStation(S, kind, i);
  if (!c.ok) return c;
  if (!S[kind][i]) {
    if (kind === 'road') S.own[i] = 1;
    for (let d = 0; d < 4; d++) { const n = neighbor(S, i, d); if (n >= 0 && S[kind][n] && !(S[other(kind)][n] & (1 << opp(d)))) link(S, kind, i, d); }
  }
  if (S.terrain[i] === 2) S.terrain[i] = GRASS;
  const cat = catchment(S, kind, i);
  const ind = byId(S.industries, cat.inds[0]), town = cat.towns.length ? byId(S.towns, cat.towns[0].id) : null;
  let base = ind ? ind.name : town ? town.name : 'Hållplats';
  const suffix = ind ? ['', ' norra', ' södra', ' östra', ' västra'] : ['', ' torg', ' kyrka', ' norra', ' södra', ' östra', ' västra', ' skola', ' park'];
  if (!ind && town && kind === 'rail') base += ' C';
  let name = suffix.map(x => base + x).find(n => !S.stations.some(s => s.name === n));
  for (let k = 2; !name; k++) if (!S.stations.some(s => s.name === `${base} ${k}`)) name = `${base} ${k}`;
  const s = { id: S.nextId++, kind, i, name, wait: { pass: 0, post: 0 } };
  S.stations.push(s); book(S, 'bygge', -c.cost);
  S.netv[kind]++; S.flags.station = (S.flags.station || 0) + 1;
  refreshStations(S);
  return { ok: true, station: s, cost: c.cost };
}
export function demolish(S, i) {
  if (S.occ[i]) return fail(S.occ[i] === 1 ? 'Husen tillhör byn.' : 'Industrier kan inte rivas.');
  const st = stationAt(S, i), own = S.road[i] && S.own[i] === 1;
  if (!st && !own && !S.rail[i]) return fail(S.road[i] ? 'Byns gator kan inte rivas.' : 'Det finns inget att riva här.');
  if (st) {
    S.stations = S.stations.filter(s => s !== st);
    for (const v of S.vehicles) {
      const cur = v.orders[v.cur]; v.orders = v.orders.filter(o => o !== st.id);
      v.cur = Math.max(0, v.orders.indexOf(cur)); if (v.state === 'load') v.state = 'move'; v.path = null; v.netv = -1;
    }
  }
  const clear = kind => { for (let d = 0; d < 4; d++) if (S[kind][i] & (1 << d)) S[kind][neighbor(S, i, d)] &= ~(1 << opp(d)); S[kind][i] = 0; S.netv[kind]++; };
  if (S.rail[i]) clear('rail');
  if (own) { clear('road'); S.own[i] = 0; }
  book(S, 'bygge', -PRICE.demolish); refreshStations(S);
  return { ok: true };
}

// --- Fordon ---
export function findPath(S, kind, a, b) {
  if (a === b) return [];
  const net = S[kind], prev = new Int8Array(net.length).fill(-1), q = [a]; prev[a] = 9;
  for (let k = 0; k < q.length; k++) for (let d = 0; d < 4; d++) {
    if (!(net[q[k]] & (1 << d))) continue;
    const n = neighbor(S, q[k], d);
    if (prev[n] !== -1) continue;
    prev[n] = d;
    if (n === b) { const p = []; for (let c = b; c !== a; c = neighbor(S, c, opp(prev[c]))) p.unshift(c); return p; }
    q.push(n);
  }
  return null;
}
export function vehiclePrice(modelId, wagons) {
  const m = modelOf(modelId);
  return m.price + (m.kind === 'rail' ? wagons.length * WAGON.price : 0);
}
/** wagons: lista med godsslag. För vägfordon exakt ett. */
export function checkRoute(S, kind, orders, cargos) {
  const w = [], st = orders.map(id => byId(S.stations, id));
  if (orders.length < 2) return ['Välj minst två hållplatser.'];
  st.forEach((s, k) => { const n = st[(k + 1) % st.length]; if (s !== n && !findPath(S, kind, s.i, n.i) && !(st.length === 2 && k === 1)) w.push(`${kind === 'road' ? 'Ingen väg' : 'Inget spår'} mellan ${s.name} och ${n.name}.`); });
  for (const c of new Set(cargos)) {
    const sup = st.filter(s => s.cat.supply.includes(c)), acc = st.filter(s => s.cat.accept.includes(c));
    if (!sup.length) w.push(`Ingen hållplats på rutten lämnar ${CARGO[c].name.toLowerCase()}.`);
    else if (!acc.length || !sup.some(s => acc.some(a => a !== s))) w.push(`Ingen annan hållplats på rutten tar emot ${CARGO[c].name.toLowerCase()}.`);
  }
  return w;
}
export function buyVehicle(S, modelId, cargos, orders, full) {
  const m = modelOf(modelId);
  if (yearOf(S) < m.year) return fail('Modellen finns inte ännu.');
  if (orders.length < 2) return fail('Välj minst två hållplatser.');
  if (!cargos.length || cargos.length > (m.wagons || 1)) return fail('Välj minst en vagn.');
  const price = vehiclePrice(modelId, cargos);
  if (price > S.money) return fail('Du har inte råd.');
  const holds = [];
  for (const c of cargos) {
    const cap = m.kind === 'rail' ? WAGON.cap(c) : m.cap, h = holds.find(x => x.c === c);
    if (h) h.cap += cap; else holds.push({ c, cap, n: 0, src: 0, day: 0 });
  }
  const s = byId(S.stations, orders[0]);
  const v = {
    id: S.nextId++, model: modelId, kind: m.kind, name: `${m.name} ${S.vehicles.filter(x => x.model === modelId).length + 1}`,
    cargos: [...cargos], holds, orders: [...orders], cur: 0, full: !!full, state: 'load', arr: S.day, dwell: 0,
    trail: [s.i], path: null, p: 0, sp: 0, netv: -1, lost: false, stopped: false, price, year: 0, lastYear: 0,
  };
  S.vehicles.push(v); book(S, 'fordon', -price); S.flags.vehicle = true;
  return { ok: true, vehicle: v };
}
export const cloneVehicle = (S, v) => buyVehicle(S, v.model, v.cargos, v.orders, v.full);
export const sellValue = v => Math.round(v.price * 0.5);
export function sellVehicle(S, v) { S.vehicles = S.vehicles.filter(x => x !== v); book(S, 'fordon', sellValue(v)); }
export function setOrders(S, v, orders) { v.orders = [...orders]; v.cur = 0; v.path = null; v.netv = -1; v.lost = false; if (v.state === 'load') v.state = 'move'; }

export function payment(S, cargo, n, a, b, days) {
  const D = CARGO[cargo], dist = manhattan(S, a, b);
  const late = Math.max(0, days - D.slack - dist * 0.75);
  return Math.round(n * dist * D.rate * Math.max(0.3, 1 - late / 150));
}
function unload(S, v, s) {
  let sum = 0;
  for (const h of v.holds) {
    if (!h.n || h.src === s.id || !s.cat.accept.includes(h.c)) continue;
    const n = Math.round(h.n), kr = payment(S, h.c, n, h.from, s.i, S.day - h.day);
    const ind = s.cat.inds.map(id => byId(S.industries, id)).find(o => INDUSTRY[o.type].recipe?.in[h.c]);
    if (ind) ind.input[h.c] = (ind.input[h.c] || 0) + n;
    else if (s.cat.towns.length) { const t = byId(S.towns, s.cat.towns[0].id); t.recv[h.c] = S.day; }
    S.delivered[h.c] = (S.delivered[h.c] || 0) + n;
    if (!S.flags['d_' + h.c]) { S.flags['d_' + h.c] = true; S.events.push({ type: 'toast', good: true, text: `Första leveransen av ${CARGO[h.c].name.toLowerCase()} till ${s.name}!` }); }
    h.n = 0; h.src = 0; sum += kr;
  }
  if (sum) { book(S, 'frakt', sum); v.year += sum; S.events.push({ type: 'income', i: s.i, amount: sum }); }
}
function sources(S, s, c) { return s.cat.inds.map(id => byId(S.industries, id)).filter(o => { const D = INDUSTRY[o.type]; return D.out === c || D.recipe?.out[c]; }); }
/** Först till kvarn: sant om ett annat fordon redan står och lastar samma gods här. */
function queued(S, v, s, c) {
  return S.vehicles.some(o => o !== v && o.state === 'load' && !o.stopped && o.orders[o.cur] === s.id && (o.arr < v.arr || (o.arr === v.arr && o.id < v.id)) && o.holds.some(h => h.c === c && h.n < h.cap && (!h.n || h.src === s.id)));
}
/** Lastar. Returnerar true när fordonet kan åka. */
function load(S, v, s, dt) {
  let done = true;
  for (const h of v.holds) {
    if (h.n >= h.cap || (h.n && h.src !== s.id) || !s.cat.supply.includes(h.c)) continue;
    if (!v.orders.some(id => id !== s.id && byId(S.stations, id)?.cat.accept.includes(h.c))) continue;
    if (queued(S, v, s, h.c)) { if (v.full || v.dwell < 2) done = false; continue; }
    let want = Math.min(h.cap - h.n, h.cap * dt / 1.5), got = 0;
    if (h.c === 'pass' || h.c === 'post') { got = Math.min(want, s.wait[h.c]); s.wait[h.c] -= got; }
    else for (const o of sources(S, s, h.c)) { const g = Math.min(want - got, o.stock[h.c] || 0); o.stock[h.c] = (o.stock[h.c] || 0) - g; o.moved += g; got += g; }
    if (got > 0) { h.n = Math.min(h.cap, h.n + got); if (h.cap - h.n < 1e-6) h.n = h.cap; h.src = s.id; h.from = s.i; }
    if (h.n < h.cap && (v.full || v.dwell < 2)) done = false;
  }
  return done && v.dwell >= 1;
}
function stepVehicle(S, v, dt) {
  if (v.stopped || v.orders.length < 2) return;
  const s = byId(S.stations, v.orders[v.cur]);
  if (v.state === 'load') {
    if (v.dwell === 0) unload(S, v, s);
    v.dwell += dt;
    if (load(S, v, s, dt)) {
      for (const h of v.holds) if (h.src === s.id) { h.n = Math.floor(h.n + 1e-6); h.day = S.day; if (!h.n) h.src = 0; }
      v.state = 'move'; v.dwell = 0; v.cur = (v.cur + 1) % v.orders.length; v.path = null; v.sp = 0; v.netv = -1;
    }
    return;
  }
  const max = modelOf(v.model).kmh / 30;
  v.sp = Math.min(max, v.sp + max * dt * 1.2);
  let move = v.sp * dt;
  while (move > 0) {
    if (v.p === 0) {
      const here = v.trail[v.trail.length - 1];
      if (v.netv !== S.netv[v.kind]) { v.path = findPath(S, v.kind, here, s.i); v.netv = S.netv[v.kind]; const l = !v.path; if (l && !v.lost) S.events.push({ type: 'toast', text: `${v.name} hittar inte till ${s.name}.` }); v.lost = l; }
      if (v.lost) return;
      if (!v.path.length) { v.state = 'load'; v.arr = S.day; v.dwell = 0; v.sp = 0; return; }
    }
    const step = Math.min(move, 1 - v.p); v.p += step; move -= step;
    if (v.p >= 1 - 1e-9) { v.p = 0; v.trail.push(v.path.shift()); if (v.trail.length > 9) v.trail.shift(); }
  }
}

// --- Byar ---
/** Ett växtsteg: ny gata, nytt hus eller större hus. */
export function growTown(S, t) {
  const clear = i => i >= 0 && !S.road[i] && !S.rail[i] && S.terrain[i] !== WATER && S.terrain[i] !== MOUNTAIN && !stationAt(S, i);
  const open = i => clear(i) && !S.occ[i];
  const straightEnd = (r, d) => S.road[r] === 1 << opp(d); // återvändsgata som pekar åt d
  for (let k = 0; k < 40; k++) {
    const r = t.roads[randInt(S, t.roads.length)], d = randInt(S, 4), n = neighbor(S, r, d), roll = rand(S);
    if (roll < 0.35) {
      if (t.roads.length > 5 + t.houses.length * 0.75 || S.rail[r] || !clear(n)) continue;
      const old = t.houses.findIndex(h => h.i === n); // en småstuga får ge plats för en gata
      if (S.occ[n] && (old < 0 || t.houses[old].l > 2 || k < 20)) continue;
      const l = neighbor(S, n, (d + 1) % 4), m = neighbor(S, n, (d + 3) % 4), side = [l, m];
      if (!straightEnd(r, d)) for (const [a, q] of [[l, 1], [m, 3]]) if (a >= 0) side.push(neighbor(S, a, (d + q) % 4)); // kvarter minst två hus breda
      if (side.some(a => a >= 0 && S.road[a])) continue;
      if (old >= 0) { t.houses.splice(old, 1); S.occ[n] = 0; countPop(t); }
      link(S, 'road', r, d); S.own[n] = 2; S.terrain[n] = GRASS; t.roads.push(n); S.netv.road++;
      const f = neighbor(S, n, d); // koppla ihop med en väg rakt fram
      if (f >= 0 && S.road[f] && !S.rail[f]) link(S, 'road', n, d);
      return true;
    }
    if (roll < 0.75) {
      if (!open(n) || (straightEnd(r, d) && k < 30)) continue;
      S.occ[n] = 1; S.terrain[n] = GRASS;
      t.houses.push({ i: n, l: rand(S) < 0.25 ? 2 : 1, v: randInt(S, 4) }); countPop(t);
      return true;
    }
    if (!t.houses.length) continue;
    const h = t.houses[randInt(S, t.houses.length)];
    const dist = Math.hypot(h.i % S.size - t.x, (h.i / S.size | 0) - t.y);
    if (h.l >= Math.min(5, Math.floor(1.7 + Math.sqrt(t.pop) / 14 - dist / 6))) continue;
    h.l++; t.g -= (HOUSE_POP[h.l] - HOUSE_POP[h.l - 1]) / 12; countPop(t); return true;
  }
  return false;
}
function countPop(t) { t.pop = t.houses.reduce((a, h) => a + HOUSE_POP[h.l], 0); }
export function growthRate(S, t) {
  let r = 0.04;
  for (const [c, w] of [['pass', 0.07], ['post', 0.04], ['mat', 0.08], ['varor', 0.09], ['bransle', 0.06]]) if (t.recv[c] !== undefined && S.day - t.recv[c] < 60) r += w;
  return r * (1 + Math.sqrt(t.pop) / 25);
}
export const townKind = t => (t.pop < 250 ? 'By' : t.pop < 1000 ? 'Samhälle' : t.pop < 3000 ? 'Stad' : 'Storstad');

// --- Tid ---
function daily(S) {
  for (const o of S.industries) {
    const D = INDUSTRY[o.type];
    if (D.out) { const n = o.prod / 30; o.made += n; o.stock[D.out] = Math.min(500, (o.stock[D.out] || 0) + n); }
    else {
      const R = D.recipe; let n = D.cap;
      for (const [c, q] of Object.entries(R.in)) n = Math.min(n, (o.input[c] || 0) / q);
      if (n > 0) {
        for (const [c, q] of Object.entries(R.in)) o.input[c] -= n * q;
        for (const [c, q] of Object.entries(R.out)) { o.stock[c] = (o.stock[c] || 0) + n * q; o.made += n * q; }
        o.activeDay = S.day;
      }
    }
  }
  for (const s of S.stations) if (s.share) for (const [c, f] of [['pass', 0.035], ['post', 0.01]]) s.wait[c] = Math.min(40 + s.share * f * 25, s.wait[c] + s.share * f);
  for (const t of S.towns) { t.g += growthRate(S, t); while (t.g >= 1) { t.g--; growTown(S, t); } }
  let run = 0;
  for (const v of S.vehicles) { const r = (modelOf(v.model).run + (v.kind === 'rail' ? v.cargos.length * WAGON.run : 0)) / 365; v.year -= r; run += r; }
  if (run) book(S, 'drift', -run);
  if (Math.floor(S.day) % 5 === 0) refreshStations(S);
}
function monthly(S, newYear) {
  let road = 0, rail = 0;
  for (let i = 0; i < S.road.length; i++) { if (S.road[i] && S.own[i] === 1) road++; if (S.rail[i]) rail++; }
  const U = PRICE.upkeep;
  const up = (road * U.road + rail * U.rail + S.stations.reduce((a, s) => a + (s.kind === 'road' ? U.stationRoad : U.stationRail), 0)) / 12;
  if (up) book(S, 'underhall', -up);
  if (S.loan) book(S, 'ranta', -S.loan * PRICE.interest / 12);
  for (const o of S.industries) {
    const D = INDUSTRY[o.type];
    o.last = { made: Math.round(o.made), moved: Math.round(o.moved) };
    if (D.out && o.moved > o.made * 0.6 && o.prod < D.prod * 3 && rand(S) < 0.12) {
      o.prod = Math.round(o.prod * 1.15);
      S.events.push({ type: 'toast', good: true, text: `${o.name} ökar produktionen till ${o.prod} ton per månad.` });
    }
    o.made = 0; o.moved = 0;
  }
  for (const t of S.towns) {
    const k = townKind(t); if (t.kind && t.kind !== k) S.events.push({ type: 'toast', good: true, text: `${t.name} har vuxit till ${k.toLowerCase()} med ${t.pop} invånare.` });
    t.kind = k; t.hist.push(t.pop); if (t.hist.length > 13) t.hist.shift();
  }
  if (S.money < 0) S.events.push({ type: 'toast', text: 'Kassan är på minus. Ta ett lån eller sälj fordon.' });
  if (newYear) {
    for (const v of S.vehicles) { v.lastYear = v.year; v.year = 0; }
    S.ledger.push({ year: yearOf(S) }); if (S.ledger.length > 6) S.ledger.shift();
    for (const m of MODELS) if (m.year === yearOf(S)) S.events.push({ type: 'toast', good: true, text: `Ny modell att köpa: ${m.name}.` });
  }
  S.events.push({ type: 'month' });
}
export const TICK = 0.05; // dagar
export function tick(S) {
  const before = Math.floor(S.day);
  S.day += TICK;
  for (const v of S.vehicles) stepVehicle(S, v, TICK);
  if (Math.floor(S.day) !== before) {
    const m0 = new Date(START_DATE + before * 86400000), m1 = dateOf(S);
    daily(S);
    if (m0.getUTCMonth() !== m1.getUTCMonth()) monthly(S, m0.getUTCFullYear() !== m1.getUTCFullYear());
  }
}
