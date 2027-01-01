import { TRADE, isOutlet, GLUT, DEPOT_ACCEPTS, DEPOT_POP, SERVICE, sizeOfIndustry, RADIUS, radiusOf, SEASON, CARGO, INDUSTRY, MODELS, WAGON, PRICE, TERRAIN, TERRAIN_NAME, STOCK_MAX, TRANSFER_MAX, TILE_WAGONS, PLATFORM_MAX, HOUSE_POP, TRIPS, LOCAL, LEVELS, levelOf } from './data.js';
import { createWorld, serialize, deserialize, openFile, worldPlan } from './world.js';
import * as sim from './sim.js';
import { STYLES } from './rivals.js';
import { DEALS, accept, drop as dropDeal, placeOf } from './deals.js';
import { drawCompare } from './compare.js';
import { listSaves, readSave, writeSave, removeSave } from './saves.js';
import { COLORS, FIRM_NAME, NAME_LEN, cleanFirm, inkOf, textOf } from './firm.js';
import { Renderer } from './render.js';
import { bakeAll } from './sprites.js';
import { Sound } from './sound.js';

const $ = s => document.querySelector(s), KEY = 'transporteria.save.v1';
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = n => Math.round(n).toLocaleString('sv-SE'), kr = n => num(n) + ' kr';
const signed = n => `<span class="${n < 0 ? 'neg' : 'pos'}">${kr(n)}</span>`;
const dot = c => `<i class="dot" style="background:${CARGO[c].color}"></i>`;
const cargo = c => dot(c) + CARGO[c].name;
const list = a => (a.length ? a.map(cargo).join(', ') : 'inget');

let S = null, speed = 1, lastSpeed = 1, tool = 'look', panel = null, buy = null, fab = 'sagverk', dep = 'road', plat = { len: 3, dir: 1 }, doomed = null, anchor = -1, hover = -1, drag = null, follow = false, acc = 0;
const R = new Renderer($('#map'), $('#mini'));
const ui = { hover: -1, anchor: -1, marks: [] };

// --- Verktyg ---
const I = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const TOOLS = [
  ['look', 'Titta', '<path d="M5 3l6 16 2.4-6.6L20 10z"/>', 'Klicka på en by, industri, hållplats eller ett fordon. Dra för att flytta kartan.'],
  ['road', 'Väg', '<path d="M8 3 4 21M16 3l4 18M12 4v3M12 10.5v3M12 17v3"/>', 'Dra från start till mål, eller klicka på start och sedan på mål.'],
  ['rail', 'Järnväg', '<path d="M9 3 5 21M15 3l4 18M7.5 8h9M6.5 13h11M5.6 18h12.8"/>', 'Dra från en station, en depå eller ett eget spår till målet.'],
  ['tunRoad', 'Vägtunnel', '<path d="M3 20v-6a9 9 0 0 1 18 0v6M8 20v-5a4 4 0 0 1 8 0v5M12 16v.1M12 19v.1"/>', 'Peka på en sluttning. Tunneln går rakt in i berget och kommer ut på andra sidan. Klicka för att bygga.'],
  ['tunRail', 'Tågtunnel', '<path d="M3 20v-6a9 9 0 0 1 18 0v6M8 20v-5a4 4 0 0 1 8 0v5M10 17h4M9.5 20h5"/>', 'Peka på en sluttning. Tunneln går rakt in i berget och kommer ut på andra sidan. Klicka för att bygga.'],
  ['siding', 'Mötesspår', '<path d="M2 17h20M4 17c4 0 3-9 7-9h2c4 0 3 9 7 9"/>', 'Dra längs ett spår som redan finns. Ett spår till byggs bredvid, med signaler. Dra från station till station för dubbelspår.'],
  ['signal', 'Signal', '<path d="M12 21v-7M8 21h8M9 3h6v11H9zM12 6.5v.1M12 10.5v.1"/>', 'Klicka på ett spår. Tåg kan bara passera i pilens riktning. Klicka igen för att vända signalen, en tredje gång för att ta bort den.'],
  ['stRoad', 'Hållplats', '<path d="M6 21V9M4 4h12v6H4zM19 21v-9M16 12h5"/>', 'Placera på en väg eller intill en, nära det du vill hämta eller leverera.'],
  ['stRail', 'Station', '<path d="M3 11 12 4l9 7M5 10v7h14v-7M3 20h18M10 17v-4h4v4"/>', 'Välj perrongens längd i rutan. R vrider den. Placera på spåret eller intill det.'],
  ['raze', 'Riv', '<path d="M4 20h16M7 20 6 9l5-5 7 4-1 12M9 11l3 3M14 9l-3 6"/>', 'Klicka eller dra över väg, spår och hållplatser som ska bort. Hus rivs ett i taget och kostar mer.'],
  ['level', 'Plana mark', '<path d="M3 19h18M3 14h18M7 10V4M5 6l2-2 2 2M17 4v6M15 8l2 2 2-2"/>', 'Dra över ytan som ska bli plan. Den får samma höjd som rutan där du börjar. Klicka två gånger på samma ruta för att plana bara den.'],
  ['fab', 'Fabrik & affär', '<path d="M3 20V10l5 3v-3l5 3V9l3 2V4h4v16zM7 17v.1M11 17v.1M15 17v.1"/>', 'Välj fabrik, affär eller bensinstation i rutan och klicka där den ska stå.'],
  ['dep', 'Depå', '<path d="M3 20V9l9-5 9 5v11M7 20v-8h10v8M7 15h10M7 17.5h10"/>', 'Välj väg eller järnväg i rutan. Placera på en väg eller ett spår, eller intill.'],
  null,
  ['buy', 'Köp fordon', '<path d="M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM17.5 19a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z"/>'],
  ['fleet', 'Mina fordon', '<path d="M4 6h16M4 12h16M4 18h16"/>'],
  ['lines', 'Linjer', '<circle cx="5" cy="18" r="2.2"/><circle cx="19" cy="6" r="2.2"/><path d="M7.2 18H14a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6.8"/>'],
  ['deals', 'Kontrakt', '<path d="M6 3h9l4 4v14H6zM15 3v4h4M9 11h7M9 14h7M9 17.5c1.5-1.5 2 1 3.5 0"/>'],
  ['places', 'Orter & industrier', '<path d="M3 21V11l4-3 4 3v10M11 21V5h9v16M2 21h20M14 9h3M14 13h3M14 17h3M7 14v.1M7 17v.1"/>'],
  ['guide', 'Hjälp', '<path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .8-1 1.7M12 16.7v.1"/>'],
];
$('#tools').innerHTML = TOOLS.map(t => (t ? `<button data-tool="${t[0]}">${I(t[2])}<span>${t[1]}</span></button>` : '<hr>')).join('');
$('#tools').onclick = e => {
  const t = e.target.closest('button')?.dataset.tool; if (!t) return;
  if (t === 'buy') startBuy(); else if (t === 'fleet' || t === 'guide' || t === 'deals' || t === 'places' || t === 'lines') show({ type: t }); else setTool(t === tool ? 'look' : t);
};
const railTool = t => t === 'road' || t === 'rail' || t === 'siding' || t === 'level';
const kindOf = t => (t === 'road' || t === 'stRoad' || t === 'tunRoad' ? 'road' : 'rail');
function setTool(t) {
  tool = t; anchor = -1; ui.preview = ui.ghost = null; ui.radius = null; ui.bad = false;
  if (t !== 'look' && t !== 'pick' && buy) { buy = null; show(null); }
  if (t === 'fab') show({ type: 'fab' }); else if (t === 'dep') show({ type: 'dep' }); else if (t === 'stRail') show({ type: 'plat' }); else if (panel?.type === 'fab' || panel?.type === 'plat' || panel?.type === 'dep') show(null);
  document.querySelectorAll('#tools button').forEach(b => { const on = b.dataset.tool === t || (t === 'pick' && b.dataset.tool === 'buy'); b.classList.toggle('on', on); });
  hint(t === 'look' ? '' : t === 'pick' ? (buy?.edit ? 'Klicka på en hållplats på kartan för att lägga till den i rutten.' : 'Klicka på hållplatserna i den ordning fordonet ska besöka dem.') : TOOLS.find(x => x?.[0] === t)[3]);
  updateHover();
}
function hint(t, bad) { const h = $('#hint'); h.hidden = !t; h.textContent = t; h.classList.toggle('bad', !!bad); }
function toast(text, good) {
  const d = document.createElement('div'); d.className = 'toast' + (good ? ' good' : ''); d.textContent = text; const box = $('#toasts');
  box.append(d); while (box.children.length > 4) box.firstChild.remove(); setTimeout(() => d.remove(), 5000);
}
const tell = r => { if (!r.ok) toast(r.msg); return r.ok; };

function updateHover() {
  if (!S) return;
  ui.hover = tool === 'look' ? -1 : hover; ui.anchor = anchor; ui.preview = ui.ghost = null; ui.bad = false;
  ui.tunnels = tool.startsWith('tun') || tool === 'raze'; ui.radius = null; ui.pickKind = tool === 'pick' ? buy?.kind : null;
  if (tool === 'look' || hover < 0) { selRadius(); return; }
  if (railTool(tool) && anchor >= 0 && (hover !== anchor || tool === 'level')) {
    const p = tool === 'level' ? sim.planLevel(S, anchor, hover) : tool === 'siding' ? sim.planSiding(S, anchor, hover) : sim.planLine(S, tool, anchor, hover);
    if (p.ok) { ui.preview = { tiles: p.tiles, ok: p.cost <= S.money, top: tool === 'level' }; hint(`${p.tiles.length} rutor, ${kr(p.cost)}${p.wagons ? `. Rymmer tåg med upp till ${p.wagons} ${p.wagons > 1 ? 'vagnar' : 'vagn'}` : ''}${p.cost > S.money ? '. Du har inte råd.' : ''}`, p.cost > S.money); }
    else { ui.bad = true; hint(p.msg, true); }
  } else if (tool === 'road' || tool === 'rail') {
    const t = S.terrain[hover]; if (!S.occ[hover] && !S[tool][hover]) hint(`${TERRAIN_NAME[t]}: ${kr(sim.tileCost(S, tool, hover))} per ruta`);
  } else if (tool === 'fab') {
    const c = sim.canIndustry(S, fab, hover); ui.bad = !c.ok; hint(c.ok ? `${INDUSTRY[fab].name}, ${kr(c.cost)}${c.plot ? `, varav huset ${kr(sim.houseCost(c.plot))}. ${num(HOUSE_POP[c.plot.l])} invånare flyttar.` : ''}` : c.msg, !c.ok); if (c.tiles) { ui.preview = { tiles: c.tiles, ok: c.ok, top: true }; if (c.ok) ui.ghost = fab; }
  } else if (tool === 'dep') {
    const c = sim.canDepot(S, dep, hover); ui.bad = !c.ok; ui.preview = { tiles: [hover], ok: c.ok }; hint(c.ok ? `Depå för ${dep === 'road' ? 'vägfordon' : 'tåg'}, ${kr(c.cost)}` : c.msg, !c.ok);
  } else if (tool.startsWith('tun')) {
    const p = sim.planTunnel(S, kindOf(tool), hover); ui.bad = !p.ok;
    if (p.ok) { ui.preview = { tiles: p.tiles, ok: p.cost <= S.money }; hint(`Tunnel på ${p.tiles.length} rutor, ${kr(p.cost)}${p.cost > S.money ? '. Du har inte råd.' : ''}`, p.cost > S.money); } else hint(p.msg);
  } else if (tool === 'stRoad' || tool === 'stRail') {
    const k = kindOf(tool), c = sim.canStation(S, k, hover, plat); ui.radius = { i: hover, kind: k, tiles: c.tiles }; if (k === 'rail') ui.preview = { tiles: c.tiles, ok: c.ok }; ui.bad = !c.ok;
    if (!c.ok) hint(c.msg, true);
    else { const hub = sim.hubOf(S, k, c.tiles), a = sim.catchment(S, k, hover, 1, c.tiles, hub), n = x => (x.length ? x.map(q => CARGO[q].name.toLowerCase()).join(', ') : 'inget'); hint(`Hämtar: ${n(a.supply)}. Tar emot: ${n(a.accept)}. ${hub.length ? `Blir ett nav med ${hub.map(o => o.name).join(' och ')}. ` : ''}Kostar ${kr(c.cost)}.`); ui.radius.more = hub.map(reach); }
  } else if (tool === 'raze' && S.occ[hover] === 1) {
    const h = sim.townOfHouse(S, hover)?.houses.find(q => q.i === hover); if (h) hint(`Riva huset: ${kr(sim.houseCost(h))}, ${num(HOUSE_POP[h.l])} invånare flyttar.`);
  } else if (tool === 'raze') hint(TOOLS.find(x => x?.[0] === 'raze')[3]);
}
const reach = s => ({ i: s.i, kind: s.kind, lvl: s.lvl, tiles: sim.tilesOf(s) });
function selRadius() { const s = panel?.type === 'station' && sim.byId(S.stations, panel.id); if (s) ui.radius = { ...reach(s), more: sim.hubMates(S, s).slice(1).map(reach) }; }

// --- Mus och pek ---
const map = $('#map'), ptr = new Map(); let pinch = null;
const xy = e => [e.clientX, e.clientY];
map.addEventListener('contextmenu', e => e.preventDefault());
map.addEventListener('pointerdown', e => {
  if (!S) return; map.setPointerCapture(e.pointerId); ptr.set(e.pointerId, xy(e)); const [x, y] = xy(e);
  if (ptr.size === 2) { drag = null; anchor = -1; const [a, b] = [...ptr.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] }; updateHover(); return; }
  hover = R.pickTile(S, x, y);
  const pan = e.button !== 0 || tool === 'look' || tool === 'pick' || tool === 'signal' || tool === 'fab' || tool === 'dep' || tool.startsWith('st') || tool.startsWith('tun');
  drag = { x, y, x0: x, y0: y, pan, moved: false, button: e.button, start: hover, had: anchor };
  if (!pan && railTool(tool) && anchor < 0) anchor = hover;
  if (!pan && tool === 'raze') raze(hover);
  updateHover();
});
map.addEventListener('pointermove', e => {
  if (!S) return; const [x, y] = xy(e);
  if (ptr.has(e.pointerId)) ptr.set(e.pointerId, [x, y]);
  if (pinch && ptr.size === 2) { const [a, b] = [...ptr.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; R.zoom(d / pinch.d, ...m); R.cam.x -= (m[0] - pinch.m[0]) / R.cam.z; R.cam.y -= (m[1] - pinch.m[1]) / R.cam.z; pinch = { d, m }; return; }
  if (drag) {
    if (Math.hypot(x - drag.x0, y - drag.y0) > 5) drag.moved = true;
    if (drag.pan && drag.moved) { R.cam.x -= (x - drag.x) / R.cam.z; R.cam.y -= (y - drag.y) / R.cam.z; follow = false; }
    drag.x = x; drag.y = y;
  }
  const h = R.pickTile(S, x, y); if (h !== hover) { hover = h; if (drag && !drag.pan && tool === 'raze') raze(h, true); updateHover(); }
});
const up = e => {
  ptr.delete(e.pointerId); if (pinch) { if (!ptr.size) pinch = null; return; }
  const d = drag; drag = null; if (!d || !S || e.type === 'pointercancel') return;
  if (d.button === 2 && !d.moved) return setTool('look');
  if (d.pan) { if (!d.moved && d.button === 0) click(hover, d.x, d.y); return; }
  if (railTool(tool)) {
    if (hover === anchor && d.had < 0) return; // första klicket: vänta på målet
    if ((hover === anchor && tool !== 'level') || hover < 0) { anchor = -1; return updateHover(); }
    tell(tool === 'level' ? sim.levelLand(S, anchor, hover) : tool === 'siding' ? sim.buildSiding(S, anchor, hover) : sim.build(S, tool, anchor, hover)); const end = hover; anchor = -1; updateHover(); if (d.had >= 0 && tool !== 'siding' && tool !== 'level') { anchor = end; ui.anchor = end; } refresh();
  }
};
map.addEventListener('pointerup', up); map.addEventListener('pointercancel', up);
map.addEventListener('pointerleave', () => { if (!drag) { hover = -1; updateHover(); } });
map.addEventListener('wheel', e => { e.preventDefault(); R.zoom(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.004)), e.clientX, e.clientY); }, { passive: false });
function raze(i, quiet) {
  if (i < 0) return;
  if (S.occ[i] === 1 && !quiet) { // hus kräver ett andra klick
    const h = sim.townOfHouse(S, i)?.houses.find(q => q.i === i); if (!h) return;
    if (doomed?.i !== i || performance.now() - doomed.t > 6000) { doomed = { i, t: performance.now() }; return toast(`Klicka en gång till för att riva huset. Det kostar ${kr(sim.houseCost(h))} och ${num(HOUSE_POP[h.l])} invånare flyttar.`); }
    doomed = null; const r = sim.razeHouse(S, i); if (tell(r)) toast(`Huset är rivet. ${r.town.name} har nu ${num(r.town.pop)} invånare.`); return refresh();
  }
  const r = sim.demolish(S, i); if (!r.ok && !quiet) toast(r.msg); refresh(); }
function stationNear(i, kind) { const n = S.size; return S.stations.filter(s => !s.co && (!kind || s.kind === kind)).map(s => [Math.max(Math.abs(s.i % n - i % n), Math.abs((s.i / n | 0) - (i / n | 0))), s]).filter(a => a[0] <= 1).sort((a, b) => a[0] - b[0])[0]?.[1]; }
function click(i, x, y) {
  if (i < 0) return;
  if (tool === 'stRoad' || tool === 'stRail') { const r = sim.placeStation(S, kindOf(tool), i, plat); if (tell(r)) { const hub = sim.hubMates(S, r.station).slice(1); toast(`${r.station.name} är klar.${hub.length ? ` Den bildar ett nav med ${hub.map(o => o.name).join(' och ')}.` : ''}`, true); updateHover(); refresh(); } return; }
  if (tool.startsWith('tun')) { const r = sim.buildTunnel(S, kindOf(tool), i); if (tell(r)) toast('Tunneln är klar. Anslut väg eller spår till mynningarna.', true); updateHover(); return refresh(); }
  if (tool === 'fab') { const r = sim.buildIndustry(S, fab, i); if (tell(r)) { toast(`${r.industry.name} är klar.`, true); setTool('look'); show({ type: 'industry', id: r.industry.id }); } return refresh(); }
  if (tool === 'dep') { const r = sim.placeDepot(S, dep, i); if (tell(r)) { const loose = !S[dep][i]; toast(`${r.depot.name} är klart.${loose ? ` Koppla det till ${dep === 'road' ? 'vägen' : 'spåret'}.` : ''}`, true); setTool('look'); show({ type: 'depot', id: r.depot.id }); } return refresh(); }
  if (tool === 'signal') { tell(sim.toggleSignal(S, i)); return refresh(); }
  if (tool === 'pick') { const s = stationNear(i, buy.kind); if (!s) return toast(buy.kind === 'road' ? 'Klicka på en av dina hållplatser.' : 'Klicka på en av dina järnvägsstationer.'); addStop(s.id); return renderPanel(); }
  let best = null, bd = 20;
  for (const v of S.vehicles) { const p = R.pose(S, v); if (!p || R.indoors(S, p)) continue; const [a, b] = R.poseScreen(p, 6), d = Math.hypot(a - x, b - y); if (d < bd) { bd = d; best = v; } }
  if (best) return show({ type: 'vehicle', id: best.id });
  const s = sim.stationAt(S, i); if (s) return show({ type: s.depot ? 'depot' : 'station', id: s.id });
  const o = sim.industryAt(S, i); if (o) return show({ type: 'industry', id: o.id });
  const t = sim.townOfHouse(S, i) || S.towns.find(q => q.roads.includes(i)); if (t) return show({ type: 'town', id: t.id });
  show({ type: 'tile', i });
}
/** Lägger in ett stopp där markören står i rutten, annars sist. */
function addStop(id) {
  const o = buy.orders, at = Math.min(buy.at ?? o.length, o.length);
  if (o[at - 1] === id || o[at] === id) return toast('Hållplatsen ligger redan intill i rutten.');
  o.splice(at, 0, id); if (buy.at !== undefined) buy.at = at + 1 >= o.length ? undefined : at + 1;
}
function labels(on = R.labelsOn === false) { R.labelsOn = on; const b = $('#labelBtn'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); try { localStorage.setItem('transporteria.labels', on ? 1 : 0); } catch { /* minns inte valet */ } }
/** Genomskinliga hus, så att vägar och fordon bakom dem syns. */
function glass(on = !R.glass) { R.glass = on; const b = $('#glassBtn'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
function turn(k) { if (!S) return; R.rotate(S, k); hover = -1; updateHover(); }
function grid(on = !R.grid) { R.grid = on; const b = $('#gridBtn'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); try { localStorage.setItem('transporteria.grid', on ? 1 : 0); } catch { /* minns inte valet */ } }
$('#turnL').onclick = () => turn(1); $('#turnR').onclick = () => turn(-1); $('#gridBtn').onclick = () => grid(); $('#labelBtn').onclick = () => labels(); $('#glassBtn').onclick = () => glass();
// --- Ljud ---
const sound = new Sound();
function soundOn(on = !sound.prefs.on) { sound.set({ on }); const b = $('#soundBtn'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); }
$('#soundBtn').onclick = () => soundOn(); soundOn(sound.prefs.on);
for (const e of ['pointerup', 'click', 'keydown']) addEventListener(e, () => sound.wake(), true); document.addEventListener('visibilitychange', () => sound.wake());
let labelPref = null; try { labelPref = localStorage.getItem('transporteria.labels'); } catch { /* standard: på */ } labels(labelPref !== '0');
R.still = matchMedia('(prefers-reduced-motion:reduce)').matches; try { grid(localStorage.getItem('transporteria.grid') === '1'); } catch { /* standard: av */ }
const keys = new Set();
addEventListener('keydown', e => {
  if (!S || $('#dlg').open || /INPUT|SELECT/.test(e.target.tagName)) return;
  if (e.key === 'Escape') { if (anchor >= 0) { anchor = -1; updateHover(); } else if (tool !== 'look') { cancelBuy(); setTool('look'); } else show(null); return; }
  if (e.key === ' ') { e.preventDefault(); if (e.target.tagName === 'BUTTON') e.target.blur(); return setSpeed(speed ? 0 : lastSpeed); }
  const n = '1234567890'.indexOf(e.key); if (n >= 0 && !e.metaKey && !e.ctrlKey) return setTool(TOOLS[n][0]);
  if (e.key.toLowerCase() === 'p' && !e.metaKey && !e.ctrlKey) return setTool('level');
  if (!e.metaKey && !e.ctrlKey && !e.repeat) { const k = e.key.toLowerCase(); if (k === 'q' || k === 'e') return turn(k === 'q' ? 1 : -1); if (k === 'g') return grid(); if (k === 't') return labels(); if (k === 'h') return glass(); if (k === 'm') return soundOn(); if (k === 'r' && tool === 'stRail') { plat.dir ^= 1; updateHover(); return renderPanel(); } if (k === 'l') return show({ type: 'places' }); if (k === 'f') return setTool('fab'); if (k === 'v') return setTool('dep'); }
  if (!e.metaKey && !e.ctrlKey) keys.add(e.key.toLowerCase());
});
addEventListener('keyup', e => { if (e.key === ' ' && e.target.tagName === 'BUTTON') e.preventDefault(); keys.delete(e.key.toLowerCase()); });
addEventListener('blur', () => keys.clear());
addEventListener('resize', () => R.resize());
const mini = $('#mini'), jump = e => { const r = mini.getBoundingClientRect(); follow = false; R.miniJump(S, e.clientX - r.left, e.clientY - r.top); };
mini.onpointerdown = e => { mini.setPointerCapture(e.pointerId); jump(e); }; mini.onpointermove = e => { if (e.buttons) jump(e); };

// --- Köp ---
function startBuy(from) {
  const v = from, kind = v?.kind || buy?.kind || (S.stations.some(s => !s.co) && S.stations.every(s => s.co || s.kind === 'rail') ? 'rail' : 'road');
  buy = v ? { edit: v.id, kind, model: v.model, cargos: [...v.cargos], orders: [...v.orders], drop: [...v.drop], full: v.full, count: 1, mates: S.vehicles.filter(w => w !== v && sim.lineKey(v) && sim.lineKey(w) === sim.lineKey(v)).map(w => w.id) } : { kind, model: null, cargos: [], orders: [], drop: [], full: true, count: 1 };
  if (!v) defaults(); panel = { type: 'buy' }; follow = false; setTool('pick'); renderPanel();
}
const avail = k => MODELS.filter(m => m.kind === k && m.year <= sim.yearOf(S));
function defaults() { const m = avail(buy.kind); buy.model = (buy.kind === 'road' ? m.find(x => x.id === 'last1') : m[0]).id; buy.cargos = buy.kind === 'road' ? ['kol'] : []; buy.full = true; }
function cancelBuy() { if (buy) { buy = null; if (panel?.type === 'buy') show(null); } }
/** Gods som rutten faktiskt kan frakta, för förval och ordning. */
function useful(b = buy) { const st = b.orders.map(id => sim.byId(S.stations, id)).filter(Boolean); return Object.keys(CARGO).filter(c => st.some(a => !b.drop.includes(a.id) && sim.supplyOf(S, a).includes(c) && st.some(z => z !== a && (b.drop.includes(z.id) || z.cat.accept.includes(c))))); }

// --- Paneler ---
function show(p) { naming = 0; if (p?.type !== 'buy' && buy) { buy = null; if (tool === 'pick') setTool('look'); } if (p?.type !== 'vehicle' || p.id !== panel?.id) follow = false; panel = p; ui.radius = null; if (tool === 'look') selRadius(); renderPanel(); $('#panel').scrollTop = 0; }
const refresh = () => { hud(); if (panel) renderPanel(); };
const row = (a, b) => `<div class="row"><span>${a}</span><span>${b}</span></div>`;
const holdName = v => [...new Set(v.cargos)].map(c => CARGO[c].name).join(', ');
const status = v => v.orders.length < 2 ? 'Saknar rutt' : v.stopped ? 'Stoppad' : v.lost ? 'Hittar ingen väg' : v.state === 'service' ? 'På service' : (v.state === 'load' ? 'Lastar vid ' : v.held === 'gate' ? 'Väntar vid bommar, på väg till ' : v.held === 'light' ? 'Väntar på grönt ljus, på väg till ' : v.held === 'car' ? 'Står i kö till ' : v.since ? 'Väntar på ledigt spår till ' : 'På väg till ') + (v.svcAt ? `service, ${sim.byId(S.depots, v.svcAt)?.name || ''}` : sim.byId(S.stations, v.orders[v.cur]).name);
const tons = (n, c) => (n === 1 ? '1 ' : num(n) + ' ') + CARGO[c].unit;
const svcPct = () => (Math.round(SERVICE.cost * levelOf(S).svc * 1000) / 10).toLocaleString('sv-SE');
const perTon = c => (CARGO[c].cost ? `${kr(CARGO[c].cost)} per ton` : 'Gratis');
const rate = n => n.toLocaleString('sv-SE') + ' kr';
/** Vad en full last kostar och ger på rutten som håller på att väljas. */
function estimate(b, m) {
  const st = b.orders.map(id => sim.byId(S.stations, id)).filter(Boolean), out = [];
  for (const c of new Set(b.cargos)) {
    const a = st.find(s => !b.drop.includes(s.id) && s.cat.supply.includes(c)), z = a && st.find(s => s !== a && !b.drop.includes(s.id) && s.cat.accept.includes(c)); if (!z) continue;
    const n = b.kind === 'rail' ? b.cargos.filter(q => q === c).length * WAGON.cap(c) : m.cap, buyFor = n * sim.stationCost(S, a, c), part = sim.shareAt(S, z, c), pay = sim.payment(S, c, n, a.i, z.i, 0, b.kind, part), near = pay - sim.payment(S, c, n, a.i, z.i, 0, 'rail', part);
    out.push(row(cargo(c) + ` <span class="mute">${tons(n, c)}</span>`, signed(pay - buyFor)) + (buyFor ? `<p class="mute">Köps för ${kr(buyFor)}, ger ${kr(pay)} vid leverans.</p>` : '') + (part < 1 ? `<p class="mute">Mottagaren har stort lager och betalar ${Math.round(part * 100)} % av frakten.</p>` : '') + (near > 0 ? `<p class="mute">Varav närtillägg ${kr(near)}.</p>` : '') + (z.cat.inds.some(id => { const o = sim.byId(S.industries, id); return o?.own && isOutlet(o) && INDUSTRY[o.type].recipe.in[c]; }) ? `<p class="mute">Dessutom ${kr(sim.profitOf(S, c))} per ton när din egen ${c === 'bransle' ? 'bensinstation' : 'affär'} säljer det.</p>` : ''));
  }
  return out.length ? '<h3>En full last ger</h3>' + out.join('') : '';
}
/** Utvecklingen det senaste året, med pil. */
function trendTxt(o) { const t = sim.trend(o); if (t === null) return '<span class="mute" title="Visas efter två månader">–</span>'; const n = Math.round(t); return n > 0 ? `<span class="pos">↗ +${num(n)} %</span>` : n < 0 ? `<span class="neg">↘ −${num(-n)} %</span>` : '<span class="mute">→ 0 %</span>'; }
const ready = o => (isOutlet(o) ? 0 : Object.values(o.stock).reduce((a, b) => a + Math.floor(b), 0));
const list2 = { tab: 'town', town: 'size', industry: 'size' }; // valen i listan över orter och industrier
/** De tre närmaste mottagarna. Ikonen får platsen att blinka på kartan. */
const full = (o, c) => { const p = Math.round(sim.appetite(o, c) * 100); return p < 100 ? `<div class="note ${p < 60 ? 'bad' : ''}">Lagret är stort. Betalar just nu ${p} % av frakten.${sim.stuck(o) ? ' Produktionen står still tills någon hämtar det som är färdigt.' : ''}</div>` : ''; };
const near3 = (o, L) => L.map(q => [Math.hypot(q.x - o.x, q.y - o.y), q]).sort((a, b) => a[0] - b[0]).slice(0, 3).map(([d, q]) => `<div class="row"><span class="find"><button data-a="find" data-i="${q.id}" title="Visa på kartan" aria-label="Visa ${esc(q.name)} på kartan">${I('<path d="M12 21s-6.5-6-6.5-11a6.5 6.5 0 0 1 13 0c0 5-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>')}</button>${esc(q.name)}</span><span>${Math.round(d)} rutor</span></div>`).join('');
function find(id) {
  const n = S.size, t = sim.byId(S.towns, id), o = t || sim.byId(S.industries, id); if (!o) return; const e = t ? 1 : sizeOfIndustry(o), u = o.x + e / 2, v = o.y + e / 2;
  const [x, y] = R.toScreen(u, v), small = innerWidth < 760, p = $('#panel').getBoundingClientRect(); // flytta kartan bara om platsen är skymd eller utanför
  if (x < (small ? 30 : 210) || x > (small ? innerWidth - 30 : p.left - 40) || y < 90 || y > (small ? p.top - 30 : innerHeight - 50)) { R.center(S, o.y * n + o.x); if (small) R.cam.y += (innerHeight / 2 - (p.top + 90) / 2) / R.cam.z; follow = false; }
  const tiles = t ? t.houses.filter(h => h.s === 1).map(h => h.i) : Array.from({ length: e * e }, (_, k) => (o.y + (k / e | 0)) * n + o.x + k % e); R.blink(tiles, u, v, t ? 2 : 1);
}
const sum = (l, k) => l.vehicles.reduce((a, v) => a + v[k], 0), fleetTxt = l => `${l.vehicles.length} ${l.kind === 'rail' ? 'tåg' : 'fordon'}`;
let lineSort = 'name', naming = 0; // fordonet som håller på att döpas om
const V = {
  lines() {
    const L = sim.lines(S).sort((a, b) => (lineSort === 'year' ? sum(b, 'year') - sum(a, 'year') : lineSort === 'count' ? b.vehicles.length - a.vehicles.length : 0) || a.name.localeCompare(b.name, 'sv')), lone = fleet().filter(v => !sim.lineKey(v));
    return `<h2>Linjer</h2>${L.length ? `<p class="mute">Fordon med samma stopp hör till samma linje. Vinst i år visas till höger.</p><label class="sort">Sortera efter<select data-a="lsort">${[['name', 'Bokstavsordning'], ['year', 'Vinst i år'], ['count', 'Antal fordon']].map(([k, n]) => `<option value="${k}" ${k === lineSort ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : '<p>Du har inga linjer ännu. En linje skapas när du köper ett fordon och väljer dess rutt.</p>'}
    ${L.map(l => `<button class="veh" data-a="line" data-k="${l.key}"><span>${esc(l.name)}<small>${l.kind === 'rail' ? 'Järnväg' : 'Väg'}, ${fleetTxt(l)}. ${[...new Set(l.vehicles.flatMap(v => v.cargos))].map(c => CARGO[c].name).join(', ')}</small></span>${signed(sum(l, 'year'))}</button>`).join('')}
    ${lone.length ? `<h3>Fordon utan linje</h3>${lone.map(vehBtn).join('')}` : ''}<div class="btns"><button class="${L.length ? '' : 'pri'}" data-a="buy">Köp fordon</button></div>`;
  },
  line() {
    const l = sim.lines(S).find(q => q.key === panel.key); if (!l) return null; const v = l.vehicles[0];
    return `<h2>${esc(l.name)}</h2><p class="mute">${l.kind === 'rail' ? 'Järnvägslinje' : 'Väglinje'} med ${fleetTxt(l)}</p>${row('Vinst i år', signed(sum(l, 'year')))}${row('Vinst förra året', signed(sum(l, 'lastYear')))}
    <h3>Stopp</h3><ol class="stops">${l.orders.map((id, k) => `<li><span>${k + 1}. ${esc(sim.byId(S.stations, id).name)}</span>${l.vehicles.some(q => q.drop.includes(id)) ? '<span class="mute">Omlastar</span>' : ''}</li>`).join('')}</ol>
    ${[...new Set(l.vehicles.flatMap(q => sim.checkRoute(S, l.kind, q.orders, q.cargos, q.drop)))].map(w => `<div class="note bad">${esc(w)}</div>`).join('')}
    <h3>Fordon</h3>${l.vehicles.map(vehBtn).join('')}<div class="btns"><button class="pri" data-a="buyLine" data-i="${v.id}">Köp fordon till linjen</button><button data-a="editLine" data-i="${v.id}">Ändra rutt</button><button data-a="lineList">Alla linjer</button></div>`;
  },
  places() {
    const T = list2.tab, by = list2[T], town = T === 'town', all = town ? S.towns : S.industries, size = o => (town ? o.pop : ready(o)), az = (a, b) => a.name.localeCompare(b.name, 'sv'), tr = o => sim.trend(o) ?? -1e9;
    const L = [...all].sort((a, b) => (by === 'name' ? 0 : by === 'trend' ? tr(b) - tr(a) : size(b) - size(a)) || az(a, b));
    const what = o => { const D = INDUSTRY[o.type], c = D.out || Object.keys(D.recipe.out)[0]; return c ? `${CARGO[c].name}, ${num(ready(o))} ton att hämta` : o.type === 'butik' ? `Livsmedel ${num(o.input.mat || 0)} ton, varor ${num(o.input.varor || 0)} ton` : `${CARGO.bransle.name}, ${num(o.input.bransle || 0)} ton i tankarna`; };
    return `<h2>Orter och industrier</h2><div class="tabs"><button data-a="ptab" data-k="town" class="${town ? 'on' : ''}">Orter (${S.towns.length})</button><button data-a="ptab" data-k="industry" class="${town ? '' : 'on'}">Industrier (${S.industries.length})</button></div>
    <label class="sort">Sortera efter<select data-a="psort">${[['size', town ? 'Storlek' : 'Tillgängligt gods'], ['name', 'Bokstavsordning'], ['trend', 'Tillväxt']].map(([k, n]) => `<option value="${k}" ${k === by ? 'selected' : ''}>${n}</option>`).join('')}</select></label>
    <p class="mute">Pilen visar ${town ? 'hur invånarantalet' : 'hur produktionen'} har ändrats det senaste året.</p>
    ${L.map(o => `<button class="veh" data-a="place" data-k="${T}" data-i="${o.id}"><span>${esc(o.name)}<small>${town ? `${sim.townKind(o)}, ${num(o.pop)} invånare` : `${what(o)}${o.own ? ', egen' : o.co ? `, ${esc(sim.rivalOf(S, o.co)?.firm.name || '')}` : ''}`}</small></span>${trendTxt(o)}</button>`).join('')}`;
  },
  tile() { const i = panel.i; return `<h2>${S.road[i] ? 'Väg' : S.rail[i] ? 'Järnväg' : TERRAIN_NAME[S.terrain[i]]}${S.portal[i] ? ' i tunnel' : ''}</h2><p class="mute">${S.road[i] || S.rail[i] ? ownerTxt(i) : S.terrain[i] === 0 ? 'Vägar och spår över vatten byggs som broar.' : 'Fri mark att bygga på.'}</p>${S.road[i] || S.rail[i] || S.occ[i] ? '' : `<h3>Kostnad per ruta här</h3>${row('Väg', kr(sim.tileCost(S, 'road', i)))}${row('Järnväg', kr(sim.tileCost(S, 'rail', i)))}`}`; },
  town() {
    const t = sim.byId(S.towns, panel.id), rec = c => t.recv[c] !== undefined && S.day - t.recv[c] < 60, g = sim.growthRate(S, t) / sim.sizeFactor(t), pace = g < 0.003 ? '<span class="neg">Står nästan still</span>' : g < 0.025 ? 'Måttlig' : g < 0.045 ? 'Snabb' : 'Mycket snabb';
    return `<h2>${esc(t.name)}</h2><p class="mute">${sim.townKind(t)} med ${num(t.pop)} invånare i ${t.houses.length} hus</p>${t.hist.length > 1 ? row('Tillväxt senaste året', `${t.pop < t.hist[0] ? '' : '+'}${num(t.pop - t.hist[0])} ${trendTxt(t)}`) : ''}${row('Tillväxttakt', pace)}
    ${row('Affärer', num(sim.shopsOf(t) + S.industries.filter(o => o.type === 'butik' && o.town === t.id).length))}${row('Bensinstationer', num(S.industries.filter(o => o.type === 'bensin' && o.town === t.id).length))}${row('Bilar på gatorna', num(S.cars.filter(c => c.t === t.id).length))}
    <h3>Växer snabbare med leveranser av</h3>${['pass', 'post', 'mat', 'varor', 'bransle'].map(c => row(cargo(c), rec(c) ? '<span class="pos">Får leveranser</span>' : '<span class="mute">Saknas</span>')).join('')}
    <p class="mute">Gäller leveranser de senaste 60 dagarna till en hållplats nära minst tre hus. Livsmedel och varor tas bara emot nära affärer, bränsle bara vid bensinstationer.</p>${(L => (L.length ? `<h3>Bolagens affärer</h3>${L.map(o => `<button class="veh" data-a="place" data-k="industry" data-i="${o.id}"><span>${firmDot(o.co ? sim.rivalOf(S, o.co).firm.color : S.firm.color)}${esc(o.name)}<small>${INDUSTRY[o.type].name}</small></span></button>`).join('')}` : ''))(S.industries.filter(o => o.town === t.id && sim.ownerOf(o) >= 0))}<div class="btns"><button data-a="go" data-i="${t.y * S.size + t.x}">Visa på kartan</button></div>`;
  },
  plat() {
    const L = Array.from({ length: PLATFORM_MAX }, (_, k) => k + 1);
    return `<h2>Bygg station</h2><p class="mute">Ett tåg får ha högst så många vagnar som ryms vid den kortaste perrongen på rutten.</p><h3>Perrongens längd</h3>${L.map(n => `<button class="model ${n === plat.len ? 'on' : ''}" data-a="plen" data-k="${n}"><b><span>${n * TILE_WAGONS} vagnar</span><span>${kr(PRICE.station.rail + PRICE.platform * (n - 1))}</span></b>${n} ${n > 1 ? 'rutor' : 'ruta'}</button>`).join('')}
    <h3>Riktning</h3><div class="btns"><button data-a="pdir">Vrid perrongen (R)</button></div><p class="mute">Ligger det redan ett rakt spår på platsen följer perrongen spåret. Priset är utan mark och spår.</p>`;
  },
  fab() {
    const T = Object.keys(PRICE.industry);
    return `<h2>Bygg fabrik eller affär</h2><p class="mute">Välj typ och klicka på plan, ledig mark. Varorna från dina egna fabriker är gratis att hämta. Affärer och bensinstationer ligger vid en väg och ger vinst på det orten köper. En affär får också ersätta ett lägre hus, som då löses in.</p>${T.map(t => { const D = INDUSTRY[t], o = Object.keys(D.recipe.out)[0]; return `<button class="model ${t === fab ? 'on' : ''}" data-a="fab" data-k="${t}"><b><span>${D.name}</span><span>${kr(PRICE.industry[t])}</span></b>${Object.keys(D.recipe.in).map(c => CARGO[c].name).join(o ? ' + ' : ' och ').replace(/ och ./, q => q.toLowerCase())}${o ? ` blir ${CARGO[o].name.toLowerCase()}` : t === 'butik' ? ' säljs till ortens invånare' : ' säljs till bilisterna'}</button>`; }).join('')}
    <p class="mute">Driften kostar ${PRICE.industryRun * 100} % av priset per år. Säljer du får du tillbaka ${PRICE.industrySell * 100} %.</p>`;
  },
  dep() {
    return `<h2>Depå</h2><p class="mute">Här köps alla fordon, och hit åker de på service en gång om året. Den måste ha väg eller spår till alla stopp på fordonens rutter.</p>${[['road', 'För vägfordon', 'Placeras på eller intill en väg'], ['rail', 'För tåg', 'Placeras på eller intill ett spår']].map(([k, n, t]) => `<button class="model ${k === dep ? 'on' : ''}" data-a="dep" data-k="${k}"><b><span>${n}</span><span>${kr(PRICE.depot[k])}</span></b>${t}. Underhåll ${kr(PRICE.upkeep.depot[k])}/år</button>`).join('')}
    <p class="mute">Servicen kostar ${svcPct()} % av fordonets pris. Depån tar emot passagerare och varor, och några som arbetar där reser också.</p>`;
  },
  depot() {
    const d = sim.byId(S.depots, panel.id); if (!d) return null; if (d.co) return foreign(d, d.kind === 'road' ? 'Depå för vägfordon' : 'Depå för tåg'); const inne = S.vehicles.filter(v => v.svcAt === d.id), soon = fleet().filter(v => v.kind === d.kind && !v.svcAt && v.svc - S.day < 60).length, got = c => d.recv?.[c] !== undefined && S.day - d.recv[c] < 60, near = S.stations.some(s => !s.co && s.cat.depots.includes(d.id));
    return `<h2>${esc(d.name)}</h2><p class="mute">Depå för ${d.kind === 'road' ? 'vägfordon' : 'tåg'}</p>${S[d.kind][d.i] ? '' : `<div class="note bad">Depån är inte kopplad till ${d.kind === 'road' ? 'någon väg' : 'något spår'}.</div>`}${row('Underhåll per år', kr(PRICE.upkeep.depot[d.kind]))}${row('Service inom 60 dagar', num(soon))}
    <h3>Behöver</h3>${DEPOT_ACCEPTS.map(c => row(cargo(c), got(c) ? '<span class="pos">Får leveranser</span>' : '<span class="mute">Saknas</span>')).join('')}<h3>Lämnar</h3>${row(cargo('pass'), `cirka ${num(DEPOT_POP * TRIPS.pass * 30)} per månad`)}${near ? '' : '<p class="mute">Bygg en hållplats eller station inom räckhåll för att köra resande och varor hit.</p>'}
    ${inne.length ? `<h3>Här eller på väg hit</h3>${inne.map(vehBtn).join('')}` : ''}<div class="btns"><button class="pri" data-a="buyDep">Köp ${d.kind === 'road' ? 'fordon' : 'tåg'} här</button></div>`;
  },
  industry() {
    const o = sim.byId(S.industries, panel.id); if (!o) return null; const D = INDUSTRY[o.type], sell = o.own ? `${row('Drift per år', kr(PRICE.industry[o.type] * PRICE.industryRun))}<div class="btns"><button class="warn" data-a="sellInd">Sälj för ${kr(sim.industryValue(o))}</button></div>` : ''; let h = `<h2>${esc(o.name)}</h2>${o.own ? '<p class="mute">Ägs av ditt bolag.</p>' : ''}`;
    if (o.co) return foreign(o, D.name, Object.keys(D.recipe.in).map(c => row(cargo(c), `${num(o.input[c] || 0)} ton inne`)).join('') + '<p class="mute">Tar emot leveranser från alla bolag. Du får samma betalt som annars, men vinsten på försäljningen går till ägaren.</p>');
    if (isOutlet(o) && o.own) {
      const t = sim.byId(S.towns, o.town), C = Object.keys(D.recipe.in), stop = S.stations.some(s => !s.co && s.cat.inds.includes(o.id)), run = PRICE.industry[o.type] * PRICE.industryRun;
      return h + `${t ? '' : '<div class="note bad">Ligger utanför orterna och säljer bara lite till förbipasserande.</div>'}${stop ? '' : '<div class="note bad">Ingen av dina hållplatser når hit. Bygg en i närheten.</div>'}${C.map(c => { const d = sim.demand(S, o, c), n = o.input[c] || 0; return `<h3>${cargo(c)}</h3>${row(o.type === 'butik' ? 'På hyllorna' : 'I tankarna', o.type === 'butik' ? `${num(n)} av ${sim.shelf(S, o, c)} ton` : `${num(n)} ton`)}${o.type === 'butik' ? '' : full(o, c)}${row('Orten köper nu', `${num(d * 30)} ton/månad`)}${row('Vinst per ton', kr(sim.profitOf(S, c)))}${n < 1 ? '<p class="neg">Slut. Kör hit mer.</p>' : row('Räcker i', `${num(n / d)} dagar`)}`; }).join('')}
      <h3>Försäljning</h3>${row('Vinst förra månaden', signed(o.last.win || 0))}${row('Vinst i år', signed(Math.round(o.year || 0)))}${o.lastYear === undefined ? '' : row('Vinst förra året', signed(o.lastYear))}${row('Drift per år', kr(run))}<p class="mute">Vinsten kommer utöver betalningen för leveransen. Större orter köper mer, men andra bolag som har samma vara inne tar sin del. Orten växer snabbare så länge det finns varor att köpa.</p><div class="btns"><button class="warn" data-a="sellInd">Sälj för ${kr(sim.industryValue(o))}</button></div>`;
    }
    if (o.type === 'bensin') return h + row(cargo('bransle'), num(o.input.bransle || 0) + ' ton i tankarna') + full(o, 'bransle') + row('Säljer högst', `${D.cap * 30} ton/månad`) + `<p class="mute">Orten växer snabbare så länge det finns bränsle. Leverera till en hållplats intill.</p>` + sell;
    if (D.out) h += row(cargo(D.out), `${num(o.prod * sim.seasonFactor(S, D.out))} ton/månad`) + (sim.seasonFactor(S, D.out) !== 1 ? `<p class="mute">Årstiden påverkar. I snitt ${o.prod} ton/månad.</p>` : '') + row('Väntar på hämtning', `${num(Math.floor(o.stock[D.out] || 0))} av ${STOCK_MAX} ton`);
    else { h += '<h3>Behöver</h3>' + Object.entries(D.recipe.in).map(([c, q]) => row(cargo(c) + (Object.keys(D.recipe.in).length > 1 ? ` <span class="mute">${q} del${q > 1 ? 'ar' : ''}</span>` : ''), num(o.input[c] || 0) + ' ton i lager') + full(o, c)).join('') + '<h3>Tillverkar</h3>' + Object.keys(D.recipe.out).map(c => row(cargo(c), `${num(Math.floor(o.stock[c] || 0))} av ${STOCK_MAX} ton`)).join(''); }
    h += row('Inköpspris', o.own ? 'Gratis, egen fabrik' : perTon(D.out || Object.keys(D.recipe.out)[0]));
    h += row('Produktion senaste året', trendTxt(o));
    h += row('Förra månaden', `${num(o.last.moved)} av ${num(o.last.made)} ton hämtat`);
    const out = D.out || Object.keys(D.recipe.out)[0], dst = S.industries.filter(q => INDUSTRY[q.type].recipe?.in[out]);
    h += `<h3>${CARGO[out].name} tas emot av</h3>` + (dst.length ? near3(o, dst) : near3(o, S.towns.filter(t => sim.shopsOf(t))) + '<p class="mute">Alla orter med affärer tar emot, vid en hållplats nära affärerna.</p>');
    return h + sell;
  },
  station() {
    const s = sim.byId(S.stations, panel.id); if (!s) return null; if (s.co) return foreign(s, s.kind === 'road' ? 'Hållplats' : 'Järnvägsstation', `<h3>Att hämta</h3>${sim.waitingAt(S, s).map(([c, n]) => row(cargo(c), `${num(n)} ${CARGO[c].unit}`)).join('') || '<p class="mute">Inget just nu.</p>'}<h3>Fordon hit</h3>${S.vehicles.filter(v => v.orders.includes(s.id)).map(vehBtn).join('') || '<p class="mute">Inga ännu.</p>'}`); const up = sim.upgradeCost(s), vs = S.vehicles.filter(v => v.orders.includes(s.id)), hub = sim.hubMates(S, s), lots = hub.flatMap(o => o.lots.filter(l => l.n >= 1).map(l => [l, o])), far = (s.links || []).filter(id => !s.hub.includes(id)), has = c => (c === 'pass' || c === 'post' ? hub.reduce((a, o) => a + o.wait[c], 0) : s.cat.inds.reduce((a, id) => a + (sim.byId(S.industries, id).stock[c] || 0), 0));
    return `<h2>${esc(s.name)}</h2><p class="mute">${s.kind === 'road' ? 'Hållplats' : 'Järnvägsstation'}</p>${row('Nivå', `${s.lvl} av 3`)}${row('Räckvidd', `${radiusOf(s)} rutor åt varje håll`)}${s.kind === 'rail' ? platRow(s) : ''}${up ? `<div class="btns"><button data-a="upSt" ${up <= S.money ? '' : 'disabled'}>Uppgradera, räckvidd ${RADIUS[s.kind][s.lvl]} rutor (${kr(up)})</button></div>` : ''}${hub.length > 1 ? `<h3>Resenav</h3>${hub.slice(1).map(o => `<button class="veh" data-a="hubSt" data-i="${o.id}"><span>${esc(o.name)}<small>${o.kind === 'road' ? 'Hållplats' : 'Järnvägsstation'}</small></span></button>`).join('')}<p class="mute">Navet delar på allt som finns att hämta och tar emot samma gods.</p>` : ''}<h3>Att hämta</h3>${s.cat.supply.map(c => row(cargo(c), `${num(has(c))} ${CARGO[c].unit}${sim.stationCost(S, s, c) ? `, ${kr(sim.stationCost(S, s, c))} per ton` : ''}`)).join('') || '<p class="mute">Ingen industri eller bebyggelse inom räckhåll.</p>'}
    ${lots.length || s.xin?.length ? `<h3>Omlastning</h3>${lots.map(([l, o]) => row(cargo(l.c), `${num(Math.floor(l.n))} av ${TRANSFER_MAX[o.kind]} ${CARGO[l.c].unit}`)).join('') || '<p class="mute">Inget gods väntar just nu.</p>'}` : ''}${far.length ? `<p class="mute">Delar omlastningsgods med ${far.map(id => esc(sim.byId(S.stations, id)?.name)).join(' och ')}.</p>` : ''}
    <h3>Tar emot</h3><p>${list(s.cat.accept)}</p><h3>Fordon hit</h3>${vs.map(vehBtn).join('') || '<p class="mute">Inga ännu.</p>'}<div class="btns"><button class="pri" data-a="buyHere">Köp fordon härifrån</button></div>`;
  },
  vehicle() {
    const v = sim.byId(S.vehicles, panel.id); if (!v) return null; if (v.co) return foreign(v, sim.modelOf(v.model).name, `<p>${esc(status(v))}</p>${v.holds.map(h => row(cargo(h.c), `${num(h.n)} av ${h.cap} ${CARGO[h.c].unit}`)).join('')}${row('Vinst i år', signed(v.year))}${row('Vinst förra året', signed(v.lastYear))}<h3>Rutt</h3><ol class="stops">${v.orders.map((id, q) => `<li><span>${q + 1}. ${esc(sim.byId(S.stations, id)?.name || '')}</span></li>`).join('')}</ol><div class="btns"><button data-a="follow">${follow ? 'Sluta följa' : 'Följ'}</button></div>`); const m = sim.modelOf(v.model), key = sim.lineKey(v), l = key && sim.lines(S).find(q => q.key === key);
    return `${naming === v.id ? `<div class="rename"><input id="nameIn" value="${esc(v.name)}" maxlength="${sim.NAME_MAX}" autocomplete="off" enterkeyhint="done" aria-label="Fordonets namn"><button class="pri" data-a="nameOk">Spara</button></div>` : `<h2>${esc(v.name)} <button class="pen" data-a="name" title="Döp om" aria-label="Döp om ${esc(v.name)}">${I('<path d="M4 20l1-4L16.5 4.5l3 3L8 19zM14 7l3 3"/>')}</button></h2>`}<p class="mute">${m.name}</p><p>${esc(status(v))}</p>${v.holds.map(h => row(cargo(h.c), `${num(h.n)} av ${h.cap} ${CARGO[h.c].unit}`) + `<div class="bar"><i style="width:${h.n / h.cap * 100}%;background:${CARGO[h.c].color}"></i></div>`).join('')}
    ${row('Vinst i år', signed(v.year))}${row('Vinst förra året', signed(v.lastYear))}${row('Toppfart', m.kmh + ' km/h')}
    ${row('Nästa service', v.svcAt ? 'Nu' : v.svc <= S.day ? '<span class="neg">Försenad</span>' : v.svc - S.day < 45 ? `Om ${num(Math.max(1, v.svc - S.day))} dagar` : `Om ${num((v.svc - S.day) / 30.4)} månader`)}${row('Kostnad för service', kr(sim.serviceCost(S, v)))}${sim.overdue(S, v) && !v.svcAt ? '<div class="note bad">Servicen är försenad, så fordonet kör på halv fart.</div>' : ''}
    ${v.kind === 'rail' ? row('Vagnar', num(v.cargos.length)) : ''}${v.refit ? `<div class="note">Byter till ${v.refit.length} ${v.refit.length === 1 ? 'vagn' : 'vagnar'} i depån.<div class="btns"><button data-a="carUndo">Ångra bytet</button></div></div>` : ''}${l ? `<h3>Linje</h3><button class="veh" data-a="line" data-k="${key}"><span>${esc(l.name)}<small>${fleetTxt(l)}</small></span></button>` : ''}<h3>Rutt</h3><ol class="stops">${v.orders.map((id, k) => `<li><span>${k === v.cur && v.orders.length > 1 ? '▸ ' : ''}${k + 1}. ${esc(sim.byId(S.stations, id).name)}</span>${v.drop.includes(id) ? '<span class="mute">Omlastar</span>' : ''}</li>`).join('')}</ol>
    ${v.orders.length > 1 ? [...sim.checkRoute(S, v.kind, v.orders, v.cargos, v.drop), sim.depotFault(S, v.kind, v.orders)].filter(Boolean).map(w => `<div class="note bad">${esc(w)}</div>`).join('') : ''}
    <p><label><input type="checkbox" data-a="full" ${v.full ? 'checked' : ''}>Vänta på full last</label></p>
    <div class="btns"><button class="pri" data-a="clone" ${v.orders.length < 2 ? 'disabled' : ''}>Köp en till (${kr(v.price)})</button><button data-a="orders">Ändra rutt</button>${v.kind === 'rail' ? '<button data-a="cars">Ändra vagnar</button>' : ''}<button data-a="stop">${v.stopped ? 'Starta' : 'Stoppa'}</button><button data-a="follow">${follow ? 'Sluta följa' : 'Följ'}</button><button class="warn" data-a="sell">Sälj för ${kr(sim.sellValue(v))}</button></div>`;
  },
  wagons() {
    const v = sim.byId(S.vehicles, panel.id), W = panel.list; if (!v) return null; const max = sim.wagonLimit(S, v), m = sim.modelOf(v.model), use = useful(v), r = sim.refitCost(v, W), same = !r.add && !r.remove, full = W.length >= max;
    const warn = W.length ? sim.checkRoute(S, 'rail', v.orders, W, v.drop) : ['Tåget måste ha minst en vagn.'], less = v.holds.some(h => W.filter(c => c === h.c).length * WAGON.cap(h.c) < h.n);
    return `<h2>Ändra vagnar</h2><p class="mute">${esc(v.name)}</p><h3>Vagnar (${W.length} av ${max})</h3>${Object.keys(CARGO).sort((a, b) => use.includes(b) - use.includes(a)).filter(c => !use.length || use.includes(c) || W.includes(c) || v.cargos.includes(c)).map(c => `<div class="row"><span>${cargo(c)}</span><span class="step"><button data-a="car-" data-k="${c}" aria-label="Färre vagnar med ${CARGO[c].name}" ${W.includes(c) ? '' : 'disabled'}>−</button><span>${W.filter(q => q === c).length}</span><button data-a="car+" data-k="${c}" aria-label="Fler vagnar med ${CARGO[c].name}" ${full ? 'disabled' : ''}>+</button></span></div>`).join('')}
    ${full ? `<p class="mute">${max >= m.wagons ? `Loket drar högst ${m.wagons} vagnar.` : esc(sim.shortPlatform(S, v.orders, max + 1))}</p>` : ''}
    ${warn.map(w => `<div class="note bad">${esc(w)}</div>`).join('')}${same ? '' : row(r.cost < 0 ? 'Du får tillbaka' : 'Kostnad', kr(Math.abs(r.cost)))}
    <p class="mute">En ny vagn kostar ${kr(WAGON.price)} och en borttagen ger ${kr(WAGON.price / 2)} tillbaka. Tåget åker till en depå efter nästa station, och bytet betalas där.${less ? ' Gods som inte får plats lämnas på stationen.' : ''}</p>
    <div class="btns"><button class="pri" data-a="carOk" ${W.length && (!same || v.refit) && r.cost <= S.money ? '' : 'disabled'}>Byt vagnar</button><button data-a="carNo">Avbryt</button></div>`;
  },
  deals() {
    const all = S.deals || [], on = all.filter(d => d.on), open = all.filter(d => !d.on), left = d => `${num(Math.max(0, d.until - S.day))} dagar kvar`;
    const spot = id => { const o = placeOf(S, id); return o ? `<button class="link" data-a="place" data-k="${o.houses ? 'town' : 'industry'}" data-i="${o.id}">${esc(o.name)}</button>` : ''; };
    const card = d => `<div class="deal"><b>${cargo(d.c)}</b> <span class="mute">${tons(d.n, d.c)}</span><p>${spot(d.a)} → ${spot(d.b)}</p>${d.on ? `<progress max="${d.n}" value="${d.got}" aria-label="Levererat"></progress>${row('Levererat', `${num(d.got)} av ${tons(d.n, d.c)}`)}${row('Tid', left(d))}` : row('Tid att leverera', `${num(d.days)} dagar`) + row('Erbjudandet gäller', left(d))}${row('Bonus', `<b class="pos">${kr(d.bonus)}</b>`)}<div class="btns">${d.on ? `<button class="warn" data-a="dealNo" data-i="${d.id}">Avsluta kontraktet</button>` : `<button class="pri" data-a="dealOk" data-i="${d.id}" ${on.length < DEALS.active ? '' : 'disabled'}>Anta</button><button data-a="dealNo" data-i="${d.id}">Tacka nej</button>`}</div></div>`;
    return `<h2>Kontrakt</h2><p class="mute">Bonusen kommer utöver den vanliga betalningen. Hinner du inte i tid uteblir bonusen, men det kostar inget.</p><h3>Pågående, ${on.length} av ${DEALS.active}</h3>${on.map(card).join('') || '<p class="mute">Inga just nu.</p>'}<h3>Erbjudanden</h3>${open.map(card).join('') || '<p class="mute">Inga just nu. Nya kommer de flesta månader.</p>'}`;
  },
  fleet() { return `<h2>Mina fordon</h2><p class="mute">${fleet().length} fordon. Vinst i år visas till höger.</p>${fleet().map(vehBtn).join('') || '<p>Du har inga fordon ännu. Bygg två hållplatser och en depå med väg emellan och köp sedan ett fordon.</p>'}<div class="btns"><button class="pri" data-a="buy">Köp fordon</button></div>`; },
  money() {
    const back = Math.min(panel.back || 0, Math.max(0, S.ledger.length - 3)), L = S.ledger.slice(Math.max(0, S.ledger.length - 3 - back), S.ledger.length - back).reverse(), C = [['frakt', 'Leveranser'], ['handel', 'Försäljning'], ['bonus', 'Kontrakt'], ['inkop', 'Godsinköp'], ['drift', 'Drift'], ['service', 'Service'], ['underhall', 'Underhåll'], ['ranta', 'Ränta'], ['bygge', 'Byggen'], ['fordon', 'Fordonsköp']];
    return `<h2>Ekonomi</h2><p class="mute">${esc(S.firm.name)}${S.firm.player ? `, ägs av ${esc(S.firm.player)}` : ''}. Svårighetsnivå: ${levelOf(S).name}.</p><table><tr><th>kr</th>${L.map(l => `<th>${l.year}</th>`).join('')}</tr>${C.map(([k, n]) => `<tr><td>${n}</td>${L.map(l => `<td>${num(l[k] || 0)}</td>`).join('')}</tr>`).join('')}<tr class="sum"><td>Resultat</td>${L.map(l => { const s = C.reduce((a, [k]) => a + (l[k] || 0), 0); return `<td class="${s < 0 ? 'neg' : 'pos'}">${num(s)}</td>`; }).join('')}</tr></table>
    <div class="btns">${S.ledger.length > 3 ? `<button data-a="older" ${back < S.ledger.length - 3 ? '' : 'disabled'}>Äldre år</button><button data-a="newer" ${back ? '' : 'disabled'}>Nyare år</button>` : ''}<button class="pri" data-a="compare">${S.rivals.length ? 'Jämför bolagen' : 'Visa utvecklingen'}</button></div>
    <h3>Lån</h3>${row('Skuld, 5 % ränta per år', kr(S.loan))}<div class="btns"><button data-a="loan">Låna 100 000</button><button data-a="repay" ${S.loan ? '' : 'disabled'}>Amortera 100 000</button></div>
    ${S.rivals.length ? `<h3>Bolagen</h3>${[{ id: 0, firm: S.firm }, ...S.rivals].map(r => [r, sim.worth(S, r.id)]).sort((a, b) => !!a[0].closed - !!b[0].closed || b[1] - a[1]).map(([r, w], k) => `<button class="veh" ${r.id ? `data-a="rival" data-i="${r.id}"` : 'data-a="fleetList"'}><span>${firmDot(r.firm.color)}${k + 1}. ${esc(r.firm.name)}<small>${r.closed ? 'I konkurs' : `${num(S.vehicles.filter(v => (v.co || 0) === r.id).length)} fordon${r.id ? '' : ', ditt bolag'}`}</small></span>${r.closed ? '' : signed(w)}</button>`).join('')}<p class="mute">Värdet är kassan minus lån, plus vad fordon, egna fabriker och affärer går att sälja för och halva byggpriset för vägar, spår, stationer och depåer.</p>` : ''}
    <h3>Levererat totalt</h3>${Object.entries(S.delivered).map(([c, n]) => row(cargo(c), `${num(n)} ${CARGO[c].unit}`)).join('') || '<p class="mute">Inget ännu.</p>'}`;
  },
  rival() {
    const r = sim.rivalOf(S, panel.id); if (!r) return null; const home = sim.byId(S.towns, r.home), V = S.vehicles.filter(v => v.co === r.id), last = r.ledger.at(-2), res = l => Object.entries(l).reduce((a, [k, q]) => a + (k === 'year' ? 0 : q), 0);
    if (r.closed) return `<h2>${firmDot(r.firm.color)}${esc(r.firm.name)}</h2><p>Bolaget har gått i konkurs. Vägarna ligger kvar och får rivas.</p><div class="btns"><button data-a="moneyList">Alla bolag</button></div>`;
    return `<h2>${firmDot(r.firm.color)}${esc(r.firm.name)}</h2><p class="mute">Motspelare. ${STYLES[r.style] || ''}.</p>${row('Värde', signed(sim.worth(S, r.id)))}${row('Kassa', signed(r.money))}${row('Lån', kr(r.loan))}${last ? row(`Resultat ${last.year}`, signed(res(last))) : ''}${row('Fordon', num(V.length))}
    <h3>Linjer</h3>${r.lines.map(l => { const s = sim.byId(S.stations, l.ends[0]); return `<button class="veh" data-a="go" data-i="${s?.i ?? 0}"><span>${esc(l.name)}<small>${CARGO[l.c].name}, ${num(l.cars.length)} fordon</small></span></button>`; }).join('') || '<p class="mute">Inga ännu.</p>'}<div class="btns">${home ? `<button data-a="go" data-i="${home.y * S.size + home.x}">Visa ${esc(home.name)}</button>` : ''}<button data-a="moneyList">Alla bolag</button></div>`;
  },
  guide() {
    const F = S.flags, step = (ok, t) => `<li><span>${ok ? '<b class="pos">✓</b>' : '○'} ${t}</span></li>`;
    return `<h2>${S.firm.player ? `Välkommen, ${esc(S.firm.player)}` : 'Kom igång'}</h2><ol class="stops">${step(F.station >= 1, 'Bygg en hållplats vid ett skogsbruk eller en gruva')}${step(F.station >= 2, 'Bygg en till vid industrin som tar emot godset')}${step(F.road || F.rail, 'Dra en väg mellan hållplatserna')}${step(F.depot, 'Bygg en depå på vägen')}${step(F.vehicle, 'Köp en lastbil och välj rutten')}${step(Object.keys(F).some(k => k.startsWith('d_')), 'Få betalt för första leveransen')}${step(F.d_virke || F.d_stal || F.d_mat || F.d_bransle, 'Frakta en förädlad vara vidare')}${step(F.d_varor, 'Leverera varor från en fabrik till en by')}</ol>
    <p class="mute">Klicka på en industri för att se vart godset ska. Längre sträckor ger mer betalt per ton.</p><h3>Vad blir till vad</h3>${Object.values(INDUSTRY).filter(d => d.recipe && d.n).map(d => `<p><b>${d.name}:</b> ${Object.keys(d.recipe.in).map(cargo).join(' + ')} → ${Object.keys(d.recipe.out).map(cargo).join('')}</p>`).join('')}
    <h3>Vad godset kostar</h3><p>Du köper godset när det lastas och får tillbaka priset plus frakt när det levereras. Dyrare gods ger mer betalt per ruta. Är kassan tom köps godset på kredit. Priserna gäller per ton.</p>
    <table><tr><th>Gods</th><th>Inköp</th><th>Frakt per ruta</th></tr>${Object.keys(CARGO).filter(c => CARGO[c].cost).sort((a, b) => CARGO[a].cost - CARGO[b].cost).map(c => `<tr><td>${cargo(c)}</td><td>${kr(CARGO[c].cost)}</td><td>${rate(Math.round(sim.rateOf(S, c) * 10) / 10)}</td></tr>`).join('')}</table>
    <h3>Väg eller järnväg?</h3><p>Vägfordon får närtillägg: de första ${LOCAL.tiles} rutorna av en resa ger ${LOCAL.folk * 100} % mer betalt för passagerare och post och ${LOCAL.gods * 100} % mer för gods. Bussar och postbilar passar därför bäst inom och mellan orter som ligger nära, och lastbilar för sista biten in till orten. Tåg lönar sig när sträckan är lång och mängden stor.</p><p>Vid omlastning får det fordon som lämnar godset hos mottagaren tillägget.</p>
    <h3>Vad marken kostar</h3><table><tr><th>Mark</th><th>Väg</th><th>Järnväg</th></tr>${LAND.map(t => `<tr><td>${TERRAIN_NAME[t]}</td><td>${kr(sim.buildCost(S, PRICE.road * PRICE.terrain[TERRAIN[t]]))}</td><td>${kr(sim.buildCost(S, PRICE.rail * PRICE.terrain[TERRAIN[t]]))}</td></tr>`).join('')}</table><p class="mute">Priset gäller per ruta. I en sluttning kostar det ${Math.round((PRICE.slope - 1) * 100)} % mer.</p>
    <h3>Depåer</h3><p>Fordon köps i en depå, ett slag för vägfordon och ett för tåg. Den måste ha väg eller spår till alla stopp på rutten. En gång om året åker varje fordon dit på service, helst när det är tomt. Det kostar ${svcPct()} % av fordonets pris och tar ${SERVICE.days} dagar. Når fordonet ingen depå kör det på halv fart när servicen är ${SERVICE.grace} dagar sen.</p><p>Depån tar emot passagerare och varor från en hållplats eller station inom räckhåll, och några resande kommer därifrån.</p>
    <h3>Tåg och signaler</h3><p>Järnvägen måste utgå från en station, en depå eller ett eget spår. Börja alltså med stationen. En tunnel byggs där ditt spår når berget.</p><p>Ett tåg reserverar spåret fram till nästa signal eller station. Utan signaler kör därför bara ett tåg i taget mellan två stationer. På stationerna finns plats för alla tåg.</p><p>Perrongens längd avgör hur många vagnar tågen får ha, ${TILE_WAGONS} per ruta. Längden väljs när stationen byggs. Klicka på stationen för att förlänga den.</p><p>Klicka på ett tåg och välj Ändra vagnar för att lägga till eller ta bort vagnar. Bytet görs i depån.</p><p>Verktyget Mötesspår bygger ett spår bredvid och sätter ut signalerna, så att tågen kan mötas och köa.</p>
    <h3>Omlastning</h3><p>Välj Omlasta vid ett stopp när du köper fordon. Godset lagras där tills ett annat fordon hämtar det, även från en station högst tre rutor bort. Betalningen kommer när godset når mottagaren.</p>
    <h3>Motspelare</h3><p>Upp till tre datorstyrda bolag kan vara med. De väljs när världen skapas och kör lastbilar, bussar och tåg. Alla vägar får användas av alla, men spår, stationer, hållplatser och depåer är bara för ägaren.</p><p>Dina spår kan korsa en motspelares, och tvärtom. Det går bara rakt över ett rakt spår, inte i en växel, en kurva, en plankorsning eller vid en signal eller station. Ett tåg i taget får köra över korsningen.</p><p> Gods och resande går till den som hämtar först, och når flera hållplatser samma hus delar de på invånarna.</p><p>Bolagen och deras värde finns i ekonomirutan, som öppnas med ett klick på kassan. Alla bolag har samma startkapital, priser och kostnader som du. På högre svårighetsnivå bygger motspelarna ut snabbare och ger sig oftare på det gods och de orter som går bäst för dig. De blir också större med åren. Ju fler de är, desto lugnare tar var och en det.</p><h3>När industrier blir mätta</h3><p>En industri betalar full frakt så länge lagret räcker i högst ${GLUT.full} dagar. Blir lagret större sjunker betalningen, som lägst till ${GLUT.min * 100} % av frakten. Har den slut på plats för det den tillverkar står den still, så hämta även det. Inköpspriset får du alltid tillbaka.</p><h3>Kontrakt</h3><p>Under Kontrakt finns erbjudanden om att leverera en viss mängd mellan två platser inom en viss tid. Hinner du får du en bonus. Omlastning på vägen går bra. Motspelarna tar inga kontrakt.</p>
    <h3>Resenav</h3><p>En järnvägsstation och en hållplats som ligger intill varandra, även hörn mot hörn, blir ett nav. Då delar de på resande, post och gods och tar emot samma varor, så att bussar, lastbilar och tåg når allt inom bådas räckvidd.</p>
    <h3>Räckvidd</h3><p>Hållplatser når ${RADIUS.road[0]} rutor åt varje håll och stationer ${RADIUS.rail[0]}. Klicka på en av dina för att uppgradera den i två steg, till högst ${RADIUS.road[2]} respektive ${RADIUS.rail[2]} rutor. Byggnaderna blir större och underhållet ökar med nivån.</p>
    <h3>Byar</h3><p>Orter utan transporter står nästan still. Leveranser får dem att växa. Då breder de ut sig, och med tiden kommer högre hus i centrum, med fler resenärer, mer post och tätare trafik. De växer helst mot hållplatser, industrier och vägar du byggt.</p><p>Hus i vägen kan rivas med verktyget Riv. Det är dyrt och orten tappar invånarna.</p>
    <p>Livsmedel och varor säljs i affärerna och bränsle på bensinstationerna. Hållplatsen måste ligga nära dem. Passagerare och post kan åka inom en by eller mellan byar.</p>
    <h3>Egna fabriker</h3><p>Verktyget Fabrik & affär placerar en egen fabrik. Den kostar mycket, men varorna därifrån är gratis att hämta.</p><h3>Egna affärer och bensinstationer</h3><p>De byggs med samma verktyg, vid en väg i en ort. Är det fullt kan affären ersätta ett lägre hus, mot att du löser in det. Kör dit livsmedel och varor eller bränsle. Du får betalt för leveransen som vanligt, och dessutom vinst på varje ton som orten köper: ${Object.keys(TRADE.margin).map(c => `${kr(sim.profitOf(S, c))} för ${CARGO[c].name.toLowerCase()}`).join(', ')}.</p><p>Hur mycket som säljs beror på invånarna, så en affär i en liten by går sällan runt. Motspelarna öppnar egna affärer, och då delar ni på kunderna. En affär som blir utan varor säljer ingenting, men driften kostar ändå.</p>
    <h3>Årstider</h3><p>Gårdarna ger mest på hösten och nästan inget på vintern. Skogsbruken ger mest på vintern. Folk reser mest på sommaren och skickar mest post på vintern. På vintern kör vägfordon långsammare.</p><h3>Styrning</h3><p class="mute">Dra eller använd WASD för att flytta kartan. Högerdra fungerar i alla verktyg. Rulla för att zooma. 1–9 och 0 väljer verktyg, P planar mark och F bygger fabrik eller affär och V depå. Q och E vrider kartan, G visar rutnät, T slår på och av etiketter, H gör husen genomskinliga, M slår på och av ljudet, L öppnar listan över orter och industrier, mellanslag pausar och Esc avbryter.</p><h3>Företaget</h3><p>Under Meny byter du namn på dig och företaget och väljer färg på fordon, stationer, egna fabriker och menyer.</p><h3>Ljud</h3><p>Zooma in för att höra trafiken, tågen och industrierna. Längre ut hörs bara vinden. Styrkan på ljud och musik ställer du in under Meny.</p><h3>Linjer och namn</h3><p>Fordon med samma stopp bildar en linje, som får namn efter sina ändstationer. Pennan på fordonets kort döper om fordonet.</p><h3>Spara</h3><p>Spelet sparas av sig självt varje månad. Under Meny kan du spara flera omgångar och ladda dem igen.</p>`;
  },
  buy() {
    const b = buy, e = b.edit, m = sim.modelOf(b.model), wag = b.kind === 'rail', use = useful(), here = '<li class="here">Nytt stopp hamnar här</li>'; let h = `<h2>${e ? 'Ändra rutt' : 'Köp fordon'}</h2>`;
    if (!e) h += `<div class="tabs"><button data-a="kind" data-k="road" class="${wag ? '' : 'on'}">Väg</button><button data-a="kind" data-k="rail" class="${wag ? 'on' : ''}">Järnväg</button></div>`;
    h += `<h3>Rutt</h3>${b.orders.length ? `<ol class="stops">${b.orders.map((id, k) => `${b.at === k ? here : ''}<li><span>${k + 1}. ${esc(sim.byId(S.stations, id)?.name)}</span><span class="step"><button data-a="drop" data-k="${id}" class="${b.drop.includes(id) ? 'on' : ''}" aria-pressed="${b.drop.includes(id)}" title="Lasta av här så att ett annat fordon kan ta godset vidare">Omlasta</button><button data-a="ins" data-k="${k + 1}" class="${b.at === k + 1 ? 'on' : ''}" title="Lägg in ett stopp efter det här" aria-label="Lägg in ett stopp efter ${k + 1}">+</button><button data-a="rm" data-k="${k}" title="Ta bort stoppet" aria-label="Ta bort stopp ${k + 1}">×</button></span></li>`).join('')}</ol><p class="mute">${b.at === undefined ? 'Klicka på kartan för att lägga till ett stopp sist. Tryck på + för att lägga in det efter ett visst stopp.' : 'Klicka på hållplatsen på kartan.'}</p>` : `<p class="note">${S.stations.filter(s => s.kind === b.kind).length < 2 ? `Du behöver minst två ${wag ? 'stationer' : 'hållplatser'}. Bygg dem med verktygen till vänster.` : `Klicka på två eller fler av dina ${wag ? 'stationer' : 'hållplatser'} på kartan.`}</p>`}`;
    if (!e) {
      h += '<h3>Modell</h3>' + avail(b.kind).map(x => `<button class="model ${x.id === b.model ? 'on' : ''}" data-a="model" data-k="${x.id}"><b><span>${x.name}</span><span>${kr(x.price)}</span></b>${x.kmh} km/h, ${wag ? `upp till ${x.wagons} vagnar` : `${x.cap} ${x.cargo[0] === 'pass' ? 'platser' : x.cargo[0] === 'post' ? 'säckar' : 'ton'}`}, drift ${kr(sim.runCost(S, x.run))}/år</button>`).join('');
      if (wag) h += `<h3>Vagnar (${b.cargos.length} av ${m.wagons}, ${kr(WAGON.price)} styck)</h3>` + Object.keys(CARGO).sort((x, y) => use.includes(y) - use.includes(x)).filter(c => !use.length || use.includes(c) || b.cargos.includes(c)).map(c => `<div class="row"><span>${cargo(c)}</span><span class="step"><button data-a="w-" data-k="${c}" aria-label="Färre">−</button><span>${b.cargos.filter(q => q === c).length}</span><button data-a="w+" data-k="${c}" aria-label="Fler">+</button></span></div>`).join('');
      else if (m.cargo.length > 1) h += `<h3>Last</h3><select data-a="cargo" aria-label="Last">${m.cargo.map(c => `<option value="${c}" ${b.cargos[0] === c ? 'selected' : ''}>${CARGO[c].name}${use.includes(c) ? ' (passar rutten)' : ''}</option>`).join('')}</select>`;
      h += `<p><label><input type="checkbox" data-a="bfull" ${b.full ? 'checked' : ''}>Vänta på full last</label></p>${row('Antal', `<span class="step"><button data-a="n-" aria-label="Färre">−</button><span>${b.count}</span><button data-a="n+" aria-label="Fler">+</button></span>`)}`;
    }
    if (e && b.mates.length) h += `<p><label><input type="checkbox" data-a="all" ${b.all ? 'checked' : ''}>Ändra även ${b.mates.length === 1 ? 'fordonet' : `de ${b.mates.length} andra fordonen`} med samma rutt</label></p>`;
    const warn = b.orders.length > 1 && b.cargos.length ? sim.checkRoute(S, b.kind, b.orders, b.cargos, b.drop) : [], cost = sim.vehiclePrice(b.model, b.cargos) * b.count;
    const was = e ? sim.byId(S.vehicles, e)?.orders || [] : [], mates = e && b.all ? b.mates.map(id => sim.byId(S.vehicles, id)?.cargos.length || 0) : []; // ett tåg som redan går får behålla sina stopp
    const short = wag ? sim.shortPlatform(S, b.orders.filter(id => !was.includes(id)), Math.max(b.cargos.length, ...mates)) : ''; if (short) warn.push(short);
    h += warn.map(w => `<div class="note bad">${esc(w)}</div>`).join('');
    if (!e && !warn.length) h += estimate(b, m);
    const no = b.orders.length > 1 || !S.depots.some(d => !d.co && d.kind === b.kind) ? sim.depotFault(S, b.kind, b.orders) : ''; if (no) h += `<div class="note bad">${esc(no)}</div>${S.depots.some(d => !d.co && d.kind === b.kind) ? '' : `<div class="btns"><button data-a="newDep" data-k="${b.kind}">Bygg depå</button></div>`}`; else if (!e && b.orders.length > 1) h += row('Köps i', esc(sim.depotFor(S, b.kind, b.orders).name));
    const ok = b.orders.length > 1 && new Set(b.orders).size > 1 && b.cargos.length && !short && (e || !no);
    return h + `<div class="btns"><button class="pri" data-a="${e ? 'saveOrders' : 'doBuy'}" ${ok && (e || cost <= S.money) ? '' : 'disabled'}>${e ? 'Spara rutt' : 'Köp för ' + kr(cost)}</button><button data-a="cancel">Avbryt</button></div>`;
  },
};
function platRow(s) { const p = sim.planExtend(S, s), full = sim.tilesOf(s).length >= PLATFORM_MAX; return row('Perrong', `${sim.wagonsAt(s)} vagnar`) + (p.ok ? `<div class="btns"><button data-a="extSt" ${p.cost <= S.money ? '' : 'disabled'}>Förläng till ${sim.wagonsAt(s) + TILE_WAGONS} vagnar (${kr(p.cost)})</button></div>` : full ? '' : `<p class="mute">${esc(p.msg)}</p>`); }
const fleet = () => S.vehicles.filter(v => !v.co);
const firmDot = c => `<i class="firmdot" style="background:${c}"></i>`;
/** Vem som byggt vägen och spåret på en ruta. */
const ownerTxt = i => {
  const road = S.road[i] && sim.roadOwner(S, i), co = [...new Set([0, 1].map(d => sim.railCo(S, i, d)))], who = c => esc(c ? sim.rivalOf(S, c)?.firm.name || 'ett annat bolag' : 'ditt bolag'), out = [];
  if (S.road[i]) out.push(road ? `${S.rail[i] ? 'Vägen är byggd' : 'Byggd'} av ${esc(road.firm.name)}. Alla får köra här.` : S.rail[i] ? '' : 'Byggd av ditt bolag.');
  if (S.rail[i]) out.push(S.cross[i] ? `Här korsas spår från ${co.map(who).join(' och ')}. Tågen kör rakt över.` : `${S.road[i] ? 'Spåret är byggt' : 'Byggd'} av ${who(co[0])}.${co[0] && !S.road[i] ? ' Du kan korsa ett rakt spår rakt över.' : ''}`);
  return out.filter(Boolean).join(' ');
};
/** Kortet för något som en motspelare äger. */
const foreign = (o, what, more = '') => { const r = sim.rivalOf(S, o.co); return `<h2>${esc(o.name)}</h2><p class="mute">${what}</p>${r ? `<button class="veh" data-a="rival" data-i="${r.id}"><span>${firmDot(r.firm.color)}${esc(r.firm.name)}<small>Ägare</small></span></button>` : ''}${more}`; };
const vehBtn = v => `<button class="veh" data-a="veh" data-i="${v.id}"><span>${esc(v.name)}<small>${esc(holdName(v))}. ${esc(status(v))}</small></span>${signed(v.year)}</button>`;
const LAND = TERRAIN.map((_, t) => t).sort((a, b) => PRICE.terrain[TERRAIN[a]] - PRICE.terrain[TERRAIN[b]]);
let lastHtml = '';
function renderPanel() {
  const el = $('#panel'); let h = panel && V[panel.type]();
  if (panel && !h) { panel = null; }
  el.hidden = !h; ui.sel = panel; ui.marks = buy ? buy.orders : panel?.type === 'vehicle' || panel?.type === 'wagons' ? sim.byId(S.vehicles, panel.id)?.orders || [] : panel?.type === 'line' ? sim.lines(S).find(l => l.key === panel.key)?.orders || [] : [];
  if (!h) { lastHtml = ''; return; }
  h = `<button class="close" data-a="close" aria-label="Stäng">×</button>` + h;
  if (h === lastHtml) return;
  const top = el.scrollTop, act = document.activeElement, sel = el.contains(act) && act.dataset.a ? [act.dataset.a, act.dataset.k, act.dataset.i] : null;
  el.innerHTML = lastHtml = h; el.scrollTop = top;
  if (sel) [...el.querySelectorAll('[data-a]')].find(b => b.dataset.a === sel[0] && b.dataset.k === sel[1] && b.dataset.i === sel[2])?.focus({ preventScroll: true });
}
/** Sparar namnet när man trycker Enter, Spara eller klickar någon annanstans. */
function finishName(keep) { const v = sim.byId(S.vehicles, naming), el = $('#nameIn'); if (!naming) return; naming = 0; if (keep && v && el) tell(sim.renameVehicle(v, el.value)); renderPanel(); }
$('#panel').addEventListener('focusout', e => { if (e.target.id === 'nameIn' && !e.relatedTarget?.matches('[data-a=nameOk]')) setTimeout(() => finishName(true), 0); });
$('#panel').addEventListener('keydown', e => { if (e.target.id !== 'nameIn' || e.isComposing) return; if (e.key === 'Enter') finishName(true); else if (e.key === 'Escape') { e.stopPropagation(); finishName(false); } });
let busy = false; // rita inte om panelen mitt i ett klick
$('#panel').addEventListener('pointerdown', () => { busy = true; }); addEventListener('pointerup', () => setTimeout(() => { busy = false; }, 0)); addEventListener('pointercancel', () => { busy = false; });
$('#panel').addEventListener('change', e => { const a = e.target.dataset.a; if (a === 'cargo') { buy.cargos = [e.target.value]; buy.userCargo = true; } if (a === 'lsort') lineSort = e.target.value; if (a === 'psort') list2[list2.tab] = e.target.value; if (a === 'all') buy.all = e.target.checked; if (a === 'bfull') buy.full = e.target.checked; if (a === 'full') sim.byId(S.vehicles, panel.id).full = e.target.checked; if (a) renderPanel(); });
$('#panel').addEventListener('click', e => {
  const b = e.target.closest('button[data-a]'); if (!b || b.disabled) return; const { a, k, i } = b.dataset, v = panel.type === 'vehicle' && sim.byId(S.vehicles, panel.id);
  const act = {
    close() { cancelBuy(); setTool('look'); show(null); }, cancel() { const id = buy.edit, line = buy.line; buy = null; setTool('look'); show(line ? { type: 'line', key: line } : id ? { type: 'vehicle', id } : null); },
    name() { naming = v.id; renderPanel(); $('#nameIn').select(); }, nameOk() { finishName(true); }, line() { show({ type: 'line', key: k }); showLine(k); }, lineList() { show({ type: 'lines' }); },
    buyLine() { const w = sim.byId(S.vehicles, +i), line = panel.key; buy = { kind: w.kind }; startBuy(); Object.assign(buy, { line, model: w.model, cargos: [...w.cargos], orders: [...w.orders], drop: [...w.drop], full: w.full, userCargo: true }); },
    editLine() { const line = panel.key; startBuy(sim.byId(S.vehicles, +i)); buy.line = line; buy.all = true; },
    find() { find(+i); }, go() { R.center(S, +i); }, veh() { show({ type: 'vehicle', id: +i }); const w = sim.byId(S.vehicles, +i); R.center(S, w.trail[w.trail.length - 1]); }, buy() { startBuy(); },
    buyHere() { const s = sim.byId(S.stations, panel.id); buy = { kind: s.kind }; startBuy(); buy.orders = [s.id]; },
    cars() { show({ type: 'wagons', id: v.id, list: [...(v.refit || v.cargos)] }); }, 'car+'() { panel.list.push(k); }, 'car-'() { const j = panel.list.lastIndexOf(k); if (j >= 0) panel.list.splice(j, 1); }, carNo() { show({ type: 'vehicle', id: panel.id }); }, carUndo() { delete v.refit; },
    carOk() { const w = sim.byId(S.vehicles, panel.id), r = sim.setWagons(S, w, panel.list); if (!tell(r)) return; toast(r.done ? `${w.name} har nu ${w.cargos.length} ${w.cargos.length === 1 ? 'vagn' : 'vagnar'}.` : `${w.name} byter vagnar i depån efter nästa station.`, true); show({ type: 'vehicle', id: w.id }); },
    hubSt() { show({ type: 'station', id: +i }); },
    drop() { const id = +k; buy.drop = buy.drop.includes(id) ? buy.drop.filter(x => x !== id) : [...buy.drop, id]; },
    clone() { const r = sim.cloneVehicle(S, v); if (tell(r)) toast(`${r.vehicle.name} är köpt.`, true); }, orders() { startBuy(v); }, stop() { v.stopped = !v.stopped; }, follow() { follow = !follow; },
    ptab() { list2.tab = k; }, place() { const o = sim.byId(k === 'town' ? S.towns : S.industries, +i); show({ type: k, id: o.id }); R.center(S, o.y * S.size + o.x); }, upSt() { const s = sim.byId(S.stations, panel.id); if (tell(sim.upgradeStation(S, s))) { toast(`${s.name} når nu ${radiusOf(s)} rutor åt varje håll.`, true); selRadius(); } },
    fab() { fab = k; updateHover(); }, dep() { dep = k; updateHover(); }, newDep() { dep = k; setTool('dep'); }, buyDep() { buy = { kind: sim.byId(S.depots, panel.id).kind }; startBuy(); }, plen() { plat.len = +k; updateHover(); }, pdir() { plat.dir ^= 1; updateHover(); }, extSt() { const s = sim.byId(S.stations, panel.id); if (tell(sim.extendStation(S, s))) { toast(`Perrongen vid ${s.name} rymmer nu ${sim.wagonsAt(s)} vagnar.`, true); selRadius(); } }, sellInd() { if (tell(sim.sellIndustry(S, sim.byId(S.industries, panel.id)))) show(null); },
    dealOk() { if (tell(accept(S, +i))) toast('Kontraktet är ditt. Tiden räknas från och med nu.', true); }, dealNo() { dropDeal(S, +i); }, older() { panel.back = (panel.back || 0) + 1; }, newer() { panel.back = Math.max(0, (panel.back || 0) - 1); }, compare() { compareDlg(); },
    rival() { show({ type: 'rival', id: +i }); }, moneyList() { show({ type: 'money' }); }, fleetList() { show({ type: 'fleet' }); },
    sell() { sim.sellVehicle(S, v); show(null); }, loan() { tell(sim.borrow(S, 1)); }, repay() { tell(sim.borrow(S, -1)); },
    kind() { buy.kind = k; buy.orders = []; buy.drop = []; buy.userCargo = false; defaults(); updateHover(); }, ins() { buy.at = buy.at === +k || +k >= buy.orders.length ? undefined : +k; }, rm() { buy.orders.splice(+k, 1); if (buy.at !== undefined) { if (buy.at > +k) buy.at--; if (buy.at < 1 || buy.at >= buy.orders.length) buy.at = undefined; } buy.drop = buy.drop.filter(x => buy.orders.includes(x)); },
    model() { buy.model = k; const m = sim.modelOf(k); if (m.kind === 'road') { if (!m.cargo.includes(buy.cargos[0])) { buy.cargos = [useful().find(c => m.cargo.includes(c)) || m.cargo[0]]; buy.userCargo = false; } buy.full = m.cargo.length > 1; } else buy.cargos.length = Math.min(buy.cargos.length, m.wagons); },
    'w+'() { if (buy.cargos.length < sim.modelOf(buy.model).wagons) buy.cargos.push(k); if (buy.cargos.every(c => c === 'pass' || c === 'post')) buy.full = false; }, 'w-'() { const j = buy.cargos.lastIndexOf(k); if (j >= 0) buy.cargos.splice(j, 1); },
    'n+'() { buy.count = Math.min(20, buy.count + 1); }, 'n-'() { buy.count = Math.max(1, buy.count - 1); },
    doBuy() { let last; for (let q = 0; q < buy.count; q++) { const r = sim.buyVehicle(S, buy.model, buy.cargos, buy.orders, buy.full, buy.drop); if (!tell(r)) break; last = r.vehicle; } if (last) { buy = null; setTool('look'); show({ type: 'vehicle', id: last.id }); if (!speed) toast('Spelet är pausat. Tryck på 1× för att starta.'); } },
    saveOrders() { const w = sim.byId(S.vehicles, buy.edit); for (const q of [w, ...(buy.all ? buy.mates.map(id => sim.byId(S.vehicles, id)).filter(Boolean) : [])]) sim.setOrders(S, q, buy.orders, buy.drop); const line = buy.line; buy = null; setTool('look'); show(line ? { type: 'line', key: sim.lineKey(w) } : { type: 'vehicle', id: w.id }); },
  }[a];
  if (act) { act(); refresh(); }
});
/** Flyttar kartan så att linjens mitt syns. */
function showLine(key) { const l = sim.lines(S).find(q => q.key === key); if (!l) return; const T = l.orders.map(id => sim.byId(S.stations, id).i), n = S.size, mid = f => Math.round((Math.min(...T.map(f)) + Math.max(...T.map(f))) / 2); R.center(S, mid(i => i / n | 0) * n + mid(i => i % n)); }
function autoCargo() { // välj last som passar rutten tills spelaren själv valt
  if (!buy || buy.edit || buy.userCargo || buy.kind !== 'road' || buy.orders.length < 2) return;
  const m = sim.modelOf(buy.model), u = useful(), c = u.find(x => m.cargo.includes(x));
  if (c) { if (buy.cargos[0] !== c && !u.includes(buy.cargos[0])) buy.cargos = [c]; }
  else if (m.id === 'last1' && u.includes('pass')) { buy.model = 'buss1'; buy.cargos = ['pass']; buy.full = false; }
}

// --- Topprad, meny, spara ---
function hud() { const m = $('#money'); m.textContent = kr(S.money); m.classList.toggle('neg', S.money < 0); $('#date').textContent = sim.dateOf(S).toLocaleDateString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); $('#season').textContent = SEASON[sim.seasonOf(S)].name; }
function setSpeed(n) { speed = n; if (n) lastSpeed = n; document.querySelectorAll('.speed button').forEach(b => { b.classList.toggle('on', +b.dataset.speed === n); b.setAttribute('aria-pressed', +b.dataset.speed === n); }); }
$('.speed').onclick = e => { if (e.target.dataset.speed) setSpeed(+e.target.dataset.speed); };
$('#money').onclick = () => show({ type: 'money' }); $('#menuBtn').onclick = () => menu();
const saved = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
let saveWarned = false, resume = 1; // farten när dialogen stängs
function save() { if (!S) return; try { localStorage.setItem(KEY, serialize(S)); } catch { if (!saveWarned) toast('Det gick inte att spara i den här webbläsaren.'); saveWarned = true; } }
// --- Spelaren och företaget ---
let firm = cleanFirm(), touched = false; try { firm = cleanFirm(JSON.parse(localStorage.getItem('transporteria.firm'))); } catch { /* standardvärden */ }
/** Färgar toppraden, menyerna, fordonen och byggnaderna. */
function wear(f) {
  firm = f; const r = document.documentElement.style; r.setProperty('--firm', f.color); r.setProperty('--firm-ink', inkOf(f.color)); r.setProperty('--firm-text', textOf(f.color));
  $('.brand').textContent = f.name; $('.brand').title = f.player ? `${f.name}, ägs av ${f.player}` : f.name;
  try { localStorage.setItem('transporteria.firm', JSON.stringify(f)); } catch { /* minns inte valet */ }
  return R.theme(f.color);
}
const firmForm = () => `<h2>Du och ditt företag</h2><form class="form" id="fForm"><label>Ditt namn<input id="fPlayer" maxlength="${NAME_LEN}" autocomplete="off" value="${esc(firm.player)}"></label><label>Företagets namn<input id="fName" maxlength="${NAME_LEN}" autocomplete="off" placeholder="${FIRM_NAME}" value="${firm.name === FIRM_NAME ? '' : esc(firm.name)}"></label>
  <fieldset class="wide swatches"><legend>Företagets färg</legend>${COLORS.map(([c, n]) => `<input type="radio" name="fColor" value="${c}" style="--c:${c}" title="${n}" aria-label="${n}" ${c === firm.color ? 'checked' : ''}>`).join('')}<label class="own">Egen färg<input type="color" id="fOwn" value="${firm.color}"></label></fieldset></form>`;
/** Ändringarna gäller direkt, även i ett spel som är igång. */
function bindFirm() {
  const f = $('#fForm'); f.onsubmit = e => e.preventDefault();
  f.oninput = e => { const t = e.target; if (t.type === 'color') f.querySelectorAll('[name=fColor]').forEach(r => { r.checked = r.value === t.value; }); if (t.type === 'radio') $('#fOwn').value = t.value; touched = true; wear(cleanFirm({ player: $('#fPlayer').value, name: $('#fName').value, color: $('#fOwn').value })); if (S) S.firm = firm; };
  f.onchange = () => { if (S) { refresh(); save(); } };
}
function begin(world) {
  S = R.S = world; R.birds.clear(); wear(S.firm); R.crews(S.rivals); touched = false; R.rot = 0; acc = 0; buy = null; panel = null; R.floats = []; for (const q of ['#top', '#tools', '#mini']) $(q).hidden = false;
  const t = S.towns.reduce((a, b) => (Math.hypot(b.x - S.size / 2, b.y - S.size / 2) < Math.hypot(a.x - S.size / 2, a.y - S.size / 2) ? b : a)); R.center(S, t.y * S.size + t.x); R.cam.z = innerWidth < 760 ? 0.7 : 0.95; R.miniAt = -1e9;
  setTool('look'); setSpeed(1); hud(); show(S.flags.d_varor || innerWidth < 760 ? null : { type: 'guide' }); $('#dlg').close();
}
function menu() {
  const d = $('#dlg'), has = saved(); hold();
  d.innerHTML = `<div class="sign"><h1>Transporteria</h1><p>Frakta råvaror, förädla dem och få byarna att växa.</p></div><div class="body">
  ${S ? '<div class="btns" style="margin:0 0 6px"><button class="pri" id="mGo">Fortsätt spela</button><button id="mSaves">Spara eller ladda</button></div><p class="mute">Spelet sparas också automatiskt varje månad i den här webbläsaren.</p>' : `<div class="btns" style="margin:0 0 6px">${has ? '<button class="pri" id="mLoad">Fortsätt senaste spelet</button>' : ''}<button id="mSaves">Ladda en sparad omgång</button></div>`}
  ${firmForm()}
  <h2>Ljud</h2><form class="form" id="mSound"><label>Ljud från kartan<input type="range" id="mFx" min="0" max="100" value="${sound.prefs.fx}"></label><label>Musik<input type="range" id="mMusic" min="0" max="100" value="${sound.prefs.music}"></label></form>
  <h2>${S || has ? 'Börja om i en ny värld' : 'Ny värld'}</h2><form class="form" id="mWorld"><label class="wide">Världens namn (samma namn ger samma karta)<input id="mSeed" maxlength="40" autocomplete="off"></label>
  <label>Kartstorlek<select id="mSize">${[['Mycket liten', 64], ['Liten', 96], ['Mellan', 128], ['Stor', 176], ['Mycket stor', 224]].map(([n, z]) => `<option value="${z}" ${z === 128 ? 'selected' : ''}>${n} (${z} × ${z})</option>`).join('')}</select></label>
  <label>Svårighetsnivå<select id="mDiff">${Object.entries(LEVELS).map(([k, d]) => `<option value="${k}" ${k === 'normal' ? 'selected' : ''}>${d.name}</option>`).join('')}</select></label>
  <label class="wide">Motspelare<select id="mRivals"><option value="0">Inga</option><option value="1">1 datorstyrt bolag</option><option value="2">2 datorstyrda bolag</option><option value="3">3 datorstyrda bolag</option></select></label>
  <p class="mute wide" id="mLevel" style="margin:0"></p>
  <p class="mute wide" id="mPlan" style="margin:0"></p>
  <button class="${S || has ? '' : 'pri'} wide">Skapa världen</button></form>${S || has ? '<p class="mute">Den nya världen ersätter spelet du har igång. Spara det först om du vill ha det kvar.</p>' : ''}</div>`;
  const plan = () => { const p = worldPlan(+$('#mSize').value), n = Object.values(p.industries).reduce((a, b) => a + b, 0); $('#mPlan').textContent = `Kartan får ${p.towns} orter och ${n} industrier. Orterna börjar med allt från några tiotal till över tusen invånare.`; };
  const level = () => { const d = LEVELS[$('#mDiff').value], pct = (x, t) => `${Math.round(Math.abs(x - 1) * 100)} % ${t}`; $('#mLevel').textContent = `Du börjar med ${kr(d.money)}. ${d.pay === 1 ? 'Vanliga priser och bäst betalt.' : `Frakten ger ${pct(d.pay, 'mindre')}. Driften kostar ${pct(d.run, 'mer')}, vägar och spår ${pct(d.build, 'mer')} och servicen ${pct(d.svc, 'mer')}.`}${+$('#mRivals').value ? ` Motspelarna har samma villkor och bygger ut ${{ latt: 'långsamt', normal: 'i lagom takt', svar: 'snabbt' }[$('#mDiff').value]}.` : ''}`; };
  $('#mDiff').onchange = $('#mRivals').onchange = level; level(); $('#mSize').onchange = plan; plan();
  $('#mSeed').value = 'Värld ' + (1000 + Math.floor(Math.random() * 9000));
  $('#mSound').onsubmit = e => e.preventDefault(); $('#mSound').oninput = () => { sound.set({ fx: +$('#mFx').value, music: +$('#mMusic').value }); if (!sound.prefs.on) soundOn(true); };
  bindFirm(); $('#mWorld').onsubmit = e => { e.preventDefault(); begin(createWorld({ seed: $('#mSeed').value.trim() || 'Transporteria', size: +$('#mSize').value, diff: $('#mDiff').value, rivals: +$('#mRivals').value, firm })); };
  if ($('#mGo')) $('#mGo').onclick = () => { d.close(); setSpeed(resume); };
  $('#mSaves').onclick = () => saves();
  if ($('#mLoad')) $('#mLoad').onclick = () => { try { const W = deserialize(has); if (touched) W.firm = firm; begin(W); } catch { toast('Det sparade spelet gick inte att läsa. Skapa en ny värld.'); } };
  d.oncancel = e => { if (!S) e.preventDefault(); else setSpeed(resume); };
  if (!d.open) d.showModal();
}
function compareDlg() {
  const d = $('#dlg'); hold(); d.className = 'wide'; d.innerHTML = `<div class="cmp"><div class="cmphead"><h2>${S.rivals.length ? 'Jämför bolagen' : 'Bolagets utveckling'}</h2><button id="cmpX">Stäng</button></div><div id="cmpBody"></div></div>`;
  drawCompare($('#cmpBody'), S, co => sim.figures(S, co)); $('#cmpX').onclick = () => d.close(); d.addEventListener('close', () => { d.className = ''; setSpeed(resume); }, { once: true }); d.showModal(); $('#cmpX').focus();
}
function hold() { if (!$('#dlg').open) resume = speed; if (S) setSpeed(0); }
const when = t => new Date(t).toLocaleString('sv-SE', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const gameDate = W => sim.dateOf(W).toLocaleDateString('sv-SE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
/** Dialogen för sparade omgångar. ask är en fråga som måste besvaras innan något ersätts eller tas bort. */
async function saves(msg = '', ask = null, typed = null) {
  const d = $('#dlg'); hold(); let L = [], broken = false; try { L = await listSaves(); } catch { broken = true; }
  const name = typed ?? S?.saveName ?? S?.seed ?? '', stop = !!(S || saved()), lose = 'Spelet du har igång ersätts. Spara det först om du vill ha det kvar.';
  d.innerHTML = `<div class="sign"><h1>${S ? 'Spara och ladda' : 'Ladda'}</h1></div><div class="body">
  ${ask ? `<div class="note" role="alert"><b>${esc(ask.title)}</b><br>${esc(ask.text)}<div class="btns"><button class="${ask.warn ? 'warn' : 'pri'}" id="sYes">${esc(ask.yes)}</button><button id="sNo">Avbryt</button></div></div>` : msg ? `<p class="note" role="status">${esc(msg)}</p>` : ''}
  ${broken ? '<p class="note bad">Webbläsaren tillåter inte sparade omgångar här. Du kan fortfarande spara till fil.</p>' : ''}
  ${S ? `<h2>Spara spelet</h2><form id="sForm"><label class="mute">Namn<input id="sName" maxlength="40" autocomplete="off" value="${esc(name)}"></label><div class="btns"><button class="pri" ${broken ? 'disabled' : ''}>Spara</button><button type="button" id="sFile">Spara till fil</button></div></form>` : ''}
  <h2>Sparade omgångar</h2>${L.map(m => `<div class="slot"><span><b>${esc(m.name)}</b><small>${m.firm ? `${esc(m.firm)}<br>` : ''}${esc(m.date)}, ${kr(m.money)}, ${num(m.vehicles)} fordon${m.diff ? `, ${esc(m.diff.toLowerCase())}` : ''}<br>Sparad ${when(m.at)}</small></span><span class="btns"><button data-s="load" data-i="${esc(m.id)}">Ladda</button><button class="warn" data-s="del" data-i="${esc(m.id)}" aria-label="Ta bort ${esc(m.name)}">Ta bort</button></span></div>`).join('') || '<p class="mute">Inga ännu.</p>'}
  <p class="mute">Omgångarna ligger i den här webbläsaren. Spara till fil om du vill flytta ett spel till en annan dator.</p>
  <div class="btns"><button id="sOpen">Öppna fil</button><button id="sBack">Tillbaka</button></div><input type="file" id="sPick" accept=".json,application/json" hidden></div>`;
  const text = () => $('#sName')?.value.trim().slice(0, 40), again = (m, a) => saves(m, a, text()), fault = 'Det gick inte att läsa omgången.';
  const store = async (id, n) => { const old = S.saveName; try { S.saveName = n; await writeSave({ id, name: n, at: Date.now(), firm: S.firm.name, date: gameDate(S), money: S.money, vehicles: fleet().length, diff: levelOf(S).name }, serialize(S)); save(); await saves(`${n} är sparad.`); } catch { S.saveName = old; await again('Det gick inte att spara. Webbläsarens utrymme kan vara slut.'); } };
  const start = (W, title) => { const go = () => { begin(W); save(); }; if (stop) again('', { title, text: lose, yes: 'Ladda', run: go }); else go(); };
  if (ask) { $('#sYes').onclick = () => ask.run(); $('#sNo').onclick = () => again(); $('#sYes').focus(); $('#dlg').scrollTop = 0; }
  if (S) {
    $('#sForm').onsubmit = e => { e.preventDefault(); const n = text(); if (!n) return again('Skriv ett namn.'); const m = L.find(q => q.name.toLowerCase() === n.toLowerCase()); if (m) again('', { title: `Skriva över ${m.name}?`, text: `Den sparades ${when(m.at)}.`, yes: 'Skriv över', run: () => store(m.id, n) }); else store(crypto.randomUUID?.() ?? String(Date.now()), n); };
    $('#sFile').onclick = () => { const n = text() || 'Spel', a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([serialize({ ...S, saveName: n })], { type: 'application/json' })); a.download = `Transporteria ${n.replace(/[\\/:*?"<>|]/g, '-')}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); };
  }
  d.querySelectorAll('[data-s]').forEach(b => { b.onclick = async () => {
    const m = L.find(q => q.id === b.dataset.i);
    if (b.dataset.s === 'del') return again('', { title: `Ta bort ${m.name}?`, text: 'Det går inte att ångra.', yes: 'Ta bort', warn: true, run: async () => { try { await removeSave(m.id); await again(`${m.name} är borttagen.`); } catch { await again('Det gick inte att ta bort omgången.'); } } });
    let W; try { W = deserialize(await readSave(m.id)); } catch { return again(fault); } start(W, `Ladda ${m.name}?`);
  }; });
  $('#sOpen').onclick = () => $('#sPick').click(); $('#sBack').onclick = () => menu();
  $('#sPick').onchange = async e => { const f = e.target.files[0]; if (!f) return; let W; try { W = openFile(await f.text()); } catch { return again('Filen går inte att läsa. Välj en fil som är sparad från Transporteria.'); } start(W, `Ladda ${f.name}?`); };
  d.oncancel = e => { if (!S) { e.preventDefault(); menu(); } else setSpeed(resume); };
  if (!d.open) d.showModal();
}
addEventListener('visibilitychange', () => { if (document.hidden) save(); }); addEventListener('pagehide', () => save());

// --- Spelloop: 1 dag per sekund vid 1× ---
let prev = performance.now(), uiAt = 0;
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(0.1, (now - prev) / 1000); prev = now; if (!S) return;
  acc += dt * speed; const t0 = performance.now();
  while (acc >= sim.TICK) { sim.tick(S); acc -= sim.TICK; if (performance.now() - t0 > 30) { acc = 0; break; } }
  for (const e of S.events.splice(0)) { if (e.type === 'toast') toast(e.text, e.good); else if (e.type === 'income') R.floats.push({ i: e.i, text: '+' + kr(e.amount), t: R.time }); else if (e.type === 'month') save(); }
  const p = 700 * dt / R.cam.z, K = (...k) => k.some(x => keys.has(x));
  if (K('a', 'arrowleft')) R.cam.x -= p; if (K('d', 'arrowright')) R.cam.x += p; if (K('w', 'arrowup')) R.cam.y -= p; if (K('s', 'arrowdown')) R.cam.y += p;
  if (follow && panel?.type === 'vehicle') { const v = sim.byId(S.vehicles, panel.id), q = v && R.pose(S, v); if (q) R.follow(q); }
  if (now - uiAt > 250) { uiAt = now; hud(); autoCargo(); if (panel && !busy && document.activeElement?.tagName !== 'SELECT' && document.activeElement?.id !== 'nameIn') renderPanel(); }
  R.draw(S, ui, dt); sound.update(S, R, speed > 0, now);
}
await bakeAll(); await wear(firm); menu(); requestAnimationFrame(frame);
window.transporteria = { get S() { return S; }, sim, R, sound }; // för felsökning i konsolen
