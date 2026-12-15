# Content

Each contribution lives in its own folder, so people can work in parallel without merge conflicts:

```
content/
  map.txt                         (shared: where buildings go)
  characters/<your-name>/index.js
  buildings/<your-name>/index.js
  scenes/<your-name>/index.js
  vehicles/<your-name>/index.js
  npcs/<your-name>/index.js       (characters with their own behavior)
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

## NPCs

An NPC module makes a character with its own look and behavior: where it appears, where it walks, and what it does when something happens. Look at `npcs/mail-carrier` and `npcs/bouncer` for working examples.

```js
export default {
  id: 'mail-carrier',      // keep it stable: other clients use it to recognize the NPC
  name: 'Mail carrier',    // shown on the name tag and in chat
  type: 'civilian',        // 'thug', 'guard' or 'civilian': health, gun and damage come from the server
  model: 'blocky',         // optional: a folder in content/characters
  color: '#2b4c9c',        // optional
  spawn: [[6, 6]],         // optional: [x, z] or [x, z, facing] points where the host keeps one alive
  respawn: 30,             // seconds after it dies (default 60; false = never)
  walk: 2, run: 7,         // optional speeds (max 16)
  nearRadius: 5,           // how close a player gets before playerNear fires (default 6)

  // What it does when nothing else is going on. It starts again when it finishes.
  async routine(npc) {
    await npc.moveTo(6, 6);
    await npc.wait(2000);
    await npc.moveTo(54, 6);
  },

  on: {
    playerNear(npc, { player }) { npc.say(`Morning, ${player.name}!`); },
    damaged(npc, { by }) { npc.flee(by); },
  },
};
```

**Commands** give the NPC something to do. Each one replaces what it was doing and returns a promise:

| Command | What it does | Resolves |
|---|---|---|
| `moveTo(x, z, { run })` | Walk (or run) straight to a point. Also takes `[x, z]`. | `true` on arrival |
| `route(points, { run, pause, loop })` | Walk through a list of `[x, z]` points, pausing `pause` ms at each. | `true` at the end |
| `wait(ms)` | Stand still. | `true` |
| `wander(ms)` | Stroll around at random. | `true` |
| `follow(player, { distance })` | Stay near a player. | `false` when they die or leave |
| `attack(player)` | Chase and shoot (thug and guard only; a civilian flees instead). | `true` if they die, `false` if it loses them |
| `flee(from, ms)` | Run away from a point or a player. | `true` |
| `stop()` | Stand still until something else happens. | never |

These don't interrupt anything: `say(text)` (a speech bubble everyone sees), `face(x, z)` (or `face(player)`), `playersNear(radius)`, `player(id)` and `distanceTo(x, z)`. You can also read `npc.x`, `npc.z`, `npc.hp`, `npc.doing` (the current command), and use `npc.memory`, an object for your own state that's kept between routine runs.

**Events** go in `on`. Every handler gets `(npc, event)`:

| Event | When | `event` |
|---|---|---|
| `spawn` | The NPC starts running on the host | `{}` |
| `playerNear` / `playerLeft` | A player comes within `nearRadius` / leaves it | `{ player }` |
| `chat` | A player within 20 units says something | `{ player, text }` |
| `shot` | Gunfire within 45 units | `{ from: {x, z}, by, distance }` |
| `damaged` | It was shot | `{ by, hp }` |
| `runOver` | A car hit it | `{ by }` |
| `died` | It died | `{ by }` |

`player` and `by` look like `{ kind: 'player', id, name, x, z, distance, driving }`. For an NPC, `by` is `{ kind: 'npc', id, type, x, z }`.

How interruptions work:
- When a handler gives a command, the NPC stops what it was doing and does that instead. The routine or handler it interrupted just stops, because its `await` never finishes. Once the NPC has nothing to do, the routine starts again from the top. Use `npc.memory` to pick up where it left off.
- Handlers that only `say` or `face` don't interrupt anything.
- Without a `damaged` or `runOver` handler, a thug or guard fights back and a civilian runs away. Without a `shot` handler, a civilian runs from nearby gunfire.

Things to know:
- NPCs walk in straight lines and sidestep when they bump into a building, but they don't find their way around blocks. Use waypoints along the streets. The pause menu shows your current position, so you can walk somewhere and copy the coordinates.
- Only the **host** runs scripts, and the server only knows the `type`. The host adds the NPC's id to its animation value, so other clients know what it is. `say` is sent as a chat line (`[npc 12] text`) that this client turns into a speech bubble, and other clients show as ordinary chat.
- When the host changes, the new host starts each script fresh: `spawn` fires again and `memory` starts empty.
- The host's pause menu has a button to spawn each NPC in front of you.
- If a script throws an error, it's logged to the browser console and the NPC carries on.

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
