import { rand, pick } from './rng.js';
// Ortnamn byggda av vanliga svenska för- och efterled.
const FIRST = ['Björk', 'Gran', 'Ek', 'Alm', 'Lind', 'Asp', 'Hassel', 'Rönn', 'Norr', 'Söder', 'Väster', 'Öster', 'Karl', 'Krist', 'Erik',
  'Ulv', 'Älv', 'Ström', 'Sand', 'Sten', 'Berg', 'Dal', 'Å', 'Sjö', 'Hammar', 'Kvarn', 'Kyrk', 'Hög', 'Lång', 'Bred', 'Mar', 'Lin', 'Hall',
  'Troll', 'Sol', 'Vinter', 'Silver', 'Järn', 'Kopp', 'Orr', 'Tran', 'Lax', 'Gädd', 'Ny', 'Gammel', 'Salt', 'Ving', 'Finn', 'Hel', 'Ransta', 'Skog', 'Hjort', 'Bärn', 'Tors', 'Fröj', 'Odens', 'Rams', 'Malm'];
const LAST = ['köping', 'torp', 'by', 'hult', 'ås', 'sjö', 'fors', 'vik', 'stad', 'berga', 'holm', 'ryd', 'arp', 'inge', 'ånger', 'hamn', 'näs',
  'lösa', 'sta', 'bo', 'måla', 'bro', 'sele', 'träsk', 'sund', 'valla', 'åker', 'lunda', 'tuna', 'kil', 'dal', 'hed', 'mo', 'red', 'säter', 'boda'];
const PRE = ['Stora', 'Lilla', 'Norra', 'Södra', 'Västra', 'Östra', 'Nya', 'Gamla'];

export function townName(S, used) {
  for (let k = 0; k < 200; k++) {
    const a = pick(S, FIRST), b = pick(S, LAST);
    if (a.toLowerCase() === b || a.slice(-3).toLowerCase() === b.slice(0, 3)) continue;
    let n = (a + b).replace(/(.)\1\1/g, '$1$1');
    if (rand(S) < 0.08) n = pick(S, PRE) + ' ' + n;
    if (!used.has(n)) { used.add(n); return n; }
  }
  const n = 'Nyby ' + (used.size + 1); used.add(n); return n;
}
