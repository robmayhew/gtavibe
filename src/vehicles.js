// Cars: parked-car layout, driving physics and collision. No three.js here.
//
// The server knows nothing about vehicles. A driver is just a player whose
// `state` anim value is a vehicle code (API.md says anim is relayed as-is),
// so other clients can draw the car. Parked cars are generated from the
// instance id, the same way as the city.

import { mulberry32, ROAD_SPACING, CITY_EXTENT } from './city.js';
import { hashString } from './util.js';
import * as geo from './geometry.js';

export const VEHICLE_ANIM_BASE = 1000;
/** Anim value for a character that a car sent flying (tumbling, no control). */
export const KNOCKED_ANIM = 3;

/**
 * The anim value a player sends while driving: the car type and its health.
 * a = 1000 + type × 100 + health, where health is 1..99 (0 = wrecked).
 */
export const vehicleCode = (id) => hashString(id) % 100000;
export function vehicleAnim(id, hpFrac) {
  const hp = hpFrac <= 0 ? 0 : Math.max(1, Math.min(99, Math.round(hpFrac * 99)));
  return VEHICLE_ANIM_BASE + vehicleCode(id) * 100 + hp;
}
export const isVehicleAnim = (a) => typeof a === 'number' && a >= VEHICLE_ANIM_BASE;
/** { code, hp } from a driver's anim value; hp is 0..1. */
export function decodeVehicleAnim(a) {
  const n = Math.round(a) - VEHICLE_ANIM_BASE;
  return { code: Math.floor(n / 100), hp: (n % 100) / 99 };
}

const DEFAULT_STATS = { maxSpeed: 32, reverseSpeed: 8, accel: 14, brake: 30, turn: 1.9, length: 4.4, width: 1.9, height: 1.6, hp: 150 };
const MAX_SAFE_SPEED = 55; // the server allows about 60 units/s of movement
export function statsOf(mod) {
  const stats = { ...DEFAULT_STATS, ...(mod?.stats ?? {}) };
  stats.maxSpeed = Math.min(stats.maxSpeed, MAX_SAFE_SPEED);
  return stats;
}

export const CAR_COLORS = ['#b3202a', '#1f4e9c', '#e8e8e8', '#202226', '#7d8590', '#2f7d32', '#e0a21b', '#6b2f8f', '#c55a11', '#3b8ea5'];

const PARKED_COUNT = 48;
const CURB_OFFSET = 2.6; // from the road center line

/**
 * Parked cars for an instance: [{ x, z, heading, type, color }].
 * Same instance id + same vehicle list => same cars for everyone.
 */
export function parkedLayout(instanceId, vehicles) {
  if (!vehicles.length) return [];
  const rand = mulberry32(hashString(`cars:${instanceId}`));
  const cars = [];
  const place = (alongX, road, s, side) => {
    const off = side * CURB_OFFSET;
    const [x, z] = alongX ? [s, road + off] : [road + off, s];
    const heading = alongX ? (side > 0 ? -Math.PI / 2 : Math.PI / 2) : side > 0 ? 0 : Math.PI;
    const mod = vehicles[Math.floor(rand() * vehicles.length)];
    const palette = mod.colors?.length ? mod.colors : CAR_COLORS;
    const color = palette[Math.floor(rand() * palette.length)];
    if (cars.some((c) => Math.hypot(c.x - x, c.z - z) < 6.5)) return;
    cars.push({ x, z, heading, type: mod.id, color });
  };

  // a few right next to the spawn area (around the origin)
  place(true, 0, 14, 1);
  place(true, 0, 26, 1);
  place(false, 0, 16, 1);
  place(false, ROAD_SPACING, 30, -1);

  for (let i = 0; i < PARKED_COUNT; i++) {
    const alongX = rand() < 0.5;
    const road = (Math.floor(rand() * 9) - 4) * ROAD_SPACING;
    let s = (rand() * 2 - 1) * (CITY_EXTENT - 5);
    const m = ((s % ROAD_SPACING) + ROAD_SPACING) % ROAD_SPACING;
    if (m < 10) s += 10 - m; // keep clear of intersections
    else if (m > ROAD_SPACING - 10) s -= m - (ROAD_SPACING - 10);
    place(alongX, road, s, rand() < 0.5 ? -1 : 1);
  }
  return cars;
}

/** Arcade driving. car: { x, z, heading, speed, steer }. input: throttle/steer in −1..1. */
export function driveCar(car, stats, { throttle, steer, handbrake }, dt) {
  let v = car.speed;
  if (throttle > 0) v += (v < 0 ? stats.brake : stats.accel) * dt;
  else if (throttle < 0) v -= (v > 0 ? stats.brake : stats.accel * 0.6) * dt;
  else {
    const drag = (3 + Math.abs(v) * 0.08) * dt;
    v = Math.abs(v) <= drag ? 0 : v - Math.sign(v) * drag;
  }
  if (handbrake) {
    const b = stats.brake * dt;
    v = Math.abs(v) <= b ? 0 : v - Math.sign(v) * b;
  }
  v = Math.max(-stats.reverseSpeed, Math.min(stats.maxSpeed, v));

  const grip = Math.min(1, Math.abs(v) / 5); // no turning on the spot
  const turn = stats.turn * (handbrake ? 1.5 : 1) * (1 - 0.35 * Math.min(1, Math.abs(v) / stats.maxSpeed));
  car.heading = geo.wrapAngle(car.heading + steer * turn * grip * Math.sign(v) * dt);
  car.x += -Math.sin(car.heading) * v * dt;
  car.z += -Math.cos(car.heading) * v * dt;
  car.speed = v;
  car.steer = steer;
}

/** A car's footprint as two circles along its length: [[x, z, r], [x, z, r]]. */
export function carCircles(x, z, heading, stats) {
  const r = stats.width / 2 + 0.05;
  const off = Math.max(0, stats.length / 2 - r);
  const fx = -Math.sin(heading), fz = -Math.cos(heading);
  return [[x + fx * off, z + fz * off, r], [x - fx * off, z - fz * off, r]];
}

/**
 * Pushes a car out of buildings and other cars (others: [{ x, z, heading, stats }]).
 * Returns true if it hit something.
 */
export function collideCar(car, stats, buildings, others) {
  let hit = false;
  for (const [cx, cz, r] of carCircles(car.x, car.z, car.heading, stats)) {
    const p = { x: cx, y: 0, z: cz };
    geo.collide(p, buildings, r);
    let px = p.x - cx, pz = p.z - cz;
    for (const o of others) {
      if (Math.abs(o.x - car.x) > 9 || Math.abs(o.z - car.z) > 9) continue;
      for (const [ox, oz, or] of carCircles(o.x, o.z, o.heading, o.stats)) {
        const dx = cx + px - ox, dz = cz + pz - oz, d = Math.hypot(dx, dz), min = r + or;
        if (d < min && d > 1e-6) {
          px += (dx / d) * (min - d);
          pz += (dz / d) * (min - d);
        }
      }
    }
    if (px || pz) {
      car.x += px;
      car.z += pz;
      hit = true;
    }
  }
  return hit;
}

/** Pushes a walking character (pos {x, z}) out of cars. */
export function collideWithCars(pos, cars, r = geo.BODY_RADIUS) {
  for (const c of cars) {
    if (Math.abs(c.x - pos.x) > 6 || Math.abs(c.z - pos.z) > 6) continue;
    for (const [cx, cz, cr] of carCircles(c.x, c.z, c.heading, c.stats)) {
      const dx = pos.x - cx, dz = pos.z - cz, d = Math.hypot(dx, dz), min = r + cr;
      if (d < min && d > 1e-6) {
        pos.x += (dx / d) * (min - d);
        pos.z += (dz / d) * (min - d);
      }
    }
  }
}

// ---------------------------------------------------------------- bullets

/**
 * Where segment a→e enters a car's box, as a fraction 0..1 of the segment,
 * or Infinity if it misses. The box is length × width × height, on the ground.
 */
export function segCar(a, e, car, stats) {
  const c = Math.cos(car.heading), s = Math.sin(car.heading);
  // into the car's frame: local x = right, local z = backward
  const local = (p) => {
    const dx = p[0] - car.x, dz = p[2] - car.z;
    return [c * dx - s * dz, p[1], s * dx + c * dz];
  };
  const la = local(a), le = local(e);
  const half = [stats.width / 2, stats.height / 2, stats.length / 2];
  const mid = [0, stats.height / 2, 0];
  let t0 = 0, t1 = 1;
  for (let i = 0; i < 3; i++) {
    const d = le[i] - la[i];
    const lo = mid[i] - half[i] - la[i], hi = mid[i] + half[i] - la[i];
    if (Math.abs(d) < 1e-9) {
      if (lo > 0 || hi < 0) return Infinity;
      continue;
    }
    let u = lo / d, v = hi / d;
    if (u > v) [u, v] = [v, u];
    t0 = Math.max(t0, u);
    t1 = Math.min(t1, v);
    if (t0 > t1) return Infinity;
  }
  return t0;
}

// ---------------------------------------------------------------- hitting people

export const KNOCK_MIN_SPEED = 4; // slower than this, cars just push people aside

/**
 * If a moving car (with vx, vz) overlaps a character at pos, returns the
 * velocity to launch them with: { vx, vy, vz }. Otherwise null.
 */
export function carImpact(car, pos, r = geo.BODY_RADIUS) {
  const speed = Math.hypot(car.vx ?? 0, car.vz ?? 0);
  if (speed < KNOCK_MIN_SPEED || pos.y > car.stats.height + 0.3) return null;
  for (const [cx, cz, cr] of carCircles(car.x, car.z, car.heading, car.stats)) {
    const dx = pos.x - cx, dz = pos.z - cz, d = Math.hypot(dx, dz);
    if (d >= r + cr) continue;
    // along the car's travel, up, and off to whichever side they were on, so
    // they land out of its way instead of being pushed along in front of it
    const fx = car.vx / speed, fz = car.vz / speed;
    let side = (dx * -fz + dz * fx) >= 0 ? 1 : -1; // their side of the car's center line
    if (Math.abs(dx * -fz + dz * fx) < 0.2) side = (Math.floor(pos.x * 7 + pos.z * 13) & 1) ? 1 : -1;
    const lateral = 2 + speed * 0.4;
    let vx = car.vx * 0.85 - fz * side * lateral, vz = car.vz * 0.85 + fx * side * lateral;
    const h = Math.hypot(vx, vz), max = 40;
    if (h > max) { vx *= max / h; vz *= max / h; }
    return { vx, vy: Math.min(14, 4 + speed * 0.35), vz };
  }
  return null;
}

/** Launch velocity away from an explosion at (x, z), or null if out of reach. */
export function blastImpact(x, z, pos, radius = 9) {
  const dx = pos.x - x, dz = pos.z - z, d = Math.hypot(dx, dz);
  if (d > radius) return null;
  const f = 1 - d / radius, nx = d > 1e-6 ? dx / d : 1, nz = d > 1e-6 ? dz / d : 0;
  return { vx: nx * (6 + 16 * f), vy: 5 + 9 * f, vz: nz * (6 + 16 * f) };
}

const GRAVITY = 25;

/**
 * Moves a flying character (body: { x, y, z, knock: { vx, vy, vz, t } }).
 * It bounces off walls, slides to a stop, and gets up after about a second
 * on the ground. Returns false once it's back on its feet.
 */
export function flyStep(body, buildings, dt) {
  const k = body.knock;
  k.t += dt;
  k.vy -= GRAVITY * dt;
  const px = body.x + k.vx * dt, pz = body.z + k.vz * dt;
  const p = { x: px, y: body.y + k.vy * dt, z: pz };
  const floor = geo.collide(p, buildings);
  if (Math.abs(p.x - px) > 1e-6) k.vx *= -0.3; // bounced off a wall
  if (Math.abs(p.z - pz) > 1e-6) k.vz *= -0.3;
  let grounded = false;
  if (p.y <= floor) {
    p.y = floor;
    k.vy = k.vy < -6 ? -k.vy * 0.25 : 0; // a small bounce on hard landings
    grounded = k.vy === 0;
  }
  if (grounded) {
    const f = Math.exp(-6 * dt);
    k.vx *= f;
    k.vz *= f;
    k.ground = (k.ground ?? 0) + dt;
  }
  Object.assign(body, { x: p.x, y: p.y, z: p.z });
  return !(grounded && k.ground > 1.0 && Math.hypot(k.vx, k.vz) < 1.5);
}
