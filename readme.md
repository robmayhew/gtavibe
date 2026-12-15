# GTA-Style Game

A multiplayer, open-world game. Players connect to a shared server and interact with each other on the same map.

## Running the game

You need [Node.js](https://nodejs.org/) 18 or later. There's nothing to install.

```sh
npm start
```

Then open http://localhost:3000. Pick a server (Production, Local, or a custom URL), choose a name and color, and join or create an instance.

| Key | Action |
|---|---|
| WASD / arrows | Move |
| Shift | Sprint |
| Space | Jump |
| Mouse | Look; click to shoot |
| 1 / 2 | Pistol / rifle |
| R | Reload |
| Enter / T | Chat |
| H | Become host (if nobody is hosting) |
| Z / X / C | Host only: spawn a thug / guard / civilian |
| V | Host only: clear NPCs |
| F | Get in / out of a car (W/S drive, A/D steer, Space handbrake) |
| Esc | Release the mouse and open the menu |

Run the tests with `npm test`.

## Collaborative development

The game is meant to be built collaboratively. To avoid merge conflicts, most of the content (buildings, scenes and characters) lives in separate folders, one per contribution:

```
content/
  map.txt       which building stands on which lot
  characters/   models for players and NPCs
  buildings/    building styles
  scenes/       props and decorations (streets, lamps, …)
  vehicles/     cars people can drive
  npcs/         characters with their own routes and behavior
```

These folders are pulled in when the game starts up to assemble the world. See [content/README.md](content/README.md) for how to write a content module.

The engine code is in `src/`:

| File | What it does |
|---|---|
| `main.js` | Lobby and connection |
| `game.js` | Movement, shooting, camera, and the network protocol |
| `npcAI.js`, `npcScript.js` | NPC behavior, and running NPC scripts from `content/npcs` (both run by the host) |
| `vehicles.js`, `carModel.js` | Parked cars, driving and car collision |
| `cityMap.js`, `city.js`, `geometry.js` | Reading the map, and hit tests; these must match every other client |
| `world.js`, `avatar.js`, `content.js` | Scene setup and content loading |
| `hud.js`, `audio.js` | HUD, minimap and sound |

## The map

[content/map.txt](content/map.txt) lays out the city as a 16 × 16 grid of lots (8 × 8 blocks between roads, 2 × 2 lots per block). Each character in the grid is a lot, and the legend at the top says what it means:

```
legend:
T  glass-tower     h=42-62          # skyscraper
h  concrete-block  h=6-10 w=18 d=18 # shops and houses

grid:
   WW W. hh .h  hh h. WW WW
   W. WW h. hh  .h hh W. .W
   ...
```

To place a building, change a character on a lot. To add a new kind of building, add a legend line that points at a style in `content/buildings/` and gives it a height, plus a width and depth if you like. `.` is an empty lot, and the block in the middle is where players spawn, so keep it empty. `npm test` checks the map, and if there's a mistake the error names the line.

Every instance uses this map. Walls and bullets are worked out on each player's computer, so **everyone in a game needs the same version of map.txt**. If people are on different versions, someone can walk or shoot through a wall that someone else can see. The map also replaces the random city in API.md Appendix A, so clients that still use that algorithm, such as the server's reference client, will see different buildings.

## Cars

Cars are parked along the streets, and anyone can walk up and drive one. The server doesn't know about vehicles, so a driver is just a player whose animation value (`a` in `state`) is a car code. The API passes that value through unchanged, so other copies of this game can draw the car. Parked cars are generated from the instance id like the city, so everyone starts with the same ones.

Hit someone fast enough (over about 15 km/h) and they go flying: they tumble through the air, bounce off walls and get back up after a second. Each player's client launches its own character when it sees a car hit it, and the host does the same for NPCs.

While you drive, bullets hit the car, not you. The HUD shows the car's health, which depends on the model. A damaged car smokes, a badly damaged one burns, and at zero it catches fire and blows up a moment later. That throws you and anyone nearby clear and leaves a burnt-out wreck that can't be driven. The driver's client works out the car's damage from the `shot` messages and adds the car's health to the car code, so everyone else sees the smoke and the explosion.

Known limits:
- Being run over or blown up doesn't cost health, because the server only applies damage from bullets.
- A shooter using a client that doesn't know about cars, like the server's reference client, still hits the driver directly.
- Players who join later see the original parked cars, not cars that were moved or wrecked since.
- Parked cars stop bullets but don't take damage, because nobody owns them.
- Clients that don't know the car code show a driver as a walking character.

## Multiplayer API

Multiplayer runs through a remote server API. Anyone with a copy of this repository can join a game as a **player**, and one player in each game instance also acts as the **host**, running the AI for non-player characters (NPCs).

The server is developed in a separate repository. [API.md](API.md) is a reference copy of its protocol: how to connect, the messages clients send and receive, and the game rules.
