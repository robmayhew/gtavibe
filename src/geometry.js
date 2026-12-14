// Shared geometry from API.md Appendix B. Vectors are [x, y, z] arrays.
// Matching these routines keeps movement and hits fair between clients.

export const BODY_RADIUS = 0.45;   // building collision circle
export const CAPSULE_LO = 0.45;    // hitbox axis, above the feet
export const CAPSULE_HI = 2.05;
export const CAPSULE_RADIUS = 0.5;
export const MUZZLE_HEIGHT = 1.4;
export const EYE_HEIGHT = 1.6;     // NPC line of sight
export const CHEST_HEIGHT = 1.3;

const EPS = 1e-9;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export function normalize(a) {
  const l = Math.hypot(a[0], a[1], a[2]);
  return l > EPS ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, -1];
}

/**
 * Pushes a character (pos = {x, y, z}, feet position) out of buildings.
 * Mutates pos.x / pos.z and returns the floor height under the character
 * (0 for the ground, or a roof height if standing on one).
 */
export function collide(pos, buildings, r = BODY_RADIUS) {
  let floor = 0;
  for (const b of buildings) {
    if (pos.x + r <= b.minX || pos.x - r >= b.maxX || pos.z + r <= b.minZ || pos.z - r >= b.maxZ) continue;
    const cx = clamp(pos.x, b.minX, b.maxX), cz = clamp(pos.z, b.minZ, b.maxZ);
    const dx = pos.x - cx, dz = pos.z - cz;
    if (dx * dx + dz * dz >= r * r) continue;
    if (pos.y >= b.h - 0.5) {
      floor = Math.max(floor, b.h); // on the roof
      continue;
    }
    const pl = pos.x + r - b.minX, pr = b.maxX - (pos.x - r);
    const pb = pos.z + r - b.minZ, pf = b.maxZ - (pos.z - r);
    const m = Math.min(pl, pr, pb, pf);
    if (m === pl) pos.x -= pl;
    else if (m === pr) pos.x += pr;
    else if (m === pb) pos.z -= pb;
    else pos.z += pf;
  }
  return floor;
}

/** Slab test of segment a→b against a building box. Returns entry t in [0,1] or Infinity. */
export function segBox(a, b, box) {
  let t0 = 0, t1 = 1;
  const mins = [box.minX, 0, box.minZ], maxs = [box.maxX, box.h, box.maxZ];
  for (let i = 0; i < 3; i++) {
    const d = b[i] - a[i];
    if (Math.abs(d) < EPS) {
      if (a[i] < mins[i] || a[i] > maxs[i]) return Infinity;
    } else {
      let ta = (mins[i] - a[i]) / d, tb = (maxs[i] - a[i]) / d;
      if (ta > tb) [ta, tb] = [tb, ta];
      if (ta > t0) t0 = ta;
      if (tb < t1) t1 = tb;
      if (t0 > t1) return Infinity;
    }
  }
  return t0;
}

/** First building hit along segment a→b, as t in [0,1], or Infinity. */
export function segBuildings(a, b, buildings) {
  const loX = Math.min(a[0], b[0]), hiX = Math.max(a[0], b[0]);
  const loZ = Math.min(a[2], b[2]), hiZ = Math.max(a[2], b[2]);
  const loY = Math.min(a[1], b[1]);
  let best = Infinity;
  for (const box of buildings) {
    if (hiX < box.minX || loX > box.maxX || hiZ < box.minZ || loZ > box.maxZ || loY > box.h) continue;
    const t = segBox(a, b, box);
    if (t < best) best = t;
  }
  return best;
}

/** Closest points between segments p1→q1 and p2→q2. Returns { dist, s } (s along the first). */
export function segSeg(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2);
  const a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s, t;
  if (a <= EPS && e <= EPS) {
    s = t = 0;
  } else if (a <= EPS) {
    s = 0; t = clamp(f / e, 0, 1);
  } else {
    const c = dot(d1, r);
    if (e <= EPS) {
      t = 0; s = clamp(-c / a, 0, 1);
    } else {
      const b = dot(d1, d2), den = a * e - b * b;
      s = den !== 0 ? clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a, 0, 1); }
      else if (t > 1) { t = 1; s = clamp((b - c) / a, 0, 1); }
    }
  }
  const c1 = add(p1, scale(d1, s)), c2 = add(p2, scale(d2, t));
  return { dist: Math.hypot(c1[0] - c2[0], c1[1] - c2[1], c1[2] - c2[2]), s };
}

/** Bullet segment a→b against a character standing at pos {x,y,z}. Returns t or Infinity. */
export function capsuleHit(a, b, pos) {
  // cheap reject first
  const mx = (a[0] + b[0]) / 2, mz = (a[2] + b[2]) / 2;
  const half = Math.hypot(b[0] - a[0], b[2] - a[2]) / 2 + CAPSULE_RADIUS + 0.1;
  if (Math.abs(mx - pos.x) > half || Math.abs(mz - pos.z) > half) return Infinity;
  const { dist, s } = segSeg(a, b, [pos.x, pos.y + CAPSULE_LO, pos.z], [pos.x, pos.y + CAPSULE_HI, pos.z]);
  return dist <= CAPSULE_RADIUS ? s : Infinity;
}

/** True when the segment a→b hits no building. */
export function lineOfSight(a, b, buildings) {
  return segBuildings(a, b, buildings) === Infinity;
}

/** Yaw for a movement direction (dx, dz). Yaw 0 faces −Z. */
export const yawTo = (dx, dz) => Math.atan2(-dx, -dz);

export function wrapAngle(a) {
  a = (a + Math.PI) % (Math.PI * 2);
  if (a < 0) a += Math.PI * 2;
  return a - Math.PI;
}
