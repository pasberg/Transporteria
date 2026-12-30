// Fåglar som flyger förbi. De finns bara i bilden: spelet vet inget om dem, och de sparas inte.
const WINTER = 0, SPRING = 1, AUTUMN = 3;
export const PAUSE = [7, 24]; // sekunder mellan flockarna
export class Birds {
  constructor(rnd = Math.random) { this.rnd = rnd; this.flocks = []; this.wait = 3 + rnd() * 6; }
  clear() { this.flocks = []; }
  /** view: mitten (x, y) och halva bredden och höjden (hw, hh) i kartans bildpunkter. north är riktningen norrut i bild. */
  update(dt, season, view, north) {
    for (const f of this.flocks) { f.t += dt; f.x += f.dx * f.speed * dt; f.y += f.dy * f.speed * dt; }
    this.flocks = this.flocks.filter(f => f.t < f.life);
    if (season === WINTER) return; this.wait -= dt; if (this.wait > 0 || this.flocks.length > 2) return;
    this.wait = PAUSE[0] + this.rnd() * (PAUSE[1] - PAUSE[0]); this.flocks.push(this.flock(season, view, north));
  }
  flock(season, v, north) {
    const r = this.rnd, move = season === SPRING || season === AUTUMN, p = r(), kind = p < (move ? 0.5 : 0.15) ? 'streck' : p < 0.8 ? 'flock' : 'ensam';
    let a = r() * Math.PI * 2; if (kind === 'streck' && move) a = Math.atan2(north[1], north[0]) + (season === AUTUMN ? Math.PI : 0) + (r() - 0.5) * 0.5; // flyttfåglar: norrut på våren, söderut på hösten
    const dx = Math.cos(a), dy = Math.sin(a), R = Math.hypot(v.hw, v.hh) + 90, off = (r() - 0.5) * 1.3 * Math.min(v.hw, v.hh), speed = kind === 'streck' ? 75 + r() * 20 : 50 + r() * 30;
    const n = kind === 'streck' ? 7 + Math.floor(r() * 9) : kind === 'flock' ? 4 + Math.floor(r() * 8) : 1 + Math.floor(r() * 2), birds = [];
    for (let k = 0; k < n; k++) {
      const side = k % 2 ? 1 : -1, row = Math.ceil(k / 2), [b, s] = kind === 'streck' ? [row * 11 + r() * 2, side * row * 8 + r() * 2] : [r() * 46, (r() - 0.5) * 50]; // bakåt och åt sidan från täten
      birds.push({ b, s, w: r() * 6.3, f: kind === 'streck' ? 6 + r() : 9 + r() * 4 });
    }
    return { kind, t: 0, life: 2 * R / speed, x: v.x - dx * R - dy * off, y: v.y - dy * R + dx * off, dx, dy, speed, birds, size: kind === 'streck' ? 5.4 : kind === 'flock' ? 3.6 : 6, light: kind !== 'streck' && r() < 0.4, high: kind === 'streck' ? 75 : 45 };
  }
  draw(g, zoom) {
    const k = Math.max(1, 0.75 / zoom); // långt ut ritas de lite större, så att de syns
    g.save(); g.lineCap = g.lineJoin = 'round';
    for (const f of this.flocks) for (const pass of [0, 1]) { // skuggorna på marken först
      g.strokeStyle = pass ? (f.light ? '#f7f6f0' : '#31363c') : 'rgba(22,34,48,.16)'; g.lineWidth = (pass ? 1.5 : 1.3) * k * f.size / 5; g.beginPath();
      for (const q of f.birds) {
        const sway = Math.sin(f.t * 0.9 + q.w) * 2, x = f.x - f.dx * q.b * k - f.dy * (q.s * k + sway), y = f.y - f.dy * q.b * k + f.dx * (q.s * k + sway) + (pass ? 0 : f.high), rest = Math.sin(f.t * 0.7 + q.w) > 0.6, up = (rest ? 0.25 : Math.sin(f.t * q.f + q.w)) * f.size * 0.6 * k, w = f.size * k;
        g.moveTo(x - w, y - up); g.quadraticCurveTo(x - w * 0.45, y - up * 0.9 - w * 0.12, x, y); g.quadraticCurveTo(x + w * 0.45, y - up * 0.9 - w * 0.12, x + w, y - up); // vingarna
        if (pass) { g.moveTo(x - f.dx * w * 0.35, y - f.dy * w * 0.35); g.lineTo(x + f.dx * w * 0.45, y + f.dy * w * 0.45); }
      }
      g.stroke();
    }
    g.restore();
  }
}
