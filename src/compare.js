// Jämförelsen mellan bolagen: linjediagram och tabell över år och kvartal.
const NS = 'http://www.w3.org/2000/svg', W = 340, H = 190, L = 46, R = 12, T = 10, B = 24, DASH = ['', '7 4', '2 4', '10 3 2 3'];
const YEAR = 365.25, full = n => Math.round(n).toLocaleString('sv-SE');
const short = n => { const a = Math.abs(n); return a >= 1e6 ? (n / 1e6).toLocaleString('sv-SE', { maximumFractionDigits: 1 }) + ' mn' : a >= 1e4 ? full(n / 1000) + ' tkr' : full(n); };
const OPS = ['frakt', 'handel', 'bonus', 'inkop', 'drift', 'service', 'underhall', 'ranta'];
export const income = l => (l.frakt || 0) + (l.handel || 0) + (l.bonus || 0);
/** Årets resultat före byggen och fordonsköp. */
export const earned = l => OPS.reduce((a, k) => a + (l[k] || 0), 0);

/** Serier för varje mått: punkter [år som decimaltal, värde] per bolag. Bokföringen ger hela år, kvartalsloggen resten. */
export function series(S, now, worth) {
  const cos = [{ id: 0, firm: S.firm, ledger: S.ledger }, ...S.rivals], log = S.log || [], y0 = 1950, t = d => y0 + d / YEAR;
  const year = f => cos.map(c => c.ledger.slice(0, c.closed ? undefined : -1).filter(l => Object.keys(l).length > 1).map(l => [l.year, f(l)]));
  const quarter = k => cos.map(c => { const P = log.filter(e => e.v[c.id]).map(e => [t(e.d), e.v[c.id][k]]); if (!c.closed) { const v = now(c.id, worth)[k]; if (P.length && t(S.day) - P.at(-1)[0] < 0.02) P.pop(); P.push([t(S.day), v]); } return P; });
  return { cos, sets: [
    { id: 'worth', name: 'Bolagsvärde', unit: 'kr', data: quarter(0) }, { id: 'income', name: 'Intäkter per år', unit: 'kr', annual: true, data: year(income) },
    { id: 'earned', name: 'Resultat per år, före investeringar', unit: 'kr', annual: true, data: year(earned) }, { id: 'margin', name: 'Marginal per år', unit: '%', annual: true, data: year(l => (income(l) > 0 ? earned(l) / income(l) * 100 : 0)) },
    { id: 'fleet', name: 'Fordon', unit: 'st', data: quarter(1) }, { id: 'tons', name: 'Levererat totalt', unit: 'enheter', data: quarter(2) },
  ] };
}
/** Jämna steg på axeln. */
export function ticks(lo, hi, n = 4) { const raw = (hi - lo) / n || 1, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].map(k => k * p).find(s => s >= raw), a = Math.floor(lo / step) * step, out = []; for (let v = a; v < hi + step * 0.999; v += step) out.push(Math.round(v * 1e6) / 1e6); return out; }
const el = (n, at, text) => { const e = document.createElementNS(NS, n); for (const k in at) e.setAttribute(k, at[k]); if (text !== undefined) e.textContent = text; return e; };
const html = (n, cls, text) => { const e = document.createElement(n); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const swatch = (c, k) => { const s = el('svg', { viewBox: '0 0 26 8', width: 26, height: 8, 'aria-hidden': 'true' }); s.append(el('path', { d: 'M1 4h24', stroke: c, 'stroke-width': 2.5, 'stroke-dasharray': DASH[k] })); return s; };
const when = (x, annual) => { if (annual) return String(x); const q = Math.floor((x % 1) * 12 + 0.01); return `${['januari', 'februari', 'mars', 'april', 'maj', 'juni', 'juli', 'augusti', 'september', 'oktober', 'november', 'december'][q]} ${Math.floor(x)}`; };

function chart(set, cos, from) {
  const box = html('figure', 'chart'), cap = html('figcaption', '', set.name); box.append(cap); const data = set.data.map(P => P.filter(p => p[0] >= from)), all = data.flat();
  if (all.length < 2 || new Set(all.map(p => p[0])).size < 2) { box.append(html('p', 'mute', set.annual ? 'Visas när två hela år har gått.' : 'Visas när fler kvartal har sparats.')); return box; }
  const xs = [...new Set(all.map(p => p[0]))].sort((a, b) => a - b), x0 = xs[0], x1 = xs.at(-1), ys = all.map(p => p[1]), Y = ticks(Math.min(0, ...ys), Math.max(1, ...ys)), lo = Y[0], hi = Y.at(-1);
  const X = x => L + (x - x0) / (x1 - x0) * (W - L - R), V = y => T + (hi - y) / (hi - lo) * (H - T - B), fmt = n => (set.unit === '%' ? full(n) + ' %' : set.unit === 'kr' ? short(n) : full(n));
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', tabindex: 0, 'aria-label': `${set.name}. Värdena finns i tabellen nedanför.` });
  for (const y of Y) svg.append(el('path', { d: `M${L} ${V(y)}H${W - R}`, class: y === 0 ? 'axis' : 'grid' }), el('text', { x: L - 6, y: V(y) + 3.5, 'text-anchor': 'end' }, fmt(y)));
  const span = x1 - x0, step = Math.max(1, Math.ceil(span / 6)); let any = 0; for (let y = Math.ceil(x0 - 0.001); y <= x1 + 0.001; y += step) { { const x = X(Math.max(x0, y)); svg.append(el('text', { x, y: H - 7, 'text-anchor': x > W - 18 ? 'end' : 'middle' }, y)); } any++; } if (!any) svg.append(el('text', { x: X(x0), y: H - 7 }, Math.floor(x0)));
  const line = el('path', { class: 'cross', d: '' }); svg.append(line);
  const order = cos.map((_, k) => k).reverse(), dots = []; // det egna bolaget överst
  for (const k of order) { const P = data[k]; if (!P.length) continue; svg.append(el('path', { d: P.map((p, i) => `${i ? 'L' : 'M'}${X(p[0]).toFixed(1)} ${V(p[1]).toFixed(1)}`).join(''), fill: 'none', stroke: cos[k].firm.color, 'stroke-width': k ? 2 : 2.8, 'stroke-dasharray': DASH[k], 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })); const c = el('circle', { r: 4, fill: cos[k].firm.color, class: 'pt' }); dots[k] = c; svg.append(c); const e = P.at(-1); c.setAttribute('cx', X(e[0])); c.setAttribute('cy', V(e[1])); }
  const tip = html('div', 'tip'); tip.hidden = true; let at = xs.length - 1;
  const point = i => {
    at = Math.max(0, Math.min(xs.length - 1, i)); const x = xs[at]; line.setAttribute('d', `M${X(x)} ${T}V${H - B}`); tip.replaceChildren(html('b', '', when(x, set.annual)));
    cos.map((c, k) => [c, k, data[k].find(p => p[0] === x)]).filter(q => q[2]).sort((a, b) => b[2][1] - a[2][1]).forEach(([c, k, p]) => { dots[k].setAttribute('cx', X(x)); dots[k].setAttribute('cy', V(p[1])); const r = html('div'); r.append(swatch(c.firm.color, k), html('strong', '', `${full(p[1])} ${set.unit}`), html('span', 'mute', c.firm.name)); tip.append(r); });
    tip.hidden = false; const f = X(x) / W; tip.style.left = f < 0.5 ? `${f * 100 + 3}%` : 'auto'; tip.style.right = f < 0.5 ? 'auto' : `${(1 - f) * 100 + 3}%`;
  };
  const leave = () => { tip.hidden = true; line.setAttribute('d', ''); data.forEach((P, k) => { if (P.length) { dots[k].setAttribute('cx', X(P.at(-1)[0])); dots[k].setAttribute('cy', V(P.at(-1)[1])); } }); };
  const move = e => { const r = svg.getBoundingClientRect(), x = x0 + ((e.clientX - r.left) / r.width * W - L) / (W - L - R) * (x1 - x0); point(xs.reduce((b, q, i) => (Math.abs(q - x) < Math.abs(xs[b] - x) ? i : b), 0)); };
  svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move); svg.addEventListener('pointerleave', leave); svg.addEventListener('focus', () => { if (tip.hidden) point(at); }); svg.addEventListener('blur', leave);
  svg.addEventListener('keydown', e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); point(at + d); } });
  const plot = html('div', 'plot'); plot.append(svg, tip); box.append(plot); return box;
}
function table(sets, cos, from) {
  const t = html('table'), years = [...new Set(sets.flatMap(s => s.data.flat().map(p => Math.floor(p[0]))))].filter(y => y >= Math.floor(from)).sort((a, b) => b - a), head = html('tr'); for (const h of ['År', 'Bolag', ...sets.map(s => s.short)]) head.append(html('th', '', h)); t.append(head);
  for (const y of years) cos.forEach((c, k) => { const V = sets.map(s => s.data[k].findLast(p => Math.floor(p[0]) === y)?.[1]); if (V.every(v => v === undefined)) return; const r = html('tr', k ? '' : 'mine'); r.append(html('td', '', y), html('td', '', c.firm.name), ...V.map((v, q) => html('td', '', v === undefined ? '–' : full(v) + (sets[q].unit === '%' ? ' %' : '')))); t.append(r); });
  return t;
}
let range = 0;
/** Ritar jämförelsen i elementet. */
export function drawCompare(root, S, now, worth) {
  const { cos, sets } = series(S, now, worth), last = 1950 + S.day / YEAR, short2 = { worth: 'Värde', income: 'Intäkter', earned: 'Resultat', margin: 'Marginal', fleet: 'Fordon', tons: 'Levererat' }; for (const s of sets) s.short = short2[s.id];
  const draw = () => {
    const from = range ? last - range : 0, bar = html('div', 'cmpbar'), seg = html('div', 'speed seg'); seg.setAttribute('role', 'group'); seg.setAttribute('aria-label', 'Tidsperiod');
    for (const [n, name] of [[0, 'Hela spelet'], [10, '10 år'], [5, '5 år']]) { const b = html('button', range === n ? 'on' : '', name); b.setAttribute('aria-pressed', range === n); b.onclick = () => { range = n; draw(); root.querySelector('.seg .on').focus(); }; seg.append(b); }
    const key = html('div', 'legend'); cos.forEach((c, k) => { const s = html('span'); s.append(swatch(c.firm.color, k), document.createTextNode(c.firm.name + (c.closed ? ' (i konkurs)' : ''))); key.append(s); }); bar.append(seg, key);
    const grid = html('div', 'charts'); for (const s of sets) grid.append(chart(s, cos, from));
    const more = html('details'), wrap = html('div', 'scroll'); more.open = !!root.querySelector('details')?.open; more.append(html('summary', '', 'Visa som tabell, år för år')); wrap.append(table(sets, cos, from)); more.append(wrap);
    const first = S.log?.[0]?.d, late = first > 200 ? html('p', 'mute', `Bolagsvärde, fordon och levererat började sparas i ${when(1950 + first / YEAR)}. Äldre uppgifter finns inte.`) : ''; root.replaceChildren(bar, grid, late, more);
  }; draw();
}
