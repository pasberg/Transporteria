// Slump med sparbart tillstånd (mulberry32), så att en värld kan återskapas från sitt frö.
export function hashSeed(str) {
  let h = 2166136261;
  for (const ch of String(str)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function rand(S) {
  S.rs = (S.rs + 0x6d2b79f5) | 0;
  let t = Math.imul(S.rs ^ (S.rs >>> 15), 1 | S.rs);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
export const randInt = (S, n) => Math.floor(rand(S) * n);
export const pick = (S, a) => a[randInt(S, a.length)];
