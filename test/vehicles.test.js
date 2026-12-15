import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseMap, mapBuildings } from '../src/cityMap.js';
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
  const buildings = mapBuildings(parseMap(readFileSync(new URL('../content/map.txt', import.meta.url), 'utf8')));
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
  for (const t of TYPES) {
    for (const hp of [1, 0.5, 0.01, 0]) {
      const a = veh.vehicleAnim(t.id, hp);
      assert.ok(veh.isVehicleAnim(a) && Number.isInteger(a));
      const back = veh.decodeVehicleAnim(a);
      assert.equal(back.code, veh.vehicleCode(t.id));
      assert.equal(back.hp === 0, hp === 0, 'only a wreck decodes as zero health');
      assert.ok(Math.abs(back.hp - hp) < 0.02);
    }
  }
  for (const a of [0, 1, 2, veh.KNOCKED_ANIM]) assert.ok(!veh.isVehicleAnim(a));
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

test('bullets hit the car box, following its heading', () => {
  const stats = veh.statsOf(TYPES[0]); // 4.4 long, 1.9 wide, 1.6 high
  const car = { x: 0, z: 0, heading: 0 };
  // across the car at chest height
  assert.ok(Math.abs(veh.segCar([-10, 1, 0], [10, 1, 0], car, stats) - (10 - 0.95) / 20) < 1e-9);
  // over the roof, and past the front bumper
  assert.equal(veh.segCar([-10, 2, 0], [10, 2, 0], car, stats), Infinity);
  assert.equal(veh.segCar([-10, 1, -3], [10, 1, -3], car, stats), Infinity);
  // turned sideways it's 4.4 long along x and 1.9 wide along z
  assert.ok(veh.segCar([-10, 1, 0.8], [10, 1, 0.8], { ...car, heading: Math.PI / 2 }, stats) < 1);
  assert.equal(veh.segCar([-10, 1, -2], [10, 1, -2], { ...car, heading: Math.PI / 2 }, stats), Infinity);
});

test('a fast car sends people flying; a slow one does not', () => {
  const stats = veh.statsOf(TYPES[0]);
  const car = { x: 0, z: 0, heading: 0, stats, vx: 0, vz: -20 };
  const v = veh.carImpact(car, { x: 0.3, y: 0, z: -2.5 });
  assert.ok(v && v.vz < -15 && v.vy > 5, JSON.stringify(v));
  assert.equal(veh.carImpact(car, { x: 5, y: 0, z: -2.5 }), null, 'out of the way');
  assert.equal(veh.carImpact({ ...car, vz: -2 }, { x: 0.3, y: 0, z: -2.5 }), null, 'too slow');
});

test('flying people land, slide and get up', () => {
  const body = { x: 0, y: 0, z: 0, knock: { vx: 20, vy: 8, vz: 0, t: 0 } };
  let maxY = 0, steps = 0;
  while (veh.flyStep(body, [], 1 / 60) && steps < 600) {
    maxY = Math.max(maxY, body.y);
    steps++;
  }
  assert.ok(steps < 600, 'gets up');
  assert.ok(maxY > 1 && body.y === 0 && body.x > 10);
  // a wall stops them
  const wall = { minX: 5, maxX: 15, minZ: -5, maxZ: 5, h: 20 };
  const b2 = { x: 0, y: 0, z: 0, knock: { vx: 30, vy: 3, vz: 0, t: 0 } };
  for (let i = 0; i < 120; i++) veh.flyStep(b2, [wall], 1 / 60);
  assert.ok(b2.x <= 5 - 0.44);
});
