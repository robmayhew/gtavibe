# Content

Each contribution lives in its own folder, so people can work in parallel without merge conflicts:

```
content/
  map.txt                         (shared: where buildings go)
  characters/<your-name>/index.js
  buildings/<your-name>/index.js
  scenes/<your-name>/index.js
  vehicles/<your-name>/index.js
```

When the game starts, `server.js` scans these folders and lists every `index.js` in `/content/manifest.json`. The client then loads each module. To add something, create a new folder: you don't have to register it anywhere. Folders whose names start with `_` or `.` are skipped, so you can use `_wip` folders for drafts.

Each module has a default export with an `id` and a `create(THREE, options)` function. `THREE` is the [three.js](https://threejs.org/docs/) library, passed in so your module doesn't need its own import. If a module throws an error, the game logs it to the browser console and uses a plain fallback instead, so one broken module won't stop the game from loading.

## Characters

```js
export default {
  id: 'my-character',
  appliesTo: ['player', 'thug', 'guard', 'civilian'], // which roles may use this model
  create(THREE, { kind, type, color, name }) {
    // kind: 'player' | 'npc'; type: 'player' | 'thug' | 'guard' | 'civilian'
    const object = new THREE.Group();
    // ... build the model
    return {
      object,
      update({ anim, dt, time, alive }) {
        // anim: 0 idle, 1 walking, 2 running
      },
    };
  },
};
```

- Face **−Z**, stand on `y = 0`, and aim for about 2–2.5 units tall. The hitbox is a capsule from `y 0.45` to `y 2.05` with radius 0.5.
- The game positions and rotates `object`, and tips it over when the character dies. Only animate the parts inside it.
- When several characters apply to a role, each player or NPC gets one of them, chosen from a hash of its name or id.

## Buildings

```js
export default {
  id: 'my-building',
  create(THREE, b) {
    // b: { x, z, w, d, h, minX, maxX, minZ, maxZ, hue, sat, light, style, col, row, index, instanceId }
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(b.w, b.h, b.d), new THREE.MeshLambertMaterial());
    mesh.position.set(b.x, b.h / 2, b.z);
    return mesh; // or { object: mesh }
  },
};
```

- Where buildings go, and how big they are, is set in `content/map.txt` (see the main README). Your module only decides how a building **looks**. To put your style on the map, add a legend line that uses your folder name, then put its symbol on some lots.
- **Keep the walls on the footprint** (`w × d`, centered on `x, z`) and the roof at height `h`. Collision and bullets use that box whatever you draw, so a building that looks bigger or smaller than its box will confuse players.
- You can add details such as roof clutter, signs or awnings, but they're cosmetic only.
- If the map names a style that isn't installed, the lot uses one that is.

## Vehicles

```js
export default {
  id: 'my-car',            // keep it stable: it's how other players' clients know which car you're driving
  name: 'My car',          // shown in "F: drive the …"
  stats: { maxSpeed: 36, accel: 15, turn: 1.9, length: 4.4, width: 1.9, height: 1.5, hp: 150 },
  colors: ['#b3202a', '#1f4e9c'], // optional paint colors for parked cars
  create(THREE, { color }) {
    const object = new THREE.Group();
    // ... body, windows, wheels
    return {
      object,
      update({ dt, speed, steer }) {
        // spin wheels by speed / radius * dt, turn front wheels by steer (−1..1)
      },
    };
  },
};
```

- Face **−Z**, sit on `y = 0`, and match `length`, `width` and `height` (to the roof). The game uses that box for collision and bullets.
- `hp` is how much shooting the car takes before it blows up. A pistol bullet does 25 and a rifle bullet 15.
- `maxSpeed` is in units per second (×3.6 for km/h). It's capped at 55, because the server limits how far a player can move per update.
- Other stats you can set: `reverseSpeed` (default 8) and `brake` (default 30).

## Scenes

```js
export default {
  id: 'my-scene',
  create(THREE, { instanceId, buildings, random }) {
    // random(): a seeded random number generator, the same for everyone in this instance
    const group = new THREE.Group();
    // ... add props, decorations, lights
    return {
      object: group,
      update(dt, time) { /* optional, runs every frame */ },
    };
  },
};
```

Scenes are cosmetic: they don't collide or block bullets. Keep them off the roads (8-unit strips along every multiple of 60) and outside building footprints.

## Testing your content

Run `npm start` and open http://localhost:3000. The lobby footer shows how many content modules loaded and whether any failed. You can inspect loaded content from the browser console with `vibe.content`.
