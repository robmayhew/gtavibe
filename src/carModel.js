// A car in the scene: a model from content/vehicles, positioned on the ground.

import * as THREE from 'three';
import { asObject, fallbackVehicle } from './content.js';

export class CarModel {
  constructor(mod, color) {
    this.object = new THREE.Group();
    let made;
    try {
      made = mod.create(THREE, { color });
    } catch (e) {
      console.error(`vehicle "${mod.id}" failed`, e);
      made = fallbackVehicle.create(THREE, { color });
    }
    this.object.add(asObject(made) ?? asObject(fallbackVehicle.create(THREE, { color })));
    this.animate = typeof made?.update === 'function' ? made.update : null;
  }

  setPose(x, z, heading) {
    this.object.position.set(x, 0, z);
    this.object.rotation.y = heading;
  }

  update(dt, speed, steer) {
    if (!this.animate) return;
    try {
      this.animate({ dt, speed, steer });
    } catch (e) {
      console.error(e);
      this.animate = null;
    }
  }
}
