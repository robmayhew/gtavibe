// City generation from API.md Appendix A.
// Every client must produce exactly the same buildings for an instance id,
// so do not change the order of rand() calls.

export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function cityLayout(instanceId) {
  let seed = 0;
  for (const ch of instanceId) seed = (seed * 31 + ch.charCodeAt(0)) | 0;
  const rand = mulberry32(seed);
  const buildings = [];
  for (let bx = -4; bx < 4; bx++) {
    for (let bz = -4; bz < 4; bz++) {
      if (bx === 0 && bz === 0) continue; // spawn block (x 0..60, z 0..60) stays open
      const cx = bx * 60 + 30, cz = bz * 60 + 30;
      const n = 1 + Math.floor(rand() * 4);
      for (let i = 0; i < n; i++) {
        const w = 8 + rand() * 16, d = 8 + rand() * 16;
        const h = Math.max(4, 6 + rand() * (40 - Math.hypot(bx, bz) * 4));
        const x = cx + (rand() - 0.5) * (48 - w), z = cz + (rand() - 0.5) * (48 - d);
        const hue = 0.55 + rand() * 0.15, sat = 0.1 + rand() * 0.2, light = 0.35 + rand() * 0.35;
        buildings.push({ x, z, w, d, h, minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, hue, sat, light });
      }
    }
  }
  return buildings; // axis-aligned boxes from y=0 to y=h, centered at (x, z), size w × d
}

/** Roads are 8-unit-wide strips along every multiple of 60 on both axes. */
export const ROAD_SPACING = 60;
export const ROAD_WIDTH = 8;
export const CITY_EXTENT = 240;
