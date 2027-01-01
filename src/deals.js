// Kontrakt: leverera en viss mängd gods, resande eller post mellan två platser inom en viss tid och få en bonus utöver frakten.
import { isOutlet, CARGO, INDUSTRY, TRIPS, LINK_RADIUS, sizeOfIndustry } from './data.js';
import { hashSeed, rand, randInt } from './rng.js';
import * as sim from './sim.js';

export const DEALS = { offers: 3, active: 3, chance: 0.65, open: 120, near: 12, far: 70, bonus: [0.6, 1.1], min: 10000 };
const isFolk = c => c === 'pass' || c === 'post';
export const placeOf = (S, id) => sim.byId(S.towns, id) || sim.byId(S.industries, id);
const span = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const tile = (S, o) => o.y * S.size + o.x;
const nice = n => { const k = n < 100 ? 10 : n < 500 ? 25 : 50; return Math.max(k, Math.round(n / k) * k); };

/** Allt som går att skriva kontrakt på just nu: gods från en källa till en mottagare, eller resande och post mellan två orter. month är vad som finns att köra per månad. */
function trades(S) {
  const out = [], add = (a, b, c, month) => { const D = span(a, b); if (D >= DEALS.near && D <= DEALS.far && month >= 8) out.push({ a, b, c, month, D }); };
  for (const a of S.industries) if (!isOutlet(a)) {
    const D = INDUSTRY[a.type], c = D.out || Object.keys(D.recipe.out)[0], month = D.out ? a.prod : Math.max(a.last.made || 0, sim.potential(a));
    if (c === 'mat' || c === 'varor') { for (const t of S.towns) if (sim.shopsOf(t)) add(a, t, c, month); } else for (const b of S.industries) if (INDUSTRY[b.type].recipe?.in[c]) add(a, b, c, month);
  }
  const big = S.towns.filter(t => t.pop >= 150); for (const a of big) for (const b of big) if (a !== b) for (const c of ['pass', 'post']) add(a, b, c, Math.min(a.pop, b.pop) * TRIPS[c] * 30 * 0.5);
  return out;
}
/** Nya erbjudanden varje månad. Egen slumpserie, så att kartan utvecklas likadant med och utan kontrakt. */
export function offer(S) {
  S.deals ??= []; S.dealRnd ??= { rs: hashSeed(S.seed + '/kontrakt') }; const R = S.dealRnd;
  S.deals = S.deals.filter(d => placeOf(S, d.a) && placeOf(S, d.b) && (d.on || S.day < d.until));
  if (S.deals.filter(d => !d.on).length >= DEALS.offers || rand(R) > DEALS.chance) return;
  const L = trades(S).filter(t => !S.deals.some(d => d.c === t.c && d.a === t.a.id)); if (!L.length) return;
  const kinds = [...new Set(L.map(t => t.c))], c = kinds[randInt(R, kinds.length)], M = L.filter(t => t.c === c), home = S.stations.filter(s => !s.co); // ett godsslag i taget, annars vinner de vanligaste
  const close = o => home.some(s => Math.hypot(s.i % S.size - o.x, (s.i / S.size | 0) - o.y) < 25), score = t => (close(t.a) || close(t.b) ? 0 : 1) + rand(R) * 1.6, t = M.map(q => [score(q), q]).sort((x, y) => x[0] - y[0])[0][1]; // helst nära spelarens trafik
  const months = 4 + randInt(R, 5), n = nice(t.month * months * 0.5), [lo, hi] = DEALS.bonus, goods = n * CARGO[c].cost;
  const bonus = Math.max(DEALS.min, Math.round((sim.payment(S, c, n, tile(S, t.a), tile(S, t.b), 0) - goods) * (lo + rand(R) * (hi - lo)) / 1000) * 1000);
  const d = { id: S.nextId++, c, a: t.a.id, b: t.b.id, n, got: 0, bonus, days: Math.round((240 + months * 30 + t.D * 2) / 30) * 30, until: S.day + DEALS.open }; S.deals.push(d);
  S.events.push({ type: 'toast', text: `Nytt kontrakt: ${sentence(S, d)}. Bonus ${bonus.toLocaleString('sv-SE')} kr.` }); return d;
}
export const sentence = (S, d) => `${d.n.toLocaleString('sv-SE')} ${CARGO[d.c].unit} ${CARGO[d.c].name.toLowerCase()} från ${placeOf(S, d.a)?.name} till ${placeOf(S, d.b)?.name}`;
export function accept(S, id) {
  const d = sim.byId(S.deals || [], id); if (!d || d.on) return { ok: false, msg: 'Kontraktet finns inte kvar.' };
  if (S.deals.filter(q => q.on).length >= DEALS.active) return { ok: false, msg: `Du kan ha högst ${DEALS.active} kontrakt samtidigt.` };
  d.on = true; d.until = S.day + d.days; return { ok: true, deal: d };
}
export function drop(S, id) { S.deals = S.deals.filter(d => d.id !== id); return { ok: true }; }

/** Räknar en leverans till spelarens kontrakt. Godset ska vara hämtat vid kontraktets start, även om det lastats om på vägen. */
export function deliver(S, h, s, n) {
  for (const d of S.deals || []) {
    if (!d.on || d.c !== h.c) continue; const a = placeOf(S, d.a), b = placeOf(S, d.b); if (!a || !b) continue;
    const town = !!b.houses, to = town ? s.cat.towns.some(t => t.id === b.id) : s.cat.inds.includes(b.id); if (!to) continue;
    const src = sim.byId(S.stations, h.src), from = src && (a.houses ? src.cat.towns.some(t => t.id === a.id) : src.cat.inds.includes(a.id)), e = a.houses ? 0 : (sizeOfIndustry(a) - 1) / 2;
    if (!from && !(h.lot && Math.hypot(h.from % S.size - a.x - e, (h.from / S.size | 0) - a.y - e) <= 9 + LINK_RADIUS)) continue;
    d.got = Math.min(d.n, d.got + n); if (d.got < d.n) return;
    drop(S, d.id); sim.book(S, 'bonus', d.bonus); S.flags.deals = (S.flags.deals || 0) + 1; S.events.push({ type: 'toast', good: true, text: `Kontraktet är klart! Bonusen för ${CARGO[d.c].name.toLowerCase()} till ${b.name} blev ${d.bonus.toLocaleString('sv-SE')} kr.` }); return;
  }
}
/** Kontrakt som inte hanns med faller bort. Körs varje dag. */
export function expire(S) {
  if (!S.deals?.some(d => d.on && S.day > d.until)) return;
  for (const d of S.deals) if (d.on && S.day > d.until) S.events.push({ type: 'toast', text: `Kontraktet på ${CARGO[d.c].name.toLowerCase()} till ${placeOf(S, d.b)?.name || 'mottagaren'} gick ut. Det blev ${d.got.toLocaleString('sv-SE')} av ${d.n.toLocaleString('sv-SE')} ${CARGO[d.c].unit}.` });
  S.deals = S.deals.filter(d => !d.on || S.day <= d.until);
}
