import { CARGO, INDUSTRY, STOCK_MAX, TRANSFER_MAX, WATER, FOREST, MOUNTAIN, BOG, ROCK, RADIUS } from './data.js';
import { TW, TH, LV, iso, put, useSheet, makeSprites, orientedBox, poly, SMOKE } from './sprites.js';
import { neighbor, shapeOf, heightAt } from './world.js';
import { modelOf, ownedTiles, traffic, isGreen, edgeHeight, carColor, CAR_TYPES } from './sim.js';

const TOP = 110; // plats för berg ovanför kartans överkant
const outOf = o => INDUSTRY[o.type].out || Object.keys(INDUSTRY[o.type].recipe.out)[0];
const kr = n => Math.round(n).toLocaleString('sv-SE');
export class Renderer {
  constructor(canvas, mini) {
    this.cv = canvas; this.g = canvas.getContext('2d'); this.mini = mini; this.P = makeSprites();
    this.cam = { x: 0, y: 0, z: 1 }; this.floats = []; this.time = 0; this.miniAt = -1e9;
    this.resize();
  }
  resize() { const r = this.cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1); this.dpr = d; this.w = r.width; this.h = r.height; this.cv.width = Math.round(r.width * d); this.cv.height = Math.round(r.height * d); }
  center(S, i) { i %= S.size * S.size; const u = i % S.size + 0.5, v = (i / S.size | 0) + 0.5, [x, y] = iso(u, v, heightAt(S, u, v) * LV); this.cam.x = x; this.cam.y = y; }
  toWorld(px, py) { const c = this.cam, x = (px - this.w / 2) / c.z + c.x, y = (py - this.h / 2) / c.z + c.y; return [(x / TW + y / TH) / 2, (y / TH - x / TW) / 2]; }
  ground(p) { return heightAt(this.S, p.u, p.v) * LV; }
  follow(q) { [this.cam.x, this.cam.y] = iso(q.u, q.v, q.z); }
  toScreen(u, v, z = 0) { const [x, y] = iso(u, v, z + (this.S ? heightAt(this.S, u, v) * LV : 0)), c = this.cam; return [(x - c.x) * c.z + this.w / 2, (y - c.y) * c.z + this.h / 2]; }
  pickTile(S, px, py) { // höjden under pekaren söks med intervallhalvering, marken skymmer aldrig sig själv
    const [u0, v0] = this.toWorld(px, py), at = z => { const k = z * LV / TH / 2; return [u0 + k, v0 + k]; };
    let lo = 0, hi = 9; for (let k = 0; k < 12; k++) { const m = (lo + hi) / 2; heightAt(S, ...at(m)) > m ? lo = m : hi = m; }
    const [u, v] = at(lo), x = Math.floor(u), y = Math.floor(v); return x < 0 || y < 0 || x >= S.size || y >= S.size ? -1 : y * S.size + x; }
  zoom(f, px = this.w / 2, py = this.h / 2) {
    const c = this.cam, z = Math.max(0.3, Math.min(2.6, c.z * f)), wx = (px - this.w / 2) / c.z + c.x, wy = (py - this.h / 2) / c.z + c.y;
    c.z = z; c.x = wx - (px - this.w / 2) / z; c.y = wy - (py - this.h / 2) / z;
  }
  clamp(S) { const c = this.cam, m = S.size * TW; c.x = Math.max(-m, Math.min(m, c.x)); c.y = Math.max(-100, Math.min(S.size * 2 * TH, c.y)); }

  /** Mjuk position k rutor bakom fordonets front. */
  pose(S, v, back = 0, side = 0.12) {
    const N = S.size * S.size;
    const L = v.path ? v.trail.concat(v.path.slice(0, 2)) : v.trail, s = v.trail.length - 1 + v.p - back;
    if (s < 0) return null;
    const k = Math.round(s), f = s - k, at = j => (L[j] === undefined ? null : [L[j] % S.size + 0.5, (L[j] % N / S.size | 0) + 0.5]);
    if (L[k] >= N) return null; // inne i en tunnel
    const c = at(k), a = at(k - 1), b = at(k + 1); let u, w, du, dv;
    const mid = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    if (a && b && (a[0] !== b[0] || a[1] !== b[1])) {
      const A = mid(a, c), B = mid(c, b), t = f + 0.5;
      u = (1 - t) ** 2 * A[0] + 2 * t * (1 - t) * c[0] + t * t * B[0]; w = (1 - t) ** 2 * A[1] + 2 * t * (1 - t) * c[1] + t * t * B[1];
      du = (1 - t) * (c[0] - A[0]) + t * (B[0] - c[0]); dv = (1 - t) * (c[1] - A[1]) + t * (B[1] - c[1]);
    } else {
      const q = f < 0 || !b ? a : b, sg = q === a ? -1 : 1;
      if (!q) { const d = [0, 1, 2, 3].find(x => S[v.kind][L[k]] & (1 << x)) ?? 1; du = [0, 1, 0, -1][d]; dv = [-1, 0, 1, 0][d]; u = c[0]; w = c[1]; }
      else { du = (q[0] - c[0]) * sg; dv = (q[1] - c[1]) * sg; u = c[0] + du * f; w = c[1] + dv * f; }
    }
    const l = Math.hypot(du, dv) || 1; du /= l; dv /= l;
    let z = null; const p = S.portal[L[k]] - 1;
    if (p >= 0) { if ((u - c[0]) * [0, 1, 0, -1][p] + (w - c[1]) * [-1, 0, 1, 0][p] > 0.02) return null; z = edgeHeight(S, L[k], (p + 2) % 4) * LV; }
    if (v.kind === 'road') { u -= dv * side; w += du * side; } // högertrafik
    return { u, v: w, a: Math.atan2(dv, du), z: z ?? heightAt(S, u, w) * LV };
  }
  drawPart(g, part) {
    const { u, v, a } = part.pose, c = Math.cos(a), s = Math.sin(a), B = (o, l, w, z0, z1, col) => orientedBox(g, u + c * o, v + s * o, a, l, w, z0, z1, col);
    g.save(); g.translate(0, -part.pose.z);
    const front = c + s > 0; // rita den bortre delen först
    const seq = (...f) => (front ? f : f.reverse()).forEach(x => x());
    if (part.t === 'bus') { B(0, 0.42, 0.17, 1.5, 6, part.col); B(0, 0.41, 0.165, 6, 9, '#cfe2ea'); B(0, 0.42, 0.17, 9, 10.5, '#f3efe4'); }
    if (part.t === 'truck') seq(() => B(-0.07, 0.32, 0.18, 2, part.full ? 9 : 5, part.cargo), () => B(0.17, 0.13, 0.17, 1.5, 9, part.col));
    if (part.t === 'loco') { B(0, 0.5, 0.2, 2, 8, part.col); seq(() => B(-0.13, 0.2, 0.21, 8, 13, part.col), () => B(0.14, 0.08, 0.1, 8, 14, '#1e1f22')); }
    if (part.t === 'loco2') { B(0, 0.52, 0.22, 2, 7, part.col); B(0, 0.5, 0.215, 7, 10, '#dbe6ea'); B(0, 0.52, 0.22, 10, 12.5, part.col); }
    if (part.t === 'wagon') { B(0, 0.4, 0.2, 2, part.pax ? 7 : 5, part.pax ? '#7d3b2a' : '#4c5054'); if (part.pax) { B(0, 0.4, 0.195, 7, 9.5, part.cargo); B(0, 0.4, 0.2, 9.5, 11, '#3d3f42'); } else if (part.full) B(0, 0.36, 0.16, 5, 9, part.cargo); }
    if (part.t === 'car') { B(0, 0.25, 0.13, 1.2, 4.5, part.col); B(-0.02, 0.14, 0.12, 4.5, 7.2, '#33424c'); B(-0.02, 0.12, 0.115, 7.2, 7.8, part.col); }
    if (part.t === 'van') { B(-0.03, 0.2, 0.15, 1.4, 9, part.col); B(0.1, 0.08, 0.14, 1.4, 6, part.col); }
    g.restore();
  }
  parts(S, v) {
    if (v.k !== undefined) { const p = this.pose(S, v); return p ? [{ t: CAR_TYPES[v.k].van ? 'van' : 'car', pose: p, col: carColor(v) }] : []; }
    const m = modelOf(v.model), out = [], add = (t, back, o) => { const b = back && v.pull ? Math.max(0, back - v.pull) : back; if (back && !b) return; const p = this.pose(S, v, b); if (p) out.push({ t, pose: p, ...o }); };
    if (v.kind === 'road') { const h = v.holds[0]; const q = this.bay.get(v.id); /* parkerade fordon står på rad vid kanten */ if (q !== undefined) { const p = this.pose(S, v, q * 0.4, 0.2) || this.pose(S, v, 0, 0.2); if (p) out.push({ t: h.c === 'pass' ? 'bus' : 'truck', pose: p, col: m.color, cargo: CARGO[h.c].color, full: h.n > 0 || h.c === 'post' }); } else add(h.c === 'pass' ? 'bus' : 'truck', 0, { col: m.color, cargo: CARGO[h.c].color, full: h.n > 0 || h.c === 'post' }); }
    else { add(v.model === 'lok1' ? 'loco' : 'loco2', 0, { col: m.color }); v.cargos.forEach((c, k) => { const h = v.holds.find(x => x.c === c); add('wagon', 0.5 + k * 0.45, { cargo: CARGO[c].color, pax: c === 'pass' || c === 'post', full: h.n > h.cap * 0.05 }); }); }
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
    useSheet(z);
    const hw = this.w / 2 / c.z, hh = this.h / 2 / c.z;
    const x0 = c.x - hw - 80, x1 = c.x + hw + 80, d0 = Math.max(0, Math.floor((c.y - hh) / TH) - 2), d1 = Math.min(2 * n - 2, Math.ceil((c.y + hh) / TH) + 13);
    const each = f => { for (let d = d0; d <= d1; d++) { const a = Math.max(0, d - n + 1, Math.ceil((x0 / TW + d) / 2)), b = Math.min(n - 1, d, Math.floor((x1 / TW + d) / 2)); for (let x = a; x <= b; x++) f(x, d - x, (d - x) * n + x, (2 * x - d) * TW, d * TH - base[(d - x) * n + x] * LV, d); if (f.end) f.end(d); } };
    const st = new Map(S.stations.map(s => [s.i, s]));
    if (c.z * this.dpr <= 0.9) { const q = this.groundCache(S), m = n * TW; g.drawImage(q, -m, -TOP, 2 * m, 2 * n * TH + TOP); }
    else each((x, y, i, sx, sy) => {
      const t = S.terrain[i], h = S.shade[i];
      put(g, P.ground[t][slope[i]][h & (slope[i] ? 1 : 3)], sx, sy);
      if (t === WATER) for (let d = 0; d < 4; d++) { const q = neighbor(S, i, d); if (q >= 0 && S.terrain[q] !== WATER) put(g, P.shore[d], sx, sy); }
    });
    each((x, y, i, sx, sy) => {
      const s = st.get(i), w = S.terrain[i] === WATER;
      if (s) put(g, P.stS(s.kind, S[s.kind][i]).ground, sx, sy);
      if (S.portal[i]) return this.portalRoad(S, i, x, y, g);
      if (S.road[i] || s?.kind === 'road') put(g, P.roadS(S.road[i], S.own[i] === 2, w, slope[i]), sx, sy);
      if (S.rail[i] || s?.kind === 'rail') put(g, P.railS(S.rail[i], w, S.road[i] > 0 && !w, slope[i]), sx, sy);
    });
    this.overlay(S, ui, g);
    this.railOwn = new Map(); for (const v of S.vehicles) if (v.kind === 'rail') for (const i of ownedTiles(S, v)) this.railOwn.set(i, v.id);
    // Fordon sorteras in bland husen efter djup
    const bucket = new Map(), addB = (k, f) => { const b = bucket.get(k); b ? b.push(f) : bucket.set(k, [f]); };
    const all = [...S.vehicles, ...S.cars], T = traffic(S), lights = new Set(this.cam.z > 0.55 ? S.lights : []);
    this.arm ??= new Map(); for (const [i, t] of this.arm) if (!T.gates.has(i)) t <= 0 ? this.arm.delete(i) : this.arm.set(i, t - dt * 2.5); for (const i of T.gates) this.arm.set(i, Math.min(1, (this.arm.get(i) || 0) + dt * 2.5));
    for (const v of all) for (const p of this.parts(S, v)) addB(Math.floor(p.pose.u) + Math.floor(p.pose.v), { k: p.pose.u + p.pose.v, p });
    const house = this.houses(S), ind = new Map(S.industries.flatMap(o => [[(o.y + 1) * n + o.x + 1, o], [o.yard, o]]));
    const objs = (x, y, i, sx, sy) => {
      if (S.occ[i] === 1) { const h = house.get(i); if (h) { if (slope[i]) put(g, P.found, sx, sy); put(g, P.house[h.l][h.v], sx, sy - (slope[i] ? LV : 0)); } }
      else if (S.occ[i] === 3) { const o = ind.get(i), c = o && outOf(o); if (o) { if (slope[i]) put(g, P.found, sx, sy); put(g, P.yard[c][Math.min(9, Math.ceil((o.stock[c] || 0) / STOCK_MAX * 9 - 0.05))], sx, sy - (slope[i] ? LV : 0)); } }
      else if (S.occ[i] === 2) { const o = ind.get(i); if (o) { put(g, P.ind[o.type], sx, sy - 2 * TH); this.smoke(S, o, g, sx, sy - 2 * TH); } }
      else {
        const s = st.get(i);
        if (s) put(g, P.stS(s.kind, S[s.kind][i]).top, sx, sy);
        else if (S.sig[i]) this.signal(S, i, x, y, g);
        else if (S.portal[i]) this.portalArch(S, i, x, y, g);
        else if (S.road[i] && S.rail[i]) this.gates(S, i, x, y, g);
        else if (lights.has(i)) this.lightPosts(S, i, x, y, g);
        else if (!S.road[i] && !S.rail[i]) { const t = S.terrain[i], h = S.shade[i]; if (slope[i] && t !== MOUNTAIN) sy -= LV / 2; if (t === FOREST) put(g, P.forest[h & 7], sx, sy); else if (t === MOUNTAIN) put(g, P.mount[this.peak(S, i)], sx, sy); else if (t === BOG) put(g, P.bog[h & 3], sx, sy); else if (t === ROCK) put(g, P.rock[h & 3], sx, sy); else if (t === 1 && h > 246) put(g, P.forest[h & 7], sx, sy); }
      }
    };
    objs.end = d => {
      const b = bucket.get(d); if (b) for (const o of b.sort((a, q) => a.k - q.k)) this.drawPart(g, o.p);
      for (const s of S.stations) if (s.kind === 'rail' && s.i % n + (s.i / n | 0) === d) { const f = P.stS('rail', S.rail[s.i]).front, x = s.i % n; put(g, f, (2 * x - d) * TW, d * TH - base[s.i] * LV); }
    };
    each(objs);
    if (ui.preview?.top) this.overlayTop(S, ui, g);
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.labels(S, ui, g, dt);
    if (performance.now() - this.miniAt > 700) { this.drawMini(S); this.miniAt = performance.now(); }
    this.miniView(S);
  }
  /** Hela markytan i halv upplösning, för utzoomat läge. Bara ändrade rutor ritas om. */
  groundCache(S) {
    const n = S.size, P = this.P;
    if (this.gcS !== S || this.gcH !== S.hgt) { this.gcS = S; this.gcH = S.hgt; this.gc = document.createElement('canvas'); this.gk = Math.min(0.5, 88 / n); this.gc.width = n * 2 * TW * this.gk; this.gc.height = (n * 2 * TH + TOP) * this.gk; this.gcT = new Uint8Array(n * n).fill(255); }
    const g = this.gc.getContext('2d'); g.setTransform(this.gk, 0, 0, this.gk, n * TW * this.gk, TOP * this.gk); const { base, slope } = shapeOf(S);
    for (let i = 0; i < n * n; i++) {
      const t = S.terrain[i]; if (this.gcT[i] === t) continue; this.gcT[i] = t;
      const x = i % n, y = i / n | 0, sx = (x - y) * TW, sy = (x + y) * TH - base[i] * LV;
      put(g, P.ground[t][slope[i]][S.shade[i] & (slope[i] ? 1 : 3)], sx, sy);
      if (t === WATER) for (let d = 0; d < 4; d++) { const q = neighbor(S, i, d); if (q >= 0 && S.terrain[q] !== WATER) put(g, P.shore[d], sx, sy); }
    }
    return this.gc;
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
    return (a, b, z = 0) => { const u = x + 0.5 + dx * a + dy * b, v = y + 0.5 + dy * a - dx * b; return iso(u, v, z + (abs ?? heightAt(S, u, v)) * LV); };
  }
  portalRoad(S, i, x, y, g) {
    const d = S.portal[i] - 1, z = edgeHeight(S, i, (d + 2) % 4), Q = this.local(S, x, y, d, z), rail = S.rail[i] > 0;
    poly(g, [Q(-0.5, 0.36), Q(0.06, 0.36), Q(0.06, -0.36), Q(-0.5, -0.36)], '#8d8777');
    poly(g, [Q(-0.5, 0.25), Q(0.06, 0.25), Q(0.06, -0.25), Q(-0.5, -0.25)], rail ? '#a89c89' : '#77736b');
    if (rail) { for (let a = -0.46; a < 0.05; a += 0.1) poly(g, [Q(a, 0.16), Q(a + 0.04, 0.16), Q(a + 0.04, -0.16), Q(a, -0.16)], '#66503c'); for (const b of [-0.09, 0.09]) poly(g, [Q(-0.5, b + 0.015), Q(0.06, b + 0.015), Q(0.06, b - 0.015), Q(-0.5, b - 0.015)], '#3f4347'); }
    else for (let a = -0.45; a < 0; a += 0.2) poly(g, [Q(a, 0.012), Q(a + 0.09, 0.012), Q(a + 0.09, -0.012), Q(a, -0.012)], '#e8e2cc');
  }
  portalArch(S, i, x, y, g) {
    const d = S.portal[i] - 1, Q = this.local(S, x, y, d, edgeHeight(S, i, (d + 2) % 4)), A = 0.06;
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
    for (const d of [3, 0, 1, 2]) if (S.road[i] & (1 << d)) {
      const Q = this.local(S, x, y, (d + 2) % 4), [px, py] = Q(-0.44, -0.33), [ex, ey] = Q(-0.44, 0.05, 8), ux = px, uy = py - 27;
      g.fillStyle = '#4a4d50'; g.fillRect(px - 1.2, py - 14, 2.4, 14); g.fillStyle = blink ? '#ff4a35' : '#5a2a26'; g.beginPath(); g.arc(px, py - 15, 2.3, 0, 7); g.fill();
      const sx = px, sy = py - 8, tx = ux + (ex - ux) * t, ty = uy + (ey - uy) * t; g.lineCap = 'butt';
      g.strokeStyle = '#f6f1e6'; g.lineWidth = 2.2; g.beginPath(); g.moveTo(sx, sy); g.lineTo(tx, ty); g.stroke(); g.strokeStyle = '#c8321f'; g.setLineDash([4, 4]); g.beginPath(); g.moveTo(sx, sy); g.lineTo(tx, ty); g.stroke(); g.setLineDash([]);
    }
  }
  lightPosts(S, i, x, y, g) {
    for (const d of [3, 0, 1, 2]) if (S.road[i] & (1 << d)) {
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
    const [x, y] = iso(q[0], q[1], q[2]);
    for (let k = 0; k < 4; k++) { const t = (this.time * 0.35 + k / 4 + o.id * 0.13) % 1; g.fillStyle = `rgba(235,232,225,${0.6 * (1 - t)})`; g.beginPath(); g.arc(sx + x + t * 16, sy + y - t * 30, 2.5 + t * 7, 0, 7); g.fill(); }
  }
  /** Markeringen en gång till ovanpå träd och berg, så att ytan syns medan man drar. */
  overlayTop(S, ui, g) {
    const n = S.size, H = (x, y) => iso(x, y, S.hgt[y * (n + 1) + x] * LV);
    for (const i of ui.preview.tiles) { const x = i % n, y = i / n | 0; poly(g, [H(x, y), H(x + 1, y), H(x + 1, y + 1), H(x, y + 1)], ui.preview.ok ? 'rgba(255,214,79,.42)' : 'rgba(200,50,30,.42)'); }
  }
  overlay(S, ui, g) {
    const n = S.size, H = (x, y) => iso(x, y, S.hgt[y * (n + 1) + x] * LV), T = (i, col) => { const x = i % n, y = i / n | 0; poly(g, [H(x, y), H(x + 1, y), H(x + 1, y + 1), H(x, y + 1)], col); };
    const area = (i, r, fill, line) => { const x = i % n, y = i / n | 0, a = Math.max(0, x - r), b = Math.max(0, y - r), e = Math.min(n, x + r + 1), f = Math.min(n, y + r + 1), pts = []; for (let k = a; k < e; k++) pts.push(H(k, b)); for (let k = b; k < f; k++) pts.push(H(e, k)); for (let k = e; k > a; k--) pts.push(H(k, f)); for (let k = f; k > b; k--) pts.push(H(a, k)); for (let q = b; q < f; q++) for (let k = a; k < e; k++) T(q * n + k, fill); poly(g, pts, 'rgba(0,0,0,0)'); g.strokeStyle = line; g.lineWidth = 2; g.stroke(); };
    if (ui.radius) area(ui.radius.i, RADIUS[ui.radius.kind], 'rgba(255,240,180,.24)', '#fff3c4');
    if (ui.tunnels) S.tun.forEach((t, i) => { if (t) T(i, 'rgba(40,30,60,.45)'); });
    if (ui.preview) for (const i of ui.preview.tiles) T(i, ui.preview.ok ? 'rgba(255,214,79,.75)' : 'rgba(200,50,30,.6)');
    if (ui.hover >= 0) { T(ui.hover, ui.bad ? 'rgba(200,50,30,.5)' : 'rgba(255,255,255,.28)'); }
    if (ui.anchor >= 0) T(ui.anchor, 'rgba(255,214,79,.9)');
    for (const id of ui.marks || []) { const s = S.stations.find(q => q.id === id); if (s) T(s.i, 'rgba(255,214,79,.8)'); }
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
    if (z > 0.55) for (const o of S.industries) if (o.yard !== undefined) { const c = outOf(o), n = Math.floor(o.stock[c] || 0), [x, y] = this.toScreen(o.yard % S.size + 0.5, (o.yard / S.size | 0) + 0.5, 22); chip(x, y, CARGO[c].color, `${n}/${STOCK_MAX}`, n >= STOCK_MAX); }
    if (z > 0.55) for (const s of S.stations) s.lots.filter(l => l.n >= 1).forEach((l, k) => { const [x, y] = this.toScreen(s.i % S.size + 0.5, (s.i / S.size | 0) + 0.5), n = Math.floor(l.n); chip(x, y + 15 * z + 8 + k * 18, CARGO[l.c].color, `${n}/${TRANSFER_MAX[s.kind]}`, n >= TRANSFER_MAX[s.kind]); });
    if (z > 0.62) for (const o of S.industries) { const [x, y] = this.toScreen(o.x + 1, o.y + 1, 84); sign(x, y, o.name, 'rgba(250,245,230,.93)', '#3a342b', 11); }
    const marks = ui.marks || [];
    for (const s of S.stations) if (z > 0.8 || marks.includes(s.id) || ui.pickKind === s.kind) { const [x, y] = this.toScreen(s.i % S.size + 0.5, (s.i / S.size | 0) + 0.5, 34); const k = marks.indexOf(s.id); sign(x, y, (k >= 0 ? k + 1 + '. ' : '') + s.name, s.kind === 'road' ? '#f0c93a' : '#a63a26', s.kind === 'road' ? '#2b2620' : '#fff', 11); }
    for (const t of S.towns) { const [x, y] = this.toScreen(t.x + 0.5, t.y + 0.5, 60); sign(x, y, t.name, '#1f5a9c', '#fff', z < 0.5 ? 11 : 14, z < 0.45 ? '' : kr(t.pop)); }
    if (ui.sel?.type === 'vehicle') { const v = S.vehicles.find(q => q.id === ui.sel.id), p = v && this.pose(S, v); if (p) { const [x, y] = this.toScreen(p.u, p.v, 24 + p.z - heightAt(S, p.u, p.v) * LV); g.fillStyle = '#ffd64f'; g.strokeStyle = '#2b2620'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x - 7, y - 10); g.lineTo(x + 7, y - 10); g.lineTo(x, y); g.closePath(); g.fill(); g.stroke(); } }
    this.floats = this.floats.filter(f => this.time - f.t < 2.2);
    for (const f of this.floats) { const q = (this.time - f.t) / 2.2, [x, y] = this.toScreen(f.i % S.size + 0.5, (f.i / S.size | 0) + 0.5, 40); g.globalAlpha = 1 - q * q; g.font = `700 15px ${font}`; g.textAlign = 'center'; g.lineWidth = 3.5; g.strokeStyle = 'rgba(25,45,30,.85)'; g.strokeText(f.text, x, y - q * 34); g.fillStyle = '#d9f59a'; g.fillText(f.text, x, y - q * 34); g.globalAlpha = 1; }
  }
  drawMini(S) {
    const { base, slope } = shapeOf(S), n = S.size, im = new ImageData(n, n), C = [[77, 140, 171], [146, 176, 95], [88, 126, 76], [150, 147, 134], [220, 203, 153], [205, 181, 98], [112, 122, 84], [168, 169, 143]];
    for (let i = 0; i < n * n; i++) { const q = 0.9 + base[i] * 0.045 + (slope[i] & 1 ? -0.05 : slope[i] ? 0.03 : 0); let c = C[S.terrain[i]].map(k => Math.min(255, k * (S.terrain[i] ? q : 1))); if (S.rail[i]) c = [40, 40, 45]; else if (S.road[i]) c = [235, 228, 208]; if (S.occ[i] === 1) c = [166, 58, 38]; if (S.occ[i] === 2) c = [255, 214, 79]; im.data.set([...c, 255], i * 4); }
    for (const v of S.vehicles) if (v.trail[v.trail.length - 1] < n * n) im.data.set([255, 255, 255, 255], v.trail[v.trail.length - 1] * 4);
    this.mc ??= document.createElement('canvas'); this.mc.width = this.mc.height = n; this.mc.getContext('2d').putImageData(im, 0, 0);
  }
  miniView(S) {
    const m = this.mini, d = this.dpr, W = m.clientWidth, H = m.clientHeight; if (!W) return;
    if (m.width !== W * d) { m.width = W * d; m.height = H * d; }
    const g = m.getContext('2d'), k = W / 2 / S.size; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, m.width, m.height);
    g.setTransform(k * d, k * d / 2, -k * d, k * d / 2, W / 2 * d, 0); g.imageSmoothingEnabled = true; if (this.mc) g.drawImage(this.mc, 0, 0);
    g.setTransform(d, 0, 0, d, 0, 0); const q = W / (2 * S.size * TW), c = this.cam, w = this.w / c.z * q, h = this.h / c.z * q;
    g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(c.x * q + W / 2 - w / 2, c.y * q - h / 2, w, h);
  }
  miniJump(S, px, py) { const W = this.mini.clientWidth, q = W / (2 * S.size * TW); this.cam.x = (px - W / 2) / q; this.cam.y = py / q; }
}
