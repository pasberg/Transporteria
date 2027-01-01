import { CARGO } from './data.js';
// All grafik ritas i kod till små förrenderade bilder. u går åt sydost, v åt sydväst, z uppåt.
export const LV = 14; // höjden på en terrängnivå, i bildpunkter
export const TW = 32, TH = 16; // halva rutans bredd och höjd
const RES = 2;
// Lägen medan bilderna ritas: kvarts varv som tomten är vriden, tomtens sida, snö på taken, årstid, och pass 1 mark och skuggor / 2 föremål.
let TURN = 0, SPAN = 1, SNOW = false, SEA = 2, PASS = 0, LIST = null;
export const iso = (u, v, z = 0) => [(u - v) * TW, (u + v) * TH - z];

export function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16), c = k => Math.max(0, Math.min(255, Math.round(((n >> k) & 255) * f)));
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}
const mix = (a, b, t) => '#' + [1, 3, 5].map(k => Math.round(parseInt(a.slice(k, k + 2), 16) * (1 - t) + parseInt(b.slice(k, k + 2), 16) * t).toString(16).padStart(2, '0')).join('');
const snowy = (col, t = 0.85) => (SNOW && col[0] === '#' ? mix(col, '#f1f5f8', t) : col);
/** Ritar mark och skuggor först och byggnaderna sedan, så att skuggor aldrig hamnar på en vägg. */
function scene(g, f) {
  PASS = 1; f(); PASS = 2; LIST = []; f(); const L = LIST; LIST = null;
  // Delarna ritas bakifrån, så att samma hus kan ses från alla fyra håll. Ligger två delar inte skilda åt gäller ordningen i koden.
  const E = 0.002, behind = (p, q) => p.r[2] <= q.r[0] + E || p.r[3] <= q.r[1] + E || p.z1 <= q.z0 + E, left = L.map((p, j) => ({ p, after: new Set(L.map((_, i) => i).filter(i => i !== j && (behind(L[i], p) ? !behind(p, L[i]) : !behind(p, L[i]) && i < j))) , j }));
  while (left.length) { let k = left.findIndex(o => !o.after.size); if (k < 0) k = left.reduce((m, o, i) => (o.after.size < left[m].after.size ? i : m), 0); const [o] = left.splice(k, 1); for (const q of left) q.after.delete(o.j); o.p.f(); }
  PASS = 0;
}
/** Punkt på en tomt med sidan n, sedd i en vy som är vriden q kvarts varv. */
export const turned = (u, v, n, q) => [[u, v], [n - v, u], [n - u, n - v], [v, n - u]][q];
const at = (u, v) => turned(u, v, SPAN, TURN);
const rect = (u0, v0, u1, v1) => { const [a, b] = at(u0, v0), [c, d] = at(u1, v1); return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)]; };
/** Lägger en del i kö för djupsortering, eller ritar den direkt utanför en scen. r är ytan i vyn. */
const part = (r, z0, z1, f) => { if (LIST) LIST.push({ r, z0, z1, f }); else f(); };
const spot = ([a, b], e, h, f) => part([a - e, b - e, a + e, b + e], 0, h, f);
/** Yta på husets framsida (sidan mot v1). Syns bara från två håll. */
const onFront = f => { if (PASS !== 1 && (TURN === 0 || TURN === 3)) f((u, v, z) => iso(...at(u, v), z), TURN ? SIDE : FRONT); };
function shadow(g, u0, v0, u1, v1, h) { // ljuset kommer från vänster, skuggan faller åt höger
  const s = Math.min(24, 3 + h * 0.4), p = [iso(u0, v0), iso(u1, v0), iso(u1, v1), iso(u0, v1)], x = c => p.reduce((a, b) => (c(b) > c(a) ? b : a)), N = x(q => -q[1]), E = x(q => q[0]), F = x(q => q[1]), W = x(q => -q[0]);
  const m = q => [q[0] + s, q[1] - s * 0.12]; poly(g, [W, N, m(N), m(E), m(F), F], 'rgba(22,34,48,.2)');
}
function wall(g, a, b, z0, z1, col, f) { // vägg med mörkare fot
  const A = iso(...a), B = iso(...b), q = [[A[0], A[1] - z0], [B[0], B[1] - z0], [B[0], B[1] - z1], [A[0], A[1] - z1]];
  if (z1 - z0 < 7) return poly(g, q, shade(col, f));
  const y = Math.max(A[1], B[1]), gr = g.createLinearGradient(0, y - z1, 0, y - z0); gr.addColorStop(0, shade(col, f * 1.05)); gr.addColorStop(1, shade(col, f * 0.84)); poly(g, q, gr);
}
const FRONT = 0.97, SIDE = 0.7;
// Bilderna packas på ark om högst 2048x2048. Större ark, eller en canvas per bild, blir mycket långsamt på grafikkortet.
const SHEET = 2048, pages = []; // { cv, g, full, half, dirty, baking }
let cx = 0, cy = 0, rowH = 0, small = false;
function newPage() {
  const cv = document.createElement('canvas'); cv.width = cv.height = SHEET; cx = cy = rowH = 0;
  pages.push({ cv, g: cv.getContext('2d', { willReadFrequently: true }), full: null, half: null, dirty: true, baking: false });
}
function sprite(w, h, ox, oy, draw, own) {
  const res = own || (SL ? 1.5 : RES), W = Math.ceil(w * res), H = Math.ceil(h * res); w = W / res; h = H / res; // lutande rutor är många och klarar sig med lägre upplösning
  if (!pages.length) newPage();
  if (cx + W > SHEET) { cx = 0; cy += rowH + 4; rowH = 0; }
  if (cy + H > SHEET) newPage();
  const p = pages[pages.length - 1], g = p.g; p.dirty = true; p.ver = (p.ver || 0) + 1; if (live) later(p);
  g.save(); g.beginPath(); g.rect(cx, cy, W, H); g.clip(); g.translate(cx, cy); g.scale(res, res); g.translate(ox, oy); draw(g); g.restore();
  const s = { p, x: cx, y: cy, W, H, w, h, ox, oy }; cx += W + 4; rowH = Math.max(rowH, H);
  return s;
}
export function put(g, s, x, y) {
  const p = s.p, k = small && !p.dirty ? 0.5 : 1, src = p.dirty ? p.cv : small ? p.half : p.full;
  g.drawImage(src, s.x * k, s.y * k, s.W * k, s.H * k, x - s.ox, y - s.oy, s.w, s.h);
}
async function bake(p) {
  if (p.baking) return; p.baking = true; p.dirty = false; const n = SHEET / 2;
  try {
    const [a, b] = await Promise.all([createImageBitmap(p.cv), createImageBitmap(p.cv, { resizeWidth: n, resizeHeight: n, resizeQuality: 'high' })]);
    p.full?.close(); p.half?.close(); p.full = a; p.half = b;
  } catch { p.full = p.half = p.cv; }
  p.baking = false;
}
let live = false;
/** Bilder som ritas under spelets gång hamnar på ett nytt ark. Det bakas om när inget nytt kommit på en stund, annars måste hela arket skickas till grafikkortet gång på gång. */
function later(p) {
  clearTimeout(p.timer); p.timer = setTimeout(async () => {
    if (!p.dirty) return; const v = p.ver, n = SHEET / 2; let a, b; try { [a, b] = await Promise.all([createImageBitmap(p.cv), createImageBitmap(p.cv, { resizeWidth: n, resizeHeight: n, resizeQuality: 'high' })]); } catch { return; }
    if (v !== p.ver || !p.dirty) { a.close(); b.close(); return; } p.full?.close?.(); p.half?.close?.(); p.full = a; p.half = b; p.dirty = false;
  }, 700);
}
/** Baka arken till bitmappar, körs innan spelet startar. */
export const bakeAll = async () => { await Promise.all(pages.filter(p => p.dirty).map(bake)); for (const p of pages) if (p.full !== p.cv) p.cv.width = p.cv.height = 1; cy = SHEET; live = true; return pages.length; }; // ritytorna behövs inte längre
/** Välj upplösning inför en bildruta. scale = skärmpixlar per världspixel. */
export function useSheet(scale) { small = scale <= 1; }

export function poly(g, pts, fill) { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fillStyle = fill; g.fill(); }
export function box(g, a0, b0, a1, b1, z0, z1, col, top) {
  const R = rect(a0, b0, a1, b1), [u0, v0, u1, v1] = R;
  if (PASS === 1) { if (z0 < 15 && z1 > 3) shadow(g, ...R, z1); return; }
  const roof = snowy(top || mix(col, '#ffffff', 0.16));
  part(R, z0, z1, () => { wall(g, [u0, v1], [u1, v1], z0, z1, col, FRONT); wall(g, [u1, v0], [u1, v1], z0, z1, col, SIDE); poly(g, [iso(u0, v0, z1), iso(u1, v0, z1), iso(u1, v1, z1), iso(u0, v1, z1)], roof); });
}
/** Taket ritas alltid med nocken längs u. Ligger den längs v i vyn byter u och v plats. */
function roofAxes(R) { const odd = TURN & 1, [u0, v0, u1, v1] = odd ? [R[1], R[0], R[3], R[2]] : R; return [odd, u0, v0, u1, v1, odd ? (a, b, z) => iso(b, a, z) : iso]; }
function gable(g, a0, b0, a1, b1, z, h, wallCol, roof) {
  if (PASS === 1) return; const R = rect(a0, b0, a1, b1), [odd, u0, v0, u1, v1, X] = roofAxes(R), m = (v0 + v1) / 2, o = 0.03; roof = snowy(roof);
  part(R, z, z + h, () => {
    poly(g, [X(u0 - o, v0 - o, z), X(u1 + o, v0 - o, z), X(u1 + o, m, z + h), X(u0 - o, m, z + h)], shade(roof, odd ? 1 : 0.72));
    poly(g, [X(u1, v0, z), X(u1, v1, z), X(u1, m, z + h)], shade(wallCol, odd ? FRONT : SIDE));
    poly(g, [X(u0 - o, v1 + o, z - 1), X(u1 + o, v1 + o, z - 1), X(u1 + o, m, z + h), X(u0 - o, m, z + h)], shade(roof, odd ? 0.76 : 1));
    g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 0.7; g.beginPath(); g.moveTo(...X(u0 - o, m, z + h)); g.lineTo(...X(u1 + o, m, z + h)); g.stroke();
  });
}
function hip(g, a0, b0, a1, b1, z, h, roof, cut = 0.3) { // valmat tak
  if (PASS === 1) return; const R = rect(a0, b0, a1, b1); let [odd, u0, v0, u1, v1, X] = roofAxes(R); const m = (v0 + v1) / 2, o = 0.03, a = u0 + (u1 - u0) * cut, b = u1 - (u1 - u0) * cut; roof = snowy(roof); u0 -= o; v0 -= o; u1 += o; v1 += o;
  part(R, z, z + h, () => {
    poly(g, [X(u0, v0, z), X(u1, v0, z), X(b, m, z + h), X(a, m, z + h)], shade(roof, 0.86)); poly(g, [X(u0, v0, z), X(u0, v1, z), X(a, m, z + h)], shade(roof, 0.95));
    poly(g, [X(u0, v1, z), X(u1, v1, z), X(b, m, z + h), X(a, m, z + h)], shade(roof, odd ? 0.74 : 1)); poly(g, [X(u1, v0, z), X(u1, v1, z), X(b, m, z + h)], shade(roof, odd ? 1 : 0.74));
  });
}
function windows(g, a0, b0, a1, b1, z0, z1, rows, cols, col = '#f7e7b0') {
  if (PASS === 1) return; const R = rect(a0, b0, a1, b1), [u0, v0, u1, v1] = R, small = rows * cols < 13;
  const face = (a, b, f, w) => { for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const q = (e, d) => { const t0 = (c + 0.26 + e) / cols, t1 = (c + 0.74 - e) / cols, zz = z0 + (z1 - z0) * (r + 0.28 + d) / rows, zt = z0 + (z1 - z0) * (r + 0.8 - d) / rows, L = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; return [iso(...L(t0), zz), iso(...L(t1), zz), iso(...L(t1), zt), iso(...L(t0), zt)]; };
    if (small) { poly(g, q(0, 0), shade(col, f)); poly(g, q(0.1, 0.1), shade((r * 3 + c * 5 + w) % 7 === 0 ? '#ffe49a' : '#41535f', f * 1.05)); } else poly(g, q(0, 0), shade((r * 7 + c * 5 + w) % 11 === 0 ? '#ffe49a' : col, f));
  } };
  part(R, z0, z1, () => { face([u0, v1], [u1, v1], 1, TURN); face([u1, v1], [u1, v0], 0.78, TURN + 3); });
}
function cyl(g, u, v, r, z0, z1, col, top) {
  const C = at(u, v), [x, y] = iso(...C), w = r * TW * 1.4, e = w / 2; top = snowy(top || mix(col, '#ffffff', 0.18));
  if (PASS === 1) { if (!z0) { const s = Math.min(24, 3 + z1 * 0.4); g.fillStyle = 'rgba(22,34,48,.2)'; g.beginPath(); g.ellipse(x + s / 2, y, w + s / 2, e, 0, 0, 7); g.fill(); } return; }
  part([C[0] - r, C[1] - r, C[0] + r, C[1] + r], z0, z1, () => {
  const gr = g.createLinearGradient(x - w, 0, x + w, 0); gr.addColorStop(0, shade(col, 1.05)); gr.addColorStop(1, shade(col, 0.62));
  g.fillStyle = gr; g.beginPath(); g.ellipse(x, y - z0, w, e, 0, 0, Math.PI); g.lineTo(x - w, y - z1); g.ellipse(x, y - z1, w, e, 0, Math.PI, 0, true); g.lineTo(x + w, y - z0); g.fill();
  g.fillStyle = top; g.beginPath(); g.ellipse(x, y - z1, w, e, 0, 0, 7); g.fill();
  });
}
// Lutande rutor: SL anger vilka hörn som är en nivå högre (1 N, 2 O, 4 S, 8 V)
let SL = 0;
const zAt = (u, v) => { const c = k => (SL >> k & 1); return LV * ((c(0) * (1 - u) + c(1) * u) * (1 - v) + (c(3) * (1 - u) + c(2) * u) * v); };
const sloped = (sl, f) => { SL = sl; const r = f(); SL = 0; return r; };
function tile(g, col) {
  const z = [0, 1, 2, 3].map(k => LV * (SL >> k & 1)), C = [[0, -0.5 - z[0]], [TW + 0.8, TH - z[1]], [0, 2 * TH + 0.5 - z[2]], [-TW - 0.8, TH - z[3]]];
  if (!SL) return poly(g, C, col);
  const tone = () => col; // ljuset läggs på efteråt och tonar mjukt mellan rutorna, se lights
  const tri = z[0] === z[2] ? [[0, 1, 2, z[1] - z[0], z[2] - z[1]], [0, 2, 3, z[2] - z[3], z[3] - z[0]]] : [[0, 1, 3, z[1] - z[0], z[3] - z[0]], [1, 2, 3, z[2] - z[3], z[2] - z[1]]];
  poly(g, C, tone(tri[0][3], tri[0][4]));
  for (const [a, b, c, du, dv] of tri) poly(g, [C[a], C[b], C[c]], tone(du, dv));
}
const flat = (g, u0, v0, u1, v1, col) => PASS !== 2 && poly(g, [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)].map(p => iso(...p)), snowy(col, 0.78));
function spruce(g, u, v, h, col) { if (LIST) { const p = at(u, v), k = TURN, n = SPAN; spot(p, 0.03, h, () => { TURN = 0; SPAN = 1; spruce(g, ...p, h, col); TURN = k; SPAN = n; }); return; }
  const [x, y] = iso(...at(u, v)), w0 = SEA === 0 || SNOW;
  if (PASS !== 2) { g.fillStyle = 'rgba(20,34,40,.2)'; g.beginPath(); g.ellipse(x + h * 0.16, y, h * 0.34, h * 0.13, 0, 0, 7); g.fill(); } if (PASS === 1) return;
  g.fillStyle = '#5b4632'; g.fillRect(x - 0.9, y - h * 0.18, 1.8, h * 0.18);
  for (let k = 0; k < 4; k++) {
    const b = y - h * (0.1 + k * 0.2), w = h * (0.29 - k * 0.055), t = b - h * 0.36;
    poly(g, [[x - w, b], [x, t], [x, b + w * 0.28]], shade(col, 1.2 + k * 0.05)); poly(g, [[x, b + w * 0.28], [x, t], [x + w, b]], shade(col, 0.74 + k * 0.04));
    if (w0) { poly(g, [[x - w, b], [x, t], [x - w * 0.1, b - h * 0.08]], '#f4f8fa'); poly(g, [[x + w * 0.62, b - h * 0.1], [x, t], [x + w * 0.1, b - h * 0.14]], '#cfdbe4'); }
  }
}
function birch(g, u, v, h, col) { if (LIST) { const p = at(u, v), k = TURN, n = SPAN; spot(p, 0.03, h, () => { TURN = 0; SPAN = 1; birch(g, ...p, h, col); TURN = k; SPAN = n; }); return; }
  const [x, y] = iso(...at(u, v)), se = SNOW ? 0 : SEA;
  if (PASS !== 2) { g.fillStyle = 'rgba(20,34,40,.18)'; g.beginPath(); g.ellipse(x + h * 0.15, y, h * 0.32, h * 0.12, 0, 0, 7); g.fill(); } if (PASS === 1) return;
  g.fillStyle = '#ece8dc'; g.fillRect(x - 0.9, y - h * 0.55, 1.8, h * 0.55); g.fillStyle = '#5d5a52'; for (const q of [0.12, 0.25, 0.36]) g.fillRect(x - 0.9, y - h * q, 1.1, 0.7);
  if (!se) { g.strokeStyle = '#8f867a'; g.lineWidth = 0.8; g.beginPath(); for (const [a, b, c] of [[0.4, -0.2, 0.72], [0.45, 0.2, 0.78], [0.52, -0.13, 0.9], [0.55, 0.1, 0.95], [0.34, 0.24, 0.6]]) { g.moveTo(x, y - h * a); g.lineTo(x + h * b, y - h * c); } g.stroke(); return; }
  col = se === 1 ? '#a8cb5e' : se === 3 ? ((h * 7 | 0) % 3 ? '#dd9a32' : '#c96a2b') : col;
  for (const [a, b, r, f] of [[0.09, 0.6, 0.25, 0.72], [-0.1, 0.62, 0.22, 0.95], [0.02, 0.78, 0.24, 1.04], [-0.07, 0.85, 0.14, 1.22]]) { g.fillStyle = shade(col, f); g.beginPath(); g.ellipse(x + h * a, y - h * b, h * r, h * r * 1.05, 0, 0, 7); g.fill(); }
}

// Företagets färg. OWN är på medan spelarens egna fabriker ritas.
let THEME = '#1f5a9c', OWN = false;
const own = c => (OWN ? THEME : c);
const FALU = '#a63a26', WHITE = '#f3efe4', ROOF = '#54433d', TILEROOF = '#b5583a';
const COT = [[FALU, ROOF], ['#e8c96f', TILEROOF], [FALU, TILEROOF], ['#dfe3dc', ROOF], ['#8fb0bd', ROOF], ['#c9d0a8', TILEROOF], ['#f0e9d8', TILEROOF], ['#7d8f7a', '#4a4745']];
const BLOCK = ['#d9b98a', '#c98f6b', '#e4d9c1', '#b9c3b4', '#d6a08a', '#cbb7c0'], GLASS = '#54646e', SHOPCOL = ['#c8452f', '#27598f', '#3a7a4a', '#d99a2b'];
const LAWN = '#9dbb69', PAVE = '#bdb7a6';
const stack = (g, u, v, z, h = 7) => box(g, u, v, u + 0.07, v + 0.07, z, z + h, '#9a5a45', '#4a3b36'); // skorsten
const hedge = (g, a, b, c, d) => box(g, a, b, c, d, 0, 3, '#5f8a45');
function balconies(g, u0, u1, v, z0, z1, rows, at) { if (PASS === 1) return; for (let r = 0; r < rows; r++) for (const q of at) { const z = z0 + (z1 - z0) * (r + 0.2) / rows, a = u0 + (u1 - u0) * q; box(g, a, v, a + 0.11, v + 0.05, z, z + 3.2, '#e9e5da'); } }
function awning(g, u0, u1, v, z, col) { onFront((X, f) => part(rect(u0, v, u1, v + 0.12), z - 4, z, () => { const n = Math.round((u1 - u0) / 0.09); for (let k = 0; k < n; k++) { const a = u0 + (u1 - u0) * k / n, b = u0 + (u1 - u0) * (k + 1) / n; poly(g, [X(a, v, z), X(b, v, z), X(b, v + 0.12, z - 4), X(a, v + 0.12, z - 4)], shade(k % 2 ? '#f6f0e2' : col, f)); } })); }
const door = (g, u0, u1, v, z, col) => onFront((X, f) => part(rect(u0, v, u1, v + 0.01), 0, z, () => poly(g, [X(u0, v, 0.5), X(u1, v, 0.5), X(u1, v, z), X(u0, v, z)], shade(col, f))));
function shopfront(g, a0, b0, a1, b1, z1, col, n, top) { // skyltfönster och skylt runt bottenvåningen
  if (top) box(g, a0, b0, a1, b1, 0, z1 + 1.5, '#efe8d8', '#a9a59b'); if (PASS === 1) return;
  const R = rect(a0, b0, a1, b1), [u0, v0, u1, v1] = R, skin = (e, a, b, c) => { wall(g, [u0 - e, v1 + e], [u1 + e, v1 + e], a, b, c, FRONT); wall(g, [u1 + e, v0 - e], [u1 + e, v1 + e], a, b, c, SIDE); };
  const pane = (a, b, f) => { for (let k = 0; k < n; k++) { const L = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], p = L((k + 0.12) / n), q = L((k + 0.88) / n); poly(g, [iso(...p, 1), iso(...q, 1), iso(...q, z1 - 3), iso(...p, z1 - 3)], shade('#ffe3a0', f)); poly(g, [iso(...p, 1), iso(...q, 1), iso(...q, z1 * 0.42)], 'rgba(60,90,110,.45)'); } };
  part(R, 0, z1, () => { if (!top) skin(0, 0, z1, '#efe8d8'); pane([u0, v1], [u1, v1], 1); pane([u1, v1], [u1, v0], 0.82); skin(0.012, z1 - 2.5, z1 + 1.5, col); });
}
/** Konvex kropp av valfria ytor. Bara de som vetter mot betraktaren ritas. */
function solid(g, faces, z0, z1) {
  if (PASS === 1) return; const F = faces.map(([pts, col]) => [pts.map(p => [...at(p[0], p[1]), p[2]]), col]), all = F.flatMap(f => f[0]), mid = [0, 1, 2].map(k => all.reduce((a, p) => a + p[k], 0) / all.length);
  part([0, 1].map(k => Math.min(...all.map(p => p[k]))).concat([0, 1].map(k => Math.max(...all.map(p => p[k])))), z0, z1, () => { for (const [p, col] of F) {
    const a = p[1].map((c, k) => c - p[0][k]), b = p[2].map((c, k) => c - p[0][k]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], q = n.reduce((t, c, k) => t + c * (p[0][k] - mid[k]), 0) < 0 ? -1 : 1, [x, y, z] = n.map(c => c * q);
    if (x + y + 32 * z > 0) poly(g, p.map(c => iso(...c)), shade(col, Math.abs(x) > Math.abs(y) ? (x > 0 ? 0.72 : 1) : y > 0 ? 0.95 : 0.86));
  } });
}
const roofBits = (g, z, a = 0.3, b = 0.3) => { box(g, a, b, a + 0.22, b + 0.2, z, z + 5, '#a7a49b'); box(g, a + 0.32, b + 0.24, a + 0.42, b + 0.34, z, z + 3.5, '#8f9496'); };
const HOUSE = [null,
  [ // 1: stugor
    (g, [w, r]) => { box(g, 0.24, 0.3, 0.76, 0.7, 0, 9, w); windows(g, 0.24, 0.3, 0.76, 0.7, 1, 9, 1, 3, WHITE); gable(g, 0.24, 0.3, 0.76, 0.7, 9, 9, w, r); stack(g, 0.4, 0.42, 14); birch(g, 0.13, 0.84, 17, '#8db354'); },
    (g, [w, r]) => { birch(g, 0.84, 0.16, 18, '#86ab50'); box(g, 0.2, 0.22, 0.72, 0.6, 0, 9, w); windows(g, 0.2, 0.22, 0.72, 0.6, 1, 9, 1, 3, WHITE); gable(g, 0.2, 0.22, 0.72, 0.6, 9, 9, w, r); box(g, 0.36, 0.6, 0.56, 0.76, 0, 7, w); hip(g, 0.36, 0.6, 0.56, 0.76, 7, 4, r); hedge(g, 0.08, 0.9, 0.92, 0.95); },
    (g, [w, r]) => { box(g, 0.12, 0.12, 0.36, 0.34, 0, 6, '#8a3a2a'); gable(g, 0.12, 0.12, 0.36, 0.34, 6, 5, '#8a3a2a', ROOF); box(g, 0.3, 0.42, 0.86, 0.8, 0, 9, w); windows(g, 0.3, 0.42, 0.86, 0.8, 1, 9, 1, 4, WHITE); gable(g, 0.3, 0.42, 0.86, 0.8, 9, 8, w, r); stack(g, 0.62, 0.53, 13); spruce(g, 0.12, 0.72, 19, '#386b48'); },
  ],
  [ // 2: villor
    (g, [w, r]) => { box(g, 0.16, 0.26, 0.84, 0.76, 0, 16, w); windows(g, 0.16, 0.26, 0.84, 0.76, 1, 16, 2, 4, WHITE); gable(g, 0.16, 0.26, 0.84, 0.76, 16, 10, w, r); stack(g, 0.3, 0.4, 22); hedge(g, 0.05, 0.91, 0.95, 0.96); },
    (g, [w, r]) => { box(g, 0.2, 0.18, 0.74, 0.68, 0, 17, w); windows(g, 0.2, 0.18, 0.74, 0.68, 1, 17, 2, 3, WHITE); hip(g, 0.2, 0.18, 0.74, 0.68, 17, 9, r); box(g, 0.32, 0.68, 0.62, 0.82, 0, 8, '#efe9da'); windows(g, 0.32, 0.68, 0.62, 0.82, 1, 8, 1, 3, WHITE); birch(g, 0.88, 0.86, 18, '#86ab50'); },
    (g, [w, r]) => { box(g, 0.1, 0.14, 0.62, 0.56, 0, 16, w); windows(g, 0.1, 0.14, 0.62, 0.56, 1, 16, 2, 3, WHITE); gable(g, 0.1, 0.14, 0.62, 0.56, 16, 9, w, r); box(g, 0.62, 0.3, 0.92, 0.62, 0, 8, w); gable(g, 0.62, 0.3, 0.92, 0.62, 8, 5, w, r); door(g, 0.68, 0.86, 0.62, 6, '#f1ecdf'); flat(g, 0.66, 0.64, 0.88, 0.96, '#c9c2b0'); spruce(g, 0.2, 0.84, 20, '#2f6045'); },
  ],
  [ // 3: radhus och små hyreshus
    (g, w, v) => { box(g, 0.1, 0.18, 0.9, 0.82, 0, 24, w); windows(g, 0.1, 0.18, 0.9, 0.82, 1, 24, 3, 5, GLASS); gable(g, 0.1, 0.18, 0.9, 0.82, 24, 11, w, v % 2 ? ROOF : TILEROOF); stack(g, 0.3, 0.38, 30); stack(g, 0.66, 0.38, 30); },
    (g, w, v) => { for (let k = 0; k < 3; k++) { const a = 0.06 + k * 0.3, c = ['#d9b98a', '#a8553f', '#e4d9c1', '#8fa7ad'][(k + v) % 4]; box(g, a, 0.2, a + 0.28, 0.74, 0, 18 + (k % 2) * 2, c); windows(g, a, 0.2, a + 0.28, 0.74, 1, 18, 2, 2, WHITE); hip(g, a, 0.2, a + 0.28, 0.74, 18 + (k % 2) * 2, 8, k % 2 ? ROOF : TILEROOF, 0.1); } hedge(g, 0.06, 0.88, 0.94, 0.93); },
    (g, w) => { box(g, 0.14, 0.14, 0.86, 0.72, 0, 26, w, '#8b8a86'); windows(g, 0.14, 0.14, 0.86, 0.72, 1, 26, 3, 5, GLASS); balconies(g, 0.14, 0.86, 0.72, 1, 26, 3, [0.18, 0.62]); roofBits(g, 26); birch(g, 0.12, 0.9, 17, '#86ab50'); birch(g, 0.62, 0.92, 15, '#8db354'); },
  ],
  [ // 4: stenstad
    (g, w) => { box(g, 0.08, 0.1, 0.92, 0.9, 0, 9, mix(w, '#5d5348', 0.45)); box(g, 0.1, 0.12, 0.9, 0.88, 9, 42, w, '#8b8a86'); windows(g, 0.1, 0.12, 0.9, 0.88, 10, 42, 4, 5, GLASS); windows(g, 0.08, 0.1, 0.92, 0.9, 1, 9, 1, 5, '#e9d9a8'); hip(g, 0.1, 0.12, 0.9, 0.88, 42, 11, '#5a6e66', 0.25); stack(g, 0.34, 0.4, 48, 8); },
    (g, w) => { box(g, 0.08, 0.1, 0.92, 0.9, 0, 40, w, '#8b8a86'); windows(g, 0.08, 0.1, 0.92, 0.9, 1, 40, 5, 6, GLASS); balconies(g, 0.08, 0.92, 0.9, 8, 40, 4, [0.12, 0.44, 0.76]); roofBits(g, 40); },
    (g, w, v) => { box(g, 0.08, 0.08, 0.92, 0.5, 0, 44, w, '#7f7d79'); windows(g, 0.08, 0.08, 0.92, 0.5, 1, 44, 5, 5, GLASS); gable(g, 0.08, 0.08, 0.92, 0.5, 44, 10, w, TILEROOF); box(g, 0.08, 0.5, 0.5, 0.92, 0, 34, mix(w, '#ffffff', 0.2), '#7f7d79'); windows(g, 0.08, 0.5, 0.5, 0.92, 1, 34, 4, 3, GLASS); hip(g, 0.08, 0.5, 0.5, 0.92, 34, 9, TILEROOF); birch(g, 0.74, 0.76, 22, '#86ab50'); },
  ],
  [ // 5: höga kvarter
    (g, w) => { box(g, 0.06, 0.06, 0.94, 0.94, 0, 10, '#8d8478'); windows(g, 0.06, 0.06, 0.94, 0.94, 1, 9, 1, 6, '#e9d9a8'); box(g, 0.14, 0.14, 0.86, 0.86, 10, 70, w, '#7d8285'); windows(g, 0.14, 0.14, 0.86, 0.86, 12, 70, 8, 5, GLASS); roofBits(g, 70, 0.34, 0.34); },
    (g, w) => { box(g, 0.08, 0.1, 0.92, 0.9, 0, 56, w, '#7d8285'); windows(g, 0.08, 0.1, 0.92, 0.9, 1, 56, 7, 6, GLASS); balconies(g, 0.08, 0.92, 0.9, 8, 56, 6, [0.1, 0.4, 0.7]); box(g, 0.2, 0.22, 0.8, 0.78, 56, 66, mix(w, '#ffffff', 0.25), '#7d8285'); windows(g, 0.2, 0.22, 0.8, 0.78, 57, 66, 1, 4, '#cfe0e6'); roofBits(g, 66, 0.35, 0.35); },
    (g, w) => { box(g, 0.08, 0.08, 0.92, 0.92, 0, 48, w, '#7f7d79'); windows(g, 0.08, 0.08, 0.92, 0.92, 1, 48, 6, 6, GLASS); hip(g, 0.08, 0.08, 0.92, 0.92, 48, 14, '#4f7468', 0.3); box(g, 0.62, 0.62, 0.92, 0.92, 0, 62, w); windows(g, 0.62, 0.62, 0.92, 0.92, 1, 60, 7, 2, GLASS); hip(g, 0.62, 0.62, 0.92, 0.92, 62, 16, '#4f7468', 0.49); },
  ],
  [ // 6: höghus
    (g, w) => { box(g, 0.05, 0.05, 0.95, 0.95, 0, 9, '#9a948a'); box(g, 0.16, 0.16, 0.84, 0.84, 9, 104, w, '#7d8285'); windows(g, 0.16, 0.16, 0.84, 0.84, 11, 104, 13, 5, GLASS); roofBits(g, 104, 0.34, 0.34); },
    (g, w) => { box(g, 0.1, 0.24, 0.9, 0.76, 0, 98, w, '#7d8285'); windows(g, 0.1, 0.24, 0.9, 0.76, 2, 98, 13, 6, GLASS); balconies(g, 0.1, 0.9, 0.76, 9, 98, 12, [0.05, 0.46, 0.85]); box(g, 0.4, 0.38, 0.62, 0.62, 98, 107, '#b9b4a8'); birch(g, 0.16, 0.92, 17, '#86ab50'); },
    (g, w) => { box(g, 0.06, 0.06, 0.94, 0.94, 0, 34, w, '#8b8a86'); windows(g, 0.06, 0.06, 0.94, 0.94, 2, 34, 4, 6, GLASS); box(g, 0.2, 0.2, 0.8, 0.8, 34, 88, mix(w, '#ffffff', 0.15), '#8b8a86'); windows(g, 0.2, 0.2, 0.8, 0.8, 35, 88, 7, 4, GLASS); hip(g, 0.2, 0.2, 0.8, 0.8, 88, 18, '#4f7468', 0.45); },
  ],
  [ // 7: skyskrapor
    (g, w) => { box(g, 0.04, 0.04, 0.96, 0.96, 0, 12, '#8d8984'); windows(g, 0.04, 0.04, 0.96, 0.96, 1, 11, 1, 7, '#ffe3a0'); box(g, 0.14, 0.14, 0.86, 0.86, 12, 118, w, '#7d8285'); windows(g, 0.14, 0.14, 0.86, 0.86, 13, 118, 15, 6, '#5d7684'); box(g, 0.26, 0.26, 0.74, 0.74, 118, 144, mix(w, '#ffffff', 0.2), '#7d8285'); windows(g, 0.26, 0.26, 0.74, 0.74, 119, 143, 3, 4, '#5d7684'); mast(g, 0.5, 0.5, 144, 24); },
    (g, w) => { box(g, 0.06, 0.06, 0.94, 0.94, 0, 46, w, '#8b8a86'); windows(g, 0.06, 0.06, 0.94, 0.94, 2, 46, 6, 6, GLASS); box(g, 0.17, 0.17, 0.83, 0.83, 46, 104, w, '#8b8a86'); windows(g, 0.17, 0.17, 0.83, 0.83, 47, 104, 8, 5, GLASS); box(g, 0.29, 0.29, 0.71, 0.71, 104, 140, w, '#8b8a86'); windows(g, 0.29, 0.29, 0.71, 0.71, 105, 139, 5, 3, GLASS); hip(g, 0.29, 0.29, 0.71, 0.71, 140, 24, '#4f8a78', 0.49); },
    (g) => { box(g, 0.05, 0.05, 0.95, 0.95, 0, 10, '#a39f96'); box(g, 0.1, 0.1, 0.52, 0.52, 10, 146, '#8fb2c2', '#66757c'); windows(g, 0.1, 0.1, 0.52, 0.52, 11, 146, 19, 3, '#4d6b7b'); box(g, 0.46, 0.46, 0.9, 0.9, 10, 118, '#a9c4ce', '#66757c'); windows(g, 0.46, 0.46, 0.9, 0.9, 11, 118, 15, 3, '#547485'); },
  ],
];
function mast(g, u, v, z, h) { if (PASS === 1) return; const C = at(u, v), [x, y] = iso(...C, z); part([C[0] - 0.02, C[1] - 0.02, C[0] + 0.02, C[1] + 0.02], z, z + h, () => { g.fillStyle = '#6a6f73'; g.fillRect(x - 0.8, y - h, 1.6, h); g.fillStyle = '#e2503a'; g.beginPath(); g.arc(x, y - h, 1.7, 0, 7); g.fill(); }); }
const SHOP = [null, // affärer: lanthandel, butikshus, varuhus och kontor
  (g, c, v) => { const w = [FALU, '#e8c96f', '#dfe3dc', '#8fb0bd'][v]; box(g, 0.12, 0.24, 0.88, 0.7, 0, 12, w); shopfront(g, 0.12, 0.24, 0.88, 0.7, 10, c, 4); gable(g, 0.12, 0.24, 0.88, 0.7, 12, 10, w, ROOF); awning(g, 0.16, 0.84, 0.7, 10, c); flat(g, 0.1, 0.72, 0.9, 0.96, '#c9c2b0'); },
  (g, c, v) => { const w = BLOCK[v]; box(g, 0.1, 0.16, 0.9, 0.76, 0, 22, w); windows(g, 0.1, 0.16, 0.9, 0.76, 12, 22, 1, 5, WHITE); shopfront(g, 0.1, 0.16, 0.9, 0.76, 10, c, 5); hip(g, 0.1, 0.16, 0.9, 0.76, 22, 9, v % 2 ? ROOF : TILEROOF); awning(g, 0.14, 0.86, 0.76, 10, c); },
  (g, c, v) => { const w = BLOCK[v + 1]; box(g, 0.08, 0.1, 0.92, 0.86, 0, 32, w, '#8b8a86'); windows(g, 0.08, 0.1, 0.92, 0.86, 12, 32, 2, 6, GLASS); shopfront(g, 0.08, 0.1, 0.92, 0.86, 11, c, 5); awning(g, 0.1, 0.9, 0.86, 11, c); roofBits(g, 32); },
  (g, c) => { box(g, 0.06, 0.06, 0.94, 0.94, 0, 42, '#e6e0d2', '#8b8a86'); windows(g, 0.06, 0.06, 0.94, 0.94, 15, 40, 3, 7, '#7fa3b3'); shopfront(g, 0.06, 0.06, 0.94, 0.94, 13, c, 6); box(g, 0.2, 0.86, 0.8, 0.9, 42, 50, c); roofBits(g, 42, 0.25, 0.25); },
  (g, c, v) => { const w = BLOCK[v]; shopfront(g, 0.05, 0.05, 0.95, 0.95, 14, c, 6, 1); box(g, 0.12, 0.12, 0.88, 0.88, 14, 68, w, '#8b8a86'); windows(g, 0.12, 0.12, 0.88, 0.88, 16, 68, 6, 6, GLASS); box(g, 0.3, 0.82, 0.7, 0.86, 68, 77, c); roofBits(g, 68, 0.3, 0.25); },
  (g, c, v) => { const w = ['#7fa6b8', '#8f9ea6', '#a7b8a6', '#b9a68f'][v]; shopfront(g, 0.05, 0.05, 0.95, 0.95, 14, c, 6, 1); box(g, 0.15, 0.15, 0.85, 0.85, 14, 102, w, '#66757c'); windows(g, 0.15, 0.15, 0.85, 0.85, 16, 100, 11, 6, '#3f5c6b'); box(g, 0.26, 0.78, 0.74, 0.83, 102, 112, c); },
  (g, c, v) => { const w = ['#86adbf', '#94a4ad', '#7f9c94', '#a5a0b8'][v]; shopfront(g, 0.04, 0.04, 0.96, 0.96, 14, c, 7, 1); box(g, 0.14, 0.14, 0.86, 0.86, 14, 148, w, '#66757c'); windows(g, 0.14, 0.14, 0.86, 0.86, 16, 147, 17, 6, '#3c5866'); box(g, 0.24, 0.24, 0.76, 0.76, 148, 158, mix(w, '#20303a', 0.35), '#56636a'); mast(g, 0.4, 0.4, 158, 22); },
];
const tall = l => [0, 62, 68, 82, 112, 132, 172, 218][l];
const lot = (l, f) => sprite(88, tall(l), 36, tall(l) - 38, g => scene(g, () => { flat(g, 0.04, 0.04, 0.96, 0.96, l < 3 ? LAWN : PAVE); f(g); }));
const house = (l, v) => { const f = HOUSE[l][v % 3]; return lot(l, g => f(g, l < 3 ? COT[(v * 3 + l) % COT.length] : BLOCK[(v * 5 + l) % BLOCK.length], v)); };
const shop = (l, v) => lot(l, g => SHOP[l](g, SHOPCOL[v], v));
const church = v => lot(4, g => { const w = v ? '#d9b98a' : '#f2eee4'; flat(g, 0.02, 0.02, 0.98, 0.98, '#8fb05f'); box(g, 0.34, 0.32, 0.92, 0.68, 0, 18, w); windows(g, 0.34, 0.32, 0.92, 0.68, 3, 17, 1, 4, WHITE); gable(g, 0.34, 0.32, 0.92, 0.68, 18, 14, w, ROOF); box(g, 0.08, 0.34, 0.38, 0.66, 0, 38, w); windows(g, 0.08, 0.34, 0.38, 0.66, 24, 36, 1, 1, WHITE); hip(g, 0.08, 0.34, 0.38, 0.66, 38, 30, '#4f7468', 0.49); birch(g, 0.8, 0.88, 18, '#86ab50'); birch(g, 0.2, 0.9, 16, '#8db354'); });
const pump = () => lot(2, g => { flat(g, 0.02, 0.02, 0.98, 0.98, '#a7a49c'); box(g, 0.08, 0.1, 0.5, 0.42, 0, 10, '#f0ece1', '#8b8a86'); shopfront(g, 0.08, 0.1, 0.5, 0.42, 9, own('#c8452f'), 3); for (const u of [0.42, 0.66]) { box(g, u, 0.66, u + 0.07, 0.76, 0, 7, own('#c8452f')); } box(g, 0.58, 0.68, 0.61, 0.71, 0, 17, '#8f9496'); box(g, 0.28, 0.52, 0.92, 0.9, 17, 20, own('#c8452f'), '#f5f1e6'); if (PASS !== 1) spot(at(0.9, 0.16), 0.02, 35, () => { const [x, y] = iso(...at(0.9, 0.16)); g.fillStyle = '#55595c'; g.fillRect(x - 0.8, y - 26, 1.6, 26); g.fillStyle = own('#c8452f'); g.beginPath(); g.roundRect(x - 5, y - 35, 10, 11, 2); g.fill(); g.fillStyle = '#fff'; g.fillRect(x - 3, y - 31, 6, 1.6); g.fillRect(x - 3, y - 28, 6, 1.6); }); });

/** En affär som ägs av ett bolag: låg butik med markis, skylt på taket och varor utanför i bolagets färg. */
const market = () => lot(2, g => { const c = own('#c8452f'); flat(g, 0.02, 0.02, 0.98, 0.98, '#c9c2b0'); box(g, 0.08, 0.08, 0.92, 0.7, 0, 17, '#efe9db', '#8b8a86'); shopfront(g, 0.08, 0.08, 0.92, 0.7, 11, c, 5); awning(g, 0.1, 0.9, 0.7, 11, c); box(g, 0.14, 0.58, 0.86, 0.66, 17, 27, c, mix(c, '#ffffff', 0.35)); box(g, 0.2, 0.16, 0.4, 0.34, 17, 21, '#b9b4a8'); box(g, 0.14, 0.82, 0.3, 0.92, 0, 5, '#a3713f', '#6fa84f'); box(g, 0.36, 0.82, 0.52, 0.92, 0, 5, '#a3713f', '#d9792b'); });
const chimney = (g, u, v, z, h, c = '#a8604a') => { cyl(g, u, v, 0.055, z, z + h, c, '#3a3432'); };
const pile = (g, u, v, r, h, col) => { if (PASS === 1) return; const C = at(u, v), [x, y] = iso(...C), w = r * TW * 1.4; spot(C, r * 0.7, h, () => { poly(g, [[x - w, y], [x - w * 0.2, y - h], [x + w * 0.1, y + w * 0.4]], shade(col, 1.15)); poly(g, [[x + w * 0.1, y + w * 0.4], [x - w * 0.2, y - h], [x + w, y]], shade(col, 0.8)); }); };
function headframe(g, u, v, col) { if (PASS === 1) return; const C = at(u, v), [x, y] = iso(...C); spot(C, 0.12, 50, () => { g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 9, y + 2); g.lineTo(x - 3, y - 46); g.lineTo(x + 3, y - 46); g.lineTo(x + 9, y + 2); g.moveTo(x - 7, y - 14); g.lineTo(x + 5, y - 30); g.moveTo(x + 7, y - 14); g.lineTo(x - 5, y - 30); g.moveTo(x + 3, y - 44); g.lineTo(x + 24, y + 2); g.stroke(); g.lineWidth = 1.8; g.beginPath(); g.arc(x, y - 47, 6, 0, 7); g.stroke(); }); }
const IND = { // rutmått 0..2
  kolgruva(g) { flat(g, 0, 0, 2, 2, '#8d8778'); headframe(g, 0.75, 0.7, '#3e4447'); box(g, 1.05, 0.25, 1.75, 0.8, 0, 17, FALU); gable(g, 1.05, 0.25, 1.75, 0.8, 17, 9, FALU, ROOF); pile(g, 0.6, 1.5, 0.35, 15, '#35353a'); pile(g, 1.35, 1.5, 0.28, 11, '#3e3e44'); },
  jarngruva(g) { flat(g, 0, 0, 2, 2, '#a08a72'); box(g, 0.2, 0.2, 0.8, 0.7, 0, 20, '#74808a'); gable(g, 0.2, 0.2, 0.8, 0.7, 20, 8, '#74808a', '#4c545b'); headframe(g, 1.2, 0.75, '#8a3a26'); pile(g, 0.6, 1.5, 0.34, 14, '#a4563a'); pile(g, 1.45, 1.45, 0.3, 12, '#92492f'); },
  skogsbruk(g) { flat(g, 0, 0, 2, 2, '#8fa65c'); for (const [a, b, h] of [[0.3, 0.3, 34], [0.8, 0.2, 28], [1.4, 0.25, 36], [1.8, 0.6, 30], [0.2, 0.9, 30], [0.25, 1.6, 26]]) spruce(g, a, b, h, '#2f6045'); box(g, 0.7, 0.75, 1.2, 1.15, 0, 9, FALU); gable(g, 0.7, 0.75, 1.2, 1.15, 9, 7, FALU, ROOF); for (let k = 0; k < 3; k++) box(g, 0.75, 1.42 + k * 0.13, 1.7, 1.53 + k * 0.13, 0, 6 + (k === 1 ? 4 : 0), '#a3713f', '#c39a63'); },
  bondgard(g) { flat(g, 0, 0, 2, 2, '#a5bb62'); for (let k = 0; k < 9; k++) flat(g, 0.05, 1.06 + k * 0.1, 1.95, 1.11 + k * 0.1, k % 2 ? '#d9b75a' : '#c9a748'); box(g, 0.2, 0.2, 1.1, 0.7, 0, 16, FALU); windows(g, 0.2, 0.2, 1.1, 0.7, 0, 15, 1, 4, WHITE); gable(g, 0.2, 0.2, 1.1, 0.7, 16, 13, FALU, ROOF); box(g, 1.35, 0.45, 1.75, 0.8, 0, 10, '#e9dfc4'); gable(g, 1.35, 0.45, 1.75, 0.8, 10, 8, '#e9dfc4', TILEROOF); cyl(g, 1.35, 0.2, 0.1, 0, 26, '#b9c0c2'); },
  oljekalla(g) { flat(g, 0, 0, 2, 2, '#9a917c'); for (const [a, b] of [[0.6, 0.6], [1.4, 1.2]]) { if (PASS === 1) continue; const [x, y] = iso(...at(a, b)); spot(at(a, b), 0.12, 26, () => { g.strokeStyle = '#33383c'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(x - 7, y); g.lineTo(x, y - 20); g.lineTo(x + 7, y); g.moveTo(x - 15, y - 14); g.lineTo(x + 14, y - 25); g.moveTo(x - 15, y - 14); g.lineTo(x - 15, y + 3); g.stroke(); g.fillStyle = '#c9622f'; g.fillRect(x + 10, y - 27, 7, 9); }); } cyl(g, 1.4, 0.4, 0.2, 0, 16, '#d8d3c4'); cyl(g, 0.5, 1.5, 0.2, 0, 16, '#d8d3c4'); },
  stalverk(g) { flat(g, 0, 0, 2, 2, '#8a8680'); chimney(g, 0.3, 0.3, 0, 62); chimney(g, 0.65, 0.3, 0, 54); box(g, 0.15, 0.55, 1.2, 1.3, 0, 26, own('#6d7982')); gable(g, 0.15, 0.55, 1.2, 1.3, 26, 9, own('#6d7982'), '#4a545c'); cyl(g, 1.55, 0.6, 0.22, 0, 40, '#8a4a36', '#e8843c'); box(g, 1.3, 1.1, 1.85, 1.75, 0, 14, own('#9b5b43')); pile(g, 0.5, 1.65, 0.24, 9, '#a4563a'); },
  sagverk(g) { flat(g, 0, 0, 2, 2, '#b6a680'); box(g, 0.15, 0.25, 1.35, 0.95, 0, 15, own(FALU)); windows(g, 0.15, 0.25, 1.35, 0.95, 1, 14, 1, 5, WHITE); gable(g, 0.15, 0.25, 1.35, 0.95, 15, 10, own(FALU), ROOF); chimney(g, 1.65, 0.45, 0, 40); for (let k = 0; k < 3; k++) box(g, 0.2 + k * 0.55, 1.3, 0.62 + k * 0.55, 1.75, 0, 8 + k * 2, '#d9ab6c', '#ecc88f'); },
  livsmedel(g) { flat(g, 0, 0, 2, 2, '#b8b39f'); for (const [a, b] of [[0.35, 0.35], [0.8, 0.35], [1.25, 0.35]]) cyl(g, a, b, 0.17, 0, 42, '#ddd6c2'); box(g, 0.2, 0.75, 1.75, 1.45, 0, 20, own('#d8c08a'), '#a99f86'); windows(g, 0.2, 0.75, 1.75, 1.45, 2, 20, 2, 6, '#5c6b73'); chimney(g, 1.6, 0.4, 0, 44); },
  raffinaderi(g) { flat(g, 0, 0, 2, 2, '#969488'); cyl(g, 0.45, 0.45, 0.11, 0, 56, '#b8bec0'); cyl(g, 0.8, 0.4, 0.09, 0, 46, own('#c9622f')); cyl(g, 1.1, 0.35, 0.08, 0, 60, '#b8bec0'); cyl(g, 1.6, 0.6, 0.25, 0, 18, '#e4e0d3'); cyl(g, 0.45, 1.45, 0.27, 0, 18, '#e4e0d3', OWN ? THEME : undefined); cyl(g, 1.45, 1.45, 0.27, 0, 18, '#e4e0d3', OWN ? THEME : undefined); box(g, 0.75, 0.9, 1.15, 1.3, 0, 13, own('#7a868d')); },
  fabrik(g) { flat(g, 0, 0, 2, 2, '#a5a198'); chimney(g, 0.3, 0.25, 0, 54); chimney(g, 0.6, 0.25, 0, 54); box(g, 0.15, 0.5, 1.85, 1.55, 0, 20, own('#b06a4c'), '#7f7a72'); windows(g, 0.15, 0.5, 1.85, 1.55, 3, 19, 1, 8, '#e9e2c4'); for (let k = 0; k < 4; k++) { const a = 0.15 + k * 0.425; const e = a + 0.425, B = own('#b06a4c'); solid(g, [[[[a, 0.5, 20], [a, 1.55, 20], [a, 1.55, 31], [a, 0.5, 31]], '#dfe8ea'], [[[a, 1.55, 20], [e, 1.55, 20], [a, 1.55, 31]], B], [[[a, 0.5, 20], [e, 0.5, 20], [a, 0.5, 31]], B], [[[a, 0.5, 31], [e, 0.5, 20], [e, 1.55, 20], [a, 1.55, 31]], snowy('#77736e')]], 20, 31); } },
};
export const SMOKE = { stalverk: [0.3, 0.3, 62], sagverk: [1.65, 0.45, 40], livsmedel: [1.6, 0.4, 44], raffinaderi: [1.1, 0.35, 60], fabrik: [0.6, 0.25, 54] };

/** Spårets kurva genom en ruta från A till B. bits säger vilka ändar som går diagonalt i stället för rakt in. Används både när banan ritas och när fordon körs.
 *  la och lb: svängen är vid och börjar redan i rutan intill. Kanten flyttas då åt det hållet och banan går snett över den. */
export const SHIFT = 1 - Math.sqrt(0.75); // en cirkelbåge med radien en ruta, sedd en halv ruta från där den börjar
export function curve(A, B, C, bits, t, la, lb) {
  if (la || lb) {
    const bend = Math.abs(A[0] - B[0]) > 0.1 && Math.abs(A[1] - B[1]) > 0.1, sg = bend ? 1 : -1, r = 1 - t;
    const end = (E, l) => [E[0] + (l ? l[0] * SHIFT : 0), E[1] + (l ? l[1] * SHIFT : 0)], a = end(A, la), b = end(B, lb), D = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const grip = (E, p, l, k) => { const i = [(C[0] - E[0]) * 2, (C[1] - E[1]) * 2], h = D * (l ? 1 / 3 : bend ? 0.42 : 1 / 3); return bits & k ? [p[0] + (A[0] + B[0] - 2 * E[0]) / 3, p[1] + (A[1] + B[1] - 2 * E[1]) / 3] : l ? [p[0] + h * (i[0] * 0.866 + sg * l[0] * 0.5), p[1] + h * (i[1] * 0.866 + sg * l[1] * 0.5)] : [p[0] + h * i[0], p[1] + h * i[1]]; };
    const P = grip(A, a, la, 1), Q = grip(B, b, lb, 2); return [c => r ** 3 * a[c] + 3 * r * r * t * P[c] + 3 * r * t * t * Q[c] + t ** 3 * b[c], c => 3 * r * r * (P[c] - a[c]) + 6 * r * t * (Q[c] - P[c]) + 3 * t * t * (b[c] - Q[c])];
  }
  const P = c => (bits & 1 ? A[c] + (B[c] - A[c]) / 3 : A[c] + (C[c] - A[c]) * 2 / 3), Q = c => (bits & 2 ? B[c] + (A[c] - B[c]) / 3 : B[c] + (C[c] - B[c]) * 2 / 3), r = 1 - t;
  return [c => r ** 3 * A[c] + 3 * r * r * t * P(c) + 3 * r * t * t * Q(c) + t ** 3 * B[c], c => 3 * r * r * (P(c) - A[c]) + 6 * r * t * (Q(c) - P(c)) + 3 * t * t * (B[c] - Q(c))];
}
const EDGE = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]; // N E S W
const pairs = m => { const e = [0, 1, 2, 3].filter(d => m & (1 << d)), out = []; if (e.length === 1) out.push([e[0], -1]); for (let a = 0; a < e.length; a++) for (let b = a + 1; b < e.length; b++) out.push([e[a], e[b]]); return out; };
let BITS = 0, WIDE = 0; // vilka kanter i en sväng som fortsätter diagonalt, och åt vilket håll en vid sväng flyttar dem: 1-4 per kant, den andra gånger 5
let ROUND = false; // vägar får en rundad ände
const LEANS = [undefined, [0, -1], [1, 0], [0, 1], [-1, 0]];
function strokeNet(g, m, offs, width, col, dash) {
  g.lineWidth = width; g.strokeStyle = col; g.setLineDash(dash || []); g.lineCap = 'butt';
  for (const [a, b] of pairs(m)) for (const o of offs) {
    const P = []; g.beginPath();
    for (let k = 0; k <= 12; k++) {
      const t = k / 12, A = EDGE[a], B = b < 0 ? [0.5, 0.5] : EDGE[b], [q, dq] = curve(A, B, [0.5, 0.5], BITS, t, LEANS[WIDE % 5], LEANS[WIDE / 5 | 0]);
      let du = dq(0), dv = dq(1); if (!du && !dv) { du = 0.5 - A[0]; dv = 0.5 - A[1]; }
      const l = Math.hypot(du, dv) || 1, pu = q(0) - dv / l * o, pv = q(1) + du / l * o, p = iso(pu, pv, zAt(pu, pv));
      P.push(p);
    }
    if (SL && !dash) for (const [e, f] of [[P[0], P[1]], [P[12], P[11]]].slice(0, b < 0 ? 1 : 2)) { const l = Math.hypot(e[0] - f[0], e[1] - f[1]) || 1, x = (e[0] - f[0]) / l, y = (e[1] - f[1]) / l; e[0] += x * 3; e[1] += y * 3; } // täcker hacket där lutningen ändras
    P.forEach((p, k) => (k ? g.lineTo(...p) : g.moveTo(...p))); g.stroke(); if (ROUND && b < 0 && !dash) { const [x, y] = iso(0.5, 0.5, zAt(0.5, 0.5)); g.fillStyle = col; g.beginPath(); g.ellipse(x, y, width * 0.62, width * 0.4, 0, 0, 7); g.fill(); } // rundad vägände
  }
  g.setLineDash([]);
}
const bridge = (g, m) => { strokeNet(g, m, [0], 27, '#6f6250'); strokeNet(g, m, [0], 25, '#9a8a72'); for (const [a, b] of [[0.2, 0.9], [0.9, 0.9], [0.9, 0.2]]) { const [x, y] = iso(a, b); g.fillStyle = '#5c5145'; g.fillRect(x - 1.5, y, 3, 7); } };
function roadS(m, town, br) {
  return sprite(68, br ? 60 : 53, 34, 17, g => {
    if (br) bridge(g, m);
    if (m === 0) flat(g, 0.3, 0.3, 0.7, 0.7, '#6d6c69');
    ROUND = true; if (town) { strokeNet(g, m, [0], 23.5, '#a39c8b'); strokeNet(g, m, [0], 22.5, '#cfc8b7'); }
    else { if (!br) for (const w of [24, 22, 20]) strokeNet(g, m, [0], w, 'rgba(128,112,74,.16)'); strokeNet(g, m, [0], 18, br ? '#6b5f50' : '#b3a680'); }
    strokeNet(g, m, [0], 16, town ? '#59595c' : '#64625e'); strokeNet(g, m, [0], 14.6, town ? '#66666a' : '#72706b'); ROUND = false;
    if ([5, 10, 3, 6, 9, 12].includes(m)) strokeNet(g, m, [0], 1, '#e8e2cc', [4, 4]);
  });
}
function railS(m, br, cross) {
  return sprite(68, br ? 60 : 53, 34, 17, g => {
    if (br) bridge(g, m);
    if (m === 0) flat(g, 0.35, 0.35, 0.65, 0.65, '#94897a');
    if (!cross) { for (const w of [18, 16.5, 15]) strokeNet(g, m, [0], w, 'rgba(110,98,80,.2)'); strokeNet(g, m, [0], 13.5, '#a69b89'); strokeNet(g, m, [0], 11.5, '#b0a593'); }
    strokeNet(g, m, [0], 10, '#66503c', [2, 3]);
    strokeNet(g, m, [-0.09, 0.09], 1.5, '#3f4347'); strokeNet(g, m, [-0.09, 0.09], 0.6, '#cfd4d6');
  });
}
/** main är rutan med stationshuset, de andra perrongrutorna får bänkar, lampor och skärmtak. Varje nivå är mer utbyggd. */
function stationS(kind, m, lvl, main) {
  const ns = m & 5 && !(m & 10), stone = ['#b9ab8d', '#cbc3b2', '#ddd8cb'][lvl - 1], edge = ['#a89a7d', '#e9e2cf', '#f4ecd0'][lvl - 1];
  return { ground: sprite(72, 46, 36, 4, g => flat(g, 0.02, 0.02, 0.98, 0.98, kind === 'road' ? ['#c4bba4', '#c9c3b2', '#d3cfc3'][lvl - 1] : ['#b8ae9b', '#bab3a4', '#c6c1b5'][lvl - 1])),
    top: sprite(72, 110, 36, 72, g => {
      if (kind === 'road') return busStop(g, lvl);
      const S = (a, b, c, d, z0, z1, col, top) => (ns ? box(g, a, b, c, d, z0, z1, col, top) : box(g, b, a, d, c, z0, z1, col, top)), h = [2, 3, 4][lvl - 1];
      const lamp = b => { S(0.2, b, 0.22, b + 0.02, h, h + 13, '#3d4246'); S(0.18, b - 0.02, 0.24, b + 0.04, h + 13, h + 15.5, '#ffe9a0'); }, bench = b => { S(0.08, b, 0.14, b + 0.16, h, h + 2.6, '#7a5836'); };
      const roof = (b0, b1, col, z) => { for (const b of [b0 + 0.04, (b0 + b1) / 2, b1 - 0.07]) S(0.17, b, 0.195, b + 0.025, h, z, '#e8e4d8'); S(0.02, b0, 0.26, b1, z, z + 2.4, col); };
      S(0, 0, 0.27, 1, 0, h, stone); S(0.245, 0, 0.27, 1, h, h + 0.4, edge);
      if (lvl === 1) { // träperrong med en liten stuga
        if (main) { S(0.03, 0.3, 0.19, 0.7, h, 12, FALU); S(0.01, 0.27, 0.22, 0.73, 12, 14.5, THEME); } else { bench(0.25); lamp(0.72); }
      } else if (lvl === 2) { // stenperrong, stationshus i två våningar och skärmtak
        if (main) { S(0.02, 0.1, 0.19, 0.9, h, 15, FALU); S(0, 0.07, 0.22, 0.93, 15, 17.5, THEME); S(0.02, 0.3, 0.2, 0.7, 17.5, 27, '#b8452e'); S(0, 0.27, 0.23, 0.73, 27, 30, THEME); } else { bench(0.14); bench(0.6); roof(0.06, 0.94, THEME, 15); }
      } else if (main) { // stor station med torn
        S(0.01, 0.02, 0.2, 0.98, h, 22, '#d9b98a'); S(0, 0, 0.23, 1, 22, 24.5, THEME); S(0.02, 0.2, 0.2, 0.8, 24.5, 34, '#e4c79b'); S(0, 0.17, 0.23, 0.83, 34, 37, THEME); S(0.04, 0.4, 0.19, 0.6, 37, 54, '#efe2c6'); S(0.02, 0.37, 0.21, 0.63, 54, 57, THEME); S(0.08, 0.46, 0.15, 0.54, 57, 63, THEME);
        const [x, y] = ns ? iso(0.19, 0.5, 47) : iso(0.5, 0.19, 47); g.fillStyle = '#fffdf2'; g.strokeStyle = '#2b2620'; g.lineWidth = 0.8; g.beginPath(); g.ellipse(x, y, 2.6, 3, 0, 0, 7); g.fill(); g.stroke(); g.beginPath(); g.moveTo(x, y - 2); g.lineTo(x, y); g.lineTo(x + 1.3, y + 0.6); g.stroke();
      } else { S(0.02, 0, 0.05, 1, h, 14, '#a9c4cc'); bench(0.12); bench(0.42); bench(0.72); roof(0, 1, THEME, 17); S(0.1, 0, 0.18, 1, 19.4, 21.5, '#bcd6dc'); }
    }),
    front: kind === 'rail' ? sprite(72, 74, 36, 32, g => {
      const S = (a, b, c, d, z0, z1, col, top) => (ns ? box(g, a, b, c, d, z0, z1, col, top) : box(g, b, a, d, c, z0, z1, col, top)), h = [2, 3, 4][lvl - 1];
      if (lvl === 1) return main ? S(0.77, 0.1, 0.98, 0.9, 0, h, stone) : undefined; // enkel station: bara en brygga på andra sidan
      S(0.75, 0, 1, 1, 0, h, stone); S(0.75, 0, 0.775, 1, h, h + 0.4, edge);
      for (const b of lvl === 3 ? [0.2, 0.75] : [0.5]) { S(0.9, b, 0.92, b + 0.02, h, h + 12, '#3d4246'); S(0.88, b - 0.02, 0.94, b + 0.04, h + 12, h + 14.5, '#ffe9a0'); }
      if (lvl === 3) S(0.86, 0.4, 0.97, 0.6, h, h + 3, '#6f9a4e', '#7fae58');
    }) : null };
}
/** Depå: en hall som vägen eller spåret går rakt igenom, med portar i båda ändar. */
function depotS(kind, ns) {
  const rail = kind === 'rail', h = rail ? 19 : 16, col = rail ? '#a4573f' : '#d9d3c4', S = (a, b, c, d, z0, z1, k, top) => (ns ? box(g0, a, b, c, d, z0, z1, k, top) : box(g0, b, a, d, c, z0, z1, k, top)); let g0;
  return { ground: sprite(72, 46, 36, 4, g => flat(g, 0.02, 0.02, 0.98, 0.98, '#a9a59b')),
    top: sprite(72, 100, 36, 62, g => {
      g0 = g; S(0.05, 0.07, 0.95, 0.93, 0, h, col); const P = (a, b, z) => (ns ? iso(a, b, z) : iso(b, a, z)), quad = (a, c, b, z0, z1, k) => poly(g, [P(a, b, z0), P(c, b, z0), P(c, b, z1), P(a, b, z1)], k), side = (b, d, z0, z1, k) => poly(g, [P(0.95, b, z0), P(0.95, d, z0), P(0.95, d, z1), P(0.95, b, z1)], k);
      quad(0.24, 0.76, 0.932, 0, h - 5, '#e9e4d6'); quad(0.28, 0.72, 0.934, 0, h - 6.5, '#26292c'); // porten
      for (const b of [0.16, 0.4, 0.64]) { side(b, b + 0.17, 5, h - 4, '#f1ecdf'); side(b + 0.02, b + 0.15, 6, h - 5, '#5f7f8f'); }
      S(0.02, 0.04, 0.98, 0.96, h, h + 3, THEME); S(0.3, 0.16, 0.7, 0.84, h + 3, h + 7, '#c9dde2', '#dcebee'); // tak i företagets färg med lanternin
      if (rail) { S(0.1, 0.12, 0.2, 0.22, h + 3, h + 15, '#7d4433'); } else { S(0.08, 0.72, 0.13, 0.9, h + 3, h + 13, '#f0c93a'); }
    }) };
}
function busStop(g, lvl) { // hörnen är fria oavsett hur vägen går
  const pole = (u, v) => { const [x, y] = iso(u, v); g.fillStyle = '#444'; g.fillRect(x - 0.6, y - 20, 1.3, 20); g.fillStyle = '#f0c93a'; g.beginPath(); g.arc(x, y - 21, 3.6, 0, 7); g.fill(); g.fillStyle = '#2b2620'; g.fillRect(x - 1.8, y - 21.6, 3.6, 1.3); };
  const shelter = (u, v) => { box(g, u, v, u + 0.24, v + 0.24, 0, 1.5, '#d6d0c0'); box(g, u + 0.02, v + 0.02, u + 0.06, v + 0.22, 1.5, 13, '#8fb4c4'); box(g, u + 0.08, v + 0.06, u + 0.13, v + 0.2, 1.5, 4.5, '#7a5836'); box(g, u + 0.2, v + 0.2, u + 0.22, v + 0.22, 1.5, 13, '#e8e4d8'); box(g, u - 0.01, v - 0.01, u + 0.25, v + 0.25, 13, 15, THEME); };
  if (lvl === 1) { box(g, 0.05, 0.05, 0.25, 0.25, 0, 1, '#b3a680'); box(g, 0.07, 0.08, 0.12, 0.22, 1, 3.6, '#7a5836'); pole(0.24, 0.14); return; } // stolpe och bänk
  if (lvl === 2) { shelter(0.03, 0.03); pole(0.31, 0.12); shelter(0.73, 0.03); return; } // två väntkurer
  box(g, 0.02, 0.02, 0.28, 0.28, 0, 2, '#d6d0c0'); box(g, 0.03, 0.03, 0.25, 0.25, 2, 32, '#e8e0cc'); for (const z of [5, 14, 23]) box(g, 0.025, 0.025, 0.258, 0.258, z, z + 5, '#6f93a3'); box(g, 0.01, 0.01, 0.28, 0.28, 32, 35, THEME); box(g, 0.1, 0.1, 0.18, 0.18, 35, 41, '#f0c93a'); // terminal
  shelter(0.73, 0.03); shelter(0.03, 0.73); pole(0.33, 0.12); box(g, 0.74, 0.74, 0.97, 0.97, 0, 2.5, '#cfc8b4'); box(g, 0.77, 0.77, 0.94, 0.94, 2.5, 5.5, '#6f9a4e', '#7fae58');
}

/** Lagerruta med 0-9 staplar av godset. */
function yard(g, c, n) {
  const col = CARGO[c].color;
  flat(g, 0.03, 0.03, 0.97, 0.97, '#8f897b'); flat(g, 0.07, 0.07, 0.93, 0.93, '#bcb4a1');
  for (let k = 0; k < n; k++) {
    const u = 0.23 + (k % 3) * 0.27, v = 0.23 + (k / 3 | 0) * 0.27;
    if (c === 'kol' || c === 'malm' || c === 'sad') pile(g, u, v + 0.04, 0.13, 9, col);
    else if (c === 'timmer') for (const [a, z] of [[-0.05, 0], [0.05, 0], [0, 4]]) box(g, u - 0.11, v + a - 0.045, u + 0.11, v + a + 0.045, z, z + 4, col, '#c39a63');
    else if (c === 'virke') for (let z = 0; z < 3; z++) box(g, u - 0.11, v - 0.09, u + 0.11, v + 0.09, z * 3, z * 3 + 2.4, col);
    else if (c === 'olja' || c === 'bransle') for (const [a, b] of [[-0.05, -0.05], [0.06, 0.05]]) cyl(g, u + a, v + b, 0.055, 0, 8, col);
    else if (c === 'stal') for (const a of [-0.05, 0.06]) cyl(g, u + a, v, 0.06, 0, 6, col, '#dfe6ea');
    else { box(g, u - 0.1, v - 0.1, u + 0.1, v + 0.1, 0, 9, col); box(g, u - 0.1, v - 0.02, u + 0.1, v + 0.02, 9, 9.6, '#f3efe4'); }
  }
}

const SEASONS = [ // färger per årstid: vinter, vår, sommar, höst. [gräs, skogsmark, åker a, åker b]
  { grass: ['#e8eef1', '#e4ebef', '#ebf1f3', '#e6edf0'], wood: ['#dbe4e6', '#d7e1e3', '#dfe7e9', '#d9e3e5'], field: ['#e9eceb', '#e2e7e7'], furrow: 'rgba(120,120,110,.22)' },
  { grass: ['#9cc063', '#98bc5f', '#a0c367', '#96ba5d'], wood: ['#86a85b', '#82a457', '#8aac5f', '#80a255'], field: ['#a07f57', '#94744d'], furrow: 'rgba(70,48,28,.28)' },
  { grass: ['#8fb35b', '#8bb058', '#93b75f', '#89ad56'], wood: ['#7b9d53', '#77994f', '#7fa157', '#75974d'], field: ['#a4bb54', '#c9ba5e'], furrow: 'rgba(75,95,35,.28)' },
  { grass: ['#aeb060', '#aaac5c', '#b2b464', '#a8aa5a'], wood: ['#a09355', '#9c8f51', '#a49759', '#9a8d4f'], field: ['#dcb651', '#c9ab66'], furrow: 'rgba(140,100,35,.32)' },
];
export const SPILL = [-1, 4, 5, 0, 1, 2, 3, 2.5]; // vilken mark som tonar in över vilken: högre tal läggs över lägre
/** Synliga bildpunkter på en ruta med lutningen sl: plats i bilden och läge (u, v) i rutan. */
function surface(sl, W, H, OX, OY, edge = 0.03) {
  const z = [0, 1, 2, 3].map(k => LV * (sl >> k & 1)), C = [[0, -z[0], 0, 0], [TW, TH - z[1], 1, 0], [0, 2 * TH - z[2], 1, 1], [-TW, TH - z[3], 0, 1]];
  const tri = z[0] === z[2] ? [[0, 1, 2, z[1] - z[0], z[2] - z[1]], [0, 2, 3, z[2] - z[3], z[3] - z[0]]] : [[0, 1, 3, z[1] - z[0], z[3] - z[0]], [1, 2, 3, z[2] - z[3], z[2] - z[1]]];
  const px = []; // synliga bildpunkter: plats, läge i rutan och ljus
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const X = x + 0.5 - OX, Y = y + 0.5 - OY; let best = null;
    for (const [a, b, c] of tri) {
      const [A, B, D] = [C[a], C[b], C[c]], q = (B[1] - D[1]) * (A[0] - D[0]) + (D[0] - B[0]) * (A[1] - D[1]); if (Math.abs(q) < 20) continue;
      const l = ((B[1] - D[1]) * (X - D[0]) + (D[0] - B[0]) * (Y - D[1])) / q, m = ((D[1] - A[1]) * (X - D[0]) + (A[0] - D[0]) * (Y - D[1])) / q, o = 1 - l - m, least = Math.min(l, m, o);
      if (least >= -edge && (!best || least > best[0])) best = [least, l * A[2] + m * B[2] + o * D[2], l * A[3] + m * B[3] + o * D[3]];
    }
    if (best) px.push([(y * W + x) * 4, best[1], best[2], 1]);
  }
  return px;
}
/** Ljus och skugga på marken: en bild per hörn som är starkast där och tonar ut mot de andra. Fyra lagda på varandra ger en mjuk övergång över rutan, och grannen fortsätter där den slutar. */
export const GLOW = 0.34;
function lights() {
  const W = 68, H = 56, OX = 34, OY = 19, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d', { willReadFrequently: true }), im = g.createImageData(W, H);
  return [[18, 34, 52], [255, 250, 205]].map(col => many2(15, sl => { const px = surface(sl, W, H, OX, OY, 0); return many2(4, k => {
    im.data.fill(0); for (const [i, u, v] of px) { const a = k === 1 || k === 2 ? u : 1 - u, b = k > 1 ? v : 1 - v; im.data.set([...col, Math.max(0, Math.min(1, a)) * Math.max(0, Math.min(1, b)) * GLOW * 255], i); }
    g.putImageData(im, 0, 0); return sprite(W, H, OX, OY, q => q.drawImage(cv, -OX, -OY, W, H), 1);
  }); }));
}
/** Mjuka övergångar mellan marktyper. Bild 0-3 tonar från kanterna N, O, S, V och 4-7 från hörnen N, O, S, V. Ljuset följer lutningen. */
function blends(cols, reach = 0.72) {
  const W = 68, H = 56, OX = 34, OY = 19, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d', { willReadFrequently: true }), im = g.createImageData(W, H);
  const smooth = d => { const t = Math.max(0, Math.min(1, 1 - d / reach)); return t * t * (3 - 2 * t); }, all = many2(cols.length, () => many2(15, () => []));
  for (let sl = 0; sl < 15; sl++) {
    const px = surface(sl, W, H, OX, OY);
    for (let k = 0; k < 8; k++) {
      const alpha = px.map(([, u, v]) => { const [cu, cv2] = [[0, 0], [1, 0], [1, 1], [0, 1]][k & 3]; if (k > 3) return smooth(Math.hypot(u - cu, v - cv2)); const d = [v, 1 - u, 1 - v, u][k], a = k & 1 ? v : u; return smooth(d + 0.18 * reach * Math.sin(Math.PI * a) * Math.sin(a * 9 + k * 2.1)); });
      cols.forEach((col, c) => {
        const n = parseInt(col.slice(1), 16), R = n >> 16, G = n >> 8 & 255, B = n & 255; im.data.fill(0);
        px.forEach(([i, , , f], j) => { im.data[i] = R * f; im.data[i + 1] = G * f; im.data[i + 2] = B * f; im.data[i + 3] = alpha[j] * 255; });
        g.putImageData(im, 0, 0); all[c][sl].push(sprite(W, H, OX, OY, q => q.drawImage(cv, -OX, -OY, W, H), 1));
      });
    }
  }
  return all;
}
/** Strandkant inne i en vattenruta: sand vid land, sedan grunt vatten som tonar ut. mask: land vid kanterna N O S V (bit 0-3) och hörnen N O S V (bit 4-7). */
function shoreTile(mask, sand) {
  const W = 68, H = 38, K = 2, cv = document.createElement('canvas'); cv.width = W * K; cv.height = H * K; const g = cv.getContext('2d'), im = g.createImageData(W * K, H * K), rgb = c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16));
  const S = rgb(sand), M = rgb(mix(sand, '#8a7a58', 0.35)), T = rgb('#8fcad0'), st = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const near = (a, b) => { const h = Math.max(0, Math.min(1, 0.5 + (b - a) / 0.7)); return b + (a - b) * h - 0.35 * h * (1 - h); }; // rundar av där två stränder möts
  for (let y = 0; y < H * K; y++) for (let x = 0; x < W * K; x++) {
    const X = (x + 0.5) / K - 34, Y = (y + 0.5) / K - 3, u = (X / TW + Y / TH) / 2, v = (Y / TH - X / TW) / 2; if (Math.min(u, v, 1 - u, 1 - v) < -0.03) continue;
    let d = 9; for (let k = 0; k < 4; k++) if (mask >> k & 1) { const a = k & 1 ? v : u; d = near([v, 1 - u, 1 - v, u][k] + 0.07 * Math.sin(Math.PI * Math.max(0, Math.min(1, a))) * Math.sin(a * 8 + k * 1.7), d); }
    for (let k = 0; k < 4; k++) if (mask >> 4 + k & 1) d = Math.min(d, Math.hypot(u - (k === 1 || k === 2 ? 1 : 0), v - (k > 1 ? 1 : 0)));
    const wet = st(0.02, 0.15, d), out = st(0.1, 0.2, d), a = d < 0.2 ? 1 - out * 0.35 : 0.65 * (1 - st(0.2, 0.5, d)), c = [0, 1, 2].map(j => (S[j] * (1 - wet) + M[j] * wet) * (1 - out) + T[j] * out), i = (y * W * K + x) * 4;
    im.data.set([...c, a * 255], i);
  }
  g.putImageData(im, 0, 0); return sprite(W, H, 34, 3, q => q.drawImage(cv, -34, -3, W, H));
}
const many2 = (n, f) => Array.from({ length: n }, (_, i) => f(i));

export function makeSprites() {
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i)), rnd = (k, i) => ((k * 7919 + i * 104729 + 13) % 997) / 997;
  const P = {};
  const speck = (g, k, n, cols, len = 0) => { for (let i = 0; i < n; i++) { const u = 0.05 + rnd(k, i) * 0.9, v = 0.05 + rnd(k + 5, i * 3) * 0.9, [x, y] = iso(u, v, zAt(u, v)); g.fillStyle = cols[i % cols.length]; len ? g.fillRect(x, y - len, 0.9, len) : g.fillRect(x - 0.7, y - 0.4, 1.5, 0.9); } };
  const cache = {}, ground = (raw, key = '', extra, cols = key === 'f' || key === 'F' ? raw : raw.map(c => mix(c, raw[0], 0.55))) => (cache[cols.join() + key] ??= many(15, sl => cols.slice(sl ? 2 : 0).map((c, k) => sloped(sl, () => sprite(68, 56, 34, 19, g => { tile(g, c); extra?.(g, k, sl); })))));
  const lines = (col, turn) => g => { const at = (u, v) => (turn ? iso(v, u, zAt(v, u)) : iso(u, v, zAt(u, v))); for (let q = 0.05; q < 1; q += 0.143) poly(g, [at(0, q), at(1, q), at(1, q + 0.055), at(0, q + 0.055)], col); };
  const white = (cols, t) => cols.map(c => mix(c, '#eef3f5', t));
  const water = ['#5799b6', '#5596b4', '#5394b2', '#5192b0'].map((c, k) => sprite(68, 40, 34, 3, g => { tile(g, c); speck(g, k, 7, ['rgba(255,255,255,.13)', 'rgba(20,60,90,.12)']); }));
  P.water = water;
  const grounds = (C, q) => {
    const W = q === 0, tufts = [['rgba(140,160,170,.25)', 'rgba(255,255,255,.7)'], ['rgba(70,110,40,.35)', 'rgba(255,240,150,.8)', 'rgba(210,235,140,.5)'], ['rgba(60,95,35,.3)', 'rgba(190,215,120,.45)'], ['rgba(120,95,40,.3)', 'rgba(225,200,110,.5)']][q];
    const F = [C.field[0], C.field[1], C.field[0], C.field[1]];
    return [null, ground(C.grass, 'g', (g, k) => speck(g, k + q * 9, 16, tufts, W ? 0 : 1.6)), ground(C.wood, 'w', (g, k) => speck(g, k + q * 5, 14, q === 3 ? ['#c9702c', '#dba03a', '#a2562a'] : tufts)),
      ground(white(['#a3a08f', '#9d9a8a', '#a8a594', '#9a9787'], W ? 0.6 : 0)), ground(white(['#dccb99', '#d8c794', '#dfcf9e', '#d6c491'], W ? 0.6 : 0), 's', (g, k) => speck(g, k, 14, ['rgba(150,125,70,.3)', 'rgba(255,250,225,.6)'])),
      ground(F, 'f', lines(C.furrow)), ground(white(['#7f8a5a', '#7a8556', '#838d5c', '#778253'], [0.72, 0, 0, 0][q]).map(c => (q === 3 ? mix(c, '#a8783c', 0.35) : c)), 'b', (g, k) => speck(g, k, 12, tufts)), ground(white(['#a5a68a', '#9fa184', '#a9aa8f', '#9b9d80'], W ? 0.62 : 0), 'r', (g, k) => speck(g, k, 14, ['rgba(80,80,70,.25)', 'rgba(235,235,220,.4)'])),
      ground(F, 'F', lines(C.furrow, true))];
  };
  P.ground = []; P.blend = [];
  SEASONS.forEach((C, q) => {
    P.ground[q] = grounds(C, q); const T = [1, 2, 5, 6, 7], B = blends([C.grass[0], C.wood[0], C.field[0], q ? (q === 3 ? mix('#7f8a5a', '#a8783c', 0.35) : '#7f8a5a') : mix('#7f8a5a', '#eef3f5', 0.72), q ? '#a5a68a' : mix('#a5a68a', '#eef3f5', 0.62)]);
    P.blend[q] = []; T.forEach((t, k) => { P.blend[q][t] = B[k]; });
  });
  const sand = ['#dccb99', mix('#dccb99', '#eef3f5', 0.6)]; // utan och med snö
  P.shore = sand.map(col => { const L = {}; for (let e = 0; e < 16; e++) for (let c = 0; c < 16; c++) { let q = 0; for (let k = 0; k < 4; k++) if (c >> k & 1 && !(e >> k & 1) && !(e >> ((k + 3) & 3) & 1)) q |= 1 << k; if (q === c && (e || c)) L[e | c << 4] = shoreTile(e | c << 4, col); } return L; });
  P.bank = blends(sand, 0.4); // samma sand en bit upp på land
  const forest = se => many(12, k => { SEA = se; const s = sprite(84, 84, 40, 48, g => {
    const j = i => ((k * 37 + i * 53) % 17) / 17, pos = [[0.25, 0.22], [0.72, 0.28], [0.5, 0.5], [0.24, 0.72], [0.78, 0.75]];
    (k > 7 ? [pos[2], pos[(k & 1) * 3]].slice(k >> 1 & 1) : pos.filter((_, i) => i !== 2 || k % 2).slice(k % 3 === 0 ? 1 : 0)).forEach(([a, b], i) => { const h = 25 + j(i) * 14, u = a + j(i + 3) * 0.14 - 0.07, v = b + j(i + 5) * 0.14 - 0.07; (k + i) % 4 === 0 ? birch(g, u, v, h * 0.95, ['#86ab50', '#7ba14a'][k & 1]) : spruce(g, u, v, h, ['#2f6045', '#386b48', '#2a5740'][(k + i) % 3]); });
  }); SEA = 2; return s; });
  P.bog = many(2, w => many(8, k => sprite(72, 50, 36, 16, g => { // vattenpölar och tuvor, frusna på vintern
    const j = i => ((k * 31 + i * 47) % 19) / 19;
    for (let i = 0; i < (k > 3 ? k & 1 : 2); i++) { const [x, y] = iso(0.28 + i * 0.42 + j(i) * 0.12, 0.3 + j(i + 2) * 0.42); g.fillStyle = w ? '#b9d0da' : '#56707a'; g.beginPath(); g.ellipse(x, y, 7 + j(i + 4) * 5, 3 + j(i + 4) * 2, 0, 0, 7); g.fill(); g.fillStyle = w ? 'rgba(255,255,255,.7)' : 'rgba(190,215,220,.5)'; g.beginPath(); g.ellipse(x - 1.5, y - 0.6, 3.5, 1, 0, 0, 7); g.fill(); }
    for (let i = 0; i < (k > 3 ? 3 : 6); i++) { const [x, y] = iso(0.12 + j(i * 3 + 1) * 0.76, 0.12 + j(i * 5 + 2) * 0.76); g.strokeStyle = i % 2 ? '#b09a4f' : '#5f6d3a'; g.lineWidth = 1; g.beginPath(); for (const a of [-2, 0, 2]) { g.moveTo(x, y); g.lineTo(x + a, y - 5 - j(i) * 3); } g.stroke(); }
  })));
  P.rock = many(2, w => many(8, k => sprite(72, 54, 36, 18, g => { // släta hällar och block
    const j = i => ((k * 23 + i * 41) % 17) / 17;
    for (let i = 0; i < (k > 3 ? k & 1 : 3 - (k & 1)); i++) { const [x, y] = iso(0.2 + (i % 2) * 0.45 + j(i) * 0.16, 0.2 + (i >> 1) * 0.45 + j(i + 4) * 0.16), r = 5 + j(i + 7) * 6, h = 3 + j(i + 9) * 6; g.fillStyle = 'rgba(22,34,48,.16)'; g.beginPath(); g.ellipse(x + 3, y + 0.6, r, r * 0.35, 0, 0, 7); g.fill();
      poly(g, [[x - r, y], [x - r * 0.5, y - h], [x + r * 0.3, y - h * 1.1], [x + r * 0.1, y + r * 0.3]], w ? '#e3e8ea' : '#bdbaaa'); poly(g, [[x + r * 0.3, y - h * 1.1], [x + r, y - h * 0.2], [x + r * 0.75, y + r * 0.12], [x + r * 0.1, y + r * 0.3]], '#87857a'); }
  })));
  // Berg: 0-3 klippor och kullar, 4-7 medelhöga, 8-11 höga toppar med snö
  P.mount = many(2, w => many(12, k => sprite(110, 130, 55, 86, g => {
    const lvl = k >> 2, q = k & 3, j = n => ((k * 29 + n * 41) % 13) / 13 - 0.5, sp = [0.02, 0.12, 0.24][lvl], C = c => (w ? mix(c, '#eef3f6', 0.5) : c);
    const h = [9, 25, 46][lvl] + q * [2, 4, 5][lvl], [px, py] = iso(0.5 + j(1) * 0.4, 0.5 + j(2) * 0.4), t = [px, py - h];
    const L = iso(-sp, 1 + sp), F = iso(1 + sp, 1 + sp), R = iso(1 + sp, -sp), B = iso(-sp, -sp);
    const rl = [(t[0] + L[0]) / 2 + j(3) * 6, (t[1] + L[1]) / 2 - h * 0.1], rr = [(t[0] + R[0]) / 2 + j(4) * 6, (t[1] + R[1]) / 2 - h * 0.08], rf = [(t[0] + F[0]) / 2 + j(5) * 9, (t[1] + F[1]) / 2], mid = [(L[0] + F[0]) / 2 + j(6) * 8, (rl[1] + F[1]) / 2];
    poly(g, [B, L, rl, t, rr, R], C('#8c8a7d')); poly(g, [L, F, rf, t, rl], C('#aca998')); poly(g, [L, mid, rl], C('#9f9c8c')); poly(g, [F, R, rr, t, rf], C('#7a786f')); poly(g, [F, R, [(rr[0] + rf[0]) / 2, (rr[1] + rf[1]) / 2 + 3]], C('#6f6d65'));
    poly(g, [rl, t, rf, [(rl[0] + rf[0]) / 2, rf[1] + h * 0.12]], C('#bab7a8'));
    if (lvl === 2 || (w && lvl)) { const m = (p, f) => [t[0] + (p[0] - t[0]) * f, t[1] + (p[1] - t[1]) * f]; poly(g, [t, m(rl, 0.75), m([(rl[0] + rf[0]) / 2, (rl[1] + rf[1]) / 2], 0.5), m(rf, 0.7)], '#f5f6f2'); poly(g, [t, m(rf, 0.7), m([(rr[0] + rf[0]) / 2, (rr[1] + rf[1]) / 2], 0.45), m(rr, 0.7)], '#cdd8de'); }
  })));
  // Byggnader sedda från fyra håll och med eller utan snö
  P.forest = []; for (const k of ['house', 'shop', 'church', 'pump', 'ind']) P[k] = [[], []];
  for (const w of [1, 0]) for (let q = 0; q < 4; q++) { // allt som syns i samma vy packas ihop, så att grafikkortet slipper växla ark
    const from = (n, f) => { SNOW = !!w; TURN = q; SPAN = n; const r = f(); SNOW = false; TURN = 0; SPAN = 1; return r; };
    P.house[w][q] = from(1, () => [null, ...many(7, l => many(l < 2 ? 9 : 6, v => house(l + 1, v)))]);
    P.shop[w][q] = from(1, () => [null, ...many(7, l => many(l < 4 ? 4 : 3, v => shop(l + 1, v)))]);
    P.church[w][q] = from(1, () => many(2, church)); P.pump[w][q] = from(1, pump);
    P.ind[w][q] = from(2, () => Object.fromEntries(Object.keys(IND).map(t => [t, sprite(160, 150, 74, 78, g => scene(g, () => IND[t](g)))])));
  }
  for (let se = 0; se < 4; se++) P.forest[se] = forest(se);
  P.found = many(2, w => { SNOW = !!w; const r = sprite(72, 54, 36, 17, g => box(g, 0.02, 0.02, 0.98, 0.98, 0, LV, '#a39c8c', '#b3ac9a')); SNOW = false; return r; });
  P.yard = Object.fromEntries(Object.keys(CARGO).map(c => [c, many(10, n => sprite(76, 62, 36, 26, g => scene(g, () => yard(g, c, n))))]));
  const bent = (b, w, f) => { BITS = b; WIDE = w; const r = f(); BITS = WIDE = 0; return r; };
  P.light = lights();
  P.roadS = memo((m, town, br, sl, b, w = 0) => sloped(sl, () => bent(b, w, () => roadS(m, town, br)))); P.railS = memo((m, br, x, sl, b, w = 0) => sloped(sl, () => bent(b, w, () => railS(m, br, x))));
  for (let m = 0; m < 16; m++) { // alla väg- och spårformer i förväg, så att arken är klara från start
    for (let b = 0; b < ([3, 6, 9, 12].includes(m) ? 4 : 1); b++) {
      for (let sl = 0; sl < 15; sl++) { P.roadS(m, false, false, sl, b, 0); P.roadS(m, true, false, sl, b, 0); P.railS(m, false, false, sl, b, 0); if (m === 5 || m === 10) P.railS(m, false, true, sl, b, 0); }
      P.roadS(m, false, true, 0, b, 0); P.railS(m, true, false, 0, b, 0);
    }
    const E = [0, 1, 2, 3].filter(d => m >> d & 1), turn = (E[0] + E[1]) % 2; if (E.length === 2) for (const a of turn ? [0, E[1] + 1] : [0, (E[0] + 1) % 2 + 1, (E[0] + 1) % 2 + 3]) for (const c of turn ? [0, E[0] + 1] : [0, (E[0] + 1) % 2 + 1, (E[0] + 1) % 2 + 3]) if (a || c) // vida svängar på plan mark
      for (const b of turn ? [0, 1, 2].filter(b => !(b === 1 && a) && !(b === 2 && c)) : [0]) { P.roadS(m, false, false, 0, b, a + c * 5); P.roadS(m, true, false, 0, b, a + c * 5); P.railS(m, false, false, 0, b, a + c * 5); }
  }
  return P;
}
/** Allt som har företagets färg, på egna ark så att det kan bytas ut mitt i spelet: hållplatser, stationer och egna fabriker. */
export async function themed(color, noInd = false) { // motspelare har inga egna fabriker, bara affärer och bensinstationer
  const first = pages.length, stS = memo(stationS), dep = {}, ind = [[], []], pump1 = [[], []], shop1 = [[], []]; newPage(); THEME = color; OWN = true;
  for (let m = 0; m < 16; m++) for (let l = 1; l < 4; l++) { stS('road', m, l, true); stS('rail', m, l, true); stS('rail', m, l, false); }
  for (const k of ['road', 'rail']) dep[k] = [depotS(k, false), depotS(k, true)];
  for (const w of [0, 1]) for (let q = 0; q < 4; q++) {
    SNOW = !!w; TURN = q; SPAN = 1; pump1[w][q] = pump(); shop1[w][q] = market(); if (noInd) continue; SPAN = 2;
    ind[w][q] = Object.fromEntries(['stalverk', 'sagverk', 'livsmedel', 'raffinaderi', 'fabrik'].map(t => [t, sprite(160, 150, 74, 78, g => scene(g, () => IND[t](g)))]));
  }
  SNOW = false; TURN = 0; SPAN = 1; OWN = false; cy = SHEET;
  const mine = pages.slice(first); await Promise.all(mine.map(bake)); for (const p of mine) if (p.full !== p.cv) p.cv.width = p.cv.height = 1;
  return { stS, dep, ind, pump: pump1, market: shop1, drop() { for (const p of mine) { pages.splice(pages.indexOf(p), 1); if (p.full !== p.cv) { p.full.close(); p.half.close(); } } } };
}
function memo(f) { const c = {}; return (...a) => (c[a.join()] ??= f(...a)); }

/** Roterad låda för fordon. (u,v) är mitten, ang riktning i rutplanet. */
export function orientedBox(g, u, v, ang, len, wid, z0, z1, col) {
  const c = Math.cos(ang), s = Math.sin(ang), P = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [u + (a * len * c - b * wid * s) / 2, v + (a * len * s + b * wid * c) / 2]);
  const N = [[c, s], [s, -c], [-c, -s], [-s, c]], E = [[0, 1], [1, 2], [2, 3], [3, 0]];
  for (let k = 0; k < 4; k++) { if (N[k][0] + N[k][1] <= 0) continue; const [a, b] = E[k]; poly(g, [iso(...P[a], z0), iso(...P[b], z0), iso(...P[b], z1), iso(...P[a], z1)], shade(col, N[k][1] > N[k][0] ? 0.92 : 0.7)); }
  poly(g, P.map(p => iso(...p, z1)), shade(col, 1.15));
}
