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
| Esc | Release the mouse and open the menu |

Run the tests with `npm test`.

## Collaborative development

The game is meant to be built collaboratively. To avoid merge conflicts, most of the content (buildings, scenes and characters) lives in separate folders, one per contribution:

```
content/
  characters/   models for players and NPCs
  buildings/    building styles
  scenes/       props and decorations (streets, lamps, …)
```

These folders are pulled in when the game starts up to assemble the world. See [content/README.md](content/README.md) for how to write a content module.

The engine code is in `src/`:

| File | What it does |
|---|---|
| `main.js` | Lobby and connection |
| `game.js` | Movement, shooting, camera, and the network protocol |
| `npcAI.js` | NPC behavior (run by the host) |
| `city.js`, `geometry.js` | City layout and hit tests; these must match every other client |
| `world.js`, `avatar.js`, `content.js` | Scene setup and content loading |
| `hud.js`, `audio.js` | HUD, minimap and sound |

## Multiplayer API

Multiplayer runs through a remote server API. Anyone with a copy of this repository can join a game as a **player**, and one player in each game instance also acts as the **host**, running the AI for non-player characters (NPCs).

The server is developed in a separate repository. [API.md](API.md) is a reference copy of its protocol: how to connect, the messages clients send and receive, and the game rules.
