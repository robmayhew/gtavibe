// The 3D scene: sky, ground, lights, and the per-instance level
// (buildings and scene content from the content folders).

import * as THREE from 'three';
import { mulberry32 } from './city.js';
import { mapBuildings } from './cityMap.js';
import { pick, asObject, hashString, fallbackBuilding } from './content.js';

const SKY = 0xa9cde8;

export class World {
  constructor() {
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(SKY);
    this.scene.fog = new THREE.Fog(SKY, 140, 460);

    this.camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 1200);

    this.scene.add(new THREE.HemisphereLight(0xe8f2ff, 0x50584a, 1.6));
    const sun = new THREE.DirectionalLight(0xfff3dd, 2.2);
    sun.position.set(120, 220, 80);
    this.scene.add(sun);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1000, 1000),
      new THREE.MeshLambertMaterial({ color: 0x6f7468 }),
    );
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);

    this.level = new THREE.Group();
    this.scene.add(this.level);
    this.updaters = [];
    this.buildings = [];
  }

  /** Builds the city from content/map.txt. Returns the collision boxes. */
  build(instanceId, content) {
    this.clear();
    const buildings = mapBuildings(content.map);
    const styles = new Map(content.buildings.map((m) => [m.id, m]));

    buildings.forEach((b, i) => {
      // a style that isn't installed falls back to one that is
      const mod = styles.get(b.style) ?? pick(content.buildings, `${b.col},${b.row}`);
      let obj;
      try {
        // pass a copy so content can't change the collision data
        obj = asObject(mod.create(THREE, { ...b, index: i, instanceId }));
      } catch (e) {
        console.error(`building "${mod.id}" failed`, e);
        obj = asObject(fallbackBuilding.create(THREE, b));
      }
      if (obj) this.level.add(obj);
    });

    for (const mod of content.scenes) {
      try {
        const random = mulberry32(hashString(`${instanceId}:${mod.id}`));
        const result = mod.create(THREE, { instanceId, buildings: buildings.map((b) => ({ ...b })), random });
        const obj = asObject(result);
        if (obj) this.level.add(obj);
        if (typeof result?.update === 'function') this.updaters.push(result.update);
      } catch (e) {
        console.error(`scene "${mod.id}" failed`, e);
      }
    }

    this.buildings = buildings;
    return buildings;
  }

  update(dt, time) {
    for (const fn of this.updaters) {
      try {
        fn(dt, time);
      } catch (e) {
        console.error(e);
        this.updaters = this.updaters.filter((f) => f !== fn);
      }
    }
  }

  clear() {
    this.level.traverse((o) => {
      o.geometry?.dispose();
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        m.map?.dispose();
        m.dispose();
      }
    });
    this.level.clear();
    this.updaters = [];
    this.buildings = [];
  }
}
