import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cityLayout } from '../src/city.js';
import * as veh from '../src/vehicles.js';

const TYPES = [
  { id: 'sedan', stats: { length: 4.4, width: 1.9 } },
  { id: 'sports', stats: { length: 4.3, width: 2.0 } },
  { id: 'pickup', stats: { length: 5.2, width: 2.1 } },
  { id: 'van', stats: { length: 5.0, width: 2.1 } },
];

test('parked cars are the same for everyone in an instance', () => {
  assert.deepEqual(veh.parkedLayout('docks', TYPES), veh.parkedLayout('docks', TYPES));
  assert.notDeepEqual(veh.parkedLayout('docks', TYPES), veh.parkedLayout('airport', TYPES));
});

test('parked cars sit on the road, clear of buildings and each other', () => {
  const cars = veh.parkedLayout('downtown', TYPES);
  assert.ok(cars.length >= 30, `only ${cars.length} cars`);
  const buildings = cityLayout('downtown');
  for (const c of cars) {
    const stats = veh.statsOf(TYPES.find((t) => t.id === c.type));
    const probe = { ...c };
    assert.equal(veh.collideCar(probe, stats, buildings, []), false, `car at ${c.x},${c.z} is inside a building`);
    // within 4 units of a road center line
    const off = (v) => Math.abs(v - Math.round(v / 60) * 60);
    assert.ok(off(c.x) <= 4 || off(c.z) <= 4);
  }
  for (let i = 0; i < cars.length; i++)
    for (let j = i + 1; j < cars.length; j++)
      assert.ok(Math.hypot(cars[i].x - cars[j].x, cars[i].z - cars[j].z) >= 6.5);
});

test('vehicle codes are distinct and look like vehicles, not walking anims', () => {
  const codes = TYPES.map((t) => veh.vehicleCode(t.id));
  assert.equal(new Set(codes).size, codes.length);
  for (const c of codes) assert.ok(veh.isVehicleAnim(c));
  for (const a of [0, 1, 2]) assert.ok(!veh.isVehicleAnim(a));
});

test('driving: accelerates forward (−Z at heading 0), steers left with positive steer', () => {
  const stats = veh.statsOf(TYPES[0]);
  const car = { x: 0, z: 0, heading: 0, speed: 0, steer: 0 };
  for (let i = 0; i < 60; i++) veh.driveCar(car, stats, { throttle: 1, steer: 0 }, 1 / 60);
  assert.ok(car.speed > 10 && car.z < -3 && Math.abs(car.x) < 1e-9);
  for (let i = 0; i < 30; i++) veh.driveCar(car, stats, { throttle: 1, steer: 1 }, 1 / 60);
  assert.ok(car.heading > 0.3, 'heading increases (turns toward −X)');
  assert.ok(car.x < 0);
  for (let i = 0; i < 600; i++) veh.driveCar(car, stats, { throttle: 1, steer: 0 }, 1 / 60);
  assert.ok(car.speed <= stats.maxSpeed && car.speed < 60, 'stays under the server move limit');
});

test('cars are pushed out of buildings', () => {
  const box = { minX: 0, maxX: 10, minZ: 0, maxZ: 10, h: 10 };
  const car = { x: -0.5, z: 5, heading: Math.PI / 2, speed: 10 };
  assert.ok(veh.collideCar(car, veh.statsOf(TYPES[0]), [box], []));
  assert.ok(car.x <= -0.95);
});
