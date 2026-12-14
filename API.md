# Vibe World Server API

How to connect a client to the Vibe World server and what to send and receive. Use this document to write a new client in any language. A client only needs a WebSocket library and JSON.

This is a reference copy of the API documentation from the separate server repository. The reference browser client is served by the server at `/`. When this document and the server disagree, the server is authoritative.

---

## 1. Connecting

| | Production | Local dev |
|---|---|---|
| WebSocket (game) | `wss://gtavibeserver.cl1p.net/ws` | `ws://localhost:8080/ws` |
| HTTP base | `https://gtavibeserver.cl1p.net` | `http://localhost:8080` |

- **No authentication.** Anyone who can reach the server can connect. Your player name is whatever you send when you join.
- **One WebSocket per player.** Each connection is one player. To play two characters, open two connections.
- **All game traffic** is JSON text frames on `/ws`. The server ignores binary frames.
- **Keepalive:** the server sends a WebSocket ping every 15 s and closes connections idle for 60 s. Browsers and most libraries answer pings automatically; if yours doesn't, reply with pong frames. Sending `state` messages regularly also keeps the connection alive.
- **TLS:** production is behind Caddy with a Let's Encrypt certificate, so a standard TLS stack works. Plain `ws://` to the production domain on port 80 is redirected and will fail, so always use `wss://` there.

### HTTP endpoints

CORS is open (`Access-Control-Allow-Origin: *`), so a page served from anywhere, including `file://`, can call these.

| Method | Path | Returns |
|---|---|---|
| `GET` | `/health` | `ok` (text). Useful for ping measurement. |
| `GET` | `/api/instances` | JSON array of instance summaries (same shape as the `instances` message below). |
| `GET` | `/` | The reference browser client. |

---

## 2. Message format

Every message in both directions is a JSON object with a string field `t` (type):

```json
{ "t": "chat", "text": "hello" }
```

- The server ignores unknown types, malformed JSON, and messages from a player in the wrong state (for example `state` while not in an instance). There is **no error reply** for most invalid messages; they are silently dropped. Explicit errors are listed in [§7](#7-errors).
- The maximum message size is 32 KB.
- Vectors are `[x, y, z]` arrays of numbers. The server rounds positions to 2 decimal places in what it sends.
- References to "who did it" use a two-element array `[kind, id]`, where kind is `"p"` (player) or `"n"` (NPC). For example: `["p", 3]`, `["n", 12]`.

---

## 3. Coordinates and the world

- **Units:** about 1 unit = 1 meter. **Y is up.** The ground is the plane `y = 0`.
- **World bounds:** the server clamps x and z to `[-500, 500]`. Player y is clamped to `[-10, 200]`, NPC y to `[0, 200]`.
- **Positions are feet positions.** A character's `p` is the point on the ground under it.
- **Yaw `r`:** radians around +Y. Yaw `0` faces **−Z**.
  - forward = `(-sin(yaw), 0, -cos(yaw))`
  - right = `(cos(yaw), 0, -sin(yaw))`
  - Yaw for a movement direction `(dx, dz)` is `atan2(-dx, -dz)`.
- **Anim `a`:** a small integer. The reference client uses `0` = idle, `1` = walking, `2` = running. Any value is relayed as-is.
- **Character body (hitbox):** a vertical capsule around the feet position. Its axis runs from `y + 0.45` to `y + 2.05` with radius `0.5`. Shooters use this for bullet hit tests. Characters collide with buildings as a circle of radius `0.45`.
- **Eye / muzzle height:** shots should originate about `y + 1.4` above the shooter's feet. The server requires the origin to be within 6 units of `(x, y + 1.4, z)`.
- **City:** each instance has a city of box-shaped buildings generated deterministically from the instance `id`. The server does **not** know about buildings. Clients use them for movement collision and to stop bullets, so any client that does either **must** generate the same city. The algorithm is in [Appendix A](#appendix-a-city-generation). Roads are cosmetic.

---

## 4. Session flow

```
connect ──► server sends `instances` (lobby)
   │
   ├─ send `join` / `create` ──► server sends `welcome` ──► in instance
   │                                                    │
   │      in instance: send `state` @ ~20 Hz, receive `snap` @ 20 Hz, plus events
   │                                                    │
   ├─◄──────── send `leave` (server replies `instances`) ┘
   │
disconnect (server removes you from your instance)
```

- While you're in the lobby (connected but in no instance), the server pushes a fresh `instances` list whenever player counts, hosts or NPC counts change.
- Sending `join` for a different instance while already in one moves you: you leave the old one and get a new `welcome`. Sending `join` for the instance you're already in does nothing (no new `welcome`).
- Rejoining (including after `leave`) resets your health and spawn position.

### Roles

Every connection is a **player**. In each instance, at most one player is also the **host**:

- The host is a normal player (can move, shoot and die).
- The host is responsible for **running the NPC AI** and streaming it to the server ([§6.3](#63-host-only-messages)).
- The server owns NPC health. The host only moves NPCs and reports their shots.
- When the host leaves or disconnects, the host slot becomes empty and **NPCs freeze** where they are. Any player in the instance can then send `claimHost` to take over. The new host receives the current NPCs (from `welcome`, or as tracked from `npcAdd` and `snap`) and resumes simulating them.

---

## 5. Server → client messages

### `instances`: lobby list
Sent on connect, after `leave`, and whenever the list changes while you're in the lobby.
```json
{ "t": "instances", "list": [
  { "id": "docks", "name": "Docks", "players": 3, "max": 32, "host": "Rob", "npcs": 5 }
] }
```
`host` is the host's name, or `null` if the slot is empty. `npcs` includes dead NPCs that haven't been removed yet.

### `welcome`: you joined an instance
```json
{ "t": "welcome",
  "id": 7,
  "instance": { "id": "docks", "name": "Docks" },
  "hostId": 3,
  "players": [ { "id": 7, "name": "Rob", "color": "#ff8800", "p": [1.2, 0, -4.5], "r": 0, "hp": 100, "alive": true }, ... ],
  "npcs":    [ { "id": 12, "type": "thug", "p": [30, 0, 41], "r": 1.57, "hp": 60, "max": 60 }, ... ] }
```
- `id` is **your player id** for this connection. You also appear in `players`, which includes your spawn position.
- `hostId` is `null` if there's no host. If it equals your `id`, you are the host.
- An NPC with `hp: 0` is a corpse waiting to be removed.

### `join` / `leave`: other players
```json
{ "t": "join", "player": { "id": 9, "name": "Ana", "color": "#33aaff", "p": [0,0,0], "r": 0, "hp": 100, "alive": true } }
{ "t": "leave", "id": 9 }
```
These are not sent about yourself.

### `host`: the host changed
```json
{ "t": "host", "id": 9, "name": "Ana" }
{ "t": "host", "id": null, "name": null }
```
Sent to everyone in the instance, including the new host when they claimed it with `claimHost`. When a player joins with `role: "host"`, the others get `join` followed by `host`, and the joiner only sees it in `welcome.hostId`.

### `snap`: world snapshot (20 per second)
```json
{ "t": "snap", "time": 1797187859098,
  "players": [[7, 1.2, 0, -4.5, 0.31, 1], ...],
  "npcs":    [[12, 30.0, 0, 41.0, 1.57, 2], ...] }
```
- Each row is `[id, x, y, z, yaw, anim]`. `time` is server epoch milliseconds.
- `players` **includes you**, at the position the server accepted (it may lag or be clamped, see `state`).
- Dead characters stay in the arrays at their death position. Track `alive` from `die` and `respawn` events.
- **Snapshots can be dropped** for a client that isn't reading fast enough, so don't rely on getting every one. For smooth motion, render other characters about 100 ms in the past and interpolate between snapshots.

### `shot`: someone fired (for visuals and sound)
```json
{ "t": "shot", "by": ["p", 9], "w": "rifle", "o": [1.0, 1.45, -3.2], "d": [0.0, 0.01, -1.0] }
{ "t": "shot", "by": ["n", 12],             "o": [...], "d": [...] }
```
- `o` is the origin and `d` the normalized direction. `w` is only present for player shots.
- **Player shots are not echoed to the shooter**, because you already drew your own bullet. NPC shots are sent to everyone, including the host.
- These are cosmetic. Hits come only from `dmg` messages.

### `dmg`: something took damage
```json
{ "t": "dmg", "k": "n", "id": 12, "hp": 45, "by": ["p", 7] }
```
`k`/`id` identify the target (`"p"` player, `"n"` NPC). `hp` is the target's **new** health.

### `die`: something died
```json
{ "t": "die", "k": "p", "id": 7, "by": ["n", 12] }
```
- A dead player can't move or shoot, and the server ignores their `state`, `shoot` and `hit` messages. A `respawn` follows after 3 s.
- A dead NPC is removed with `npcRemove` 5 s later.

### `respawn`: a player came back
```json
{ "t": "respawn", "id": 7, "p": [3.1, 0, -6.0], "hp": 100 }
```
If it's you, **teleport to `p`**: the server has already moved you there.

### `npcAdd` / `npcRemove`
```json
{ "t": "npcAdd", "npc": { "id": 12, "type": "guard", "p": [30, 0, 41], "r": 0, "hp": 120, "max": 120 } }
{ "t": "npcRemove", "id": 12 }
```

### `chat`
```json
{ "t": "chat", "id": 7, "name": "Rob", "text": "hello" }
```
Sent to everyone in the instance, **including the sender**.

### `error`
```json
{ "t": "error", "message": "Instance is full" }
```
See [§7](#7-errors).

---

## 6. Client → server messages

### 6.1 Lobby

#### `list`
```json
{ "t": "list" }
```
The server replies with `instances`.

#### `join`
```json
{ "t": "join", "instance": "docks", "name": "Rob", "color": "#ff8800", "role": "player" }
```
| Field | |
|---|---|
| `instance` | Instance **id** (from `instances`). |
| `name` | Optional. Control characters are stripped, trimmed, and cut to 16 chars. If empty, it keeps the previous name or defaults to `Player<id>`. |
| `color` | Optional. Must be `#rrggbb`; otherwise a random color is kept. |
| `role` | `"player"` (default) or `"host"`. Joining as host fails with an error if the instance already has one. |

On success the server sends `welcome`.

#### `create`
```json
{ "t": "create", "instanceName": "Friday Night", "name": "Rob", "color": "#ff8800", "role": "host" }
```
- Creates a player-made instance and joins it. If one with the same id already exists, it joins that instead.
- The id is a slug of the name: lowercase, with runs of non-alphanumerics turned into `-`. For example, `"Friday Night!"` becomes `friday-night`.
- Instance names are cut to 24 chars.
- Player-made instances are deleted when their last player leaves.
- There's a server-wide limit of 50 instances, and the server can disable creation entirely (`ALLOW_CREATE=0`).

### 6.2 In an instance

#### `state`: your position (send about 20 times a second)
```json
{ "t": "state", "p": [1.2, 0, -4.5], "r": 0.31, "a": 1 }
```
- **Your client decides where you are**, within limits:
  - The server clamps how far you can move per message to `60 × seconds since your last state + 1` units. The time used is capped at 0.5 s.
  - Positions are clamped to the world bounds.
- If you teleport, the server moves you only part of the way. Your `snap` entry shows where the server actually has you.
- Ignored while dead.

#### `shoot`: you fired a shot
```json
{ "t": "shoot", "w": "rifle", "o": [1.0, 1.45, -3.2], "d": [0.0, 0.01, -1.0] }
```
- `w` is `"pistol"` or `"rifle"` ([§8](#8-game-rules)).
- `o` (origin) must be within 6 units of your server position + 1.4 up.
- `d` is a direction. The server normalizes it, and rejects it if it's zero.
- If the shot comes sooner than `0.75 × the weapon's interval` after your previous accepted shot, it's dropped. Ammo and reloading are the **client's** job.
- An accepted shot is relayed to the others as `shot`, and is recorded so that **one** later `hit` can claim it.

#### `hit`: your bullet hit someone
```json
{ "t": "hit", "k": "n", "id": 12 }
```
- **The shooter decides hits.** Your client simulates its own bullet ([§8](#8-game-rules)) against buildings and the characters it currently sees, then reports the first character it hits.
- The server accepts the hit only if all of these hold:
  - you have an unclaimed accepted shot from the last 3 s (each `hit` uses up your oldest such shot),
  - the target exists, is alive, and isn't you,
  - the distance from you to the target is no more than the weapon range + 15.
- Damage comes from the server's weapon table, never from the client. The result is broadcast as `dmg`, plus `die` if the hit was fatal.
- Players can shoot players (PvP is on).

#### `claimHost`
```json
{ "t": "claimHost" }
```
Become host if the slot is empty. On success everyone gets `host`; otherwise you get an error.

#### `chat`
```json
{ "t": "chat", "text": "hello" }
```
Messages are cut to 200 chars. You can send at most one every 300 ms; extras are dropped.

#### `leave`
```json
{ "t": "leave" }
```
Go back to the lobby. The server replies with `instances`.

### 6.3 Host-only messages

The server ignores these unless you are the current host of your instance.

#### `npcSpawn`
```json
{ "t": "npcSpawn", "type": "thug", "p": [30, 0, 41], "r": 3.14 }
```
- `type` is `thug`, `guard` or `civilian`.
- `p` is optional and defaults to your position. `r` is optional.
- There's a limit of 40 NPCs per instance, counting corpses.
- The server assigns the id and broadcasts `npcAdd` to everyone, including you. **Start simulating the NPC when you receive `npcAdd`.**

#### `npcRemove` / `npcClear`
```json
{ "t": "npcRemove", "id": 12 }
{ "t": "npcClear" }
```
Each removed NPC is broadcast as `npcRemove`.

#### `npc`: NPC simulation batch (send about 20 times a second)
```json
{ "t": "npc",
  "s": [[12, 30.5, 0, 40.2, 1.57, 2], ...],
  "f": [[12, 30.9, 1.45, 39.8, -0.71, -0.02, -0.70], ...],
  "h": [[12, 7], ...] }
```
| Field | Row format | Meaning |
|---|---|---|
| `s` | `[npcId, x, y, z, yaw, anim]` | Current NPC states. Rows for dead or unknown NPCs are ignored. |
| `f` | `[npcId, ox, oy, oz, dx, dy, dz]` | Shots fired this tick. Each must come from an armed, living NPC, within 6 units of its position + 1.4 up, and respect its fire interval × 0.75. Accepted shots go to everyone as `shot`. |
| `h` | `[npcId, playerId]` | NPC bullets that hit a player. Each uses up one of that NPC's accepted shots from the last 3 s. The target must be alive and within NPC range + 15. The result is broadcast as `dmg` / `die`. |

- All three arrays are optional, but send one batch per tick rather than separate messages, to stay under the rate limit.
- The server applies `s` before `f`, so a shot can come from the position sent in the same batch.
- **The host should feed its AI from events.** It needs `snap` for player positions; `die`/`respawn` for who's alive; `dmg`/`die` with `k: "n"` for NPC health, death and who attacked them; and `shot` for gunfire nearby.

---

## 7. Errors

The server sends `{ "t": "error", "message": ... }` for these. Everything else invalid is dropped silently.

| Message | Cause |
|---|---|
| `No such instance` | `join` with an unknown id |
| `Instance is full` | The instance already has `MAX_PLAYERS` players (default 32) |
| `<name> is already hosting <instance>` | `join` / `create` with `role: "host"` when a host exists |
| `<name> is already the host` | `claimHost` when a host exists |
| `Instance name required` | `create` with an empty `instanceName` |
| `Too many instances` | 50 instances already exist |
| `Creating instances is disabled` | The server runs with `ALLOW_CREATE=0` |
| `NPC limit reached (40)` | `npcSpawn` at the cap |

---

## 8. Game rules

The server enforces the damage, health and timing values. The rest are client conventions that every client should share so the game feels consistent. **Bullets fly at 220 units/s** as projectiles. Simulate each frame as a line segment from the previous to the new position, and stop at the first building, the ground (`y < 0`), or a character capsule.

| | Value |
|---|---|
| Player max HP | 100 |
| Respawn delay | 3 s (random spot within ±10 of the origin) |
| Dead NPC removed after | 5 s |
| Snapshot rate | 20 Hz (`TICK_RATE`) |
| Max players per instance | 32 (`MAX_PLAYERS`) |
| Max NPCs per instance | 40 |

### Weapons (players)

| `w` | Damage | Fire interval | Range | Magazine* | Reload* | Auto* | Spread* |
|---|---|---|---|---|---|---|---|
| `pistol` | 25 | 300 ms | 250 | 12 | 1.2 s | no | 0.006 |
| `rifle` | 15 | 110 ms | 250 | 30 | 2.0 s | yes | 0.018 |

\* Client-side only: the server doesn't track ammo. Spread is a uniform random offset of ±spread added to each axis of the unit direction, which is then re-normalized.

### NPC types

| `type` | HP | Damage/hit | Fire interval | Bullet range | Armed | Client AI hints* |
|---|---|---|---|---|---|---|
| `thug` | 60 | 8 | 700 ms | 60 | yes | walk 3, run 7.5, sight 55, engage ≤35, spread 0.025 |
| `guard` | 120 | 14 | 1000 ms | 90 | yes | walk 2.5, run 6, sight 75, engage ≤55, spread 0.015 |
| `civilian` | 30 | n/a | n/a | n/a | no | walk 1.8, flee 8 |

\* What the reference host AI does. A new host client may implement its own AI, as long as it respects the server's interval and range checks.

---

## 9. Rate limits

- **Messages:** each connection has a bucket of 60 messages that refills at 90 per second. Messages that arrive with the bucket empty are **silently dropped**. A normal client (20 `state`/s plus shots and chat) and a host (also 20 `npc`/s) both fit comfortably.
- **Size:** 32 KB per message.
- **Slow readers:** if more than 64 outgoing messages are queued for you, `snap` messages are skipped until you catch up. Event messages are never skipped.

---

## 10. Minimal client example (JavaScript)

This works in Node 22+ (which has a built-in `WebSocket`) and in browsers. It joins an instance, walks in a circle, and prints chat and combat events.

```js
const ws = new WebSocket("wss://gtavibeserver.cl1p.net/ws");
const send = (m) => ws.send(JSON.stringify(m));
let myId = null;
let pos = [0, 0, 0];

ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  switch (m.t) {
    case "instances":
      if (myId === null) send({ t: "join", instance: m.list[0].id, name: "Bot", role: "player" });
      break;
    case "welcome":
      myId = m.id;
      pos = m.players.find((p) => p.id === myId).p;
      console.log(`joined ${m.instance.name} as #${myId}; host=${m.hostId}`);
      break;
    case "respawn":
      if (m.id === myId) pos = m.p;
      break;
    case "chat": console.log(`${m.name}: ${m.text}`); break;
    case "dmg":  console.log(`${m.k}${m.id} hp=${m.hp} (by ${m.by.join("")})`); break;
    case "die":  console.log(`${m.k}${m.id} died (by ${m.by.join("")})`); break;
    case "error": console.error("server:", m.message); break;
  }
};

// walk in a circle, 20 updates per second
let angle = 0;
setInterval(() => {
  if (myId === null) return;
  angle += 0.02;
  pos = [Math.cos(angle) * 10, 0, Math.sin(angle) * 10];
  send({ t: "state", p: pos, r: -angle, a: 1 });
}, 50);
```

### Checklist for a full client

1. Connect, show `instances`, and let the user pick an instance and a role.
2. On `welcome`, generate the city from `instance.id` ([Appendix A](#appendix-a-city-generation)), spawn yourself at your `players` entry, and create the other players and the NPCs.
3. Every frame: move yourself with collision against buildings ([Appendix B](#appendix-b-reference-geometry)), and render others interpolated from `snap`.
4. About 20 times a second, send `state`.
5. To fire: send `shoot`, simulate the bullet locally, and on the first character hit send `hit`. Draw other people's bullets from `shot`.
6. Apply `dmg`, `die` and `respawn` exactly as the server says; never apply damage locally.
7. As host: run the NPC AI and send one `npc` batch per tick. Start or stop the AI when `host` / `welcome.hostId` makes you host or not.

---

## Appendix A: City generation

All clients must produce the same buildings for an instance id. Seed with the instance **id** (for example `docks`, not `Docks`). The integer arithmetic is 32-bit and must match JavaScript's `| 0`, `>>>` and `Math.imul` exactly.

```js
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function cityLayout(instanceId) {
  let seed = 0;
  for (const ch of instanceId) seed = (seed * 31 + ch.charCodeAt(0)) | 0;
  const rand = mulberry32(seed);
  const buildings = [];
  for (let bx = -4; bx < 4; bx++) {
    for (let bz = -4; bz < 4; bz++) {
      if (bx === 0 && bz === 0) continue;            // spawn block (x 0..60, z 0..60) stays open
      const cx = bx * 60 + 30, cz = bz * 60 + 30;
      const n = 1 + Math.floor(rand() * 4);
      for (let i = 0; i < n; i++) {
        const w = 8 + rand() * 16, d = 8 + rand() * 16;
        const h = Math.max(4, 6 + rand() * (40 - Math.hypot(bx, bz) * 4));
        const x = cx + (rand() - 0.5) * (48 - w), z = cz + (rand() - 0.5) * (48 - d);
        const hue = 0.55 + rand() * 0.15, sat = 0.1 + rand() * 0.2, light = 0.35 + rand() * 0.35; // color (HSL); must still be drawn to keep the sequence aligned
        buildings.push({ x, z, w, d, h, minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, hue, sat, light });
      }
    }
  }
  return buildings; // axis-aligned boxes from y=0 to y=h, centered at (x, z), size w × d
}
```

The order of `rand()` calls matters, including the three color draws, so keep it exactly as written. Roads (cosmetic) are 8-unit-wide strips along every multiple of 60 on both axes.

## Appendix B: Reference geometry

These are the routines the reference client uses. Matching them keeps hits fair between clients.

- **Building collision:** a character is a circle of radius 0.45. If it overlaps a building's footprint and its feet are below `h - 0.5`, push it out along the axis of least penetration. If its feet are at or above `h - 0.5`, it's standing on the roof (floor = `h`). Gravity is 25 units/s², jump speed 9, walk 7, sprint 16.
- **Bullet vs building:** a slab test of the segment against the box `[minX,maxX] × [0,h] × [minZ,maxZ]`.
- **Bullet vs character:** the closest distance between the bullet segment and the capsule axis (from `(x, y+0.45, z)` to `(x, y+2.05, z)`) is ≤ 0.5.
- **Line of sight (NPC AI):** a segment from eye `y + 1.6` to target chest `y + 1.3` that hits no building.
