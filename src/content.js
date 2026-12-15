// Loads community content (characters, buildings, scenes, vehicles) listed in
// content/manifest.json, which server.js builds by scanning content/*/.
// See content/README.md for how to write a content module.

import * as THREE from 'three';
import { parseMap } from './cityMap.js';

export const fallbackCharacter = {
  id: 'fallback',
  create(THREE, { color }) {
    const mesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.45, 1.1, 4, 8),
      new THREE.MeshLambertMaterial({ color: color ?? '#cccccc' }),
    );
    mesh.position.y = 1.0;
    return { object: mesh };
  },
};

export const fallbackVehicle = {
  id: 'fallback',
  stats: {},
  create(THREE, { color }) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.3, 4.4), new THREE.MeshLambertMaterial({ color: color ?? '#888888' }));
    mesh.position.y = 0.85;
    return mesh;
  },
};

export const fallbackBuilding = {
  id: 'fallback',
  create(THREE, b) {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(b.w, b.h, b.d),
      new THREE.MeshLambertMaterial({ color: new THREE.Color().setHSL(b.hue, b.sat, b.light) }),
    );
    mesh.position.set(b.x, b.h / 2, b.z);
    return mesh;
  },
};

export { hashString, pick } from './util.js';

/** Returns an Object3D from whatever a content module's create() returned. */
export function asObject(result) {
  if (!result) return null;
  return result.isObject3D ? result : result.object ?? null;
}

export async function loadContent() {
  const out = { characters: [], buildings: [], scenes: [], vehicles: [], npcs: [], map: { legend: new Map(), grid: [] }, errors: [] };
  let manifest = null;
  try {
    const res = await fetch('content/manifest.json', { cache: 'no-store' });
    if (res.ok) manifest = await res.json();
  } catch {
    // no manifest: fall back to built-ins
  }

  if (manifest) {
    for (const kind of ['characters', 'buildings', 'scenes', 'vehicles', 'npcs']) {
      for (const path of manifest[kind] ?? []) {
        try {
          const mod = await import(new URL(`../${path}`, import.meta.url).href);
          const def = mod.default;
          if (kind === 'npcs') {
            // scripted characters: no create(), but a server type for health and weapons
            if (!def?.id) throw new Error('an NPC needs an id');
            if (!['thug', 'guard', 'civilian'].includes(def.type)) throw new Error('type must be "thug", "guard" or "civilian"');
            out.npcs.push(def);
            continue;
          }
          if (!def || typeof def.create !== 'function') throw new Error('default export needs a create() function');
          out[kind].push({ ...def, id: def.id ?? path });
        } catch (e) {
          console.error(`Failed to load ${path}`, e);
          out.errors.push(`${path}: ${e.message}`);
        }
      }
    }
  } else {
    out.errors.push('content/manifest.json not found (start the game with "npm start")');
  }

  try {
    const res = await fetch('content/map.txt', { cache: 'no-store' });
    if (!res.ok) throw new Error('content/map.txt not found');
    out.map = parseMap(await res.text());
  } catch (e) {
    console.error(e);
    out.errors.push(`${e.message} (the city will be empty)`);
  }

  if (!out.characters.length) out.characters.push(fallbackCharacter);
  if (!out.buildings.length) out.buildings.push(fallbackBuilding);
  if (!out.vehicles.length) out.vehicles.push(fallbackVehicle);
  return out;
}

export { THREE };
