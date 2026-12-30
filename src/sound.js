// Allt ljud räknas fram här, det finns inga ljudfiler. Överst mixen och slingorna, som inte behöver webbläsaren, sedan uppspelningen.
import { INDUSTRY, STOCK_MAX } from './data.js';
import { seasonOf, modelOf } from './sim.js';

// --- Mixen: vad som hörs beror på vad som syns mitt i bild och hur nära man är ---
/** Vid HALF, halvvägs ut på zoomen, hörs bara vind. Vid CLOSE hörs allt med full styrka. */
export const HALF = 0.88, CLOSE = 1.9, FAR = 0.3;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };
export const nearness = z => clamp(Math.log(z / HALF) / Math.log(CLOSE / HALF));
/** Vilken slinga varje industri har. Bensinstationen hörs bara genom trafiken. */
export const PLACE = { kolgruva: 'gruva', jarngruva: 'gruva', skogsbruk: 'skog', bondgard: 'gard', oljekalla: 'olja', stalverk: 'stal', sagverk: 'sag', livsmedel: 'mat', raffinaderi: 'raff', fabrik: 'fabrik' };
const working = (S, o) => { const D = INDUSTRY[o.type]; return D.recipe ? S.day - (o.activeDay ?? -99) < 4 : (o.stock[D.out] || 0) < STOCK_MAX; }; // förädling är igång om den tillverkat något de senaste dagarna

/**
 * Ger {slinga: {g, pan, rate}} för det som ska höras just nu.
 * view: z (zoom), w och h (bildens mått), at(u, v) och pose(fordon) ger en plats på skärmen, pose ger null i tunnlar.
 */
export function mix(S, view, running = true) {
  const near = nearness(view.z), out = { vind: { g: 0.22 + 0.5 * smooth(1 - Math.log(view.z / FAR) / Math.log(CLOSE / FAR)), pan: 0, rate: seasonOf(S) === 0 ? 1.12 : 1 } };
  if (!near || !running) return out;
  const L = {}, hear = (k, p, g, rate = 1) => {
    if (!p || g <= 0) return; const x = (p[0] - view.w / 2) / (view.w / 2), y = (p[1] - view.h / 2) / (view.h / 2), q = g * smooth((1.25 - Math.hypot(x, y)) / 1.05); if (!q) return;
    const l = L[k] ||= { sum: 0, x: 0, top: 0, rate: 1 }; l.sum += q; l.x += q * x; if (q > l.top) { l.top = q; l.rate = rate; }
  };
  for (const t of S.towns) for (const h of t.houses) hear('trafik', view.at(h.i % S.size + 0.5, (h.i / S.size | 0) + 0.5), 0.012 * h.l);
  for (const c of S.cars) if (c.sp > 0) hear('trafik', view.pose(c), 0.14);
  for (const v of S.vehicles) {
    if (v.stopped || v.state === 'service' || v.orders.length < 2) continue; const p = view.pose(v), m = modelOf(v.model), q = clamp(v.sp / (m.kmh / 30));
    if (v.kind === 'road') hear(m.cargo.includes('pass') || m.cargo.includes('post') ? 'buss' : 'last', p, 0.3 + 0.45 * q, 0.75 + 0.45 * q);
    else {
      if (v.model === 'lok1') { hear('anga', p, 0.3 * (1 - q)); hear('anglok', p, q > 0.03 ? 0.35 + 0.65 * q : 0, 0.45 + 0.75 * q); } else hear('diesel', p, 0.4 + 0.5 * q, 0.75 + 0.4 * q);
      hear('rals', p, 0.6 * q, 0.5 + m.kmh / 160 * q);
    }
  }
  for (const o of S.industries) if (PLACE[o.type]) hear(PLACE[o.type], view.at(o.x + 1, o.y + 1), working(S, o) ? 0.8 : 0.12);
  for (const k in L) { const l = L[k]; out[k] = { g: near * (1 - Math.exp(-1.4 * l.sum)), pan: clamp(l.x / l.sum * 0.7, -0.7, 0.7), rate: l.rate }; }
  return out;
}

// --- Slingorna. Allt räknas runt skarven, så att de går att spela om och om igen utan klick. ---
export const RATE = 22050;
const TAU = Math.PI * 2;
function rng(a) { return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function tape(sec, seed) {
  const n = Math.round(sec * RATE), out = new Float32Array(n), r = rng(seed);
  /** Brus genom ett filter. Filtret går ett varv i förväg så att slutet passar ihop med början. */
  const noise = (type, f, Q = 0.7) => {
    const x = new Float32Array(n), w = TAU * f / RATE, a = Math.sin(w) / 2 / Q, c = Math.cos(w), a0 = 1 + a; for (let i = 0; i < n; i++) x[i] = r() * 2 - 1;
    const [b0, b1, b2] = (type === 'lp' ? [(1 - c) / 2, 1 - c, (1 - c) / 2] : type === 'hp' ? [(1 + c) / 2, -1 - c, (1 + c) / 2] : [a, 0, -a]).map(b => b / a0), a1 = -2 * c / a0, a2 = (1 - a) / a0, y = new Float32Array(n);
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0, e = 0; for (let k = 0; k < 2; k++) for (let i = 0; i < n; i++) { const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2; x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v; }
    for (const v of y) e += v * v; e = 1 / Math.sqrt(e / n + 1e-12); for (let i = 0; i < n; i++) y[i] *= e; return y;
  };
  return {
    r, sec, noise,
    /** Lägger på en signal över hela slingan. amp(t) ska ha hela perioder. */
    bed(src, amp) { for (let i = 0; i < n; i++) out[i] += src[i] * (typeof amp === 'number' ? amp : amp(i / RATE)); },
    /** En ton med övertoner, avrundad till hela svängningar per slinga. */
    tone(f, amp, parts = [1], wob = 0) { f = Math.round(f * sec) / sec; for (let i = 0; i < n; i++) { const t = i / RATE, p = TAU * f * t + wob * Math.sin(TAU * t * 2 / sec); let v = 0; for (let k = 0; k < parts.length; k++) v += parts[k] * Math.sin(p * (k + 1)); out[i] += v * (typeof amp === 'number' ? amp : amp(t)); } },
    /** Ett kort ljud som börjar vid at och får gå över skarven. */
    hit(at, dur, f) { const s = Math.round(at * RATE), m = Math.min(n, Math.round(dur * RATE)); for (let i = 0; i < m; i++) { const t = i / RATE; out[(s + i) % n] += f(t, (s + i) % n) * Math.min(1, i / 40) * Math.min(1, (m - i) / 200); } },
    done() { let e = 0, top = 0; for (const v of out) { e += v * v; top = Math.max(top, Math.abs(v)); } const g = Math.min(0.13 / Math.sqrt(e / n), 0.85 / top); for (let i = 0; i < n; i++) out[i] *= g; return out; },
  };
}
const metal = (f, d, a) => t => a * Math.exp(-t * d) * (Math.sin(TAU * f * t) + 0.6 * Math.sin(TAU * f * 2.76 * t) * Math.exp(-t * d) + 0.35 * Math.sin(TAU * f * 5.4 * t) * Math.exp(-t * d * 2));
const thump = (f, d, a) => t => a * Math.exp(-t * d) * Math.sin(TAU * f * (t + 0.02 * (1 - Math.exp(-t * 40))));
const engine = (T, f, soft) => { T.tone(f, 0.5, [1, 0.8, 0.6, 0.5, 0.3, 0.22, 0.14, 0.1], 0.5); T.tone(f / 2, 0.3, [1, 0.5, 0.4], 0.3); const p = Math.round(f * T.sec) / T.sec; T.bed(T.noise('lp', soft), t => 0.3 + 0.3 * Math.sin(TAU * p * t)); };
export const LOOPS = {
  vind: [16, T => { const w = (k, p) => t => Math.sin(TAU * k * t / 16 + p); const a = w(1, 0), b = w(3, 1), c = w(5, 2); T.bed(T.noise('lp', 260), t => 0.75 + 0.25 * a(t) + 0.15 * b(t)); T.bed(T.noise('bp', 520, 1.6), t => 0.3 * Math.max(0, 0.7 + 0.5 * b(t) + 0.3 * c(t))); T.bed(T.noise('bp', 980, 3), t => 0.09 * Math.max(0, a(t) + 0.5 * c(t))); }],
  trafik: [14, T => { T.bed(T.noise('lp', 190), 0.5); T.bed(T.noise('bp', 620, 0.6), 0.1); const road = T.noise('bp', 750, 0.7); for (let k = 0; k < 8; k++) { const at = k * 1.75 + T.r(), d = 2.6 + T.r() * 1.4, a = 0.35 + T.r() * 0.4, f = 62 + T.r() * 40; T.hit(at, d, (t, i) => { const e = Math.exp(-(((t / d - 0.5) * 5) ** 2)), p = TAU * f * (t - 0.05 * d * Math.tanh((t / d - 0.5) * 6) / 6); return a * e * (road[i] + 0.7 * Math.sin(p) + 0.4 * Math.sin(2 * p) + 0.25 * Math.sin(3 * p)); }); } }],
  buss: [2, T => engine(T, 46, 420)],
  last: [2, T => { engine(T, 33, 300); T.bed(T.noise('bp', 900, 0.8), 0.07); }],
  diesel: [3, T => { engine(T, 27, 240); T.tone(55, 0.3, [1, 0.5, 0.3]); T.tone(640, 0.025, [1, 0.3], 1); }],
  anglok: [1.6, T => { const s = T.noise('bp', 620, 0.6), l = T.noise('lp', 240); for (let k = 0; k < 8; k++) { const a = k % 4 ? 0.75 : 1.1; T.hit(k * 0.2, 0.19, (t, i) => a * Math.min(1, t * 90) * Math.exp(-t * 17) * (s[i] + 0.9 * l[i])); } T.bed(T.noise('hp', 2600), 0.025); }],
  anga: [5, T => { T.bed(T.noise('bp', 2600, 0.5), t => 0.4 + 0.15 * Math.sin(TAU * t / 5)); T.bed(T.noise('lp', 160), 0.35); }],
  rals: [1.6, T => { const s = T.noise('bp', 1300, 0.8); T.bed(T.noise('lp', 210), 0.18); for (const at of [0, 0.13, 0.8, 0.93]) { T.hit(at, 0.12, (t, i) => 0.7 * Math.exp(-t * 55) * s[i]); T.hit(at, 0.15, thump(95, 30, 1.2)); } }],
  gruva: [6, T => { T.bed(T.noise('lp', 130), 0.45); T.tone(50, 0.12, [1, 0.6, 0.3]); const g = T.noise('bp', 1100, 0.7); for (const at of [0.4, 1.3, 3.1, 4]) T.hit(at, 0.7, metal(410 + at * 25, 9, 0.35)); T.hit(4.6, 1.5, (t, i) => 0.55 * Math.sin(Math.PI * t / 1.5) ** 2 * g[i] * (0.6 + 0.4 * Math.sin(TAU * 11 * t))); T.hit(2, 0.5, thump(60, 9, 1)); }],
  skog: [7, T => { const s = T.noise('bp', 1500, 0.9), l = T.noise('hp', 2200); T.bed(l, 0.03); for (const at of [0.2, 1.1, 2, 2.9]) { T.hit(at, 0.09, (t, i) => 1.1 * Math.exp(-t * 60) * s[i]); T.hit(at, 0.25, thump(210, 24, 1)); } for (let k = 0; k < 6; k++) T.hit(3.9 + k * 0.45, 0.4, (t, i) => (k % 2 ? 0.32 : 0.45) * Math.sin(Math.PI * t / 0.4) * s[i] * (0.7 + 0.3 * Math.sin(TAU * 60 * t))); }],
  gard: [8, T => { const l = T.noise('lp', 500); for (let k = 0; k < 72; k++) T.hit(k / 9, 0.1, (t, i) => 0.5 * Math.exp(-t * 34) * (Math.sin(TAU * 74 * t) + 0.35 * l[i])); for (const at of [0.8, 1.1, 1.35, 4.6, 4.85, 6.3]) T.hit(at, 0.12, t => 0.28 * Math.sin(Math.PI * t / 0.12) * Math.sin(TAU * (820 * t - 1500 * t * t))); for (const at of [2.6, 2.85, 3.1, 5.6, 5.8]) T.hit(at, 0.13, t => 0.12 * Math.sin(Math.PI * t / 0.13) * Math.sin(TAU * (3100 * t + 260 * Math.sin(TAU * 14 * t) / 88))); }],
  olja: [4, T => { T.bed(T.noise('lp', 170), t => 0.3 + 0.15 * Math.sin(TAU * t / 2)); T.tone(58, 0.16, [1, 0.6, 0.4]); for (const at of [0, 2]) { T.hit(at, 0.5, thump(70, 9, 1.1)); T.hit(at + 0.75, 0.55, t => 0.13 * Math.sin(Math.PI * t / 0.55) * Math.sin(TAU * (520 * t + 90 * t * t)) * (0.7 + 0.3 * Math.sin(TAU * 31 * t))); } }],
  stal: [6, T => { T.bed(T.noise('lp', 230), t => 0.6 + 0.12 * Math.sin(TAU * t / 3)); const s = T.noise('hp', 1800); for (const at of [0, 1.5, 3, 4.5]) { T.hit(at, 0.6, thump(55, 7, 1.6)); T.hit(at, 1.2, metal(290, 5, 0.45)); T.hit(at + 0.05, 0.5, (t, i) => 0.13 * Math.exp(-t * 9) * s[i]); } }],
  sag: [6, T => { const cut = t => smooth(1 - Math.abs((t % 3) - 1.5) / 1.1), s = T.noise('bp', 1700, 1.1); T.tone(380, t => 0.13 + 0.1 * cut(t), [1, 0.5, 0.3, 0.2], 6); T.bed(s, t => 0.08 + 0.5 * cut(t)); T.bed(T.noise('lp', 150), 0.3); T.hit(2.8, 0.4, thump(130, 14, 0.9)); T.hit(5.7, 0.4, thump(110, 14, 0.9)); }],
  mat: [5, T => { T.tone(100, 0.22, [1, 0.6, 0.2, 0.2]); T.bed(T.noise('lp', 380), 0.25); for (let k = 0; k < 20; k++) T.hit(k / 4, 0.1, thump(150, 30, 0.35)); for (let k = 0; k < 9; k++) T.hit(T.r() * 5, 0.3, metal(1500 + T.r() * 900, 26, 0.12)); }],
  raff: [8, T => { T.bed(T.noise('lp', 200), 0.6); T.bed(T.noise('bp', 1900, 0.6), t => 0.12 + 0.05 * Math.sin(TAU * t / 4)); T.tone(75, 0.14, [1, 0.4, 0.3]); const h = T.noise('hp', 2400); T.hit(5, 1.6, (t, i) => 0.2 * Math.sin(Math.PI * t / 1.6) * h[i]); }],
  fabrik: [4, T => { T.bed(T.noise('lp', 260), 0.3); T.tone(72, 0.18, [1, 0.6, 0.4, 0.2]); const h = T.noise('hp', 2000); for (let k = 0; k < 4; k++) { T.hit(k, 0.4, thump(80, 11, 1.3)); T.hit(k + 0.05, 0.4, metal(520, 14, 0.16)); T.hit(k + 0.5, 0.28, (t, i) => 0.17 * Math.exp(-t * 11) * h[i]); } }],
};
export function loop(name) { const [sec, make] = LOOPS[name], T = tape(sec, 7 + Object.keys(LOOPS).indexOf(name)); make(T); return T.done(); }

// --- Musiken: tolv långsamma ackord med en gles melodi, skriven för spelet ---
export const BAR = 8;
const CHORDS = [[38, 57, 61, 64, 66], [35, 57, 59, 62, 66], [43, 55, 59, 62, 66], [45, 57, 59, 64, 69], [42, 57, 61, 64, 66], [43, 55, 59, 62, 69], [40, 55, 59, 62, 66], [45, 55, 59, 62, 64], [35, 54, 57, 62, 66], [43, 57, 59, 62, 66], [40, 55, 59, 64, 66], [45, 57, 62, 64, 69]];
/** Noterna i slingan: {t, dur, midi, kind}. Samma varje gång. */
export function score() {
  const r = rng(1950), notes = [], scale = [66, 69, 71, 74, 76, 78, 81]; let k = 3;
  CHORDS.forEach((c, b) => {
    c.forEach((m, j) => notes.push({ t: b * BAR, dur: BAR, midi: m, kind: j ? 'pad' : 'bas' }));
    for (const at of [1, 2.5, 4, 5, 6.5]) if (r() < 0.55) { k = clamp(k + Math.floor(r() * 5) - 2, 0, scale.length - 1); notes.push({ t: b * BAR + at, dur: 3.5, midi: scale[k], kind: 'klang' }); }
  });
  return notes;
}
export const MUSIC = CHORDS.length * BAR;
/** Räknar fram musiken i bakgrunden. Det som klingar ut efter slutet läggs ihop med början, så att slingan inte har någon skarv. */
async function compose() {
  const rate = 24000, tail = 12, C = new OfflineAudioContext(2, (MUSIC + tail) * rate, rate), dry = C.createGain(), wet = C.createGain(), room = C.createConvolver(), ir = C.createBuffer(2, rate * 4, rate), r = rng(3);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let y = 0; for (let i = 0; i < d.length; i++) { const q = i / d.length; y += (r() * 2 - 1 - y) * (0.6 - 0.45 * q); d[i] = y * Math.exp(-q * 6.5) * Math.min(1, i / 300); } }
  room.buffer = ir; dry.gain.value = 0.7; wet.gain.value = 0.6; dry.connect(C.destination); wet.connect(room); room.connect(C.destination);
  const voice = (n, f, type, det, peak, pan, env) => { const o = C.createOscillator(), g = C.createGain(), p = C.createStereoPanner(); o.type = type; o.frequency.value = f; o.detune.value = det; p.pan.value = pan; env(g.gain, peak); o.connect(g).connect(p); p.connect(dry); p.connect(wet); o.start(n.t); o.stop(n.t + n.dur + 4.5); };
  const swell = n => (g, a) => { g.setValueAtTime(0, n.t); g.linearRampToValueAtTime(a, n.t + 3); g.setValueAtTime(a, n.t + n.dur - 1); g.linearRampToValueAtTime(0, n.t + n.dur + 3); };
  const pluck = n => (g, a) => { g.setValueAtTime(0, n.t); g.linearRampToValueAtTime(a, n.t + 0.03); g.setTargetAtTime(0, n.t + 0.03, 0.9); };
  score().forEach((n, i) => {
    const f = 440 * 2 ** ((n.midi - 69) / 12), side = (i % 5 - 2) / 4;
    if (n.kind === 'bas') voice(n, f, 'sine', 0, 0.13, 0, swell(n));
    else if (n.kind === 'pad') { voice(n, f, 'triangle', -5, 0.028, side, swell(n)); voice(n, f, 'sine', 6, 0.035, -side, swell(n)); }
    else { voice(n, f, 'sine', 0, 0.075, side * 0.6, pluck(n)); voice(n, f * 2, 'sine', 3, 0.014, side * 0.6, pluck(n)); }
  });
  const raw = await C.startRendering(), len = MUSIC * rate, out = new AudioBuffer({ numberOfChannels: 2, length: len, sampleRate: rate }); let top = 0;
  for (let c = 0; c < 2; c++) { const a = raw.getChannelData(c), b = out.getChannelData(c); b.set(a.subarray(0, len)); for (let i = len; i < a.length; i++) b[i - len] += a[i]; for (const v of b) top = Math.max(top, Math.abs(v)); }
  for (let c = 0; c < 2; c++) { const b = out.getChannelData(c); for (let i = 0; i < b.length; i++) b[i] *= 0.6 / top; }
  return out;
}

// --- Uppspelningen ---
const KEY = 'transporteria.sound', VOLUME = { vind: 0.55, trafik: 1, rals: 0.6, anga: 0.5, sag: 0.7 };
/** Inställningarna: på eller av, och styrkan 0–100 för ljud och musik. */
export function cleanPrefs(p) { const n = (v, d) => (Number.isFinite(v) ? clamp(Math.round(v), 0, 100) : d); return { on: p?.on !== false, fx: n(p?.fx, 70), music: n(p?.music, 45) }; }
export class Sound {
  constructor() { let p = null; try { p = JSON.parse(localStorage.getItem(KEY)); } catch { /* standardvärden */ } this.prefs = cleanPrefs(p); this.layers = {}; this.at = 0; }
  set(p) { this.prefs = cleanPrefs({ ...this.prefs, ...p }); try { localStorage.setItem(KEY, JSON.stringify(this.prefs)); } catch { /* minns inte valet */ } this.wake(); }
  /** Webbläsaren tillåter ljud först efter ett klick eller en tangent, så det här anropas vid varje sådan. */
  wake() {
    const want = this.prefs.on && !document.hidden, C = this.ctx;
    if (!C) { if (!want || !(navigator.userActivation?.hasBeenActive ?? true) || !window.AudioContext) return; this.open(); } else if (want && C.state !== 'running') C.resume().catch(() => {}); else if (!want && C.state === 'running') C.suspend().catch(() => {});
    this.level();
  }
  open() {
    const C = this.ctx = new AudioContext(), lim = C.createDynamicsCompressor(); lim.threshold.value = -12; lim.ratio.value = 6; lim.connect(C.destination);
    this.fx = C.createGain(); this.tune = C.createGain(); this.fx.gain.value = this.tune.gain.value = 0; this.fx.connect(lim); this.tune.connect(lim); if (C.state !== 'running') C.resume().catch(() => {});
  }
  level() {
    if (!this.ctx) return; const t = this.ctx.currentTime, { fx, music } = this.prefs; this.fx.gain.setTargetAtTime((fx / 100) ** 2 * 1.6, t, 0.1); this.tune.gain.setTargetAtTime((music / 100) ** 2 * 1.2, t, 0.4);
    if (music && !this.song) this.song = compose().then(b => { const s = this.ctx.createBufferSource(); s.buffer = b; s.loop = true; s.connect(this.tune); s.start(); return s; }).catch(e => console.warn('Musiken kunde inte spelas.', e));
  }
  layer(k) {
    const C = this.ctx, d = loop(k), b = C.createBuffer(1, d.length, RATE), src = C.createBufferSource(), gain = C.createGain(), pan = C.createStereoPanner(); b.copyToChannel(d, 0); src.buffer = b; src.loop = true; gain.gain.value = 0;
    src.connect(gain).connect(pan).connect(this.fx); src.start(0, Math.random() * b.duration); return { src, gain, pan };
  }
  /** Följer kameran, tio gånger i sekunden. Högst en ny slinga räknas fram åt gången. */
  update(S, R, running, now) {
    if (!this.ctx || this.ctx.state !== 'running' || now - this.at < 100) return; this.at = now;
    const M = this.prefs.fx ? mix(S, { z: R.cam.z, w: R.w, h: R.h, at: (u, v) => R.toScreen(u, v), pose: v => { const p = R.pose(S, v); return p && R.poseScreen(p, 0); } }, running) : {}, t = this.ctx.currentTime;
    this.mix = M; const next = Object.keys(M).filter(k => !this.layers[k]).sort((a, b) => M[b].g - M[a].g)[0]; if (next) this.layers[next] = this.layer(next);
    for (const k in this.layers) { const l = this.layers[k], m = M[k]; l.gain.gain.setTargetAtTime(m ? m.g * (VOLUME[k] || 0.8) : 0, t, 0.25); if (m) { l.pan.pan.setTargetAtTime(m.pan, t, 0.2); l.src.playbackRate.setTargetAtTime(m.rate, t, 0.3); } }
  }
}
