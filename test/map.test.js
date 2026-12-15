import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { parseMap, mapBuildings, lotCenter } from '../src/cityMap.js';

const text = readFileSync(new URL('../content/map.txt', import.meta.url), 'utf8');

test('content/map.txt parses and every style is a building folder', () => {
  const map = parseMap(text);
  for (const [sym, lot] of map.legend) {
    if (!lot) continue;
    assert.ok(existsSync(new URL(`../content/buildings/${lot.style}/index.js`, import.meta.url)), `"${sym}" uses missing style "${lot.style}"`);
  }
});

test('the map gives everyone the same buildings', () => {
  assert.deepEqual(mapBuildings(parseMap(text)), mapBuildings(parseMap(text)));
});

test('spawn block (x 0..60, z 0..60) is open', () => {
  for (const b of mapBuildings(parseMap(text))) {
    const overlaps = b.maxX > 0 && b.minX < 60 && b.maxZ > 0 && b.minZ < 60;
    assert.ok(!overlaps, `building on lot ${b.col},${b.row} is in the spawn block`);
  }
});

test('buildings stay on their lot, off the roads', () => {
  for (const b of mapBuildings(parseMap(text))) {
    const bx = Math.floor(b.x / 60), bz = Math.floor(b.z / 60);
    assert.ok(b.minX >= bx * 60 + 4 && b.maxX <= bx * 60 + 56);
    assert.ok(b.minZ >= bz * 60 + 4 && b.maxZ <= bz * 60 + 56);
    assert.ok(b.h >= 3);
  }
});

test('lot centers: column 0 is the west edge, column 8 starts the spawn block', () => {
  assert.deepEqual(lotCenter(0, 0), { x: -222, z: -222 });
  assert.deepEqual(lotCenter(8, 9), { x: 18, z: 42 });
});

const grid = (rows) => `legend:\nA glass-tower h=10-20 w=10\ngrid:\n${rows.join('\n')}\n`;
const blank = '.'.repeat(16);

test('legend options and ranges', () => {
  const map = parseMap(grid(['A' + '.'.repeat(15), ...Array(15).fill(blank)]));
  const [b] = mapBuildings(map);
  assert.equal(b.w, 10);
  assert.equal(b.d, 20);
  assert.ok(b.h >= 10 && b.h <= 20);
  assert.equal(b.style, 'glass-tower');
});

test('mistakes name the line', () => {
  assert.throws(() => parseMap(grid(['B' + '.'.repeat(15), ...Array(15).fill(blank)])), /line 4: "B" isn't in the legend/);
  assert.throws(() => parseMap(grid(['....', ...Array(15).fill(blank)])), /line 4: a grid row needs 16/);
  assert.throws(() => parseMap(grid(Array(15).fill(blank))), /needs 16 rows, it has 15/);
  assert.throws(() => parseMap('legend:\nA glass-tower w=30\n'), /line 2: w must be between/);
});
