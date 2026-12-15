// Shared city constants and the seeded random number generator.
// The buildings themselves come from content/map.txt (see cityMap.js).

export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Roads are 8-unit-wide strips along every multiple of 60 on both axes. */
export const ROAD_SPACING = 60;
export const ROAD_WIDTH = 8;
export const CITY_EXTENT = 240;
