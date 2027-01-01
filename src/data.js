// All speldata: godsslag, industrier, fordon och priser. Ändra balansen här.

// cost = inköpspris per ton för råvaror, slack = dagar innan betalningen börjar sjunka.
// Inköpspris för förädlade varor och frakttaxa (rate, kr per enhet och ruta) räknas fram längre ner.
export const CARGO = {
  pass:   { name: 'Passagerare', unit: 'st', color: '#3f7fc1', rate: 1.1, slack: 10 },
  post:   { name: 'Post',        unit: 'säckar', color: '#e8b730', rate: 2.4, slack: 15 },
  kol:    { name: 'Kol',         unit: 'ton', color: '#3b3b40', cost: 40, slack: 40 },
  malm:   { name: 'Järnmalm',    unit: 'ton', color: '#a4563a', cost: 50, slack: 40 },
  timmer: { name: 'Timmer',      unit: 'ton', color: '#8a6038', cost: 30, slack: 35 },
  sad:    { name: 'Spannmål',    unit: 'ton', color: '#d9b75a', cost: 45, slack: 25 },
  olja:   { name: 'Råolja',      unit: 'ton', color: '#5b4a72', cost: 70, slack: 40 },
  stal:   { name: 'Stål',        unit: 'ton', color: '#8fa3b3', slack: 40 },
  virke:  { name: 'Virke',       unit: 'ton', color: '#cf9a5b', slack: 40 },
  mat:    { name: 'Livsmedel',   unit: 'ton', color: '#6fa84f', slack: 15 },
  bransle:{ name: 'Bränsle',     unit: 'ton', color: '#c9622f', slack: 35 },
  varor:  { name: 'Varor',       unit: 'ton', color: '#b0508f', slack: 25 },
};

// prod = ton/månad för råvaror. recipe = förädling per steg, cap = max steg/dag
export const INDUSTRY = {
  kolgruva:     { name: 'Kolgruva',         out: 'kol',    prod: 60, n: 3 },
  jarngruva:    { name: 'Järngruva',        out: 'malm',   prod: 60, n: 3 },
  skogsbruk:    { name: 'Skogsbruk',        out: 'timmer', prod: 55, n: 3 },
  bondgard:     { name: 'Bondgård',         out: 'sad',    prod: 50,  n: 3 },
  oljekalla:    { name: 'Oljekälla',        out: 'olja',   prod: 50,  n: 2 },
  stalverk:     { name: 'Stålverk',         recipe: { in: { malm: 2, kol: 1 }, out: { stal: 2 } }, cap: 8, n: 2 },
  sagverk:      { name: 'Sågverk',          recipe: { in: { timmer: 1 }, out: { virke: 1 } }, cap: 16, n: 2 },
  livsmedel:    { name: 'Livsmedelsfabrik', recipe: { in: { sad: 1 }, out: { mat: 1 } }, cap: 16, n: 2 },
  raffinaderi:  { name: 'Raffinaderi',      recipe: { in: { olja: 1 }, out: { bransle: 1 } }, cap: 16, n: 1 },
  fabrik:       { name: 'Fabrik',           recipe: { in: { stal: 1, virke: 1 }, out: { varor: 2 } }, cap: 10, n: 2 },
  bensin:       { name: 'Bensinstation',    recipe: { in: { bransle: 1 }, out: {} }, cap: 3, size: 1 }, // en ruta stor, vid en väg. Orterna får dem när de växer
  butik:        { name: 'Affär',            recipe: { in: { mat: 1, varor: 1 }, out: {} }, cap: 2, size: 1 }, // ägs av ett bolag och säljer livsmedel och varor var för sig
};
export const sizeOfIndustry = o => INDUSTRY[o.type].size || 2;
/** Affärer och bensinstationer, som säljer till orten i stället för att tillverka. */
export const isOutlet = o => INDUSTRY[o.type].size === 1;
// Försäljning i egna affärer och bensinstationer. margin = vinst som andel av inköpspriset. En ort köper base + need per invånare, högst max ton om dagen, delat på dem som har varan inne.
// plot = högsta huset som får lösas in för att ge plats åt en affär. hold = så många dagars försäljning får plats på hyllorna, men minst room ton. reach = längsta avståndet till ett hus.
export const TRADE = { margin: { mat: 0.5, varor: 0.5, bransle: 0.3 }, base: { mat: 0, varor: 0, bransle: 0.8 }, need: { mat: 0.0006, varor: 0.0004, bransle: 0.0015 }, max: { mat: 2, varor: 2, bransle: 3 }, hold: 60, room: 40, reach: 3, plot: 4 };

// Närtillägg: vägfordon får extra betalt för de första rutorna av en resa. Talen är andelar av taxan som läggs till.
export const LOCAL = { tiles: 12, folk: 1.5, gods: 0.2 };
// En förädlad vara kostar vad råvarorna i den kostar gånger REFINE. Dyrare gods ger högre frakttaxa.
export const REFINE = 1.6, RATE = { base: 2, value: 0.06 };
for (const type of ['stalverk', 'sagverk', 'livsmedel', 'raffinaderi', 'fabrik']) {
  const R = INDUSTRY[type].recipe, [out, n] = Object.entries(R.out)[0];
  CARGO[out].cost = Math.round(Object.entries(R.in).reduce((a, [c, q]) => a + CARGO[c].cost * q, 0) / n * REFINE);
}
for (const c of Object.values(CARGO)) if (c.cost) c.rate = Math.round((RATE.base + c.cost * RATE.value) * 10) / 10; else c.cost = 0;

export const TOWN_ACCEPTS = ['pass', 'post'];
export const SHOP_ACCEPTS = ['mat', 'varor']; // bara där det finns affärer
const FREIGHT = Object.keys(CARGO).filter(c => c !== 'pass' && c !== 'post');

// run = driftskostnad per år
export const MODELS = [
  { id: 'buss1',  kind: 'road', name: 'Landsvägsbuss',  year: 1950, cargo: ['pass'],  cap: 35, kmh: 60,  price: 24000, run: 7000,  color: '#c8452f' },
  { id: 'post1',  kind: 'road', name: 'Postbil',        year: 1950, cargo: ['post'],  cap: 22, kmh: 65,  price: 18000, run: 5500,  color: '#e8b730' },
  { id: 'last1',  kind: 'road', name: 'Lätt lastbil',   year: 1950, cargo: FREIGHT,   cap: 16, kmh: 60,  price: 22000, run: 6500,  color: '#2f6f8f' },
  { id: 'last2',  kind: 'road', name: 'Tung lastbil',   year: 1954, cargo: FREIGHT,   cap: 26, kmh: 75,  price: 42000, run: 11500,  color: '#3c7d4e' },
  { id: 'buss2',  kind: 'road', name: 'Ledbuss',        year: 1957, cargo: ['pass'],  cap: 70, kmh: 80,  price: 62000, run: 15000, color: '#d9792b' },
  { id: 'last3',  kind: 'road', name: 'Långtradare',    year: 1961, cargo: FREIGHT,   cap: 40, kmh: 95,  price: 76000, run: 19000, color: '#8d3b6a' },
  { id: 'lok1',   kind: 'rail', name: 'Ånglok',         year: 1950, wagons: 6,  kmh: 75,  price: 80000,  run: 20000, color: '#2b2d31' },
  { id: 'lok2',   kind: 'rail', name: 'Diesellok',      year: 1955, wagons: 9,  kmh: 110, price: 180000, run: 38000, color: '#b5532a' },
  { id: 'lok3',   kind: 'rail', name: 'Expresslok',     year: 1962, wagons: 12, kmh: 160, price: 340000, run: 65000, color: '#27598f' },
];
export const WAGON = { price: 10000, run: 1600, cap: c => (c === 'pass' ? 40 : c === 'post' ? 30 : 20) };

export const PRICE = {
  road: 1000, rail: 2600,
  terrain: { grass: 1, sand: 1.2, field: 1.3, forest: 1.5, rock: 2, bog: 2.5, mountain: 4, water: 6 }, // gånger grundpriset
  link: 150, demolish: 200, signal: 800, slope: 1.4,
  level: 1200, blast: 9000, // per hörn och nivå som flyttas, och per bergruta som sprängs bort
  tunnel: { road: 9000, rail: 20000 }, // per ruta, mot 1 000 och 2 600 på plan mark
  depot: { road: 25000, rail: 50000 },
  station: { road: 6000, rail: 22000 }, platform: 6000, // per perrongruta utöver den första
  house: { base: 5000, pop: 400 }, // rivning av hus: grundpris och pris per invånare
  upgrade: { road: [15000, 40000], rail: [60000, 150000] }, // till nivå 2 och 3
  upkeep: { road: 40, rail: 120, stationRoad: 600, stationRail: 2400, platform: 300, tunnel: 400, depot: { road: 2000, rail: 4000 } }, // per år
  // Egna fabriker: byggpris, årlig drift som andel av priset och vad man får tillbaka vid försäljning
  industry: { sagverk: 300000, livsmedel: 350000, raffinaderi: 500000, stalverk: 600000, fabrik: 700000, butik: 90000, bensin: 60000 }, industryRun: 0.05, industrySell: 0.4,
  loanStep: 100000, loanMax: 1000000, interest: 0.05,
};
// Årlig service: andel av fordonets pris, dagar i verkstaden, hur många dagar i förväg ett tomt fordon får åka, hur länge ett lastat fordon väntar in en tom tur och när det börjar gå på halv fart
export const SERVICE = { cost: 0.03, days: 2, early: 15, wait: 30, grace: 60 };
export const DEPOT_POP = 60, DEPOT_ACCEPTS = ['pass', 'varor']; // de som reser till och från en depå, ungefär som ett flerfamiljshus, och det som kan levereras dit
// Mättnad: en industri betalar full frakt tills lagret räcker i full dagar, sedan allt mindre ner till andelen min vid floor dagar. Mer än så får inte plats.
export const GLUT = { full: 45, floor: 150, min: 0.4 };
export const STOCK_MAX = 500;                     // färdigt gods per industri
export const TRANSFER_MAX = { road: 200, rail: 400 }; // omlastningsgods per sort och station
export const TILE_WAGONS = 2, PLATFORM_MAX = 6;     // vagnar per perrongruta, och längsta perrongen i rutor
export const PROD_GROW = 4;                       // så många gånger startvärdet kan en industri öka
export const TRIPS = { pass: 0.02, post: 0.006, days: 15 }; // resor och post per invånare och dag, och hur många dagar kön rymmer
export const LINK_RADIUS = 3;                     // stationer så här nära delar omlastningsgods
export const RADIUS = { road: [3, 4, 5], rail: [5, 7, 9] }; // räckvidd i rutor åt varje håll på nivå 1, 2 och 3
export const radiusOf = s => RADIUS[s.kind][(s.lvl || 1) - 1];
export const WATER = 0, GRASS = 1, FOREST = 2, MOUNTAIN = 3, SAND = 4, FIELD = 5, BOG = 6, ROCK = 7;
export const TERRAIN = ['water', 'grass', 'forest', 'mountain', 'sand', 'field', 'bog', 'rock'];
export const TERRAIN_NAME = ['Vatten', 'Gräsmark', 'Skog', 'Berg', 'Strand', 'Åkermark', 'Myr', 'Hällmark'];
export const HOUSE_POP = [0, 6, 14, 30, 64, 120, 210, 340]; // resenärer och post räknas på samma tal
export const PUMP_POP = [120, 900, 3000];          // invånare som ger en första, andra och tredje bensinstation
// Svårighetsnivåer. Talen är faktorer: pay = frakttaxan, run = fordonens drift, build = väg, räls och markarbeten, svc = årlig service. Nivån sparas i spelet (S.diff).
export const LEVELS = {
  latt:   { name: 'Lätt',   money: 400000, pay: 1,    run: 1,   build: 1,    svc: 1 },
  normal: { name: 'Normal', money: 300000, pay: 0.88, run: 1.2, build: 1.25, svc: 1.7 },
  svar:   { name: 'Svår',   money: 300000, pay: 0.75, run: 1.5, build: 1.5,  svc: 2.5 },
};
/** Spel från tiden före nivåerna har kvar balansen de började med, alltså Lätt. */
export const levelOf = S => (Object.hasOwn(LEVELS, S.diff ?? '') ? LEVELS[S.diff] : LEVELS.latt);
// Årstider: 0 vinter (dec-feb), 1 vår, 2 sommar, 3 höst. Talen är faktorer med årssnittet 1, utom farten.
export const SEASON = [
  { name: 'vinter', prod: { sad: 0.2, timmer: 1.3 }, trips: { pass: 0.85, post: 1.3 }, road: 0.88 },
  { name: 'vår',    prod: { sad: 0.6, timmer: 0.9 }, trips: { pass: 1, post: 0.9 },    road: 1 },
  { name: 'sommar', prod: { sad: 1.4, timmer: 0.8 }, trips: { pass: 1.2, post: 0.8 },  road: 1 },
  { name: 'höst',   prod: { sad: 1.8, timmer: 1 },   trips: { pass: 0.95, post: 1 },   road: 1 },
];
export const START_DATE = Date.UTC(1950, 0, 1);
