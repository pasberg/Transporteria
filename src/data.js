// All speldata: godsslag, industrier, fordon och priser. Ändra balansen här.

// rate = kr per enhet och ruta, slack = dagar innan betalningen börjar sjunka
export const CARGO = {
  pass:   { name: 'Passagerare', unit: 'st', color: '#3f7fc1', rate: 2.0, slack: 10 },
  post:   { name: 'Post',        unit: 'säckar', color: '#e8b730', rate: 3.2, slack: 15 },
  kol:    { name: 'Kol',         unit: 'ton', color: '#3b3b40', rate: 6.0, slack: 40 },
  malm:   { name: 'Järnmalm',    unit: 'ton', color: '#a4563a', rate: 6.4, slack: 40 },
  timmer: { name: 'Timmer',      unit: 'ton', color: '#8a6038', rate: 6.0, slack: 35 },
  sad:    { name: 'Spannmål',    unit: 'ton', color: '#d9b75a', rate: 6.4, slack: 25 },
  olja:   { name: 'Råolja',      unit: 'ton', color: '#5b4a72', rate: 6.6, slack: 40 },
  stal:   { name: 'Stål',        unit: 'ton', color: '#8fa3b3', rate: 9.5, slack: 40 },
  virke:  { name: 'Virke',       unit: 'ton', color: '#cf9a5b', rate: 8.5, slack: 40 },
  mat:    { name: 'Livsmedel',   unit: 'ton', color: '#6fa84f', rate: 10.5, slack: 15 },
  bransle:{ name: 'Bränsle',     unit: 'ton', color: '#c9622f', rate: 10.0, slack: 35 },
  varor:  { name: 'Varor',       unit: 'ton', color: '#b0508f', rate: 14.0, slack: 25 },
};

// prod = ton/månad för råvaror. recipe = förädling per steg, cap = max steg/dag
export const INDUSTRY = {
  kolgruva:     { name: 'Kolgruva',         out: 'kol',    prod: 110, n: 3 },
  jarngruva:    { name: 'Järngruva',        out: 'malm',   prod: 110, n: 3 },
  skogsbruk:    { name: 'Skogsbruk',        out: 'timmer', prod: 100, n: 3 },
  bondgard:     { name: 'Bondgård',         out: 'sad',    prod: 90,  n: 3 },
  oljekalla:    { name: 'Oljekälla',        out: 'olja',   prod: 90,  n: 2 },
  stalverk:     { name: 'Stålverk',         recipe: { in: { malm: 2, kol: 1 }, out: { stal: 2 } }, cap: 8, n: 2 },
  sagverk:      { name: 'Sågverk',          recipe: { in: { timmer: 1 }, out: { virke: 1 } }, cap: 16, n: 2 },
  livsmedel:    { name: 'Livsmedelsfabrik', recipe: { in: { sad: 1 }, out: { mat: 1 } }, cap: 16, n: 2 },
  raffinaderi:  { name: 'Raffinaderi',      recipe: { in: { olja: 1 }, out: { bransle: 1 } }, cap: 16, n: 1 },
  fabrik:       { name: 'Fabrik',           recipe: { in: { stal: 1, virke: 1 }, out: { varor: 2 } }, cap: 10, n: 2 },
};

export const TOWN_ACCEPTS = ['pass', 'post', 'mat', 'varor', 'bransle'];
const FREIGHT = Object.keys(CARGO).filter(c => c !== 'pass' && c !== 'post');

// run = driftskostnad per år
export const MODELS = [
  { id: 'buss1',  kind: 'road', name: 'Landsvägsbuss',  year: 1950, cargo: ['pass'],  cap: 35, kmh: 60,  price: 24000, run: 6000,  color: '#c8452f' },
  { id: 'post1',  kind: 'road', name: 'Postbil',        year: 1950, cargo: ['post'],  cap: 22, kmh: 65,  price: 18000, run: 4500,  color: '#e8b730' },
  { id: 'last1',  kind: 'road', name: 'Lätt lastbil',   year: 1950, cargo: FREIGHT,   cap: 16, kmh: 60,  price: 22000, run: 5000,  color: '#2f6f8f' },
  { id: 'last2',  kind: 'road', name: 'Tung lastbil',   year: 1954, cargo: FREIGHT,   cap: 26, kmh: 75,  price: 42000, run: 8500,  color: '#3c7d4e' },
  { id: 'buss2',  kind: 'road', name: 'Ledbuss',        year: 1957, cargo: ['pass'],  cap: 70, kmh: 80,  price: 58000, run: 11000, color: '#d9792b' },
  { id: 'last3',  kind: 'road', name: 'Långtradare',    year: 1961, cargo: FREIGHT,   cap: 40, kmh: 95,  price: 78000, run: 14000, color: '#8d3b6a' },
  { id: 'lok1',   kind: 'rail', name: 'Ånglok',         year: 1950, wagons: 6,  kmh: 75,  price: 80000,  run: 16000, color: '#2b2d31' },
  { id: 'lok2',   kind: 'rail', name: 'Diesellok',      year: 1955, wagons: 9,  kmh: 110, price: 150000, run: 26000, color: '#b5532a' },
  { id: 'lok3',   kind: 'rail', name: 'Expresslok',     year: 1962, wagons: 12, kmh: 160, price: 280000, run: 42000, color: '#27598f' },
];
export const WAGON = { price: 9000, run: 1200, cap: c => (c === 'pass' ? 40 : c === 'post' ? 30 : 20) };

export const PRICE = {
  road: 1000, rail: 2600,
  terrain: { grass: 1, sand: 1, forest: 1.4, mountain: 3, water: 6 },
  link: 150, demolish: 200, signal: 800, slope: 1.4,
  level: 1200, blast: 6000, // per hörn och nivå som flyttas, och per bergruta som sprängs bort
  tunnel: { road: 9000, rail: 20000 }, // per ruta, mot 1 000 och 2 600 på plan mark
  station: { road: 6000, rail: 22000 },
  upkeep: { road: 24, rail: 70, stationRoad: 400, stationRail: 1500, tunnel: 250 }, // per år
  loanStep: 100000, loanMax: 1000000, interest: 0.05,
};
export const STOCK_MAX = 500;                     // färdigt gods per industri
export const TRANSFER_MAX = { road: 200, rail: 400 }; // omlastningsgods per sort och station
export const LINK_RADIUS = 3;                     // stationer så här nära delar omlastningsgods
export const RADIUS = { road: 4, rail: 5 };
export const WATER = 0, GRASS = 1, FOREST = 2, MOUNTAIN = 3, SAND = 4;
export const TERRAIN = ['water', 'grass', 'forest', 'mountain', 'sand'];
export const TERRAIN_NAME = ['Vatten', 'Gräsmark', 'Skog', 'Berg', 'Strand'];
export const HOUSE_POP = [0, 6, 14, 30, 64, 120];
export const START_DATE = Date.UTC(1950, 0, 1);
