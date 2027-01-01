// Motspelarna: upp till tre datorstyrda bolag med egen kassa. De kör på väg och järnväg, efter samma regler och priser som spelaren (se as i sim.js).
import { isOutlet, radiusOf, CARGO, INDUSTRY, MODELS, PRICE, levelOf, TRIPS, HOUSE_POP, RADIUS, WAGON, TILE_WAGONS, sizeOfIndustry } from './data.js';
import { COLORS } from './firm.js';
import { hashSeed, randInt } from './rng.js';
import { neighbor } from './world.js';
import * as sim from './sim.js';

export const RIVAL_MAX = 3;
const NAMES = ['Lindqvist & Söner', 'Rasks Åkeri', 'Ekmans Frakt', 'Snälltrafik', 'Vinge Transport', 'Klövertrafik', 'Kvicktur', 'Bergströms Last'];
// Alla bolag har samma ekonomi som spelaren. Nivån styr bara hur motspelarna beter sig: pause är dagar mellan nya linjer, fleet flest vägfordon,
// grow hur mycket takten och taket ökar per år, och hunt hur gärna de ger sig på gods och orter som någon annan redan kör.
export const GRIT = { latt: { pause: 110, fleet: 16, grow: 0.08, hunt: 0.1 }, normal: { pause: 45, fleet: 45, grow: 0.12, hunt: 0.35 }, svar: { pause: 25, fleet: 70, grow: 0.15, hunt: 0.6 } };
export const SHARE = [1, 1, 0.75, 0.6]; // takten för vart och ett av 1, 2 eller 3 bolag
const grit = S => { const g = GRIT[S.diff] || GRIT.latt, k = (SHARE[S.rivals.filter(r => !r.closed).length] || 1) * Math.min(2.5, 1 + g.grow * S.day / 365); return { pause: g.pause / k, fleet: Math.round(g.fleet * k), hunt: g.hunt }; };
export const STYLES = { gods: 'Mest gods', folk: 'Mest passagerare och post', allt: 'Lite av varje' };
const isFolk = c => c === 'pass' || c === 'post';
const apart = (a, b) => [1, 3, 5].reduce((s, k) => s + Math.abs(parseInt(a.slice(k, k + 2), 16) - parseInt(b.slice(k, k + 2), 16)), 0);
const dist = (S, a, b) => Math.hypot(a % S.size - b % S.size, (a / S.size | 0) - (b / S.size | 0));
const at = (S, o) => o.y * S.size + o.x;

/** Grundar bolagen. Egen slumpserie, så att kartan blir densamma med och utan motspelare. */
export function addRivals(S, count) {
  const R = { rs: hashSeed(S.seed + '/bolag') }, pull = L => L.splice(randInt(R, L.length), 1)[0], names = [...NAMES], used = [S.firm.color], homes = [], styles = Object.keys(STYLES);
  for (let id = 1; id <= Math.min(RIVAL_MAX, count); id++) {
    const free = COLORS.map(c => c[0]).filter(c => used.every(u => apart(c, u) > 110)), color = free.length ? pull(free) : COLORS.map(c => c[0]).find(c => !used.includes(c)); used.push(color);
    const far = t => Math.min(S.size / 2, ...homes.map(h => Math.hypot(h.x - t.x, h.y - t.y))), home = [...S.towns].sort((a, b) => far(b) * Math.sqrt(b.pop) - far(a) * Math.sqrt(a.pop))[0]; homes.push(home);
    S.rivals.push({ id, firm: { player: '', name: pull(names), color }, home: home.id, style: pull(styles), diff: S.diff, money: levelOf(S).money, loan: 0, ledger: [{ year: sim.yearOf(S) }], flags: {}, delivered: {}, lines: [], dead: {}, next: 20 * id, mark: 0, old: 0 });
  }
}

/** Ett varv i bolagets planering: sköt linjerna, köp fler fordon där gods väntar och öppna kanske en ny linje. Körs var tolfte dag. */
export function think(S, r) {
  const news = [], g = grit(S);
  sim.as(S, r, () => {
    tend(S, r); if (S.money < 0 && !rescue(S, r)) { close(S, r); news.push(`${r.firm.name} har gått i konkurs. Spåren är borta, men vägarna ligger kvar och får rivas.`); return; }
    if (S.loan && S.money > 250000) sim.borrow(S, -1);
    if (!r.lines.length && !S.loan) { sim.borrow(S, 1); sim.borrow(S, 1); }
    const shop = trade(S, r); if (shop) news.push(`${r.firm.name} har öppnat ${shop.type === 'butik' ? 'en affär' : 'en bensinstation'} i ${sim.byId(S.towns, shop.town).name}.`);
    const full = count(S, r) >= g.fleet; if (renew(S, r, full)) return; // full vagnpark: då byggs bara järnväg
    if ((full || !expand(S, r)) && S.day >= r.next) { const l = open(S, r, full); r.next = S.day + (l ? g.pause : 12); if (l && r.lines.length === 1) news.push(`${r.firm.name} har öppnat sin första linje, ${l.name}.`); }
  });
  for (const text of news) S.events.push({ type: 'toast', text });
}
const fleet = (S, r) => S.vehicles.filter(v => v.co === r.id);
const count = (S, r) => fleet(S, r).filter(v => v.kind === 'road').length;
const crew = (S, l) => S.vehicles.filter(v => l.cars.includes(v.id));

function tend(S, r) {
  const year = sim.yearOf(S), fresh = r.year !== undefined && r.year !== year; r.year = year;
  for (const l of [...r.lines]) {
    let L = crew(S, l); const [a, b] = l.ends.map(id => sim.byId(S.stations, id));
    if (l.rail) { if (!L.some(v => v.lost)) l.bad = 0; else if ((l.bad = (l.bad || 0) + 1) > 6) { for (const v of L) sim.sellVehicle(S, v); L = []; } }
    else if (L.some(v => v.lost)) { const p = sim.planBuild(S, 'road', a.i, b.i, undefined, false); if (p.ok && p.cost < S.money * 0.5) sim.build(S, 'road', a.i, b.i); else if ((l.bad = (l.bad || 0) + 1) > 6) { for (const v of L) sim.sellVehicle(S, v); L = []; } } else l.bad = 0;
    const jam = l.rail && l.cars.length > 1 && L.find(v => v.since && S.day - v.since > 60); if (jam) { sim.sellVehicle(S, jam); l.single = true; L = crew(S, l); } // tågen kom inte förbi varandra
    if (!l.rail && L.length > 1 && S.day - (l.cut ?? -99) > 24) { // för många fordon: mottagaren är mätt, eller så står de i kö och väntar på last
      const glut = share(S, l) < 0.65, queue = L.filter(v => v.state === 'load' && v.orders[v.cur] === l.ends[0] && v.holds.every(h => h.n < h.cap * 0.2)), idle = !isFolk(l.c) && queue.length > 1 + L.length / 4, v = glut ? L.find(empty) || queue.at(-1) : idle ? queue.at(-1) : null;
      if (v) { sim.sellVehicle(S, v); l.cut = S.day; L = crew(S, l); }
    }
    if (fresh) for (const v of L) if (v.id < r.old && v.lastYear < 0) sim.sellVehicle(S, v); // olönsam hela förra året
    l.cars = crew(S, l).map(v => v.id); if (!l.cars.length) { r.lines = r.lines.filter(q => q !== l); r.dead[l.key] = S.day; if (l.rail) scrap(S, l); for (const id of l.ends) dropStop(S, r, id); }
  }
  if (fresh) { r.old = r.mark; r.mark = S.nextId; }
}
/** River en nedlagd järnväg med depå, så att den inte ligger i vägen. Varje järnväg är ett eget nät. */
function scrap(S, l) { const s = sim.byId(S.stations, l.ends[0]); S.depots = S.depots.filter(d => d.id !== l.depot); if (s) sim.razeTrack(S, s.i); }
/** Tar bort en hållplats som ingen linje använder. Vägen ligger kvar. */
function dropStop(S, r, id) {
  if (r.lines.some(l => l.ends.includes(id)) || !S.stations.some(s => s.id === id)) return;
  S.stations = S.stations.filter(s => s.id !== id); sim.refreshStations(S);
}
/** Tom kassa: låna, och sälj annars det sämsta fordonet. Ger false när inget finns kvar att göra. */
function rescue(S, r) {
  if (S.loan < 400000 && sim.borrow(S, 1).ok) return true;
  const v = fleet(S, r).sort((a, b) => a.lastYear + a.year - b.lastYear - b.year)[0]; if (v) sim.sellVehicle(S, v);
  return !!v || S.money > -50000;
}
/** Lägger ner bolaget. */
export function close(S, r) {
  sim.as(S, r, () => { for (const l of r.lines) if (l.rail) scrap(S, l); for (const o of S.industries.filter(q => q.co === r.id)) sim.sellIndustry(S, o); });
  S.vehicles = S.vehicles.filter(v => v.co !== r.id); S.stations = S.stations.filter(s => s.co !== r.id); S.depots = S.depots.filter(d => d.co !== r.id);
  r.closed = S.day; r.lines = []; sim.refreshStations(S);
}

/** Öppnar en affär eller bensinstation där en linje redan levererar, när orten köper så mycket att den betalar sig. Säljer dem som gått dåligt i ett år. */
export function trade(S, r) {
  for (const o of S.industries.filter(q => q.co === r.id)) if (o.lastYear !== undefined && o.lastYear < PRICE.industry[o.type] * PRICE.industryRun && S.day - o.open > 730) sim.sellIndustry(S, o);
  if (S.day < (r.shop ?? 365)) return null; r.shop = S.day + 60;
  for (const l of r.lines) {
    if (!['mat', 'varor', 'bransle'].includes(l.c)) continue; const type = l.c === 'bransle' ? 'bensin' : 'butik', s = sim.byId(S.stations, l.ends[1]), price = PRICE.industry[type]; if (!s || S.money < price * 2.5) continue;
    const town = sim.byId(S.towns, type === 'butik' ? s.cat.shopTown : s.cat.inds.map(id => sim.byId(S.industries, id)).find(o => o?.type === 'bensin')?.town); if (!town || S.industries.some(o => o.co === r.id && o.type === type && o.town === town.id)) continue;
    const year = sim.demand(S, { type, town: town.id, input: {} }, l.c) * 365 * sim.profitOf(S, l.c) - price * PRICE.industryRun; if (year < price * 0.07) continue;
    const n = S.size, R = radiusOf(s), x0 = s.i % n, y0 = s.i / n | 0, L = []; for (let y = y0 - R; y <= y0 + R; y++) for (let x = x0 - R; x <= x0 + R; x++) if (x > 0 && y > 0 && x < n - 1 && y < n - 1) L.push(y * n + x);
    for (const i of L.sort((a, b) => (S.occ[a] ? 9 : 0) + dist(S, a, s.i) - (S.occ[b] ? 9 : 0) - dist(S, b, s.i) || a - b)) if ((S.occ[i] || !sim.capsRoad(S, i)) && sim.canIndustry(S, type, i).ok) { const o = sim.buildIndustry(S, type, i).industry; o.town = town.id; o.open = S.day; r.shop = S.day + 365; return o; }
  }
  return null;
}

const model = (S, c) => MODELS.filter(m => m.kind === 'road' && m.cargo.includes(c) && m.year <= sim.yearOf(S)).at(-1);
/** Turer per år och fordon på ett avstånd. */
const trips = (m, D) => 365 / (2 * D * 1.15 / (m.kmh / 30) + 7);
const empty = v => v.state === 'move' && !v.svcAt && v.holds.every(h => !h.n);
const waits = (S, l) => { const [a, b] = l.ends.map(id => Object.fromEntries(sim.waitingAt(S, sim.byId(S.stations, id)))[l.c] || 0); return isFolk(l.c) ? Math.min(a, b) : a; };
/** Hur stor del av frakten linjens mottagare betalar just nu. */
const share = (S, l) => (isFolk(l.c) ? 1 : sim.shareAt(S, sim.byId(S.stations, l.ends[1]), l.c));
const gain = (S, m, c, a, b, D, part = 1) => (sim.payment(S, c, 100, a, b, D * 0.7, 'road', part) / 100 - CARGO[c].cost) * m.cap * trips(m, D) * (isFolk(c) ? 1.2 : 1) - sim.runCost(S, m.run);

/** Byter ett gammalt vägfordon mot en nyare modell, när vagnparken är full eller linjen har många. */
function renew(S, r, full) {
  for (const l of r.lines) {
    if (l.rail || S.day - (l.neu ?? -99) < 24) continue; const m = model(S, l.c), L = crew(S, l), v = L.find(q => q.model !== m.id && empty(q)); if (!v || S.money < m.price * 2 || !(full || L.length >= 6 || m.year - sim.modelOf(v.model).year > 7)) continue;
    const [a, b] = l.ends.map(id => sim.byId(S.stations, id)), D = dist(S, a.i, b.i), part = share(S, l), wait = waits(S, l), now = gain(S, sim.modelOf(v.model), l.c, a.i, b.i, D, part), then = gain(S, m, l.c, a.i, b.i, D, part); if (wait < m.cap || then < now * 1.3 || then < m.price * 0.25) continue;
    const q = sim.buyVehicle(S, m.id, [l.c], l.ends, !isFolk(l.c)); if (!q.ok) continue; sim.sellVehicle(S, v); l.cars = [...l.cars.filter(id => id !== v.id), q.vehicle.id]; l.neu = S.day; return true;
  }
  return false;
}
/** Bygger ett mötesspår mitt på banan och köper ett tåg till, när det väntar mer än det första hinner hämta. */
function second(S, l) {
  if (l.single || l.cars.length !== 1 || S.day - l.grew < 200) return; const v = crew(S, l)[0]; if (!v || v.refit || v.lost || v.cargos.length < sim.wagonLimit(S, v) || share(S, l) < 0.8) return;
  const load = v.cargos.length * WAGON.cap(l.c), [a, b] = l.ends.map(id => sim.byId(S.stations, id)); if (waits(S, l) < load * 1.5 || v.lastYear < v.price * 0.3 || S.money < v.price * 1.5) return;
  const P = sim.findPath(S, 'rail', a.i, b.i), mid = P ? P.length >> 1 : 0, len = 5 + Math.ceil(v.cargos.length * 0.7); l.single = true; if (!P) return; // ett försök per bana
  for (const off of [0, 4, -4, 8, -8]) {
    const x = P[mid + off - len], y = P[mid + off + len]; if (x === undefined || y === undefined) continue; const p = sim.planSiding(S, x, y); if (!p.ok || p.wagons < v.cargos.length || p.cost + v.price * 1.2 > S.money) continue;
    if (!sim.buildSiding(S, x, y).ok) continue; const q = sim.buyVehicle(S, v.model, v.cargos, l.ends, v.full); if (q.ok) { l.cars.push(q.vehicle.id); l.grew = S.day; } return;
  }
}

/** Köper ett fordon till linjen där det väntar mest i förhållande till vad den redan hämtar. */
function expand(S, r) {
  for (const l of [...r.lines].sort((a, b) => a.cars.length - b.cars.length)) {
    if (l.rail) { longer(S, l); second(S, l); continue; }
    if (S.day - (l.grew ?? -99) < 50 || S.day - (l.cut ?? -999) < 150 || share(S, l) < 0.9 || l.cars.length >= 12) continue;
    const [a, b] = l.ends.map(id => sim.byId(S.stations, id)), L = crew(S, l), m = model(S, l.c), there = s => Object.fromEntries(sim.waitingAt(S, s))[l.c] || 0, wait = isFolk(l.c) ? Math.min(there(a), there(b)) : there(a);
    if (wait < m.cap * 2 || (isFolk(l.c) && l.cars.length >= 6) || L.some(v => v.lost) || L.filter(v => v.state === 'load').length > 1 + L.length / 3 || gain(S, m, l.c, a.i, b.i, dist(S, a.i, b.i), share(S, l)) < m.price * 0.25) continue;
    if (S.money < m.price * 1.4 + m.cap * CARGO[l.c].cost) continue;
    const v = sim.buyVehicle(S, m.id, [l.c], l.ends, !isFolk(l.c)); if (v.ok) { l.cars.push(v.vehicle.id); l.grew = S.day; return true; }
  }
  return false;
}

/** Fler vagnar på tåget när det väntar mer än det hinner hämta. */
function longer(S, l) {
  const [a, b] = l.ends.map(id => sim.byId(S.stations, id)), v = crew(S, l)[0]; if (!v || v.refit || v.lost || l.cars.length > 1 || S.day - l.grew < 150 || share(S, l) < 0.7) return;
  const there = s => Object.fromEntries(sim.waitingAt(S, s))[l.c] || 0, wait = isFolk(l.c) ? Math.min(there(a), there(b)) : there(a), more = Math.min(sim.wagonLimit(S, v) - v.cargos.length, Math.floor(wait / WAGON.cap(l.c)) - v.cargos.length);
  if (more > 0 && S.money > more * WAGON.price * 2 && sim.setWagons(S, v, [...v.cargos, ...Array(more).fill(l.c)]).ok) l.grew = S.day;
}

/** Alla tänkbara linjer, den som väntas betala sig snabbast först. */
export function ideas(S, r) {
  const out = [], home = sim.byId(S.towns, r.home) || S.towns[0], like = c => (r.style === 'allt' ? 1 : (r.style === 'folk') === isFolk(c) ? 1.5 : 0.6);
  const hunt = r.lines.length < 3 ? 0 : grit(S).hunt, prey = new Set(); // orter och industrier på spelarens bästa linjer
  if (hunt) for (const v of S.vehicles.filter(v => !v.co && v.lastYear > v.price * 0.4).sort((a, b) => b.lastYear - a.lastYear).slice(0, 12)) for (const id of v.orders) { const s = sim.byId(S.stations, id); if (!s) continue; if (v.cargos.some(isFolk) && s.cat.towns[0]) prey.add(s.cat.towns[0].id); for (const q of s.cat.inds) prey.add(q); }
  const lure = (a, b) => 1 + hunt * ((prey.has(a.id) ? 1 : 0) + (prey.has(b.id) ? 0.5 : 0));
  // Vad mottagaren väntas betala: mindre när lagret redan är stort, och när den står still med fullt lager
  const pays = (b, c) => (b.houses ? 1 : Math.min(sim.appetite(b, c), sim.stuck(b) ? 0.6 : 1)), feeds = a => (r.lines.some(l => l.key.split('-')[1] === String(a.id)) ? 1.6 : 1);
  const taken = a => S.stations.some(s => (s.co || 0) !== r.id && s.cat.inds.includes(a.id));
  const add = (a, b, c, have) => {
    const key = `${a.id}-${b.id}-${c}`, i = at(S, a), j = at(S, b), D = dist(S, i, j); if (D < 7 || D > 55 || r.lines.some(l => l.key === key) || S.day - (r.dead[key] ?? -1e9) < 1500) return;
    const m = model(S, c), each = m.cap * trips(m, D), n = Math.max(1, Math.min(4, Math.floor(have / each))); if (have < each * 0.6) return;
    const per = gain(S, m, c, i, j, D, pays(b, c)); if (per <= 0) return;
    const tot = sim.buildCost(S, D * 1.3 * PRICE.road * 1.35) + 2 * PRICE.station.road + n * (m.price + m.cap * CARGO[c].cost), near = 1 + 0.8 * Math.exp(-Math.min(dist(S, i, at(S, home)), dist(S, j, at(S, home))) / 18);
    out.push({ key, a, b, c, m, n, tot, score: per * n / tot * near * like(c) * lure(a, b) * feeds(a) / (1 + 0.6 * r.lines.filter(l => l.c === c).length), roi: per * n / tot });
  };
  // Ett tåg per järnväg, med så många vagnar som godset räcker till
  const rail = (a, b, c, all) => {
    const have = all * (isFolk(c) ? 0.4 : INDUSTRY[a.type].out ? 1 : 0.5); // förädlade varor och resande kommer ojämnt
    const key = `${a.id}-${b.id}-${c}-sp`, i = at(S, a), j = at(S, b), D = dist(S, i, j); if (D < 28 || D > 75 || r.lines.some(l => l.key.startsWith(`${a.id}-${b.id}-${c}`)) || S.day - (r.dead[key] ?? -1e9) < 1500) return;
    for (const m of MODELS) if (m.kind === 'rail' && m.year <= sim.yearOf(S)) {
      const t = 365 / (2 * D * 1.15 / (m.kmh / 30) + 12), cap = WAGON.cap(c), w = Math.min(m.wagons, Math.ceil(have / t / cap)), moved = Math.min(have, w * cap * t); if (moved < 2 * cap * t) continue;
      const len = Math.ceil(w / TILE_WAGONS), per = (sim.payment(S, c, 100, i, j, D * 0.7, 'rail', pays(b, c)) / 100 - (CARGO[c].cost || 0)) * moved * (isFolk(c) ? 1.8 : 1) - sim.runCost(S, m.run + WAGON.run * w) - D * 1.2 * PRICE.upkeep.rail - 2 * (PRICE.upkeep.stationRail + PRICE.upkeep.platform * len) - PRICE.upkeep.depot.rail; if (per <= 0) continue;
      const tot = sim.buildCost(S, D * 1.25 * PRICE.rail * 1.35) + 2 * (PRICE.station.rail + PRICE.platform * len) + PRICE.depot.rail + m.price + w * (WAGON.price + cap * (CARGO[c].cost || 0));
      const near = 1 + 0.8 * Math.exp(-Math.min(dist(S, i, at(S, home)), dist(S, j, at(S, home))) / 18);
      out.push({ key, a, b, c, m, w, len, rail: true, tot, score: per / tot * near * like(c) * lure(a, b) * feeds(a) * 1.5, roi: per / tot });
    }
  };
  for (const a of S.industries) if (!a.own && !isOutlet(a)) {
    const D = INDUSTRY[a.type], c = D.out || Object.keys(D.recipe.out)[0], made = D.out ? a.prod : Math.max(a.last.made, sim.potential(a)), left = (Math.max(0, made - a.last.moved) + (hunt && taken(a) ? Math.min(made, a.last.moved) * hunt : 0)) * 12 * 0.9;
    for (const b of S.industries) if (!b.own && b.type !== 'butik' && INDUSTRY[b.type].recipe?.in[c]) { add(a, b, c, left); rail(a, b, c, left); }
    if (c === 'mat' || c === 'varor') for (const t of S.towns) if (sim.shopsOf(t)) { add(a, t, c, left); rail(a, t, c, left); }
  }
  const stops = t => S.stations.filter(s => s.cat.towns.some(q => q.id === t.id)).length, big = S.towns.filter(t => t.pop > 90).map(t => [t, 1 + stops(t) * 0.4]);
  big.forEach(([a, p], k) => { for (const [b, q] of big.slice(k + 1)) for (const c of ['pass', 'post']) { const have = Math.min(a.pop / p, b.pop / q) * TRIPS[c] * 365 * 0.6; add(a, b, c, have); if (c === 'pass') rail(a, b, c, have); } });
  return out.sort((x, y) => y.score - x.score);
}
/** En hållplats för godset vid en ort eller industri: en egen som redan finns, eller den bästa lediga rutan. */
function stopSpot(S, r, o, c, take, toward) {
  const works = cat => (take ? cat.accept : cat.supply).includes(c), n = S.size, town = !!o.houses;
  const hit = cat => (town ? cat.towns.some(t => t.id === o.id) : cat.inds.includes(o.id)) && works(cat);
  const old = S.stations.find(s => s.co === r.id && hit(s.cat) && fleet(S, r).filter(v => v.orders.includes(s.id)).length < 8); if (old) return { station: old };
  const e = town ? 0 : sizeOfIndustry(o) - 1, R = RADIUS.road[0], L = [];
  if (town) L.push(...o.roads); else for (let y = o.y - R; y <= o.y + e + R; y++) for (let x = o.x - R; x <= o.x + e + R; x++) if (x > 0 && y > 0 && x < n - 1 && y < n - 1) L.push(y * n + x);
  const folk = i => o.houses.reduce((a, h) => a + (Math.max(Math.abs(h.i % n - i % n), Math.abs((h.i / n | 0) - (i / n | 0))) <= R ? HOUSE_POP[h.l] : 0), 0);
  const good = L.filter(i => !S.rail[i] && !(S.own[i] === 1 && (S.who[i] & 3) !== r.id) && ![7, 11, 13, 14, 15].includes(S.road[i]) && (S.road[i] || !sim.capsRoad(S, i)) && sim.canStation(S, 'road', i).ok);
  const score = new Map(good.map(i => [i, town ? -folk(i) : dist(S, i, toward) + (S.road[i] ? -2 : 0)]));
  for (const i of good.sort((a, b) => score.get(a) - score.get(b)).slice(0, 25)) if (hit(sim.catchment(S, 'road', i))) return { i };
  return null;
}
/** Öppnar den bästa linjen som bolaget har råd med. Försöker med högst två per gång, så att spelet inte hackar. */
function open(S, r, railOnly = false) {
  let tries = 0;
  for (const q of ideas(S, r)) {
    if (q.roi < 0.12 || (railOnly && !q.rail)) continue; if (q.rail) { if (q.roi < 0.17 || r.lines.length < 3) continue; const need = q.tot * 1.15; if (S.money + Math.max(0, 300000 - S.loan) < need) continue; if (tries++ > 1) return null; while (S.money < need && sim.borrow(S, 1).ok); const l = startRail(S, r, q); if (l) return l; r.dead[q.key] = S.day; continue; }
    if (q.tot * 1.15 + (r.lines.length ? 0 : PRICE.depot.road) > S.money) continue; if (tries++ > 1) return null;
    const l = start(S, r, q); if (l) return l; r.dead[q.key] = S.day;
  }
  return null;
}
function start(S, r, q) {
  const A = stopSpot(S, r, q.a, q.c, false, at(S, q.b)), B = A && stopSpot(S, r, q.b, q.c, true, at(S, q.a)); if (!A || !B) return null;
  const a = A.station?.i ?? A.i, b = B.station?.i ?? B.i; if (a === b) return null;
  const p = sim.planBuild(S, 'road', a, b, undefined, false); if (!p.ok || p.cost + 2 * PRICE.station.road + q.m.price * 1.3 + (r.lines.length ? 0 : PRICE.depot.road) > S.money || p.cost > q.tot * 1.5) return null;
  const made = [], stop = X => { if (X.station) return X.station; const s = sim.placeStation(S, 'road', X.i); if (s.ok) made.push(s.station.id); return s.station; };
  const s = stop(A), t = s && stop(B), ends = s && t && [s.id, t.id], undo = () => { for (const id of made) dropStop(S, r, id); return null; };
  if (!ends || !sim.build(S, 'road', a, b).ok || !garage(S, ends)) return undo();
  const l = { key: q.key, c: q.c, ends, cars: [], name: `${s.name} – ${t.name}`, grew: S.day };
  for (let k = 0; k < q.n; k++) { const v = sim.buyVehicle(S, q.m.id, [q.c], ends, !isFolk(q.c)); if (!v.ok) break; l.cars.push(v.vehicle.id); }
  if (!l.cars.length) return undo(); r.lines.push(l); return l;
}
/** Ser till att linjen når en depå. */
function garage(S, ends) {
  if (!sim.depotFault(S, 'road', ends)) return true;
  const n = S.size, s = sim.byId(S.stations, ends[0]), x0 = s.i % n, y0 = s.i / n | 0; let tries = 0;
  for (let k = 1; k < 8; k++) for (let y = y0 - k; y <= y0 + k; y++) for (let x = x0 - k; x <= x0 + k; x++) {
    const i = y * n + x; if (Math.max(Math.abs(x - x0), Math.abs(y - y0)) !== k || x < 1 || y < 1 || x >= n - 1 || y >= n - 1 || S.road[i] || S.rail[i] || sim.capsRoad(S, i) || !sim.canDepot(S, 'road', i).ok) continue;
    if (![0, 1, 2, 3].some(d => { const q = neighbor(S, i, d); return q >= 0 && S.road[q] && !S.rail[q]; }) && k < 5) continue; // helst intill en väg
    const p = sim.planBuild(S, 'road', i, s.i, undefined, false); if (!p.ok || p.cost > 30000) { if (++tries > 5) return false; continue; }
    if (!sim.placeDepot(S, 'road', i).ok) return false; sim.build(S, 'road', i, s.i); return !sim.depotFault(S, 'road', ends);
  }
  return false;
}

// --- Järnväg. Varje linje blir ett eget nät med två stationer, en depå och ett tåg. ---
/** En fri plats för en perrong som når orten eller industrin, så nära den andra änden som möjligt. */
function railSpot(S, r, o, c, take, toward, len) {
  const n = S.size, town = !!o.houses, e = town ? 0 : sizeOfIndustry(o) - 1, R = RADIUS.rail[0] + (town ? 4 : 0), L = [];
  for (let y = o.y - R; y <= o.y + e + R; y++) for (let x = o.x - R; x <= o.x + e + R; x++) if (x > 3 && y > 3 && x < n - 4 && y < n - 4) L.push(y * n + x);
  const dx = Math.abs(toward % n - o.x), dy = Math.abs((toward / n | 0) - o.y), dirs = dx > dy ? [1, 0] : [0, 1], lone = i => !S.rail[i] && !S.road[i] && [0, 1, 2, 3].every(d => !S.rail[neighbor(S, i, d)]);
  let tries = 0; for (const i of L.filter(lone).sort((p, q) => dist(S, p, toward) - dist(S, q, toward))) for (const dir of dirs) {
    const p = sim.canStation(S, 'rail', i, { len, dir }); if (!p.ok || !p.tiles.every(lone) || p.tiles.some(q => sim.capsRoad(S, q))) continue; if (++tries > 30) return null;
    const cat = sim.catchment(S, 'rail', i, 1, p.tiles); if ((town ? cat.towns.some(t => t.id === o.id && t.n >= 4) : cat.inds.includes(o.id)) && (take ? cat.accept : cat.supply).includes(c)) return { i, dir, tiles: p.tiles };
  }
  return null;
}
/** Rutor som ett nytt spår håller sig ifrån: egna andra järnvägar och platserna närmast andras stationer och depåer. */
function keepOff(S, r) {
  const out = new Set(); for (let i = 0; i < S.rail.length; i++) if (S.rail[i] && (sim.railCo(S, i, 0) === r.id || sim.railCo(S, i, 1) === r.id)) { out.add(i); }
  for (const s of [...S.stations, ...S.depots]) if (s.co !== r.id) for (const i of sim.tilesOf(s)) for (let d = 0; d < 4; d++) { const q = neighbor(S, i, d); if (q >= 0) out.add(q); }
  return out;
}
function startRail(S, r, q) {
  const A = railSpot(S, r, q.a, q.c, false, at(S, q.b), q.len), B = A && railSpot(S, r, q.b, q.c, true, at(S, q.a), q.len); if (!B || A.tiles.some(i => B.tiles.includes(i))) return null;
  const off = keepOff(S, r); for (const i of [...A.tiles, ...B.tiles]) off.delete(i);
  const p = sim.planBuild(S, 'rail', A.i, B.i, off, false); if (!p.ok || p.cost > q.tot || p.cost + 2 * (PRICE.station.rail + PRICE.platform * q.len) + PRICE.depot.rail + (q.m.price + q.w * WAGON.price) * 1.1 > S.money) return null;
  const st = [A, B].map(X => sim.placeStation(S, 'rail', X.i, { len: q.len, dir: X.dir })), ends = st.map(s => s.station?.id), l = { key: q.key, c: q.c, ends, cars: [], rail: true, grew: S.day, hope: Math.round(q.roi * q.tot) };
  const undo = () => { scrap(S, l); S.stations = S.stations.filter(s => !ends.includes(s.id)); sim.refreshStations(S); return null; };
  if (st.some(s => !s.ok)) return undo();
  const b = sim.build(S, 'rail', A.i, B.i, off); if (!b.ok) return undo();
  l.depot = shed(S, b.tiles, ends); if (!l.depot) return undo();
  const v = sim.buyVehicle(S, q.m.id, Array(q.w).fill(q.c), ends, !isFolk(q.c)); if (!v.ok) return undo();
  l.cars.push(v.vehicle.id); l.name = `${st[0].station.name} – ${st[1].station.name}`; r.lines.push(l); return l;
}
/** Bygger en tågdepå intill spåret, eller på det när det inte finns plats bredvid. */
function shed(S, tiles, ends) {
  const on = new Set(tiles), line = tiles.filter(i => !sim.stationAt(S, i) && !S.road[i] && !S.cross[i]), side = [];
  for (const i of line.slice(1, -1)) for (let d = 0; d < 4; d++) { const q = neighbor(S, i, d); if (q < 0 || S.rail[q] || S.road[q] || sim.capsRoad(S, q)) continue; if ([0, 1, 2, 3].filter(e => { const z = neighbor(S, q, e); return z >= 0 && S.rail[z]; }).every(e => on.has(neighbor(S, q, e)))) side.push(q); }
  for (const i of [...side.slice(0, 25), ...line.slice(1, -1).slice(0, 25)]) if (sim.canDepot(S, 'rail', i).ok) { const d = sim.placeDepot(S, 'rail', i); if (!d.ok) return 0; if (!sim.depotFault(S, 'rail', ends)) return d.depot.id; S.depots = S.depots.filter(x => x !== d.depot); if (!on.has(i)) sim.razeRail(S, i); }
  return 0;
}
