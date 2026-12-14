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

/** The anim value a player sends while driving this vehicle type. */
export const vehicleCode = (id) => VEHICLE_ANIM_BASE + (hashString(id) % 1000000);
export const isVehicleAnim = (a) => typeof a === 'number' && a >= VEHICLE_ANIM_BASE;

const DEFAULT_STATS = { maxSpeed: 32, reverseSpeed: 8, accel: 14, brake: 30, turn: 1.9, length: 4.4, width: 1.9 };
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
