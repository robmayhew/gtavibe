import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as geo from '../src/geometry.js';

const box = { minX: 0, maxX: 10, minZ: 0, maxZ: 10, h: 5, x: 5, z: 5, w: 10, d: 10 };

test('collide pushes a character out along the shallowest axis', () => {
  const p = { x: 0.2, y: 0, z: 5 };
  const floor = geo.collide(p, [box]);
  assert.equal(floor, 0);
  assert.ok(Math.abs(p.x - -0.45) < 1e-9);
  assert.equal(p.z, 5);
});

test('collide lets a character stand on a roof', () => {
  const p = { x: 5, y: 4.6, z: 5 };
  assert.equal(geo.collide(p, [box]), 5);
  assert.equal(p.x, 5);
});

test('segment vs building box', () => {
  assert.ok(Math.abs(geo.segBox([-10, 1, 5], [10, 1, 5], box) - 0.5) < 1e-9);
  assert.equal(geo.segBox([-10, 6, 5], [10, 6, 5], box), Infinity); // over the roof
  assert.equal(geo.segBuildings([-10, 1, 20], [10, 1, 20], [box]), Infinity);
});

test('bullet vs character capsule', () => {
  const target = { x: 0, y: 0, z: -10 };
  assert.ok(geo.capsuleHit([0, 1.4, 0], [0, 1.4, -20], target) < 1);
  assert.equal(geo.capsuleHit([2, 1.4, 0], [2, 1.4, -20], target), Infinity);  // misses to the side
  assert.equal(geo.capsuleHit([0, 3.2, 0], [0, 3.2, -20], target), Infinity);  // over the head
  assert.ok(geo.capsuleHit([0.45, 1.4, 0], [0.45, 1.4, -20], target) < 1);   // grazes the radius
});

test('yaw convention: yaw 0 faces −Z', () => {
  assert.ok(Math.abs(geo.yawTo(0, -1)) < 1e-9);
  assert.ok(Math.abs(geo.yawTo(-1, 0) - Math.PI / 2) < 1e-9); // facing −X
  assert.ok(Math.abs(geo.wrapAngle(3 * Math.PI) - Math.PI) < 1e-9 || Math.abs(geo.wrapAngle(3 * Math.PI) + Math.PI) < 1e-9);
});
