// Fordonen: ritas i detalj en gång per riktning och färg och sparas sedan som små bilder.
import { iso, shade, poly } from './sprites.js';
const mix = (a, b, t) => '#' + [1, 3, 5].map(k => Math.round(parseInt(a.slice(k, k + 2), 16) * (1 - t) + parseInt(b.slice(k, k + 2), 16) * t).toString(16).padStart(2, '0')).join('');
const GLASS = '#a9c8d4', DARK = '#2a2c30', CREAM = '#f3eee0';
export const LENGTH = { bus: 0.42, bus2: 0.54, truck: 0.46, truck2: 0.52, truck3: 0.6, loco: 0.5, loco2: 0.52, loco3: 0.54, wagon: 0.4, car: 0.26, van: 0.3 };
const HEAP = { kol: '#37373c', malm: '#a4563a', sad: '#e0c063' }, TANK = { olja: '#4b4650', bransle: '#d8d5ca' }, BEAM = { timmer: '#8a6038', virke: '#d6a768', stal: '#9fb0bc' };

/** Ritar ett fordon i riktning a med mitten i origo. o är längs med, framåt, och s tvärs, åt vänster. */
function pen(g, a) {
  const c = Math.cos(a), s = Math.sin(a), at = (o, w, z) => iso(c * o + s * w, s * o - c * w, z), fwd = c + s, left = s - c; // hur mycket framåt och vänster vetter mot betraktaren
  const tone = (no, nw) => { const u = c * no + s * nw, v = s * no - c * nw; return 0.82 + 0.12 * (v - u); };
  /** Kropp med rundade hörn r. lean flyttar överkantens front bakåt och bak framåt, pinch smalnar av taket. */
  const body = (o, w, L, W, z0, z1, col, { r = 0.03, front = 0, back = 0, pinch = 0, top = 1.14 } = {}) => {
    const P = [], h = L / 2, q = W / 2; r = Math.min(r, h * 0.95, q * 0.98);
    for (const [so, sw, t0] of [[1, 1, 90], [1, -1, 0], [-1, -1, -90], [-1, 1, -180]]) for (let k = 0; k < 4; k++) { const t = (t0 - k * 30) * Math.PI / 180; P.push([so * (h - r) + Math.cos(t) * r, sw * (q - r) + Math.sin(t) * r]); }
    const B = P.map(([x, y]) => at(o + x, w + y, z0)), T = P.map(([x, y]) => at(o + x - (x > 0 ? front * (x / h) : back * (x / h)), w + y * (1 - pinch), z1));
    for (let k = 0; k < P.length; k++) { const j = (k + 1) % P.length, dx = P[j][0] - P[k][0], dy = P[j][1] - P[k][1], l = Math.hypot(dx, dy); if (l < 1e-6) continue; const no = -dy / l, nw = dx / l; if (no * fwd + nw * left <= 0) continue; const f = shade(col, tone(no, nw)); poly(g, [B[k], B[j], T[j], T[k]], f); g.strokeStyle = f; g.lineWidth = 0.3; g.stroke(); }
    poly(g, T, shade(col, top));
  };
  const sides = f => { for (const w of [1, -1]) if (w * left > 0.02) f(w); }; // långsidan som syns
  const pane = (o0, o1, w, z0, z1, col) => poly(g, [at(o0, w, z0), at(o1, w, z0), at(o1, w, z1), at(o0, w, z1)], shade(col, tone(0, Math.sign(w)) + 0.06));
  const face = (o, w0, w1, z0, z1, col, tilt = 0) => { if (Math.sign(o) * fwd > 0.02) poly(g, [at(o, w0, z0), at(o, w1, z0), at(o - tilt, w1, z1), at(o - tilt, w0, z1)], shade(col, tone(Math.sign(o), 0) + 0.06)); };
  const wheel = (o, w, r) => { const k = TWPX * r, pts = m => Array.from({ length: 12 }, (_, i) => { const t = i * Math.PI / 6; return at(o + Math.cos(t) * r * m, w, k + Math.sin(t) * k * m); }); poly(g, pts(1), '#1f2022'); poly(g, pts(0.5), '#8d9094'); };
  const wheels = (L, W, r) => sides(w => { for (const o of L) wheel(o, w * W / 2, r); });
  const order = L => L.sort((p, q) => p[0] * fwd + (p[1] || 0) * left - q[0] * fwd - (q[1] || 0) * left).forEach(p => p[2]()); // bakifrån och fram
  const lamps = (o, W, z) => { if (fwd > 0.02) for (const w of [-1, 1]) { const [x, y] = at(o, w * W * 0.34, z); g.fillStyle = '#fff3b8'; g.beginPath(); g.arc(x, y, 0.75, 0, 7); g.fill(); } else for (const w of [-1, 1]) { const [x, y] = at(-o, w * W * 0.36, z); g.fillStyle = '#d23b2a'; g.fillRect(x - 0.6, y - 0.5, 1.2, 1); } };
  return { at, body, sides, pane, face, wheel, wheels, order, lamps, fwd, left };
}
const TWPX = 30; // höjd i bildpunkter för en rutas längd
function shadowOf(g, a, L, W) { const c = Math.cos(a), s = Math.sin(a), h = L / 2, q = W / 2, r = 0.05; for (const [grow, al] of [[0.025, 0.1], [0, 0.2]]) { const P = []; for (const [x, y] of [[h, q - r], [h - r, q], [-h + r, q], [-h, q - r], [-h, r - q], [r - h, -q], [h - r, -q], [h, r - q]]) { const o = x + Math.sign(x) * grow, w = y + Math.sign(y) * grow, [X, Y] = iso(c * o + s * w, s * o - c * w); P.push([X + 2.4, Y + 0.3]); } poly(g, P, `rgba(18,28,40,${al})`); } }

/** Lasten på ett flak eller i en vagn mellan o0 och o1. Varje godsslag känns igen. */
function load(p, g, c, col, full, o0, o1, W, z) {
  const L = o1 - o0, m = (o0 + o1) / 2, Z = z + 3.4;
  if (TANK[c]) { const k = TANK[c]; for (const [q, a, b] of [[0.8, 0, 1.2], [1, 1.2, 4.2], [0.9, 4.2, 5.2], [0.62, 5.2, 6]]) p.body(m, 0, L * 0.97, W * q, z + a, z + b, k, { r: 0.04, top: 1.08 }); p.body(m, 0, 0.05, 0.05, z + 6, z + 7.2, '#8b8f92', { r: 0.02 }); p.sides(w => p.pane(m - L * 0.1, m + L * 0.1, w * W * 0.5, z + 2, z + 3.6, col)); return; }
  if (BEAM[c]) {
    p.body(m, 0, L, W, z - 0.9, z, '#4c4a46', { r: 0.01 }); if (!full) { for (const o of [o0 + 0.02, m, o1 - 0.02]) p.sides(w => p.pane(o - 0.006, o + 0.006, w * W / 2, z, z + 4, '#3a3a3a')); return; }
    for (const [n, a, k] of [[3, 0, 1], [3, 1.7, 0.94], [2, 3.4, 1.04]]) { const F = Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * W * 0.3).sort((x, y) => x * p.left - y * p.left); for (const w of F) p.body(m, w, L * 0.95, W * 0.28, z + a, z + a + 1.9, c === 'timmer' ? mix(BEAM[c], '#c79a63', (w * 9 + 1) % 1 * 0.3) : BEAM[c], { r: c === 'timmer' ? 0.022 : 0.004, top: 1 + k * 0.12 }); } return;
  }
  if (HEAP[c]) {
    p.body(m, 0, L, W, z - 0.6, Z, '#6d6a63', { r: 0.012, top: full ? 1.1 : 1.16 }); p.sides(w => { for (let k = 1; k < 4; k++) p.pane(o0 + L * k / 4 - 0.005, o0 + L * k / 4 + 0.005, w * W * 0.503, z - 0.4, Z - 0.3, '#4c4a46'); });
    if (full) { p.body(m, 0, L * 0.9, W * 0.84, Z, Z + 1.4, HEAP[c], { r: 0.05, front: 0.045, back: 0.045, pinch: 0.3 }); p.body(m, 0, L * 0.58, W * 0.5, Z + 1.4, Z + 2.3, HEAP[c], { r: 0.04, front: 0.05, back: 0.05, pinch: 0.5, top: 1.25 }); } else p.body(m, 0, L * 0.9, W * 0.8, Z, Z + 0.05, '#3f3d3a', { r: 0.01, top: 0.9 });
    return;
  }
  p.body(m, 0, L, W, z - 0.6, z + 6.4, col, { r: 0.015 }); p.body(m, 0, L * 0.97, W * 0.9, z + 6.4, z + 7, mix(col, CREAM, 0.55), { r: 0.02 }); // täckt skåp: livsmedel, varor och post
  p.sides(w => { p.pane(o0 + 0.012, o1 - 0.012, w * W * 0.503, z + 4.7, z + 5.5, CREAM); p.pane(m - 0.004, m + 0.004, w * W * 0.503, z, z + 4.5, '#3a3a3a'); });
}
const DRAW = {
  bus(p, g, q, L) {
    const W = 0.17, h = L / 2; p.wheels([h - 0.085, -h + 0.095], W, 0.036); p.body(0, 0, L, W, 1.7, 5.6, q.col, { r: 0.05 }); p.sides(w => p.pane(-h + 0.05, h - 0.05, w * W * 0.503, 4.7, 5.3, CREAM));
    p.body(0, 0, L - 0.008, W - 0.008, 5.6, 8.6, GLASS, { r: 0.05, front: 0.012 }); const n = L > 0.5 ? 7 : 5; p.sides(w => { for (let k = 0; k <= n; k++) { const o = -h + 0.045 + (L - 0.09) * k / n; p.pane(o - 0.006, o + 0.006, w * W * 0.49, 5.6, 8.6, CREAM); } });
    p.body(-0.004, 0, L - 0.01, W, 8.6, 9.6, CREAM, { r: 0.05, front: 0.01, back: 0.01, pinch: 0.08 }); p.body(-0.01, 0, L * 0.7, W * 0.6, 9.6, 10.1, CREAM, { r: 0.04, pinch: 0.2 }); p.lamps(h, W, 3);
  },
  bus2(p, g, q, L) { DRAW.bus(p, g, q, L); },
  truck(p, g, q, L) {
    const big = q.t !== 'truck', W = big ? 0.185 : 0.17, h = L / 2, cab = big ? 0.13 : 0.11, c0 = h - cab - (big ? 0 : 0.06), z = big ? 3.2 : 2.9; p.wheels(q.t === 'truck3' ? [h - 0.07, -h + 0.06, -h + 0.14, 0.03] : big ? [h - 0.07, -h + 0.07, -h + 0.15] : [h - 0.06, -h + 0.09], W, big ? 0.037 : 0.033); p.body(0, 0, L - 0.04, W * 0.6, 1.8, 2.8, DARK, { r: 0.01 });
    p.order([[-h, 0, () => load(p, g, q.c, q.cargo, q.full, -h, c0 - 0.015, W, z)], [c0, 0, () => {
      const C = () => { p.body(c0 + cab / 2, 0, cab, W, 1.8, 5.4, q.col, { r: 0.025 }); p.body(c0 + cab / 2 - 0.002, 0, cab - 0.008, W - 0.01, 5.4, 8.2, GLASS, { r: 0.025, front: 0.022 }); p.sides(w => p.pane(c0 + 0.004, c0 + 0.035, w * W * 0.49, 5.4, 8.2, q.col)); p.body(c0 + cab / 2 - 0.01, 0, cab - 0.02, W, 8.2, 9, q.col, { r: 0.03, front: 0.01, pinch: 0.1 }); };
      if (big) { C(); p.face(h + 0.001, -W * 0.34, W * 0.34, 2.3, 4.2, '#d9dcdd'); } else p.order([[c0, 0, C], [h, 0, () => { p.body(h - 0.03, 0, 0.066, W * 0.72, 1.8, 5, q.col, { r: 0.025, front: 0.008, pinch: 0.12 }); p.face(h + 0.001, -W * 0.2, W * 0.2, 2.2, 4.3, '#cfd2d2'); }]]);
    }]]); p.lamps(h, W, 3.2);
  },
  truck2(p, g, q, L) { DRAW.truck(p, g, q, L); }, truck3(p, g, q, L) { DRAW.truck(p, g, q, L); },
  loco(p, g, q, L) { // ånglok: rund panna, hytt och skorsten
    const W = 0.19, h = L / 2; p.sides(w => { for (const o of [0.14, 0.05, -0.04]) p.wheel(o, w * W * 0.46, 0.046); p.wheel(-0.17, w * W * 0.46, 0.03); p.pane(-0.04, 0.14, w * W * 0.5, 1.6, 2.1, '#b9bdc0'); }); p.body(0, 0, L, W, 2.6, 3.6, '#a63226', { r: 0.01 });
    const boiler = () => { for (const [k, a, b] of [[0.62, 3.6, 4.6], [0.8, 4.6, 7.4], [0.68, 7.4, 8.6], [0.4, 8.6, 9.3]]) p.body(0.075, 0, 0.3, W * k, a, b, '#33363b', { r: 0.03, top: 1.3 }); p.sides(w => { for (const o of [0, 0.1]) p.pane(o - 0.004, o + 0.004, w * W * 0.405, 4.4, 7.6, '#c9a24a'); }); };
    p.order([[-h, 0, () => { p.body(-0.155, 0, 0.17, W, 3.6, 7, q.col, { r: 0.012 }); p.sides(w => p.pane(-0.19, -0.11, w * W * 0.503, 7, 9.8, GLASS)); p.body(-0.155, 0, 0.165, W - 0.006, 7, 10.2, q.col, { r: 0.012 }); p.sides(w => p.pane(-0.185, -0.115, w * W * 0.5, 7, 9.4, '#31424d')); p.body(-0.16, 0, 0.2, W * 1.08, 10.2, 11, '#2b2d31', { r: 0.03, pinch: 0.25 }); }], [h, 0, boiler]]);
    const top = [[0.18, 0, () => { p.body(0.18, 0, 0.045, 0.045, 8.8, 13.4, '#232529', { r: 0.022 }); p.body(0.18, 0, 0.06, 0.06, 13.4, 14.4, '#3a3d42', { r: 0.03, top: 0.6 }); }], [0.05, 0, () => p.body(0.05, 0, 0.055, 0.055, 8.8, 11, '#c9a24a', { r: 0.027, pinch: 0.3, front: 0.01, back: 0.01 })]]; p.order(top); p.lamps(h, W, 4.6);
  },
  loco2(p, g, q, L) { // diesellok med rundad nos
    const W = 0.2, h = L / 2; p.wheels([0.19, 0.1, -0.1, -0.19], W * 0.94, 0.032); p.body(0, 0, L, W, 2, 6.4, q.col, { r: 0.07 }); p.sides(w => p.pane(-h + 0.07, h - 0.07, w * W * 0.503, 4.4, 5.3, '#f0c93a'));
    p.body(0, 0, L - 0.02, W - 0.01, 6.4, 9.2, mix(q.col, '#ffffff', 0.08), { r: 0.065, front: 0.03, back: 0.03 }); for (const e of [1, -1]) p.face(e * (h - 0.011), -W * 0.36, W * 0.36, 6.7, 8.9, '#38505c', e * 0.024); p.sides(w => { for (const o of [-0.13, -0.04, 0.05, 0.14]) p.pane(o - 0.022, o + 0.022, w * W * 0.478, 6.8, 8.6, '#38505c'); });
    p.body(0, 0, L - 0.09, W * 0.94, 9.2, 10.6, '#c9ccc8', { r: 0.05, front: 0.02, back: 0.02, pinch: 0.22 }); for (const o of [-0.08, 0.08]) p.body(o, 0, 0.07, 0.07, 10.6, 11.3, '#7f8486', { r: 0.03 }); p.face(h + 0.001, -W * 0.22, W * 0.22, 3.6, 4.6, '#f0c93a'); p.lamps(h, W, 3.4);
  },
  loco3(p, g, q, L) { // expresslok med lång, strömlinjeformad nos
    const W = 0.2, h = L / 2; p.wheels([0.19, 0.1, -0.1, -0.19], W * 0.94, 0.032); p.body(0, 0, L, W, 1.8, 5, CREAM, { r: 0.09 }); p.body(0, 0, L - 0.004, W - 0.002, 5, 7.4, q.col, { r: 0.09, front: 0.03 }); p.body(-0.015, 0, L - 0.05, W - 0.012, 7.4, 9.4, '#2f4450', { r: 0.08, front: 0.06, back: 0.012 }); p.sides(w => p.pane(-h + 0.09, h - 0.19, w * W * 0.47, 7.4, 9.3, q.col)); p.body(-0.04, 0, L - 0.12, W * 0.93, 9.4, 10.6, q.col, { r: 0.07, front: 0.04, back: 0.02, pinch: 0.24 }); p.lamps(h, W, 4);
  },
  wagon(p, g, q, L) {
    const W = 0.185, h = L / 2; p.wheels([h - 0.07, -h + 0.07], W * 0.94, 0.03); p.body(0, 0, L, W * 0.7, 2, 3, DARK, { r: 0.01 });
    if (q.c !== 'pass') return load(p, g, q.c, q.cargo, q.full, -h + 0.012, h - 0.012, W, 3.4);
    p.body(0, 0, L, W, 2.6, 6, q.col, { r: 0.02 }); p.body(0, 0, L, W, 6, 9, CREAM, { r: 0.02 }); p.sides(w => { for (let k = 0; k < 6; k++) { const o = -h + 0.032 + k * (L - 0.064) / 5; p.pane(o - 0.021, o + 0.021, w * W * 0.503, 6.3, 8.5, '#4a6674'); } p.pane(-h + 0.01, h - 0.01, w * W * 0.503, 5.2, 5.6, '#f0c93a'); });
    p.body(0, 0, L, W, 9, 9.9, '#4b4f53', { r: 0.02, pinch: 0.15 }); p.body(0, 0, L - 0.01, W * 0.72, 9.9, 10.5, '#5b5f63', { r: 0.02, pinch: 0.25 });
  },
  car(p, g, q, L) { const W = 0.125, h = L / 2; p.wheels([h - 0.055, -h + 0.055], W, 0.026); p.body(0, 0, L, W, 1.3, 4, q.col, { r: 0.045, front: 0.008, back: 0.008, pinch: 0.06 }); p.body(-0.015, 0, L * 0.56, W * 0.92, 4, 6.2, '#3c5260', { r: 0.035, front: 0.028, back: 0.02, pinch: 0.14 }); p.body(-0.018, 0, L * 0.38, W * 0.78, 6.2, 6.7, q.col, { r: 0.03, pinch: 0.1 }); p.lamps(h, W, 2.9); },
  van(p, g, q, L) { const W = 0.145, h = L / 2; p.wheels([h - 0.06, -h + 0.06], W, 0.028); p.order([[-h, 0, () => { p.body(-0.035, 0, L - 0.07, W, 1.5, 8, q.col, { r: 0.03, pinch: 0.03 }); p.sides(w => p.pane(0.05, 0.105, w * W * 0.5, 5, 7.3, '#3c5260')); p.face(h - 0.068, -W * 0.38, W * 0.38, 4.8, 7.4, '#3c5260'); }], [h, 0, () => p.body(h - 0.045, 0, 0.09, W * 0.96, 1.5, 4.6, q.col, { r: 0.03, front: 0.012, pinch: 0.08 })]]); p.lamps(h, W, 3.2); },
};

// --- Sparade bilder: en per utseende, riktning och upplösning. De som använts minst nyligen ersätts först. ---
const TURNS = 64, W = 60, H = 50, OX = 30, OY = 32, MAX = 1400, cache = new Map();
export function drawVehicle(g, part, x, y, scale) {
  const res = scale <= 0.65 ? 1 : scale <= 1.3 ? 2 : scale <= 2.6 ? 3 : 5, k = ((Math.round(part.pose.a / (2 * Math.PI) * TURNS) % TURNS) + TURNS) % TURNS, key = `${part.t}|${part.col}|${part.c || ''}|${part.full ? 1 : 0}|${k}|${res}`;
  let im = cache.get(key); if (im) { cache.delete(key); cache.set(key, im); } else { // den senast använda ligger sist
    if (cache.size >= MAX) { const [old, cv] = cache.entries().next().value; cache.delete(old); im = cv; }
    im ??= document.createElement('canvas'); im.width = W * res; im.height = H * res; const q = im.getContext('2d'), a = k / TURNS * 2 * Math.PI, L = LENGTH[part.t]; q.scale(res, res); q.translate(OX, OY); q.lineJoin = 'round';
    shadowOf(q, a, L, part.t === 'car' ? 0.13 : 0.18); DRAW[part.t](pen(q, a), q, part, L); cache.set(key, im);
  }
  g.drawImage(im, x - OX, y - OY, W, H);
}
export const vehicleCache = cache;
