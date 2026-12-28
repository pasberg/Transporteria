import { CARGO } from './data.js';
// All grafik ritas i kod till små förrenderade bilder. u går åt sydost, v åt sydväst, z uppåt.
export const LV = 14; // höjden på en terrängnivå, i bildpunkter
export const TW = 32, TH = 16; // halva rutans bredd och höjd
const RES = 2;
export const iso = (u, v, z = 0) => [(u - v) * TW, (u + v) * TH - z];

export function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16), c = k => Math.max(0, Math.min(255, Math.round(((n >> k) & 255) * f)));
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}
// Bilderna packas på ark om högst 2048x2048. Större ark, eller en canvas per bild, blir mycket långsamt på grafikkortet.
const SHEET = 2048, pages = []; // { cv, g, full, half, dirty, baking }
let cx = 0, cy = 0, rowH = 0, small = false;
function newPage() {
  const cv = document.createElement('canvas'); cv.width = cv.height = SHEET; cx = cy = rowH = 0;
  pages.push({ cv, g: cv.getContext('2d', { willReadFrequently: true }), full: null, half: null, dirty: true, baking: false });
}
function sprite(w, h, ox, oy, draw) {
  const W = w * RES, H = h * RES;
  if (!pages.length) newPage();
  if (cx + W > SHEET) { cx = 0; cy += rowH + 4; rowH = 0; }
  if (cy + H > SHEET) newPage();
  const p = pages[pages.length - 1], g = p.g; p.dirty = true;
  g.save(); g.beginPath(); g.rect(cx, cy, W, H); g.clip(); g.translate(cx, cy); g.scale(RES, RES); g.translate(ox, oy); draw(g); g.restore();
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
/** Baka arken till bitmappar, körs innan spelet startar. */
export const bakeAll = () => Promise.all(pages.filter(p => p.dirty).map(bake));
/** Välj upplösning inför en bildruta. scale = skärmpixlar per världspixel. */
export function useSheet(scale) { small = scale <= 1; }

export function poly(g, pts, fill) { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1]))); g.closePath(); g.fillStyle = fill; g.fill(); }
export function box(g, u0, v0, u1, v1, z0, z1, col, top) {
  poly(g, [iso(u0, v1, z0), iso(u1, v1, z0), iso(u1, v1, z1), iso(u0, v1, z1)], shade(col, 0.92));
  poly(g, [iso(u1, v0, z0), iso(u1, v1, z0), iso(u1, v1, z1), iso(u1, v0, z1)], shade(col, 0.7));
  poly(g, [iso(u0, v0, z1), iso(u1, v0, z1), iso(u1, v1, z1), iso(u0, v1, z1)], top || shade(col, 1.12));
}
function gable(g, u0, v0, u1, v1, z, h, wall, roof) { // nock längs u
  const m = (v0 + v1) / 2, o = 0.03;
  poly(g, [iso(u0 - o, v0 - o, z), iso(u1 + o, v0 - o, z), iso(u1 + o, m, z + h), iso(u0 - o, m, z + h)], shade(roof, 0.7));
  poly(g, [iso(u1, v0, z), iso(u1, v1, z), iso(u1, m, z + h)], shade(wall, 0.7));
  poly(g, [iso(u0 - o, v1 + o, z - 1), iso(u1 + o, v1 + o, z - 1), iso(u1 + o, m, z + h), iso(u0 - o, m, z + h)], roof);
}
function windows(g, u0, v0, u1, v1, z0, z1, rows, cols, col = '#f7e7b0') {
  const face = (a, b) => { for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const t0 = (c + 0.28) / cols, t1 = (c + 0.72) / cols, zz = z0 + (z1 - z0) * (r + 0.3) / rows, zt = z0 + (z1 - z0) * (r + 0.78) / rows;
    const L = t => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    poly(g, [iso(...L(t0), zz), iso(...L(t1), zz), iso(...L(t1), zt), iso(...L(t0), zt)], col);
  } };
  face([u0, v1], [u1, v1]); face([u1, v1], [u1, v0]);
}
function cyl(g, u, v, r, z0, z1, col, top) {
  const [x, y] = iso(u, v), w = r * TW * 1.4, e = w / 2;
  const gr = g.createLinearGradient(x - w, 0, x + w, 0); gr.addColorStop(0, shade(col, 1.05)); gr.addColorStop(1, shade(col, 0.62));
  g.fillStyle = gr; g.beginPath(); g.ellipse(x, y - z0, w, e, 0, 0, Math.PI); g.lineTo(x - w, y - z1); g.ellipse(x, y - z1, w, e, 0, Math.PI, 0, true); g.lineTo(x + w, y - z0); g.fill();
  g.fillStyle = top || shade(col, 1.15); g.beginPath(); g.ellipse(x, y - z1, w, e, 0, 0, 7); g.fill();
}
// Lutande rutor: SL anger vilka hörn som är en nivå högre (1 N, 2 O, 4 S, 8 V)
let SL = 0;
const zAt = (u, v) => { const c = k => (SL >> k & 1); return LV * ((c(0) * (1 - u) + c(1) * u) * (1 - v) + (c(3) * (1 - u) + c(2) * u) * v); };
const sloped = (sl, f) => { SL = sl; const r = f(); SL = 0; return r; };
function tile(g, col) {
  const z = [0, 1, 2, 3].map(k => LV * (SL >> k & 1)), C = [[0, -0.5 - z[0]], [TW + 0.8, TH - z[1]], [0, 2 * TH + 0.5 - z[2]], [-TW - 0.8, TH - z[3]]];
  if (!SL) return poly(g, C, col);
  const lit = (du, dv) => shade(col, 1 + (du * 0.19 + dv * 0.07) / LV); // ljuset kommer från vänster
  const tri = z[0] === z[2] ? [[0, 1, 2, z[1] - z[0], z[2] - z[1]], [0, 2, 3, z[2] - z[3], z[3] - z[0]]] : [[0, 1, 3, z[1] - z[0], z[3] - z[0]], [1, 2, 3, z[2] - z[3], z[2] - z[1]]];
  poly(g, C, lit(tri[0][3], tri[0][4]));
  for (const [a, b, c, du, dv] of tri) poly(g, [C[a], C[b], C[c]], lit(du, dv));
}
const flat = (g, u0, v0, u1, v1, col) => poly(g, [iso(u0, v0), iso(u1, v0), iso(u1, v1), iso(u0, v1)], col);
function spruce(g, u, v, h, col) {
  const [x, y] = iso(u, v);
  g.fillStyle = 'rgba(20,40,30,.18)'; g.beginPath(); g.ellipse(x + 2, y, h * 0.3, h * 0.14, 0, 0, 7); g.fill();
  g.fillStyle = '#5b4632'; g.fillRect(x - 0.8, y - h * 0.18, 1.6, h * 0.18);
  for (let k = 0; k < 3; k++) {
    const b = y - h * (0.12 + k * 0.25), w = h * (0.29 - k * 0.07), t = b - h * 0.42;
    poly(g, [[x - w, b], [x, t], [x, b + w * 0.25]], shade(col, 1.12)); poly(g, [[x, b + w * 0.25], [x, t], [x + w, b]], shade(col, 0.78));
  }
}
function birch(g, u, v, h, col) {
  const [x, y] = iso(u, v);
  g.fillStyle = 'rgba(20,40,30,.16)'; g.beginPath(); g.ellipse(x + 2, y, h * 0.28, h * 0.13, 0, 0, 7); g.fill();
  g.fillStyle = '#ece8dc'; g.fillRect(x - 0.8, y - h * 0.5, 1.6, h * 0.5);
  g.fillStyle = shade(col, 0.82); g.beginPath(); g.ellipse(x + 0.8, y - h * 0.66, h * 0.27, h * 0.34, 0, 0, 7); g.fill();
  g.fillStyle = shade(col, 1.1); g.beginPath(); g.ellipse(x - 1, y - h * 0.72, h * 0.2, h * 0.25, 0, 0, 7); g.fill();
}

const FALU = '#a63a26', WHITE = '#f3efe4', ROOF = '#54433d', TILEROOF = '#b5583a';
const COTTAGE = [[FALU, ROOF], ['#e3c169', TILEROOF], [FALU, TILEROOF], ['#dfe3dc', ROOF]];
const BLOCK = ['#d9b98a', '#c98f6b', '#e4d9c1', '#b9c3b4'];
function house(l, v) {
  return sprite(72, 130, 36, 92, g => {
    flat(g, 0.04, 0.04, 0.96, 0.96, l < 3 ? '#9dbb69' : '#bdb7a6');
    const [w, r] = COTTAGE[v];
    if (l === 1) { box(g, 0.24, 0.3, 0.76, 0.7, 0, 9, w); windows(g, 0.24, 0.3, 0.76, 0.7, 1, 9, 1, 3, WHITE); gable(g, 0.24, 0.3, 0.76, 0.7, 9, 8, w, r); birch(g, 0.14, 0.82, 13, '#8db354'); }
    if (l === 2) { box(g, 0.16, 0.26, 0.84, 0.76, 0, 15, w); windows(g, 0.16, 0.26, 0.84, 0.76, 1, 15, 2, 4, WHITE); gable(g, 0.16, 0.26, 0.84, 0.76, 15, 9, w, r); }
    if (l === 3) { const c = BLOCK[v]; box(g, 0.1, 0.18, 0.9, 0.82, 0, 24, c); windows(g, 0.1, 0.18, 0.9, 0.82, 1, 24, 3, 5, '#5c6b73'); gable(g, 0.1, 0.18, 0.9, 0.82, 24, 10, c, v % 2 ? ROOF : TILEROOF); }
    if (l === 4) { const c = BLOCK[v]; box(g, 0.1, 0.12, 0.9, 0.88, 0, 40, c, '#8b8a86'); windows(g, 0.1, 0.12, 0.9, 0.88, 1, 40, 5, 5, '#54646e'); box(g, 0.3, 0.3, 0.55, 0.55, 40, 45, '#a7a49b'); }
    if (l === 5) { const c = ['#8fa9b8', '#c9c2b4', '#a6b3a8', '#b99d86'][v]; box(g, 0.06, 0.06, 0.94, 0.94, 0, 10, '#8d8478'); box(g, 0.16, 0.16, 0.84, 0.84, 10, 72, c, '#7d8285'); windows(g, 0.16, 0.16, 0.84, 0.84, 12, 72, 9, 5, v % 2 ? '#51616c' : '#e8eef0'); box(g, 0.35, 0.35, 0.6, 0.6, 72, 78, '#9aa0a2'); }
  });
}

const chimney = (g, u, v, z, h, c = '#a8604a') => { cyl(g, u, v, 0.055, z, z + h, c, '#3a3432'); };
const pile = (g, u, v, r, h, col) => { const [x, y] = iso(u, v), w = r * TW * 1.4; poly(g, [[x - w, y], [x - w * 0.2, y - h], [x + w * 0.1, y + w * 0.4]], shade(col, 1.15)); poly(g, [[x + w * 0.1, y + w * 0.4], [x - w * 0.2, y - h], [x + w, y]], shade(col, 0.8)); };
function headframe(g, u, v, col) { const [x, y] = iso(u, v); g.strokeStyle = col; g.lineWidth = 2; g.beginPath(); g.moveTo(x - 9, y + 2); g.lineTo(x - 3, y - 46); g.lineTo(x + 3, y - 46); g.lineTo(x + 9, y + 2); g.moveTo(x - 7, y - 14); g.lineTo(x + 5, y - 30); g.moveTo(x + 7, y - 14); g.lineTo(x - 5, y - 30); g.moveTo(x + 3, y - 44); g.lineTo(x + 24, y + 2); g.stroke(); g.lineWidth = 1.8; g.beginPath(); g.arc(x, y - 47, 6, 0, 7); g.stroke(); }
const IND = { // rutmått 0..2
  kolgruva(g) { flat(g, 0, 0, 2, 2, '#8d8778'); headframe(g, 0.75, 0.7, '#3e4447'); box(g, 1.05, 0.25, 1.75, 0.8, 0, 17, FALU); gable(g, 1.05, 0.25, 1.75, 0.8, 17, 9, FALU, ROOF); pile(g, 0.6, 1.5, 0.35, 15, '#35353a'); pile(g, 1.35, 1.5, 0.28, 11, '#3e3e44'); },
  jarngruva(g) { flat(g, 0, 0, 2, 2, '#a08a72'); box(g, 0.2, 0.2, 0.8, 0.7, 0, 20, '#74808a'); gable(g, 0.2, 0.2, 0.8, 0.7, 20, 8, '#74808a', '#4c545b'); headframe(g, 1.2, 0.75, '#8a3a26'); pile(g, 0.6, 1.5, 0.34, 14, '#a4563a'); pile(g, 1.45, 1.45, 0.3, 12, '#92492f'); },
  skogsbruk(g) { flat(g, 0, 0, 2, 2, '#8fa65c'); for (const [a, b, h] of [[0.3, 0.3, 34], [0.8, 0.2, 28], [1.4, 0.25, 36], [1.8, 0.6, 30], [0.2, 0.9, 30], [0.25, 1.6, 26]]) spruce(g, a, b, h, '#2f6045'); box(g, 0.7, 0.75, 1.2, 1.15, 0, 9, FALU); gable(g, 0.7, 0.75, 1.2, 1.15, 9, 7, FALU, ROOF); for (let k = 0; k < 3; k++) box(g, 0.75, 1.42 + k * 0.13, 1.7, 1.53 + k * 0.13, 0, 6 + (k === 1 ? 4 : 0), '#a3713f', '#c39a63'); },
  bondgard(g) { flat(g, 0, 0, 2, 2, '#a5bb62'); for (let k = 0; k < 9; k++) flat(g, 0.05, 1.06 + k * 0.1, 1.95, 1.11 + k * 0.1, k % 2 ? '#d9b75a' : '#c9a748'); box(g, 0.2, 0.2, 1.1, 0.7, 0, 16, FALU); windows(g, 0.2, 0.2, 1.1, 0.7, 0, 15, 1, 4, WHITE); gable(g, 0.2, 0.2, 1.1, 0.7, 16, 13, FALU, ROOF); box(g, 1.35, 0.45, 1.75, 0.8, 0, 10, '#e9dfc4'); gable(g, 1.35, 0.45, 1.75, 0.8, 10, 8, '#e9dfc4', TILEROOF); cyl(g, 1.35, 0.2, 0.1, 0, 26, '#b9c0c2'); },
  oljekalla(g) { flat(g, 0, 0, 2, 2, '#9a917c'); for (const [a, b] of [[0.6, 0.6], [1.4, 1.2]]) { const [x, y] = iso(a, b); g.strokeStyle = '#33383c'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(x - 7, y); g.lineTo(x, y - 20); g.lineTo(x + 7, y); g.moveTo(x - 15, y - 14); g.lineTo(x + 14, y - 25); g.moveTo(x - 15, y - 14); g.lineTo(x - 15, y + 3); g.stroke(); g.fillStyle = '#c9622f'; g.fillRect(x + 10, y - 27, 7, 9); } cyl(g, 1.4, 0.4, 0.2, 0, 16, '#d8d3c4'); cyl(g, 0.5, 1.5, 0.2, 0, 16, '#d8d3c4'); },
  stalverk(g) { flat(g, 0, 0, 2, 2, '#8a8680'); chimney(g, 0.3, 0.3, 0, 62); chimney(g, 0.65, 0.3, 0, 54); box(g, 0.15, 0.55, 1.2, 1.3, 0, 26, '#6d7982'); gable(g, 0.15, 0.55, 1.2, 1.3, 26, 9, '#6d7982', '#4a545c'); cyl(g, 1.55, 0.6, 0.22, 0, 40, '#8a4a36', '#e8843c'); box(g, 1.3, 1.1, 1.85, 1.75, 0, 14, '#9b5b43'); pile(g, 0.5, 1.65, 0.24, 9, '#a4563a'); },
  sagverk(g) { flat(g, 0, 0, 2, 2, '#b6a680'); box(g, 0.15, 0.25, 1.35, 0.95, 0, 15, FALU); windows(g, 0.15, 0.25, 1.35, 0.95, 1, 14, 1, 5, WHITE); gable(g, 0.15, 0.25, 1.35, 0.95, 15, 10, FALU, ROOF); chimney(g, 1.65, 0.45, 0, 40); for (let k = 0; k < 3; k++) box(g, 0.2 + k * 0.55, 1.3, 0.62 + k * 0.55, 1.75, 0, 8 + k * 2, '#d9ab6c', '#ecc88f'); },
  livsmedel(g) { flat(g, 0, 0, 2, 2, '#b8b39f'); for (const [a, b] of [[0.35, 0.35], [0.8, 0.35], [1.25, 0.35]]) cyl(g, a, b, 0.17, 0, 42, '#ddd6c2'); box(g, 0.2, 0.75, 1.75, 1.45, 0, 20, '#d8c08a', '#a99f86'); windows(g, 0.2, 0.75, 1.75, 1.45, 2, 20, 2, 6, '#5c6b73'); chimney(g, 1.6, 0.4, 0, 44); },
  raffinaderi(g) { flat(g, 0, 0, 2, 2, '#969488'); cyl(g, 0.45, 0.45, 0.11, 0, 56, '#b8bec0'); cyl(g, 0.8, 0.4, 0.09, 0, 46, '#c9622f'); cyl(g, 1.1, 0.35, 0.08, 0, 60, '#b8bec0'); cyl(g, 1.6, 0.6, 0.25, 0, 18, '#e4e0d3'); cyl(g, 0.45, 1.45, 0.27, 0, 18, '#e4e0d3'); cyl(g, 1.45, 1.45, 0.27, 0, 18, '#e4e0d3'); box(g, 0.75, 0.9, 1.15, 1.3, 0, 13, '#7a868d'); },
  fabrik(g) { flat(g, 0, 0, 2, 2, '#a5a198'); chimney(g, 0.3, 0.25, 0, 54); chimney(g, 0.6, 0.25, 0, 54); box(g, 0.15, 0.5, 1.85, 1.55, 0, 20, '#b06a4c', '#7f7a72'); windows(g, 0.15, 0.5, 1.85, 1.55, 3, 19, 1, 8, '#e9e2c4'); for (let k = 0; k < 4; k++) { const a = 0.15 + k * 0.425; poly(g, [iso(a, 0.5, 20), iso(a, 1.55, 20), iso(a, 1.55, 31), iso(a, 0.5, 31)], '#dfe8ea'); poly(g, [iso(a, 1.55, 20), iso(a + 0.425, 1.55, 20), iso(a, 1.55, 31)], shade('#b06a4c', 0.92)); poly(g, [iso(a, 0.5, 31), iso(a + 0.425, 0.5, 20), iso(a + 0.425, 1.55, 20), iso(a, 1.55, 31)], shade('#6d6a66', 0.9)); } },
};
export const SMOKE = { stalverk: [0.3, 0.3, 62], sagverk: [1.65, 0.45, 40], livsmedel: [1.6, 0.4, 44], raffinaderi: [1.1, 0.35, 60], fabrik: [0.6, 0.25, 54] };

const EDGE = [[0.5, 0], [1, 0.5], [0.5, 1], [0, 0.5]]; // N E S W
const pairs = m => { const e = [0, 1, 2, 3].filter(d => m & (1 << d)), out = []; if (e.length === 1) out.push([e[0], -1]); for (let a = 0; a < e.length; a++) for (let b = a + 1; b < e.length; b++) out.push([e[a], e[b]]); return out; };
function strokeNet(g, m, offs, width, col, dash) {
  g.lineWidth = width; g.strokeStyle = col; g.setLineDash(dash || []); g.lineCap = 'butt';
  for (const [a, b] of pairs(m)) for (const o of offs) {
    g.beginPath();
    for (let k = 0; k <= 8; k++) {
      const t = k / 8, A = EDGE[a], B = b < 0 ? [0.5, 0.5] : EDGE[b];
      const q = c => (1 - t) ** 2 * A[c] + 2 * t * (1 - t) * 0.5 + t * t * B[c], dq = c => 2 * (1 - t) * (0.5 - A[c]) + 2 * t * (B[c] - 0.5);
      let du = dq(0), dv = dq(1); if (!du && !dv) { du = 0.5 - A[0]; dv = 0.5 - A[1]; }
      const l = Math.hypot(du, dv) || 1, pu = q(0) - dv / l * o, pv = q(1) + du / l * o, p = iso(pu, pv, zAt(pu, pv));
      k ? g.lineTo(...p) : g.moveTo(...p);
    }
    g.stroke();
  }
  g.setLineDash([]);
}
const bridge = g => { flat(g, 0.08, 0.08, 0.92, 0.92, '#8b7a63'); for (const [a, b] of [[0.2, 0.9], [0.9, 0.9], [0.9, 0.2]]) { const [x, y] = iso(a, b); g.fillStyle = '#5c5145'; g.fillRect(x - 1.5, y, 3, 7); } };
function roadS(m, town, br) {
  return sprite(72, 62, 36, 19, g => {
    if (br) bridge(g);
    if (m === 0) flat(g, 0.3, 0.3, 0.7, 0.7, '#6d6c69');
    if (town) { strokeNet(g, m, [0], 23, '#c9c2b0'); }
    else strokeNet(g, m, [0], 19, br ? '#6b5f50' : '#a99c78');
    strokeNet(g, m, [0], 16, town ? '#6a6a6b' : '#77736b');
    if ([5, 10, 3, 6, 9, 12].includes(m)) strokeNet(g, m, [0], 1, '#e8e2cc', [4, 4]);
  });
}
function railS(m, br, cross) {
  return sprite(72, 62, 36, 19, g => {
    if (br) bridge(g);
    if (m === 0) flat(g, 0.35, 0.35, 0.65, 0.65, '#94897a');
    if (!cross) strokeNet(g, m, [0], 14, '#a89c89');
    strokeNet(g, m, [0], 10, '#66503c', [2, 3]);
    strokeNet(g, m, [-0.09, 0.09], 1.5, '#3f4347'); strokeNet(g, m, [-0.09, 0.09], 0.6, '#cfd4d6');
  });
}
function stationS(kind, m) {
  return { ground: sprite(72, 46, 36, 4, g => flat(g, 0.02, 0.02, 0.98, 0.98, kind === 'road' ? '#c4bba4' : '#b8ae9b')),
    top: sprite(72, 90, 36, 52, g => {
      const ns = m & 5 && !(m & 10);
      if (kind === 'road') { box(g, 0.03, 0.03, 0.27, 0.27, 0, 1.5, '#cfc8b4'); box(g, 0.04, 0.04, 0.09, 0.26, 1, 13, '#7a9bab'); box(g, 0.02, 0.02, 0.28, 0.28, 13, 15, '#27598f'); const [x, y] = iso(0.3, 0.12); g.fillStyle = '#444'; g.fillRect(x - 0.6, y - 20, 1.3, 20); g.fillStyle = '#f0c93a'; g.beginPath(); g.arc(x, y - 21, 3.6, 0, 7); g.fill(); return; }
      const S = (a, b, c, d, z0, z1, col, top) => (ns ? box(g, a, b, c, d, z0, z1, col, top) : box(g, b, a, d, c, z0, z1, col, top));
      S(0, 0, 0.27, 1, 0, 3, '#cbc3b2'); S(0.03, 0.18, 0.2, 0.82, 3, 15, '#a63a26'); S(0, 0.12, 0.25, 0.88, 15, 18, '#54433d');
    }),
    front: kind === 'rail' ? sprite(72, 60, 36, 18, g => { const ns = m & 5 && !(m & 10); ns ? box(g, 0.75, 0, 1, 1, 0, 3, '#cbc3b2') : box(g, 0, 0.75, 1, 1, 0, 3, '#cbc3b2'); }) : null };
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

export function makeSprites() {
  const many = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const ground = (cols, extra) => many(15, sl => cols.slice(sl ? 2 : 0).map((c, k) => sloped(sl, () => sprite(68, 52, 34, 17, g => { tile(g, c); extra?.(g, k & 1); }))));
  const furrows = (g, green) => { const at = (u, v) => iso(u, v, zAt(u, v)); for (let q = 0.06; q < 1; q += 0.166) poly(g, [at(0, q), at(1, q), at(1, q + 0.06), at(0, q + 0.06)], green ? 'rgba(70,95,35,.32)' : 'rgba(140,105,40,.3)'); };
  const P = { house: [null, ...many(5, l => many(4, v => house(l + 1, v)))], ind: {}, road: {}, rail: {}, st: {} };
  P.ground = [ground(['#4d8cab', '#4a88a7', '#508fae', '#4b8aa9']), ground(['#92b05f', '#8fad5c', '#95b362', '#8cab5a']), ground(['#7c9d55', '#799a52', '#7f9f57', '#779851']), ground(['#a3a08f', '#9d9a8a', '#a8a594', '#9a9787']), ground(['#dccb99', '#d8c794', '#dfcf9e', '#d6c491']),
    ground(['#cdb562', '#a3b558', '#c9b05c', '#9db053'], furrows), ground(['#7f8a5a', '#7a8556', '#838d5c', '#778253']), ground(['#a5a68a', '#9fa184', '#a9aa8f', '#9b9d80'])];
  P.bog = many(4, k => sprite(72, 50, 36, 16, g => { // vattenpölar och tuvor
    const j = i => ((k * 31 + i * 47) % 19) / 19;
    for (let i = 0; i < 2; i++) { const [x, y] = iso(0.28 + i * 0.42 + j(i) * 0.12, 0.3 + j(i + 2) * 0.42); g.fillStyle = '#56707a'; g.beginPath(); g.ellipse(x, y, 7 + j(i + 4) * 5, 3 + j(i + 4) * 2, 0, 0, 7); g.fill(); g.fillStyle = 'rgba(190,215,220,.5)'; g.beginPath(); g.ellipse(x - 1.5, y - 0.6, 3.5, 1, 0, 0, 7); g.fill(); }
    for (let i = 0; i < 6; i++) { const [x, y] = iso(0.12 + j(i * 3 + 1) * 0.76, 0.12 + j(i * 5 + 2) * 0.76); g.strokeStyle = i % 2 ? '#b09a4f' : '#5f6d3a'; g.lineWidth = 1; g.beginPath(); for (const a of [-2, 0, 2]) { g.moveTo(x, y); g.lineTo(x + a, y - 5 - j(i) * 3); } g.stroke(); }
  }));
  P.rock = many(4, k => sprite(72, 54, 36, 18, g => { // släta hällar och block
    const j = i => ((k * 23 + i * 41) % 17) / 17;
    for (let i = 0; i < 4 - (k & 1); i++) { const [x, y] = iso(0.2 + (i % 2) * 0.45 + j(i) * 0.16, 0.2 + (i >> 1) * 0.45 + j(i + 4) * 0.16), w = 5 + j(i + 7) * 6, h = 3 + j(i + 9) * 6;
      poly(g, [[x - w, y], [x - w * 0.5, y - h], [x + w * 0.3, y - h * 1.1], [x + w * 0.1, y + w * 0.3]], '#b9b6a6'); poly(g, [[x + w * 0.3, y - h * 1.1], [x + w, y - h * 0.2], [x + w * 0.75, y + w * 0.12], [x + w * 0.1, y + w * 0.3]], '#87857a'); }
  }));
  P.shore = many(4, d => sprite(72, 40, 36, 4, g => { const q = [[0, 0, 1, 0.16], [0.84, 0, 1, 1], [0, 0.84, 1, 1], [0, 0, 0.16, 1]][d]; flat(g, ...q, 'rgba(205,232,235,.5)'); const r = [[0, 0, 1, 0.07], [0.93, 0, 1, 1], [0, 0.93, 1, 1], [0, 0, 0.07, 1]][d]; flat(g, ...r, 'rgba(240,248,244,.75)'); }));
  P.forest = many(8, k => sprite(80, 80, 40, 44, g => {
    const j = i => ((k * 37 + i * 53) % 17) / 17, pos = [[0.25, 0.22], [0.72, 0.28], [0.3, 0.7], [0.78, 0.75]];
    pos.slice(k % 3 === 0 ? 1 : 0).forEach(([a, b], i) => { const h = 25 + j(i) * 13, u = a + j(i + 3) * 0.14 - 0.07, v = b + j(i + 5) * 0.14 - 0.07; (k + i) % 5 === 0 ? birch(g, u, v, h * 0.85, '#86ab50') : spruce(g, u, v, h, ['#2f6045', '#386b48', '#2a5740'][(k + i) % 3]); });
  }));
  // Berg: 0-3 klippor och kullar, 4-7 medelhöga, 8-11 höga toppar med snö
  P.mount = many(12, k => sprite(110, 130, 55, 86, g => {
    const lvl = k >> 2, q = k & 3, j = n => ((k * 29 + n * 41) % 13) / 13 - 0.5, sp = [0.02, 0.12, 0.24][lvl];
    const h = [9, 25, 46][lvl] + q * [2, 4, 5][lvl], [px, py] = iso(0.5 + j(1) * 0.4, 0.5 + j(2) * 0.4), t = [px, py - h];
    const L = iso(-sp, 1 + sp), F = iso(1 + sp, 1 + sp), R = iso(1 + sp, -sp), B = iso(-sp, -sp);
    const rl = [(t[0] + L[0]) / 2 + j(3) * 6, (t[1] + L[1]) / 2 - h * 0.1], rr = [(t[0] + R[0]) / 2 + j(4) * 6, (t[1] + R[1]) / 2 - h * 0.08], rf = [(t[0] + F[0]) / 2 + j(5) * 9, (t[1] + F[1]) / 2];
    poly(g, [B, L, rl, t, rr, R], '#8c8a7d'); poly(g, [L, F, rf, t, rl], '#a9a697'); poly(g, [F, R, rr, t, rf], '#7f7d73');
    poly(g, [rl, t, rf, [(rl[0] + rf[0]) / 2, rf[1] + h * 0.12]], '#b5b2a4');
    if (lvl === 2) { const m = (p, f) => [t[0] + (p[0] - t[0]) * f, t[1] + (p[1] - t[1]) * f]; poly(g, [t, m(rl, 0.75), m([(rl[0] + rf[0]) / 2, (rl[1] + rf[1]) / 2], 0.5), m(rf, 0.7)], '#f5f6f2'); poly(g, [t, m(rf, 0.7), m([(rr[0] + rf[0]) / 2, (rr[1] + rf[1]) / 2], 0.45), m(rr, 0.7)], '#d3dadc'); }
  }));
  for (const t of Object.keys(IND)) P.ind[t] = sprite(148, 150, 74, 78, IND[t]);
  P.found = sprite(72, 54, 36, 17, g => box(g, 0.02, 0.02, 0.98, 0.98, 0, LV, '#a39c8c', '#b3ac9a'));
  P.yard = Object.fromEntries(Object.keys(CARGO).map(c => [c, many(10, n => sprite(72, 62, 36, 26, g => yard(g, c, n)))]));
  P.roadS = memo((m, town, br, sl) => sloped(sl, () => roadS(m, town, br))); P.railS = memo((m, br, x, sl) => sloped(sl, () => railS(m, br, x))); P.stS = memo((k, m) => stationS(k, m));
  for (let m = 0; m < 16; m++) { // alla väg- och spårformer i förväg, så att arken är klara från start
    for (let sl = 0; sl < 15; sl++) { P.roadS(m, false, false, sl); P.roadS(m, true, false, sl); P.railS(m, false, false, sl); if (m === 5 || m === 10) P.railS(m, false, true, sl); }
    P.roadS(m, false, true, 0); P.railS(m, true, false, 0);
    P.stS('road', m); P.stS('rail', m);
  }
  return P;
}
function memo(f) { const c = {}; return (...a) => (c[a.join()] ??= f(...a)); }

/** Roterad låda för fordon. (u,v) är mitten, ang riktning i rutplanet. */
export function orientedBox(g, u, v, ang, len, wid, z0, z1, col) {
  const c = Math.cos(ang), s = Math.sin(ang), P = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => [u + (a * len * c - b * wid * s) / 2, v + (a * len * s + b * wid * c) / 2]);
  const N = [[c, s], [s, -c], [-c, -s], [-s, c]], E = [[0, 1], [1, 2], [2, 3], [3, 0]];
  for (let k = 0; k < 4; k++) { if (N[k][0] + N[k][1] <= 0) continue; const [a, b] = E[k]; poly(g, [iso(...P[a], z0), iso(...P[b], z0), iso(...P[b], z1), iso(...P[a], z1)], shade(col, N[k][1] > N[k][0] ? 0.92 : 0.7)); }
  poly(g, P.map(p => iso(...p, z1)), shade(col, 1.15));
}
