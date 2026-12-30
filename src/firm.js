/** Spelarens namn, företaget och dess färg. */
export const FIRM_NAME = 'Transporteria', NAME_LEN = 28;
export const COLORS = [['#1f5a9c', 'Blå'], ['#1f7f86', 'Turkos'], ['#2f6b45', 'Grön'], ['#e0b020', 'Gul'], ['#d0692a', 'Orange'], ['#a63a26', 'Röd'], ['#b8477a', 'Rosa'], ['#6b4a93', 'Lila'], ['#7a5236', 'Brun'], ['#33373c', 'Svart']];
const text = v => (typeof v === 'string' ? v : '').replace(/\s+/g, ' ').trim().slice(0, NAME_LEN).trim();
/** Giltiga uppgifter oavsett vad som står i sparfilen. Färgen används i CSS och i ritkoden och måste vara sex hexsiffror. */
export const cleanFirm = f => ({ player: text(f?.player), name: text(f?.name) || FIRM_NAME, color: /^#[0-9a-f]{6}$/i.test(f?.color) ? f.color.toLowerCase() : COLORS[0][0] });

const rgb = c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16));
const light = c => { const [r, g, b] = rgb(c).map(v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export const contrast = (a, b) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** Vit eller mörk text, den som syns bäst på färgen. */
export const inkOf = c => (contrast(c, '#ffffff') >= contrast(c, '#1d1a16') ? '#ffffff' : '#1d1a16');
/** Färgen gjord så mörk att den går att läsa som text på panelernas ljusa botten. */
export function textOf(c) { let q = c; for (let k = 0.95; contrast(q, '#f6efdd') < 4.5; k -= 0.05) q = '#' + rgb(c).map(v => Math.round(v * k).toString(16).padStart(2, '0')).join(''); return q; }
