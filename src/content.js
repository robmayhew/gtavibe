// Loads community content (characters, buildings, scenes) listed in
// content/manifest.json, which server.js builds by scanning content/*/.
// See content/README.md for how to write a content module.

import * as THREE from 'three';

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

export function hashString(s) {
  let h = 2166136261;
  for (const ch of String(s)) {
    h ^= ch.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Deterministic choice from a list, so everyone with the same content sees the same thing. */
export function pick(list, key) {
  return list[hashString(key) % list.length];
}

/** Returns an Object3D from whatever a content module's create() returned. */
export function asObject(result) {
  if (!result) return null;
  return result.isObject3D ? result : result.object ?? null;
}

export async function loadContent() {
  const out = { characters: [], buildings: [], scenes: [], errors: [] };
  let manifest = null;
  try {
    const res = await fetch('content/manifest.json', { cache: 'no-store' });
    if (res.ok) manifest = await res.json();
  } catch {
    // no manifest: fall back to built-ins
  }

  if (manifest) {
    for (const kind of ['characters', 'buildings', 'scenes']) {
      for (const path of manifest[kind] ?? []) {
        try {
          const mod = await import(new URL(`../${path}`, import.meta.url).href);
          const def = mod.default;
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

  if (!out.characters.length) out.characters.push(fallbackCharacter);
  if (!out.buildings.length) out.buildings.push(fallbackBuilding);
  return out;
}

export { THREE };
