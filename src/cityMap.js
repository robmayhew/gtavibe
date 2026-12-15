// The city map: content/map.txt says which building stands on which lot.
// No three.js here, so tests can use it.
//
// The city is 8 × 8 blocks between roads (roads run along every multiple of
// 60). Each block has 2 × 2 lots, so the map is a 16 × 16 grid of lots.
// Column 0 is the west edge (x = −240), row 0 the north edge (z = −240;
// yaw 0 faces north).

import { mulberry32, ROAD_SPACING, CITY_EXTENT } from './city.js';
import { hashString } from './util.js';

export const LOTS = 16; // per side
export const LOT_SIZE = 24; // a block's 48 × 48 building area split in two
const MAX_SIZE = LOT_SIZE - 0.5; // leave a gap so lots never join up
const DEFAULTS = { h: [12, 12], w: 20, d: 20 };

/** Center of a lot in world units. */
export function lotCenter(col, row) {
  const at = (i) => Math.floor(i / 2) * ROAD_SPACING - CITY_EXTENT + ROAD_SPACING / 2 + (i % 2 ? 1 : -1) * (LOT_SIZE / 2);
  return { x: at(col), z: at(row) };
}

/**
 * Parses map.txt. Returns { legend: Map(char → {style, h:[lo,hi], w, d}), grid: string[] }.
 * Throws an Error that names the line when something is wrong.
 */
export function parseMap(text) {
  const legend = new Map([['.', null]]);
  const grid = [];
  let section = null;

  text.split(/\r?\n/).forEach((raw, i) => {
    const fail = (msg) => {
      throw new Error(`map.txt line ${i + 1}: ${msg}`);
    };
    const line = raw.replace(/#.*/, '').trim();
    if (!line) return;
    if (/^(legend|grid):$/i.test(line)) {
      section = line.slice(0, -1).toLowerCase();
      return;
    }
    if (section === 'legend') {
      const [sym, style, ...opts] = line.split(/\s+/);
      if (sym.length !== 1) fail(`legend symbols are one character, not "${sym}"`);
      if (sym === '.') fail('"." is always an empty lot');
      if (legend.has(sym)) fail(`"${sym}" is defined twice`);
      if (!style) fail(`"${sym}" needs a building style (a folder in content/buildings)`);
      const entry = { style, ...DEFAULTS };
      for (const opt of opts) {
        const m = /^(h|w|d)=(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?$/.exec(opt);
        if (!m) fail(`don't understand "${opt}" (use h=20, h=20-40, w=18 or d=18)`);
        const lo = Number(m[2]), hi = Number(m[3] ?? m[2]);
        if (m[1] === 'h') {
          if (lo < 3 || hi < lo || hi > 120) fail(`height must be between 3 and 120, low to high`);
          entry.h = [lo, hi];
        } else {
          if (m[3]) fail(`${m[1]} can't be a range`);
          if (lo < 4 || lo > MAX_SIZE) fail(`${m[1]} must be between 4 and ${MAX_SIZE} (a lot is ${LOT_SIZE} wide)`);
          entry[m[1]] = lo;
        }
      }
      legend.set(sym, entry);
    } else if (section === 'grid') {
      const row = line.replace(/\s+/g, '');
      if (row.length !== LOTS) fail(`a grid row needs ${LOTS} lots, this one has ${row.length}`);
      for (const ch of row) if (!legend.has(ch)) fail(`"${ch}" isn't in the legend`);
      grid.push(row);
    } else {
      fail('expected "legend:" or "grid:" first');
    }
  });

  if (grid.length !== LOTS) throw new Error(`map.txt: the grid needs ${LOTS} rows, it has ${grid.length}`);
  return { legend, grid };
}

/**
 * Collision boxes for every building on the map, in a fixed order:
 * [{ x, z, w, d, h, minX, maxX, minZ, maxZ, hue, sat, light, style, col, row }].
 * Everyone with the same map.txt gets the same boxes.
 */
export function mapBuildings({ legend, grid }) {
  const buildings = [];
  grid.forEach((line, row) => {
    [...line].forEach((sym, col) => {
      const lot = legend.get(sym);
      if (!lot) return;
      const rand = mulberry32(hashString(`lot:${col},${row}`));
      const { x, z } = lotCenter(col, row);
      const { w, d } = lot;
      const h = lot.h[0] + rand() * (lot.h[1] - lot.h[0]);
      const hue = 0.55 + rand() * 0.15, sat = 0.1 + rand() * 0.2, light = 0.35 + rand() * 0.35;
      buildings.push({
        x, z, w, d, h,
        minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2,
        hue, sat, light, style: lot.style, col, row,
      });
    });
  });
  return buildings;
}
