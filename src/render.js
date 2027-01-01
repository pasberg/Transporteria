import { Birds } from './birds.js';
import { isOutlet, sizeOfIndustry, CARGO, INDUSTRY, STOCK_MAX, WATER, FOREST, MOUNTAIN, BOG, ROCK, RADIUS } from './data.js';
import { TW, TH, LV, iso, put, useSheet, makeSprites, themed, poly, SMOKE, turned, curve, SPILL, GLOW } from './sprites.js';
import { drawVehicle } from './vehicles.js';
import { inkOf } from './firm.js';
import { neighbor, shapeOf, heightAt } from './world.js';
import { stTiles, tilesOf, waitingAt, ownedTiles, traffic, isGreen, edgeHeight, carColor, CAR_TYPES, seasonOf, seasonAge, BEND, diagBits } from './sim.js';

const TOP = 110; // plats för berg ovanför kartans överkant
const outOf = o => INDUSTRY[o.type].out || Object.keys(INDUSTRY[o.type].recipe.out)[0];
const rotl = (m, r) => ((m << r) | (m >> (4 - r))) & 15; // kanter och hörn i en vriden vy
const OFF = [[0, -1], [1, 0], [0, 1], [-1, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]], ORDER = [5, 7, 6, 1, 2], BITS = new Uint8Array(32);
const CHUNK = 768, BUILT = 0x1ffe0; // kartbitens sida i bildpunkter. BUILT: väg, spår, hus eller hållplats i rutans nyckel
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
const TYPE = { buss1: 'bus', buss2: 'bus2', post1: 'truck', last1: 'truck', last2: 'truck2', last3: 'truck3', lok1: 'loco', lok2: 'loco2', lok3: 'loco3' };
const kr = n => Math.round(n).toLocaleString('sv-SE');
export class Renderer {
  constructor(canvas, mini) {
    this.cv = canvas; this.g = canvas.getContext('2d'); this.mini = mini; this.P = makeSprites();
    this.cam = { x: 0, y: 0, z: 1 }; this.floats = []; this.time = 0; this.miniAt = -1e9; this.rot = 0; this.grid = false; this.birds = new Birds();
    this.resize();
  }
  /** Byter företagets färg. Fordonen byter direkt, byggnaderna när deras bilder är klara. */
  async theme(color) {
    if (this.color === color) return; this.color = color; const T = await themed(color); if (this.color !== color) return T.drop(); // en nyare färg hann väljas
    this.skin?.drop(); this.skin = T; this.P.stS = T.stS; if (this.bits_) for (const b of this.bits_.values()) b.dirty = true;
  }
  /** Motspelarnas färger. Tills bilderna är klara ritas deras byggnader i spelarens färg. */
  async crews(rivals) {
    const M = this.rivals = new Map(), old = [...(this.rskin?.values() || [])], K = this.rskin = new Map(); for (const r of rivals) M.set(r.id, r.firm.color);
    for (const s of old) s.drop(); for (const [id, color] of M) { const T = await themed(color, true); if (this.rskin !== K) return T.drop(); K.set(id, T); if (this.bits_) for (const b of this.bits_.values()) b.dirty = true; }
  }
  /** Ägarens färg för ett fordon, en hållplats eller en depå. */
  hue(o) { return (o.co && this.rivals?.get(o.co)) || this.color; }
  resize() { const r = this.cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1); this.dpr = d; this.w = r.width; this.h = r.height; this.cv.width = Math.round(r.width * d); this.cv.height = Math.round(r.height * d); }
  // --- Vridning. Världen ändras aldrig, bara hur den ritas. rot är antalet kvarts varv medurs. ---
  view(u, v) { const n = this.S.size; return [[u, v], [n - v, u], [n - u, n - v], [v, n - u]][this.rot]; }
  unview(a, b) { const n = this.S.size; return [[a, b], [b, n - a], [n - a, n - b], [n - b, a]][this.rot]; }
  proj(u, v, z = 0) { const n = this.S.size, r = this.rot; return r === 0 ? iso(u, v, z) : r === 1 ? iso(n - v, u, z) : r === 2 ? iso(n - u, n - v, z) : iso(v, n - u, z); }
  rotate(S, k) {
    const p = this.pick(S, this.w / 2, this.h / 2).map(q => Math.max(0, Math.min(S.size, q)));
    this.birds.clear(); this.rot = (this.rot + k + 4) % 4; [this.cam.x, this.cam.y] = this.proj(...p, heightAt(S, ...p) * LV); this.miniAt = -1e9;
  }
  center(S, i) { this.S = S; i %= S.size * S.size; const u = i % S.size + 0.5, v = (i / S.size | 0) + 0.5; [this.cam.x, this.cam.y] = this.proj(u, v, heightAt(S, u, v) * LV); }
  follow(q) { [this.cam.x, this.cam.y] = iso(q.u, q.v, q.z); }
  screen([x, y]) { const c = this.cam; return [(x - c.x) * c.z + this.w / 2, (y - c.y) * c.z + this.h / 2]; }
  /** Ett fordons läge på skärmen, z bildpunkter ovanför marken. */
  poseScreen(p, z) { return this.screen(iso(p.u, p.v, p.z + z)); }
  toScreenAt(u, v, z) { return this.screen(this.proj(u, v, z)); }
  /** Låter några rutor blinka, med en ring runt mitten. */
  blink(tiles, u, v, r = 1) { this.flash = { tiles, u, v, r, t: performance.now() }; }
  toScreen(u, v, z = 0) { return this.screen(this.proj(u, v, z + (this.S ? heightAt(this.S, u, v) * LV : 0))); }
  pick(S, px, py) { // höjden under pekaren söks med intervallhalvering, marken skymmer aldrig sig själv
    const c = this.cam, x = (px - this.w / 2) / c.z + c.x, y = (py - this.h / 2) / c.z + c.y, a0 = (x / TW + y / TH) / 2, b0 = (y / TH - x / TW) / 2;
    const at = z => { const k = z * LV / TH / 2; return this.unview(a0 + k, b0 + k); };
    let lo = 0, hi = 9; for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; heightAt(S, ...at(m)) > m ? lo = m : hi = m; }
    return at(lo);
  }
  pickTile(S, px, py) { const [u, v] = this.pick(S, px, py), x = Math.floor(u), y = Math.floor(v); return x < 0 || y < 0 || x >= S.size || y >= S.size ? -1 : y * S.size + x; }
  zoom(f, px = this.w / 2, py = this.h / 2) {
    const c = this.cam, z = Math.max(0.3, Math.min(2.6, c.z * f)), wx = (px - this.w / 2) / c.z + c.x, wy = (py - this.h / 2) / c.z + c.y;
    c.z = z; c.x = wx - (px - this.w / 2) / z; c.y = wy - (py - this.h / 2) / z;
  }
  clamp(S) { const c = this.cam, m = S.size * TW; c.x = Math.max(-m, Math.min(m, c.x)); c.y = Math.max(-100, Math.min(S.size * 2 * TH, c.y)); }

  /** Vida svängar: åt vilket håll kanten mot granne d är flyttad, som riktning 0-3, eller -1. En sväng börjar redan i den raka rutan intill. */
  lean(S, kind, i, d) {
    const net = S[kind], n = neighbor(S, i, d); if (n < 0) return -1; const me = BEND[net[i]], it = BEND[net[n]]; if (!me === !it) return -1;
    const st = this.st ||= stTiles(S), plain = q => !st.has(q) && !S.cross[q] && !S.portal[q] && !(S.road[q] && S.rail[q]), straight = me ? n : i; if (net[straight] !== (d & 1 ? 10 : 5) || !plain(i) || !plain(n)) return -1;
    return me ? (me[0] === d ? me[1] : me[0]) : (it[0] === (d + 2) % 4 ? it[1] : it[0]);
  }
  /** Samma sak för hela rutan, i vyns riktningar och i den form bilderna använder. */
  wide(S, kind, i) { const m = S[kind][i]; if (m !== 5 && m !== 10 && !BEND[m]) return 0; const r = this.rot, E = [0, 1, 2, 3].filter(d => m >> d & 1).map(d => { const l = this.lean(S, kind, i, d); return [(d + r) % 4, l < 0 ? 0 : (l + r) % 4 + 1]; }).sort((a, b) => a[0] - b[0]); return E[0][1] + E[1][1] * 5; }
  /** Mjuk position k rutor bakom fordonets front. */
  pose(S, v, back = 0, side = 0.12) {
    const N = S.size * S.size;
    const L = v.path ? v.trail.concat(v.path.slice(0, 2)) : v.trail, s = v.trail.length - 1 + v.p - back;
    if (s < 0) return null;
    const k = Math.round(s), f = s - k, at = j => (L[j] === undefined ? null : [L[j] % S.size + 0.5, (L[j] % N / S.size | 0) + 0.5]);
    if (L[k] >= N) return null; // inne i en tunnel
    const c = at(k), i = L[k], dir = q => (q ? DX.findIndex((_, d) => c[0] + DX[d] === q[0] && c[1] + DY[d] === q[1]) : -1); let a = at(k - 1), b = at(k + 1), u, w, du, dv;
    let da = dir(a), db = dir(b); const m = S[v.kind][i], rest = d => [0, 1, 2, 3].find(x => m >> x & 1 && x !== d); if ((m === 5 || m === 10 || BEND[m]) && (da < 0) !== (db < 0)) { if (da < 0) { da = rest(db); a = [c[0] + DX[da], c[1] + DY[da]]; } else { db = rest(da); b = [c[0] + DX[db], c[1] + DY[db]]; } } // banan fortsätter även där fordonet inte ska
    const la = da >= 0 && db >= 0 && da !== db ? this.lean(S, v.kind, i, da) : -1, lb = da >= 0 && db >= 0 && da !== db ? this.lean(S, v.kind, i, db) : -1, V = d => (d < 0 ? undefined : [DX[d], DY[d]]);
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if (la >= 0 || lb >= 0) {
      let bits = BEND[m] ? diagBits(S, v.kind, i) : 0; if (bits && da !== BEND[m][0]) bits = (bits & 1) << 1 | bits >> 1;
      const [q, dq] = curve(mid(a, c), mid(c, b), c, bits, f + 0.5, V(la), V(lb)); u = q(0); w = q(1); du = dq(0); dv = dq(1);
    } else if (a && b && (a[0] !== b[0] || a[1] !== b[1])) {
      const e = BEND[m]; let bits = e ? diagBits(S, v.kind, L[k]) : 0; if (e && da !== e[0]) bits = (bits & 1) << 1 | bits >> 1;
      const [q, dq] = curve(mid(a, c), mid(c, b), c, bits, f + 0.5); u = q(0); w = q(1); du = dq(0); dv = dq(1);
    } else {
      const q = f < 0 || !b ? a : b, sg = q === a ? -1 : 1;
      if (!q) { const d = [0, 1, 2, 3].find(x => S[v.kind][L[k]] & (1 << x)) ?? 1; du = [0, 1, 0, -1][d]; dv = [-1, 0, 1, 0][d]; u = c[0]; w = c[1]; }
      else { du = (q[0] - c[0]) * sg; dv = (q[1] - c[1]) * sg; u = c[0] + du * f; w = c[1] + dv * f; }
    }
    const l = Math.hypot(du, dv) || 1; du /= l; dv /= l;
    let z = null; const p = S.portal[L[k]] - 1;
    if (p >= 0) { if ((u - c[0]) * [0, 1, 0, -1][p] + (w - c[1]) * [-1, 0, 1, 0][p] > 0.02) return null; z = edgeHeight(S, L[k], (p + 2) % 4) * LV; }
    if (v.kind === 'road') { u -= dv * side; w += du * side; } // högertrafik
    z ??= heightAt(S, u, w) * LV; const [vu, vv] = this.view(u, w); return { u: vu, v: vv, a: Math.atan2(dv, du) + this.rot * Math.PI / 2, z }; // i vyns koordinater
  }
  drawPart(g, part) {
    const { u, v, a, z } = part.pose, [x, y] = iso(u, v, z); drawVehicle(g, part, x, y, this.cam.z * this.dpr);
    if (part.steam && !this.far) for (let k = 0; k < 5; k++) { const f = (this.time * 0.9 + k / 5) % 1, back = -0.16 + f * 0.75, [px, py] = iso(u - Math.cos(a) * back, v - Math.sin(a) * back, z + 14 + f * 13); g.globalAlpha = 0.5 * (1 - f); g.fillStyle = '#f1f1ee'; g.beginPath(); g.arc(px + f * 3, py, 1.6 + f * 4.2, 0, 7); g.fill(); } // ånga
    g.globalAlpha = 1;
  }
  /** Tåg som står vid en lång perrong rullar fram till dess kant, så att vagnarna får plats. Glider mjukt in och ut. */
  creep(S, v) {
    const s = this.st?.get(v.trail[v.trail.length - 1]), goal = s && tilesOf(s).length > 1 && !v.p && !v.clr && !v.pull ? 0.22 : 0, M = this.creeps ??= new Map(), k = M.get(v.id), now = this.time;
    const c = k ? k[0] + Math.max(-1, Math.min(1, (goal - k[0]) / 0.22)) * Math.min(0.22, Math.abs(goal - k[0]), (now - k[1]) * 0.6) : goal; M.set(v.id, [c, now]); return c;
  }
  parts(S, v) {
    if (v.k !== undefined) { const p = this.pose(S, v); return p ? [{ t: CAR_TYPES[v.k].van ? 'van' : 'car', pose: p, col: carColor(v) }] : []; }
    const out = [], ahead = v.kind === 'rail' ? this.creep(S, v) : 0, add = (t, back, o) => { const b = back && v.pull ? Math.max(0, back - v.pull) : back; if (back && !b) return; const p = this.pose(S, v, b - ahead); if (p) out.push({ t, pose: p, ...o }); };
    if (v.kind === 'road') { const h = v.holds[0]; const q = this.bay.get(v.id); /* parkerade fordon står på rad vid kanten */ if (q !== undefined) { const p = this.pose(S, v, q * 0.4, 0.2) || this.pose(S, v, 0, 0.2); if (p) out.push({ t: TYPE[v.model] || 'truck', pose: p, col: this.hue(v), c: h.c, cargo: CARGO[h.c].color, full: h.n > 0 || h.c === 'post' }); } else add(TYPE[v.model] || 'truck', 0, { col: this.hue(v), c: h.c, cargo: CARGO[h.c].color, full: h.n > 0 || h.c === 'post' }); }
    else { add(TYPE[v.model] || 'loco', 0, { col: this.hue(v), steam: v.model === 'lok1' && v.state === 'move' && v.sp > 0.3 }); v.cargos.forEach((c, k) => { const h = v.holds.find(x => x.c === c); add('wagon', 0.47 + k * 0.42, { col: this.hue(v), c, cargo: CARGO[c].color, full: h.n > h.cap * 0.05 }); }); }
    return out;
  }
  /** ui: { hover, preview:{tiles,ok}, radius:{i,kind,ok}, sel:{type,id}, marks:[stationId] } */
  draw(S, ui, dt) {
    this.S = S; this.time += dt; this.clamp(S);
    const { base, slope } = shapeOf(S);
    const bays = new Map(); this.bay = new Map(); for (const v of S.vehicles) if (v.kind === 'road' && v.state === 'load') { const k = v.orders[v.cur], q = bays.get(k) || 0; bays.set(k, q + 1); this.bay.set(v.id, Math.min(q, 5)); }
    const g = this.g, c = this.cam, P = this.P, n = S.size, z = c.z * this.dpr;
    g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#4c89a8'; g.fillRect(0, 0, this.cv.width, this.cv.height);
    g.setTransform(z, 0, 0, z, this.cv.width / 2 - c.x * z, this.cv.height / 2 - c.y * z);
    const hw = this.w / 2 / c.z, hh = this.h / 2 / c.z;
    const x0 = c.x - hw - 80, x1 = c.x + hw + 80, d0 = Math.max(0, Math.floor((c.y - hh) / TH) - 2), d1 = Math.min(2 * n - 2, Math.ceil((c.y + hh) / TH) + 13);
    const r = this.rot, [o0, pa, pb] = [[0, 1, n], [(n - 1) * n, -n, 1], [n * n - 1, -1, -n], [n - 1, n, -1]][r]; // vyns ruta (a, b) är världens ruta o0 + a * pa + b * pb
    const each = f => { for (let d = d0; d <= d1; d++) { const a = Math.max(0, d - n + 1, Math.ceil((x0 / TW + d) / 2)), b = Math.min(n - 1, d, Math.floor((x1 / TW + d) / 2)); for (let q = a; q <= b; q++) { const i = o0 + q * pa + (d - q) * pb; f(i % n, i / n | 0, i, (2 * q - d) * TW, d * TH - base[i] * LV, d); } if (f.end) f.end(d); } };
    this.sea = seasonOf(S); this.seaT = Math.min(256, seasonAge(S) / 12 * 256);
    const st = stTiles(S), glass = this.glass ? 0.32 : 1, stOf = (s, i) => this.art(S, s, i);
    const glint = [], K = this.keysOf(S); this.st = st;
    each((x, y, i, sx, sy) => { const k = this.key(S, i); if (K[i] !== k) { K[i] = k; this.touch(i); } if (!(k & 7) && S.shade[i] < 70) glint.push(sx + (S.shade[i] % 9 - 4) * 3, sy + 9 + S.shade[i] % 13, S.shade[i]); });
    this.chunks(S, g, z, [c.x - hw, c.y - hh, c.x + hw, c.y + hh]); useSheet(z);
    if (glint.length) { g.strokeStyle = 'rgba(235,248,252,.5)'; g.lineWidth = 0.9; g.beginPath(); for (let k = 0; k < glint.length; k += 3) { const w = 4 + 3 * Math.sin(this.time * 1.4 + glint[k + 2]), x = glint[k] + Math.sin(this.time * 0.5 + glint[k + 2]) * 3; g.moveTo(x - w, glint[k + 1]); g.lineTo(x + w, glint[k + 1]); } g.stroke(); }
    if (this.grid) { // rutnätet följer höjderna. Långt ut ritas bara var fjärde linje
      const step = c.z < 0.55 ? 4 : 1, m = n + 1, H = (x, y) => this.proj(x, y, S.hgt[y * m + x] * LV); g.strokeStyle = 'rgba(25,45,60,.34)'; g.lineWidth = Math.max(0.7, 0.8 / c.z); g.beginPath();
      each((x, y) => { const X = x % step === 0, Y = y % step === 0; if (!X && !Y) return; const p = H(x, y); if (Y) { g.moveTo(...p); g.lineTo(...H(x + 1, y)); } if (X) { g.moveTo(...p); g.lineTo(...H(x, y + 1)); } }); g.stroke();
    }
    this.overlay(S, ui, g);
    this.railOwn = new Map(); for (const v of S.vehicles) if (v.kind === 'rail') for (const i of ownedTiles(S, v)) this.railOwn.set(i, v.id);
    // Fordon sorteras in bland husen efter djup
    const bucket = new Map(), addB = (k, f) => { const b = bucket.get(k); b ? b.push(f) : bucket.set(k, [f]); };
    const all = [...S.vehicles, ...S.cars], T = traffic(S), lights = new Set(this.cam.z > 0.55 ? S.lights : []);
    this.arm ??= new Map(); for (const [i, t] of this.arm) if (!T.gates.has(i)) t <= 0 ? this.arm.delete(i) : this.arm.set(i, t - dt * 2.5); for (const i of T.gates) this.arm.set(i, Math.min(1, (this.arm.get(i) || 0) + dt * 2.5));
    const near = v => { const i = v.trail[v.trail.length - 1] % (n * n), [a, q] = this.view(i % n + 0.5, (i / n | 0) + 0.5), X = (a - q) * TW, Y = (a + q) * TH; return Math.abs(X - c.x) < hw + 260 && Y > c.y - hh - 160 && Y < c.y + hh + 260; }; this.fine = z > 1.1; this.far = z <= 0.65;
    for (const v of all) if (near(v)) for (const p of this.parts(S, v)) if (!this.indoors(S, p.pose)) addB(Math.floor(p.pose.u) + Math.floor(p.pose.v), { k: p.pose.u + p.pose.v, p });
    const house = this.houses(S), ind = new Map(S.industries.flatMap(o => { const e = sizeOfIndustry(o) - 1; return [[(o.y + (r === 0 || r === 3 ? e : 0)) * n + o.x + (r < 2 ? e : 0), o], [o.yard, o]]; })); // den främsta rutan i vyn
    const fronts = new Map(); for (const s of S.stations) if (s.kind === 'rail') for (const i of tilesOf(s)) { const [a, q] = this.view(i % n + 0.5, (i / n | 0) + 0.5), d = Math.floor(a) + Math.floor(q); fronts.has(d) ? fronts.get(d).push([i, s]) : fronts.set(d, [[i, s]]); }
    const baked = z <= 0.65; // långt ut ligger även skog och berg i kartbitarna
    const objs = (x, y, i, sx, sy) => {
      const q = K[i]; if (!(q & BUILT)) { const t = q & 7; if (baked || t !== FOREST && t !== MOUNTAIN && (t !== 1 || S.shade[i] <= 246)) return; } // tom ruta
      const se = q >> 3 & 3, w = se === 0 ? 1 : 0;
      if (S.occ[i]) g.globalAlpha = glass;
      if (S.occ[i] === 1) { const h = house.get(i); if (h) { if (slope[i]) put(g, P.found[w], sx, sy); const k = h.v + S.shade[i] * 4, L = h.s === 1 ? P.shop[w][r][h.l] : h.s === 2 ? P.church[w][r] : P.house[w][r][h.l]; put(g, L[k % L.length], sx, sy - (slope[i] ? LV : 0)); } }
      else if (S.occ[i] === 3) { const o = ind.get(i), c = o && outOf(o); if (o) { if (slope[i]) put(g, P.found[w], sx, sy); put(g, P.yard[c][Math.min(9, Math.ceil((o.stock[c] || 0) / STOCK_MAX * 9 - 0.05))], sx, sy - (slope[i] ? LV : 0)); } }
      else if (S.occ[i] === 2) { const o = ind.get(i); const Q = o?.own ? this.skin : o?.co ? this.rskin?.get(o.co) || this.skin : P; if (o?.type === 'bensin') put(g, Q.pump[w][r], sx, sy); else if (o?.type === 'butik') put(g, Q.market[w][r], sx, sy); else if (o) { put(g, Q.ind[w][r][o.type], sx, sy - 2 * TH); this.smoke(S, o, g, sx, sy - 2 * TH); } }
      else {
        const s = st.get(i);
        if (s) { g.globalAlpha = this.glass ? 0.55 : 1; put(g, stOf(s, i).top, sx, sy); g.globalAlpha = 1; }
        else if (S.sig[i]) this.signal(S, i, x, y, g);
        else if (S.portal[i]) this.portalArch(S, i, x, y, g);
        else if (S.road[i] && S.rail[i]) this.gates(S, i, x, y, g);
        else if (lights.has(i)) this.lightPosts(S, i, x, y, g);
        else if (!S.road[i] && !S.rail[i]) { const t = S.terrain[i], h = S.shade[i]; if (slope[i] && t !== MOUNTAIN) sy -= LV / 2; if (t === FOREST) put(g, P.forest[se][this.rim(S, i) ? 8 + (h & 3) : h & 7], sx, sy); else if (t === MOUNTAIN) put(g, P.mount[w][this.peak(S, i)], sx, sy); else if (t === 1 && h > 246) put(g, P.forest[se][h & 7], sx, sy); }
      }
      g.globalAlpha = 1;
    };
    objs.end = d => {
      const b = bucket.get(d); if (b) for (const o of b.sort((a, q) => a.k - q.k)) this.drawPart(g, o.p);
      for (const [i, s] of fronts.get(d) || []) { const [a, q] = this.view(i % n + 0.5, (i / n | 0) + 0.5); put(g, stOf(s, i).front, (a - q) * TW, d * TH - base[i] * LV); }
    };
    each(objs);
    if (ui.preview?.top) this.overlayTop(S, ui, g);
    if (ui.ghost) { // fabriken som ska byggas, halvt genomskinlig
      const T = ui.preview.tiles.map(i => this.view(i % n + 0.5, (i / n | 0) + 0.5)).sort((a, b) => b[0] + b[1] - a[0] - a[1])[0], x = (T[0] - T[1]) * TW, y = (T[0] + T[1] - 1) * TH - base[ui.preview.tiles[0]] * LV;
      g.globalAlpha = 0.7; ui.ghost === 'bensin' || ui.ghost === 'butik' ? put(g, this.skin[ui.ghost === 'bensin' ? 'pump' : 'market'][0][r], x, y) : put(g, this.skin.ind[0][r][ui.ghost], x, y - 2 * TH); g.globalAlpha = 1;
    }
    if (!this.still) { const [a, b] = this.proj(0, 0), [p, q] = this.proj(0, -1), l = Math.hypot(p - a, q - b); this.birds.update(dt, this.sea, { x: c.x, y: c.y, hw, hh }, [(p - a) / l, (q - b) / l]); this.birds.draw(g, c.z); }
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    if (this.sea === 0 && !this.still) this.snow(S, g);
    this.labels(S, ui, g, dt);
    if (performance.now() - this.miniAt > 700) { this.drawMini(S); this.miniAt = performance.now(); }
    this.miniView(S);
  }
  /** Formen på en stationsruta i vyn. Perronger på flera rutor följer sin egen riktning, även där ett spår ansluter från sidan. */
  stMask(S, s, i) { const T = tilesOf(s); return rotl(T.length > 1 ? (T[1] - T[0] === 1 ? 10 : 5) : S[s.kind][i], this.rot); }
  art(S, s, i) { const m = this.stMask(S, s, i); const T = s.co && this.rskin?.get(s.co); return s.depot ? (T || this.skin).dep[s.kind][m & 5 && !(m & 10) ? 1 : 0] : (T ? T.stS : this.P.stS)(s.kind, m, s.lvl, i === s.i); }
  /** Är platsen i vyn inne i en depå? Då syns inte det som är där. */
  indoors(S, p) { if (!S.depots?.length) return false; const [a, b] = this.unview(p.u, p.v); return !!this.st.get(Math.floor(b) * S.size + Math.floor(a))?.depot; }
  /** Årstiden kommer fläckvis, ruta för ruta, under de första tolv dagarna. */
  seaOf(S, i) { return S.shade[i] < this.seaT ? this.sea : (this.sea + 3) & 3; }
  bits(S, kind, i) { const e = BEND[S[kind][i]]; if (!e) return 0; const b = diagBits(S, kind, i), r = this.rot; return (e[0] + r) % 4 < (e[1] + r) % 4 ? b : (b & 1) << 1 | b >> 1; }
  tile(S, g, i, sx, sy, sl) {
    const P = this.P, t = S.terrain[i], h = S.shade[i], r = this.rot, se = this.seaOf(S, i), n = S.size;
    if (t === WATER) { put(g, P.water[h & 3], sx, sy); const x = i % n, y = i / n | 0; let e = 0, c = 0;
      for (let k = 0; k < 8; k++) { const a = x + OFF[k][0], b = y + OFF[k][1]; if (a < 0 || b < 0 || a >= n || b >= n || S.terrain[b * n + a] === WATER) continue; if (k < 4) e |= 1 << k; else if (!(e >> (k - 4) & 1) && !(e >> ((k - 1) & 3) & 1)) c |= 1 << (k - 4); }
      if (e || c) put(g, P.shore[se ? 0 : 1][rotl(e, r) | rotl(c, r) << 4], sx, sy); return; }
    const turn = ((i % n >> 2) + ((i / n | 0) >> 2) + r) & 1; put(g, P.ground[se][t === 5 && turn ? 8 : t][rotl(sl, r)][h & (sl ? 1 : 3)], sx, sy);
    // Grannarnas mark tonas in från kanter och hörn. Bit 0-3 kanterna N O S V, bit 4-7 hörnen N O S V
    const T = S.terrain, x = i % n, y = i / n | 0, my = SPILL[t]; let any = 0, bank = 0; if (x < 1 || y < 1 || x > n - 2 || y > n - 2) return;
    for (let k = 0; k < 8; k++) {
      const q = i + OFF[k][0] + OFF[k][1] * n, o = T[q]; if (o === WATER) { bank |= 1 << k; continue; } if (o === t ? this.seaT >= 256 : SPILL[o] <= my || SPILL[o] < 1) continue;
      const so = this.seaOf(S, q); if (o === t && !(so === this.sea && se !== so)) continue; BITS[so * 8 + o] |= 1 << k; any = 1;
    }
    if (any) for (let so = 0; so < 4; so++) for (const o of ORDER) {
      const m = BITS[so * 8 + o]; if (!m) continue; BITS[so * 8 + o] = 0; const L = P.blend[so][o][rotl(sl, r)];
      for (let k = 0; k < 4; k++) { if (m & 1 << k) put(g, L[(k + r) & 3], sx, sy); else if (m & 16 << k && !(m & 1 << ((k + 3) & 3))) put(g, L[4 + ((k + r) & 3)], sx, sy); }
    }
    if (bank) { const L = P.bank[se ? 0 : 1][rotl(sl, r)]; for (let k = 0; k < 4; k++) { if (bank & 1 << k) put(g, L[(k + r) & 3], sx, sy); else if (bank & 16 << k && !(bank & 1 << ((k + 3) & 3))) put(g, L[4 + ((k + r) & 3)], sx, sy); } }
  }
  /** Ljuset på rutan. Lutningen räknas i varje hörn över rutorna runt om, så att backarna ser böljande ut. */
  glow(S, g, i, sx, sy, sl) {
    const n = S.size, m = n + 1, H = S.hgt, x = i % n, y = i / n | 0, h = H[y * m + x]; let near = false; for (let b = -1; b < 3 && !near; b++) for (let a = -1; a < 3; a++) if (H[(y + b) * m + x + a] !== h) { near = true; break; } if (!near) return;
    for (let k = 0; k < 4; k++) {
      const q = (y + (k > 1 ? 1 : 0)) * m + x + (k === 1 || k === 2 ? 1 : 0), du = (H[q + 1] - H[q - 1]) / 4 + (H[q + 1 - m] - H[q - 1 - m] + H[q + 1 + m] - H[q - 1 + m]) / 8, dv = (H[q + m] - H[q - m]) / 4 + (H[q + m - 1] - H[q - m - 1] + H[q + m + 1] - H[q - m + 1]) / 8;
      const [a, b] = [[du, dv], [-dv, du], [-du, -dv], [dv, -du]][this.rot], f = a * 0.2 + b * 0.09; if (Math.abs(f) < 0.004) continue; // ljuset kommer alltid från vänster i vyn
      g.globalAlpha = Math.min(1, Math.abs(f) / GLOW); put(g, this.P.light[f > 0 ? 1 : 0][sl][(k + this.rot) & 3], sx, sy);
    }
    g.globalAlpha = 1;
  }
  /** Ligger rutan vid kanten av sin marktyp? Då glesas träd, sten och tuvor ut. */
  rim(S, i) { const T = S.terrain, n = S.size, t = T[i]; return T[i - 1] !== t || T[i + 1] !== t || T[i - n] !== t || T[i + n] !== t; }
  snow(S, g) { g.fillStyle = 'rgba(255,255,255,.75)'; for (let k = 0; k < 90; k++) { const v = 26 + (k % 5) * 9, x = ((k * 197.3 + Math.sin(this.time * 0.6 + k) * 22 + this.time * 9) % (this.w + 40)) - 20, y = (k * 131.7 + this.time * v) % this.h, r = 1 + (k % 3) * 0.6; g.fillRect(x, y, r, r); } }
  // --- Kartbitar: mark, vägar, sten och myr ritas en gång och sparas tills något i biten ändras ---
  keysOf(S) {
    if (this.kS !== S || this.kRot !== this.rot) { this.kS = S; this.kRot = this.rot; this.kHgt = S.hgt; this.K = new Int32Array(S.size ** 2).fill(-1); this.bits_ ??= new Map(); for (const b of this.bits_.values()) (this.pool ??= []).push(b.cv); this.bits_.clear(); }
    if (this.kHgt !== S.hgt) { this.kHgt = S.hgt; for (const b of this.bits_.values()) b.dirty = true; }
    return this.K;
  }
  /** Allt som avgör hur rutan ser ut på marken. */
  key(S, i) { const t = S.terrain[i]; return t | this.seaOf(S, i) << 3 | S.road[i] << 5 | S.rail[i] << 9 | (S.own[i] === 2 ? 1 << 13 : 0) | (S.portal[i] ? 1 << 14 : 0) | (this.st.has(i) ? 1 << 15 | this.st.get(i).lvl << 17 : 0) | (S.occ[i] ? 1 << 16 : 0) | (S.cross[i] ? 1 << 19 : 0); }
  touch(i, but) {
    const S = this.S, n = S.size, [a, b] = this.view(i % n + 0.5, (i / n | 0) + 0.5), x = (a - b) * TW, y = (a + b) * TH - shapeOf(S).base[i] * LV;
    for (const q of this.bits_.values()) if (q !== but && x + 104 > q.x && x - 104 < q.x + q.w && y + 80 > q.y && y - 110 < q.y + q.w) q.dirty = true;
  }
  chunks(S, g, z, [x0, y0, x1, y1]) {
    const res = z <= 0.65 ? 0.5 : z <= 1.1 ? 1 : 2, w = CHUNK / res, M = this.bits_, now = ++this.stamp || (this.stamp = 1); let budget = 2;
    const lx = S.size * TW, ly = 2 * S.size * TH;
    for (let cy = Math.floor(Math.max(y0, -TOP) / w); cy * w < Math.min(y1, ly); cy++) for (let cx = Math.floor(Math.max(x0, -lx) / w); cx * w < Math.min(x1, lx); cx++) {
      const id = `${res}/${cx}/${cy}`; let q = M.get(id);
      if (!q) { const cv = this.pool?.pop() || Object.assign(document.createElement('canvas'), { width: CHUNK + 4, height: CHUNK + 4 }); M.set(id, q = { cv, x: cx * w, y: cy * w, w, res }); this.paint(S, q); }
      else if (q.dirty && budget > 0 && (q.at ?? 0) < now - 6) { budget--; q.at = now; this.paint(S, q); }
      q.used = now; const e = 1 / res; g.drawImage(q.cv, 1, 1, CHUNK + 2, CHUNK + 2, q.x - e, q.y - e, w + 2 * e, w + 2 * e); // en bildpunkts överlapp döljer skarvarna
    }
    if (M.size > 70) for (const [id, q] of [...M].sort((a, b) => a[1].used - b[1].used).slice(0, M.size - 60)) if (q.used < now) { M.delete(id); (this.pool ??= []).push(q.cv); }
  }
  paint(S, q) {
    const g = q.cv.getContext('2d'), n = S.size, r = this.rot, { base, slope } = shapeOf(S), P = this.P, K = this.K, e = 2 / q.res; q.dirty = false;
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, CHUNK + 4, CHUNK + 4); g.setTransform(q.res, 0, 0, q.res, 2 - q.x * q.res, 2 - q.y * q.res); useSheet(q.res);
    const x0 = q.x - e - 40, x1 = q.x + q.w + e + 40, y0 = q.y - e - 60, y1 = q.y + q.w + e + (q.res < 1 ? 90 : 30), L = [];
    for (let d = Math.max(0, Math.floor(y0 / TH)); d <= Math.min(2 * n - 2, Math.ceil((y1 + 8 * LV) / TH)); d++) for (let a = Math.max(0, d - n + 1, Math.ceil((x0 / TW + d) / 2)), b = Math.min(n - 1, d, Math.floor((x1 / TW + d) / 2)); a <= b; a++) {
      const [u, v] = this.unview(a + 0.5, d - a + 0.5), i = Math.floor(v) * n + Math.floor(u), sy = d * TH - base[i] * LV; if (sy < y0 || sy > y1) continue;
      const k = this.key(S, i); if (K[i] !== k) { K[i] = k; this.touch(i, q); } const sx = (2 * a - d) * TW; L.push(i, sx, sy); this.tile(S, g, i, sx, sy, slope[i]);
    }
    // Ljuset summeras på ett eget ark och läggs sedan över marken i ett stycke, så att inga skarvar syns mellan rutorna
    const LW = (CHUNK + 4) / 2, lay = this.lay ??= Object.assign(document.createElement('canvas'), { width: LW, height: LW }), lg = lay.getContext('2d'), h = q.res / 2; lg.setTransform(1, 0, 0, 1, 0, 0); lg.globalCompositeOperation = 'source-over'; lg.clearRect(0, 0, LW, LW); lg.globalCompositeOperation = 'lighter'; lg.setTransform(h, 0, 0, h, 1 - q.x * h, 1 - q.y * h); useSheet(h); // halv upplösning räcker för mjukt ljus
    for (let k = 0; k < L.length; k += 3) if (S.terrain[L[k]] !== WATER) this.glow(S, lg, L[k], L[k + 1], L[k + 2], rotl(slope[L[k]], r));
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(lay, 0, 0, CHUNK + 4, CHUNK + 4); g.restore(); useSheet(q.res);
    for (let k = 0; k < L.length; k += 3) {
      const i = L[k], sx = L[k + 1], sy = L[k + 2], t = S.terrain[i], w = t === WATER, x = i % n, y = i / n | 0;
      if (!(K[i] & BUILT)) { if (t === BOG || t === ROCK) put(g, (t === BOG ? P.bog : P.rock)[this.seaOf(S, i) ? 0 : 1][(S.shade[i] & 3) + (this.rim(S, i) ? 4 : 0)], sx, sy - (slope[i] ? LV / 2 : 0));
        else if (q.res < 1) { const h = S.shade[i], se = this.seaOf(S, i); if (t === MOUNTAIN) put(g, P.mount[se ? 0 : 1][this.peak(S, i)], sx, sy); else if (t === FOREST || (t === 1 && h > 246)) put(g, P.forest[se][t === FOREST && this.rim(S, i) ? 8 + (h & 3) : h & 7], sx, sy - (slope[i] ? LV / 2 : 0)); }
        continue; }
      const s = this.st.get(i); if (s) put(g, this.art(S, s, i).ground, sx, sy);
      if (S.portal[i]) { this.portalRoad(S, i, x, y, g); continue; }
      if (S.road[i] || s?.kind === 'road') put(g, P.roadS(rotl(S.road[i], r), S.own[i] === 2 && !w, w, w ? 0 : rotl(slope[i], r), this.bits(S, 'road', i), this.wide(S, 'road', i)), sx, sy);
      if (S.rail[i] || s?.kind === 'rail') put(g, P.railS(rotl(S.cross[i] ? S.rail[i] & 5 : S.rail[i], r), w, S.road[i] > 0 && !w, w ? 0 : rotl(slope[i], r), this.bits(S, 'rail', i), S.cross[i] ? 0 : this.wide(S, 'rail', i)), sx, sy);
      if (S.cross[i]) put(g, P.railS(rotl(S.rail[i] & 10, r), false, true, w ? 0 : rotl(slope[i], r), 0, 0), sx, sy); // två bolags spår korsas rakt över
    }
  }
  peak(S, i) { // högre toppar längre in i bergen
    if (this.pkS !== S) { this.pkS = S; this.pk = new Int8Array(S.terrain.length).fill(-1); }
    if (this.pk[i] < 0) {
      const n = S.size, x = i % n, y = i / n | 0; let c = 0;
      for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) if (S.terrain[Math.min(n - 1, Math.max(0, y + b)) * n + Math.min(n - 1, Math.max(0, x + a))] === MOUNTAIN) c++;
      const h = S.shade[i], r = h / 256; this.pk[i] = (c > 21 && r > 0.72 ? 2 : c > 13 && r > 0.3 ? 1 : 0) * 4 + (h & 3);
    }
    return this.pk[i];
  }
  /** Punkt i en ruta sedd längs riktning d: a framåt, b åt vänster, z ovanför marken (eller ovanför höjden abs). */
  local(S, x, y, d, abs = null) {
    const dx = [0, 1, 0, -1][d], dy = [-1, 0, 1, 0][d];
    return (a, b, z = 0) => { const u = x + 0.5 + dx * a + dy * b, v = y + 0.5 + dy * a - dx * b; return this.proj(u, v, z + (abs ?? heightAt(S, u, v)) * LV); };
  }
  portalRoad(S, i, x, y, g) {
    const d = S.portal[i] - 1, z = edgeHeight(S, i, (d + 2) % 4), Q = this.local(S, x, y, d, z), rail = S.rail[i] > 0;
    poly(g, [Q(-0.5, 0.36), Q(0.06, 0.36), Q(0.06, -0.36), Q(-0.5, -0.36)], '#8d8777');
    poly(g, [Q(-0.5, 0.25), Q(0.06, 0.25), Q(0.06, -0.25), Q(-0.5, -0.25)], rail ? '#a89c89' : '#77736b');
    if (rail) { for (let a = -0.46; a < 0.05; a += 0.1) poly(g, [Q(a, 0.16), Q(a + 0.04, 0.16), Q(a + 0.04, -0.16), Q(a, -0.16)], '#66503c'); for (const b of [-0.09, 0.09]) poly(g, [Q(-0.5, b + 0.015), Q(0.06, b + 0.015), Q(0.06, b - 0.015), Q(-0.5, b - 0.015)], '#3f4347'); }
    else for (let a = -0.45; a < 0; a += 0.2) poly(g, [Q(a, 0.012), Q(a + 0.09, 0.012), Q(a + 0.09, -0.012), Q(a, -0.012)], '#e8e2cc');
  }
  portalArch(S, i, x, y, g) {
    const e = S.portal[i] - 1, d = (e + this.rot) % 4, Q = this.local(S, x, y, e, edgeHeight(S, i, (e + 2) % 4)), A = 0.06; // d: riktningen i vyn
    if (d === 0 || d === 3) {
      const lit = d === 0 ? '#c2baa8' : '#a29a89';
      poly(g, [Q(A, 0.46), Q(A, -0.46), Q(A, -0.46, 15), Q(A, -0.3, 21), Q(A, 0.3, 21), Q(A, 0.46, 15)], lit);
      poly(g, [Q(A, 0.25), Q(A, -0.25), Q(A, -0.25, 11), Q(A, -0.14, 16), Q(A, 0.14, 16), Q(A, 0.25, 11)], '#1d1c1f');
      poly(g, [Q(A, 0.32, 21), Q(A, -0.32, 21), Q(A + 0.1, -0.32, 21), Q(A + 0.1, 0.32, 21)], '#d8d1c0');
    } else { // mynningen vetter bort, bara krönet syns
      poly(g, [Q(A, 0.46, 9), Q(A, -0.46, 9), Q(A, -0.46, 15), Q(A, -0.3, 21), Q(A, 0.3, 21), Q(A, 0.46, 15)], d === 2 ? '#b8b09e' : '#988f7e');
      poly(g, [Q(A, 0.32, 21), Q(A, -0.32, 21), Q(A - 0.1, -0.32, 21), Q(A - 0.1, 0.32, 21)], '#d8d1c0');
    }
  }
  /** Bommar på varje väginfart, till höger i färdriktningen. */
  gates(S, i, x, y, g) {
    const t = Math.max(0, this.arm.get(i) || 0), blink = t > 0.1 && (this.time * 3 | 0) % 2;
    for (const d of [3, 0, 1, 2].map(k => (k - this.rot + 4) % 4)) if (S.road[i] & (1 << d)) {
      const Q = this.local(S, x, y, (d + 2) % 4), [px, py] = Q(-0.44, -0.33), [ex, ey] = Q(-0.44, 0.05, 8), ux = px, uy = py - 27;
      g.fillStyle = '#4a4d50'; g.fillRect(px - 1.2, py - 14, 2.4, 14); g.fillStyle = blink ? '#ff4a35' : '#5a2a26'; g.beginPath(); g.arc(px, py - 15, 2.3, 0, 7); g.fill();
      const sx = px, sy = py - 8, tx = ux + (ex - ux) * t, ty = uy + (ey - uy) * t; g.lineCap = 'butt';
      g.strokeStyle = '#f6f1e6'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(sx, sy); g.lineTo(tx, ty); g.stroke(); g.strokeStyle = '#c8321f'; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(sx, sy); g.lineTo(tx, ty); g.stroke(); g.setLineDash([]);
    }
  }
  lightPosts(S, i, x, y, g) {
    for (const d of [3, 0, 1, 2].map(k => (k - this.rot + 4) % 4)) if (S.road[i] & (1 << d)) {
      const [px, py] = this.local(S, x, y, (d + 2) % 4)(-0.46, -0.34), go = isGreen(S, i, d % 2);
      g.fillStyle = '#3b3f42'; g.fillRect(px - 0.7, py - 14, 1.4, 14); g.fillRect(px - 2.4, py - 21, 4.8, 9);
      g.fillStyle = go ? '#4a3a38' : '#ff5a43'; g.beginPath(); g.arc(px, py - 18.7, 1.7, 0, 7); g.fill(); g.fillStyle = go ? '#6df08c' : '#3c4a41'; g.beginPath(); g.arc(px, py - 14.4, 1.7, 0, 7); g.fill();
    }
  }
  /** Grön när spåret efter signalen är ledigt eller reserverat för tåget som är på väg förbi. */
  signal(S, i, x, y, g) {
    const d = S.sig[i] - 1, o = this.railOwn.get(neighbor(S, i, d)), green = o === undefined || o === this.railOwn.get(i);
    const P = this.local(S, x, y, d);
    for (const a of [-0.12, 0.12]) poly(g, [P(a + 0.16, 0), P(a, 0.13), P(a - 0.07, 0.13), P(a + 0.09, 0), P(a - 0.07, -0.13), P(a, -0.13)], '#ffd64f');
    const [px, py] = P(0.1, 0.36);
    g.fillStyle = '#3b3f42'; g.fillRect(px - 0.9, py - 20, 1.8, 20); g.beginPath(); g.roundRect(px - 4, py - 30, 8, 13, 3); g.fill();
    g.fillStyle = green ? '#3c4a41' : '#ff5a43'; g.beginPath(); g.arc(px, py - 26.5, 2.4, 0, 7); g.fill();
    g.fillStyle = green ? '#6df08c' : '#4a3a38'; g.beginPath(); g.arc(px, py - 20.8, 2.4, 0, 7); g.fill();
  }
  houses(S) { // uppslag ruta → hus, byggs om när befolkningen ändras
    const key = S.towns.reduce((a, t) => a + t.pop * 31 + t.houses.length, 0);
    if (this.hKey !== key || this.hS !== S) { this.hKey = key; this.hS = S; this.hMap = new Map(S.towns.flatMap(t => t.houses.map(h => [h.i, h]))); }
    return this.hMap;
  }
  smoke(S, o, g, sx, sy) {
    const q = SMOKE[o.type]; if (!q || S.day - o.activeDay > 4) return;
    const [x, y] = iso(...turned(q[0], q[1], 2, this.rot), q[2]);
    for (let k = 0; k < 4; k++) { const t = (this.time * 0.35 + k / 4 + o.id * 0.13) % 1; g.fillStyle = `rgba(235,232,225,${0.6 * (1 - t)})`; g.beginPath(); g.arc(sx + x + t * 16, sy + y - t * 30, 2.5 + t * 7, 0, 7); g.fill(); }
  }
  /** Markeringen en gång till ovanpå träd och berg, så att ytan syns medan man drar. */
  overlayTop(S, ui, g) {
    const n = S.size, H = (x, y) => this.proj(x, y, S.hgt[y * (n + 1) + x] * LV);
    for (const i of ui.preview.tiles) { const x = i % n, y = i / n | 0; poly(g, [H(x, y), H(x + 1, y), H(x + 1, y + 1), H(x, y + 1)], ui.preview.ok ? 'rgba(255,214,79,.42)' : 'rgba(200,50,30,.42)'); }
  }
  overlay(S, ui, g) {
    const n = S.size, H = (x, y) => this.proj(x, y, S.hgt[y * (n + 1) + x] * LV), T = (i, col) => { const x = i % n, y = i / n | 0; poly(g, [H(x, y), H(x + 1, y), H(x + 1, y + 1), H(x, y + 1)], col); };
    const area = (R, r, fill, line) => { const L = R.tiles || [R.i], X = L.map(i => i % n), Y = L.map(i => i / n | 0), a = Math.max(0, Math.min(...X) - r), b = Math.max(0, Math.min(...Y) - r), e = Math.min(n, Math.max(...X) + r + 1), f = Math.min(n, Math.max(...Y) + r + 1), pts = []; for (let k = a; k < e; k++) pts.push(H(k, b)); for (let k = b; k < f; k++) pts.push(H(e, k)); for (let k = e; k > a; k--) pts.push(H(k, f)); for (let k = f; k > b; k--) pts.push(H(a, k)); for (let q = b; q < f; q++) for (let k = a; k < e; k++) T(q * n + k, fill); poly(g, pts, 'rgba(0,0,0,0)'); g.strokeStyle = line; g.lineWidth = 2; g.stroke(); };
    if (ui.radius) area(ui.radius, RADIUS[ui.radius.kind][(ui.radius.lvl || 1) - 1], 'rgba(255,240,180,.24)', '#fff3c4'); for (const m of ui.radius?.more || []) area(m, RADIUS[m.kind][(m.lvl || 1) - 1], 'rgba(255,240,180,.16)', '#fff3c4');
    if (ui.tunnels) S.tun.forEach((t, i) => { if (t) T(i, 'rgba(40,30,60,.45)'); });
    if (ui.preview) for (const i of ui.preview.tiles) T(i, ui.preview.ok ? 'rgba(255,214,79,.75)' : 'rgba(200,50,30,.6)');
    if (ui.hover >= 0) { T(ui.hover, ui.bad ? 'rgba(200,50,30,.5)' : 'rgba(255,255,255,.28)'); }
    if (ui.anchor >= 0) T(ui.anchor, 'rgba(255,214,79,.9)');
    for (const id of ui.marks || []) { const s = S.stations.find(q => q.id === id); if (s) for (const i of tilesOf(s)) T(i, 'rgba(255,214,79,.8)'); }
  }
  labels(S, ui, g) {
    const font = '"DIN Alternate","Bahnschrift","Avenir Next Condensed","Roboto Condensed",system-ui,sans-serif', z = this.cam.z;
    const sign = (x, y, a, bg, fg, size, b) => {
      g.font = `600 ${size}px ${font}`; const w1 = g.measureText(a).width; g.font = `${size - 2}px ${font}`; const w2 = b ? g.measureText(b).width + 7 : 0;
      const w = w1 + w2 + 14, h = size + 9; if (x < -w || x > this.w + w || y < -20 || y > this.h + 20) return;
      g.fillStyle = bg; g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, 4); g.fill(); g.strokeStyle = fg; g.lineWidth = 1.2; g.beginPath(); g.roundRect(x - w / 2 + 2, y - h / 2 + 2, w - 4, h - 4, 2.5); g.stroke();
      g.fillStyle = fg; g.textBaseline = 'middle'; g.textAlign = 'left'; g.font = `600 ${size}px ${font}`; g.fillText(a, x - w / 2 + 7, y + 0.5); if (b) { g.font = `${size - 2}px ${font}`; g.fillText(b, x - w / 2 + 14 + w1, y + 0.5); }
    };
    const chip = (x, y, col, text, full) => { // lagersaldo
      if (x < -80 || x > this.w + 80 || y < 0 || y > this.h + 20) return; g.font = `600 11px ${font}`; const w = g.measureText(text).width + 21;
      g.fillStyle = full ? '#f3c9ba' : 'rgba(250,245,230,.93)'; g.beginPath(); g.roundRect(x - w / 2, y - 8, w, 16, 8); g.fill(); g.fillStyle = col; g.beginPath(); g.arc(x - w / 2 + 9, y, 4, 0, 7); g.fill(); g.fillStyle = '#2b2620'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(text, x - w / 2 + 16, y + 0.5);
    };
    const load = (x, y, list) => { // allt som väntar vid en hållplats, i en skylt: person, brev eller godsets färg
      if (!list.length) return; g.font = `600 11px ${font}`; const t = list.map(([c, n]) => [c, kr(n)]), ws = t.map(q => g.measureText(q[1]).width + 21), w = ws.reduce((a, b) => a + b, 5); let p = x - w / 2 + 5;
      g.fillStyle = 'rgba(250,245,230,.95)'; g.beginPath(); g.roundRect(x - w / 2, y - 8, w, 16, 8); g.fill(); g.textAlign = 'left'; g.textBaseline = 'middle';
      t.forEach(([c, n], k) => {
        g.fillStyle = CARGO[c].color; g.beginPath();
        if (c === 'pass') { g.arc(p + 6, y - 3, 2.4, 0, 7); g.fill(); g.beginPath(); g.roundRect(p + 2.5, y + 0.2, 7, 5, [3, 3, 0, 0]); g.fill(); }
        else if (c === 'post') { g.rect(p + 1, y - 3.5, 10, 7.5); g.fill(); g.strokeStyle = '#4a3a10'; g.lineWidth = 1; g.beginPath(); g.moveTo(p + 1, y - 3.5); g.lineTo(p + 6, y + 0.8); g.lineTo(p + 11, y - 3.5); g.stroke(); }
        else { g.arc(p + 6, y, 4, 0, 7); g.fill(); }
        g.fillStyle = '#2b2620'; g.fillText(n, p + 14, y + 0.5); p += ws[k];
      });
    };
    const L = this.labelsOn !== false;
    if (L && z > 0.55) for (const o of S.industries) if (o.yard !== undefined) { const c = outOf(o), n = Math.floor(o.stock[c] || 0), [x, y] = this.toScreen(o.yard % S.size + 0.5, (o.yard / S.size | 0) + 0.5, 22); chip(x, y, CARGO[c].color, `${n}/${STOCK_MAX}`, n >= STOCK_MAX); }
    const spot = s => { // ett nav har skyltarna staplade på ett ställe, med en gemensam ruta för det som väntar
      const H = [s, ...(s.hub || []).map(id => S.stations.find(o => o.id === id)).filter(Boolean)].sort((a, b) => a.id - b.id), P = H.map(o => this.toScreen(o.i % S.size + 0.5, (o.i / S.size | 0) + 0.5, 34)), m = k => P.reduce((a, p) => a + p[k], 0) / P.length;
      return [m(0), m(1), H.length - 1 - H.indexOf(s)];
    };
    if (L && z > 0.55) for (const s of S.stations) if (!s.co || ui.sel?.id === s.id) { const [x, y, up] = spot(s); if (!up && x > -160 && x < this.w + 160 && y > -40 && y < this.h + 40) load(x, y + 18, waitingAt(S, s)); }
    if (L && z > 0.62) for (const o of S.industries) { const [x, y] = this.toScreen(o.x + sizeOfIndustry(o) / 2, o.y + sizeOfIndustry(o) / 2, isOutlet(o) ? 46 : 84); const hue = o.own ? this.color : this.rivals?.get(o.co); if (!isOutlet(o) || z > 1.1 || (ui.sel?.type === 'industry' && ui.sel.id === o.id)) sign(x, y, o.name, hue || 'rgba(250,245,230,.93)', hue ? inkOf(hue) : '#3a342b', 11); }
    const marks = ui.marks || [];
    for (const s of S.stations) if ((L && z > 0.8) || marks.includes(s.id) || (ui.pickKind === s.kind && !s.co)) { const [x, y, up] = spot(s), k = marks.indexOf(s.id); sign(x, y - up * 19, (k >= 0 ? k + 1 + '. ' : '') + s.name, s.co ? this.hue(s) : s.kind === 'road' ? '#f0c93a' : '#a63a26', s.co ? inkOf(this.hue(s)) : s.kind === 'road' ? '#2b2620' : '#fff', 11); }
    for (const d of S.depots) if ((L && z > 0.8) || (ui.pickKind === d.kind && !d.co) || (ui.sel?.type === 'depot' && ui.sel.id === d.id)) { const [x, y] = this.toScreen(d.i % S.size + 0.5, (d.i / S.size | 0) + 0.5, 40); sign(x, y, d.name, this.hue(d), inkOf(this.hue(d)), 11); }
    if (L && z > 0.5) { // fordonsskyltar följer med. Står flera på samma ställe staplas de
      const put = []; for (const v of S.vehicles) if (!v.co || (ui.sel?.type === 'vehicle' && ui.sel.id === v.id)) {
        const p = v.state === 'service' ? null : this.pose(S, v); if (!p) continue; const [x, y0] = this.poseScreen(p, 17); if (x < -90 || x > this.w + 90 || y0 < 0 || y0 > this.h + 30) continue;
        const n = v.holds.reduce((a, h) => a + h.n, 0), cap = v.holds.reduce((a, h) => a + h.cap, 0), load = `${kr(n)}/${kr(cap)}`, w = (v.name.length * 5.4 + load.length * 5 + 22) / 2; let y = y0 - 7, k = 0;
        while (k < 6) { const c = put.find(q => Math.abs(q[0] - x) < q[2] + w && Math.abs(q[1] - y) < 17); if (!c) break; y = c[1] - 17.5; k++; } // väj uppåt för skyltar som redan står där
        if (k > 5) continue; put.push([x, y, w]); sign(x, y, v.name, '#2f3a40', '#ffe9a6', 10, load);
      }
    }
    if (L) for (const t of S.towns) { const [x, y] = this.toScreen(t.x + 0.5, t.y + 0.5, 60 + Math.min(110, Math.sqrt(t.pop) * 1.3)); sign(x, y, t.name, '#1f5a9c', '#fff', z < 0.5 ? 11 : 14, z < 0.45 ? '' : kr(t.pop)); }
    if (ui.sel?.type === 'vehicle') { const v = S.vehicles.find(q => q.id === ui.sel.id), p = v && this.pose(S, v); if (p) { const [x, y] = this.poseScreen(p, 24); g.fillStyle = '#ffd64f'; g.strokeStyle = '#2b2620'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x - 7, y - 10); g.lineTo(x + 7, y - 10); g.lineTo(x, y); g.closePath(); g.fill(); g.stroke(); } }
    const f = this.flash, age = f ? (performance.now() - f.t) / 1000 : 9; if (age < 3.2) { // blinkar till där mottagaren finns
      const n = S.size, H = (x, y) => this.toScreenAt(x, y, S.hgt[y * (n + 1) + x] * LV), on = this.still ? 1 : 0.5 + 0.5 * Math.cos(age * Math.PI * 2 / 0.8);
      for (const i of f.tiles) { const x = i % n, y = i / n | 0; poly(g, [H(x, y), H(x + 1, y), H(x + 1, y + 1), H(x, y + 1)], `rgba(255,214,79,${0.15 + 0.6 * on})`); }
      const [x, y] = this.toScreen(f.u, f.v, 10), r = (this.still ? 46 : 26 + (age / 0.8 % 1) * 44) * Math.max(0.8, z); g.lineWidth = 4; g.strokeStyle = `rgba(255,214,79,${this.still ? 0.95 : 1 - (age / 0.8 % 1)})`; g.beginPath(); g.ellipse(x, y, r * f.r, r * f.r / 2, 0, 0, 7); g.stroke();
    }
    this.floats = this.floats.filter(f => this.time - f.t < 2.2);
    for (const f of this.floats) { const q = (this.time - f.t) / 2.2, [x, y] = this.toScreen(f.i % S.size + 0.5, (f.i / S.size | 0) + 0.5, 40); g.globalAlpha = 1 - q * q; g.font = `700 15px ${font}`; g.textAlign = 'center'; g.lineWidth = 3.5; g.strokeStyle = 'rgba(25,45,30,.85)'; g.strokeText(f.text, x, y - q * 34); g.fillStyle = '#d9f59a'; g.fillText(f.text, x, y - q * 34); g.globalAlpha = 1; }
  }
  drawMini(S) {
    const { base, slope } = shapeOf(S), n = S.size, im = new ImageData(n, n), C = [
      [[77, 140, 171], [226, 233, 237], [178, 196, 196], [186, 188, 186], [226, 222, 205], [214, 216, 212], [190, 198, 194], [204, 206, 202]], [[77, 140, 171], [156, 192, 99], [104, 146, 78], [150, 147, 134], [220, 203, 153], [160, 127, 87], [112, 122, 84], [168, 169, 143]],
      [[77, 140, 171], [143, 179, 91], [88, 126, 76], [150, 147, 134], [220, 203, 153], [190, 185, 92], [112, 122, 84], [168, 169, 143]], [[77, 140, 171], [174, 176, 96], [160, 122, 62], [150, 147, 134], [220, 203, 153], [220, 182, 81], [140, 118, 76], [168, 169, 143]]][seasonOf(S)];
    for (let i = 0; i < n * n; i++) { const q = 0.9 + base[i] * 0.045 + (slope[i] & 1 ? -0.05 : slope[i] ? 0.03 : 0); let c = C[S.terrain[i]].map(k => Math.min(255, k * (S.terrain[i] ? q : 1))); if (S.rail[i]) c = [40, 40, 45]; else if (S.road[i]) c = [235, 228, 208]; if (S.occ[i] === 1) c = [166, 58, 38]; if (S.occ[i] === 2) c = [255, 214, 79]; im.data.set([...c, 255], i * 4); }
    for (const v of S.vehicles) if (v.trail[v.trail.length - 1] < n * n) im.data.set(v.co ? [1, 3, 5].map(k => parseInt(this.hue(v).slice(k, k + 2), 16)).concat(255) : [255, 255, 255, 255], v.trail[v.trail.length - 1] * 4);
    this.mc ??= document.createElement('canvas'); this.mc.width = this.mc.height = n; this.mc.getContext('2d').putImageData(im, 0, 0);
  }
  miniView(S) {
    const m = this.mini, d = this.dpr, W = m.clientWidth, H = m.clientHeight; if (!W) return;
    if (m.width !== W * d) { m.width = W * d; m.height = H * d; }
    const g = m.getContext('2d'), k = W / 2 / S.size; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, m.width, m.height);
    g.setTransform(k * d, k * d / 2, -k * d, k * d / 2, W / 2 * d, 0); { const n = S.size, m = [null, [0, 1, -1, 0, n, 0], [-1, 0, 0, -1, n, n], [0, -1, 1, 0, 0, n]][this.rot]; if (m) g.transform(...m); } g.imageSmoothingEnabled = true; if (this.mc) g.drawImage(this.mc, 0, 0);
    g.setTransform(d, 0, 0, d, 0, 0); const q = W / (2 * S.size * TW), c = this.cam, w = this.w / c.z * q, h = this.h / c.z * q;
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(c.x * q + W / 2 - w / 2, c.y * q - h / 2, w, h);
    const f = this.flash, age = f ? (performance.now() - f.t) / 1000 : 9; if (age < 3.2) { const [x, y] = this.proj(f.u, f.v); g.fillStyle = '#ffd64f'; g.strokeStyle = '#2b2620'; g.beginPath(); g.arc(x * q + W / 2, y * q, this.still ? 5 : 4 + 3 * Math.cos(age * Math.PI * 2 / 0.8), 0, 7); g.fill(); g.stroke(); }
  }
  miniJump(S, px, py) { const W = this.mini.clientWidth, q = W / (2 * S.size * TW); this.cam.x = (px - W / 2) / q; this.cam.y = py / q; }
}
