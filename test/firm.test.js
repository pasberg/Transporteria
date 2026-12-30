import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorld, serialize, deserialize, openFile } from '../src/world.js';
import { COLORS, cleanFirm, contrast, inkOf, textOf } from '../src/firm.js';

test('företaget följer med i sparfilen och ändrar inte kartan', () => {
  const firm = { player: ' Åsa  Berg ', name: 'Norrlands Frakt', color: '#B8477A' }, S = createWorld({ seed: 'firma', size: 64, firm }), T = createWorld({ seed: 'firma', size: 64 });
  assert.deepEqual(S.firm, { player: 'Åsa Berg', name: 'Norrlands Frakt', color: '#b8477a' }); assert.deepEqual(S.terrain, T.terrain); assert.deepEqual(S.towns, T.towns);
  assert.deepEqual(deserialize(serialize(S)).firm, S.firm); assert.deepEqual(openFile(serialize(S)).firm, S.firm);
});

test('gamla och trasiga uppgifter får standardvärden', () => {
  const S = createWorld({ seed: 'gammal', size: 64 }); delete S.firm; const std = { player: '', name: 'Transporteria', color: '#1f5a9c' };
  assert.deepEqual(deserialize(serialize(S)).firm, std);
  for (const bad of [null, 5, {}, { player: {}, name: '  ', color: 'red;}' }, { color: '#12345' }]) assert.deepEqual(cleanFirm(bad), std);
  assert.equal(cleanFirm({ name: 'x'.repeat(90) }).name.length, 28);
});

test('text går att läsa på och i alla färger', () => {
  const all = COLORS.map(c => c[0]); for (let r = 0; r < 256; r += 51) for (let g = 0; g < 256; g += 51) for (let b = 0; b < 256; b += 51) all.push('#' + [r, g, b].map(v => v.toString(16).padStart(2, '0')).join(''));
  for (const c of all) { assert.ok(contrast(c, inkOf(c)) >= 4.1, `${c} ${contrast(c, inkOf(c))}`); assert.ok(contrast(textOf(c), '#f6efdd') >= 4.5, c); }
});
