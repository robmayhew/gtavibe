// Scripted NPCs from content/npcs/<name>/index.js. Only the host runs these.
// See content/README.md ("NPCs") for how to write one.
//
// A script has a `routine` (what the NPC does when nothing else is going on)
// and event handlers (`on.damaged`, `on.playerNear`, ...). Both get an `npc`
// object with commands like moveTo, wait, follow and attack. Commands return
// promises, so a routine reads top to bottom:
//
//   async routine(npc) {
//     await npc.moveTo(64, 10);
//     await npc.wait(2000);
//     await npc.moveTo(64, 110);
//   }
//
// The routine starts again whenever the NPC runs out of things to do.
//
// Interrupting: when a handler gives a command (moveTo, attack, ...), whatever
// the NPC was doing is cancelled. The cancelled routine or handler just stops:
// its pending `await` never finishes, so it can't fight over the NPC. Handlers
// that only `say` something or look around don't interrupt anything.

import * as geo from './geometry.js';
import { NPC_TYPES, walkStep, shootAt } from './npcAI.js';
import { flyStep, KNOCKED_ANIM } from './vehicles.js';
import { hashString } from './util.js';

/** NPC anim values: 10000 + kind code × 10 + base anim (0..9), so other clients know the kind. */
export const NPC_KIND_BASE = 10000;
export const npcKindCode = (id) => hashString(id) % 100000;
export const npcKindAnim = (id, anim) => NPC_KIND_BASE + npcKindCode(id) * 10 + anim;
export function decodeNpcAnim(a) {
  if (typeof a !== 'number' || a < NPC_KIND_BASE) return { code: null, anim: a ?? 0 };
  const n = Math.round(a) - NPC_KIND_BASE;
  return { code: Math.floor(n / 10), anim: n % 10 };
}

const THINK_MS = 250;
const NEAR_RADIUS = 6;
const HEAR_SHOTS = 45;
const HEAR_CHAT = 20;
const ARRIVE = 0.6;
const never = () => new Promise(() => {});

export class ScriptBrain {
  constructor(npc, def, game) {
    this.npc = npc;
    this.def = def;
    this.game = game;
    this.cfg = { ...(NPC_TYPES[npc.type] ?? NPC_TYPES.civilian) };
    if (def.walk) this.cfg.walk = Math.min(def.walk, 16);
    if (def.run) this.cfg.run = this.cfg.flee = Math.min(def.run, 16);
    this.cmd = null;        // what it's doing right now
    this.session = null;    // the routine or handler giving commands
    this.thinkAt = 0;
    this.near = new Set();  // players inside nearRadius
    this.lastShot = 0;
    this.memory = {};       // scripts can keep their own state here
    this.started = false;
  }

  // ------------------------------------------------------------ events (called by Game)

  onDamaged(by, game) {
    const e = { by: this.who(by), hp: this.npc.hp };
    if (!this.emit('damaged', e) && e.by) this.defaultThreat(e.by);
  }

  onRunOver(by) {
    const e = { by: this.who(by) };
    if (!this.emit('runOver', e) && e.by) this.defaultThreat(e.by);
  }

  onShot(o, by) {
    const n = this.npc;
    const distance = Math.hypot(o[0] - n.x, o[2] - n.z);
    if (distance > HEAR_SHOTS || (by?.[0] === 'n' && by[1] === n.id)) return;
    const e = { from: { x: o[0], z: o[2] }, by: this.who(by), distance };
    if (!this.emit('shot', e) && !this.cfg.armed && distance < 30) this.api(this.newSession(true)).flee(e.from, 6000);
  }

  onChat(player, text) {
    const n = this.npc;
    if (!player?.pos || Math.hypot(player.pos.x - n.x, player.pos.z - n.z) > HEAR_CHAT) return;
    this.emit('chat', { player: this.playerInfo(player), text });
  }

  onDied(by) {
    this.cmd?.resolve?.(false);
    this.cmd = null;
    this.emit('died', { by: this.who(by) });
  }

  /** What NPCs do when a script has no handler: armed ones fight back, others run. */
  defaultThreat(by) {
    const npc = this.api(this.newSession(true));
    if (this.cfg.armed && by.kind === 'player') npc.attack(by.id);
    else npc.flee(by, 8000);
  }

  // ------------------------------------------------------------ scripts

  /** direct: a one-off command from the game itself (not a script that's still running). */
  newSession(direct = false) {
    return { cancelled: false, finished: false, direct, commanded: false };
  }

  /** Runs a handler. Returns false if the script doesn't have one. */
  emit(name, event) {
    const fn = this.def.on?.[name];
    if (typeof fn !== 'function' || !this.npc.alive && name !== 'died') return false;
    this.run(fn, event);
    return true;
  }

  run(fn, event) {
    const session = this.newSession();
    const done = () => {
      session.finished = true;
    };
    try {
      Promise.resolve(fn.call(this.def, this.api(session), event)).catch((e) => this.fail(e)).finally(done);
    } catch (e) {
      this.fail(e);
      done();
    }
    return session;
  }

  fail(e) {
    console.error(`NPC script "${this.def.id}" failed`, e);
  }

  /** A command takes over the NPC: cancel whoever was in charge before. */
  takeOver(session) {
    if (this.session && this.session !== session) {
      // the old script just stops: its pending await never finishes
      this.session.cancelled = true;
    } else {
      this.cmd?.resolve?.(false); // the same script changed its mind
    }
    this.session = session;
    this.cmd = null;
  }

  command(session, cmd) {
    if (session.cancelled || !this.npc.alive) return never();
    session.commanded = true;
    this.takeOver(session);
    return new Promise((resolve) => {
      this.cmd = { ...cmd, resolve };
    });
  }

  finish(result = true) {
    const c = this.cmd;
    this.cmd = null;
    c?.resolve?.(result);
  }

  who(by) {
    if (!by) return null;
    if (by[0] === 'p') {
      const p = this.game.players.get(by[1]);
      return p ? this.playerInfo(p) : { kind: 'player', id: by[1] };
    }
    const n = this.game.npcs.get(by[1]);
    return { kind: 'npc', id: by[1], type: n?.type, x: n?.x, z: n?.z };
  }

  playerInfo(p) {
    const n = this.npc;
    return {
      kind: 'player', id: p.id, name: p.name, x: p.pos?.x, z: p.pos?.z,
      distance: p.pos ? Math.hypot(p.pos.x - n.x, p.pos.z - n.z) : Infinity,
      driving: !!(p.id === this.game.myId ? this.game.driving : p.vehicle),
    };
  }

  /** The `npc` object scripts see. Every command is tied to the session that gave it. */
  api(session) {
    const brain = this, n = this.npc, game = this.game;
    const target = (who) => (typeof who === 'object' && who ? who.id : who);
    const point = (x, z) => (Array.isArray(x) ? { x: x[0], z: x[1] } : typeof x === 'object' ? { x: x.x, z: x.z } : { x, z });
    return {
      id: n.id,
      kind: this.def.id,
      type: n.type,
      name: this.def.name ?? this.def.id,
      memory: this.memory,
      get x() { return n.x; },
      get z() { return n.z; },
      get hp() { return n.hp; },
      get alive() { return n.alive; },
      get doing() { return brain.cmd?.kind ?? 'nothing'; },

      // --- commands: each one replaces what the NPC was doing
      /** Walk (or run) in a straight line to x, z. Resolves true on arrival. */
      moveTo(x, z, { run = false } = {}) {
        return brain.command(session, { kind: 'move', to: point(x, z), run });
      },
      /** Walk through a list of [x, z] points, pausing at each. */
      async route(points, { run = false, pause = 0, loop = false } = {}) {
        do {
          for (const p of points) {
            if (!(await this.moveTo(p, undefined, { run }))) return false;
            if (pause && !(await this.wait(pause))) return false;
          }
        } while (loop);
        return true;
      },
      /** Stand still for ms milliseconds. */
      wait(ms) {
        return brain.command(session, { kind: 'wait', until: performance.now() + ms });
      },
      /** Wander around at random for ms milliseconds. */
      wander(ms = 8000) {
        return brain.command(session, { kind: 'wander', until: performance.now() + ms, dirAt: 0 });
      },
      /** Keep near a player. Resolves false when they leave or die. */
      follow(player, { distance = 3, run = true } = {}) {
        return brain.command(session, { kind: 'follow', id: target(player), distance, run });
      },
      /** Chase and shoot a player (armed types only). Resolves true when they die. */
      attack(player) {
        if (!brain.cfg.armed) return this.flee(game.players.get(target(player))?.pos ?? n, 8000);
        return brain.command(session, { kind: 'attack', id: target(player) });
      },
      /** Run away from a point ({x, z} or [x, z]) for ms milliseconds. */
      flee(from, ms = 6000) {
        return brain.command(session, { kind: 'flee', from: point(from), until: performance.now() + ms });
      },
      /** Stop and stand still until told otherwise. */
      stop() {
        return brain.command(session, { kind: 'hold' });
      },

      // --- these don't interrupt anything
      /** Turn to look at a point. */
      face(x, z) {
        const p = point(x, z);
        n.r = geo.yawTo(p.x - n.x, p.z - n.z);
      },
      /** Show a speech bubble (and a chat line) for everyone. */
      say(text) {
        game.npcSay(n, String(text));
      },
      /** Players within radius, nearest first. */
      playersNear(radius = 10) {
        const out = [];
        for (const p of game.players.values()) {
          if (!p.alive || !p.pos) continue;
          const info = brain.playerInfo(p);
          if (info.distance <= radius) out.push(info);
        }
        return out.sort((a, b) => a.distance - b.distance);
      },
      /** A player by id, or null. */
      player(id) {
        const p = game.players.get(target(id));
        return p ? brain.playerInfo(p) : null;
      },
      /** Distance to a point or player. */
      distanceTo(x, z) {
        const p = point(x, z);
        return Math.hypot(p.x - n.x, p.z - n.z);
      },
    };
  }

  // ------------------------------------------------------------ simulation (every frame)

  update(dt, now, game) {
    const n = this.npc;
    if (n.knock) {
      if (!flyStep(n, game.buildings, dt)) n.knock = null;
      n.a = n.alive ? KNOCKED_ANIM : 0;
      return;
    }
    n.y = 0;
    if (!n.alive) {
      n.a = 0;
      return;
    }

    if (!this.started) {
      this.started = true;
      this.emit('spawn', {});
    }
    if (now >= this.thinkAt) {
      this.thinkAt = now + THINK_MS;
      this.watchPlayers();
    }
    // nothing to do: (re)start the routine
    const s = this.session;
    const idle = !this.cmd && (!s || s.cancelled || s.finished || s.direct);
    if (idle && typeof this.def.routine === 'function' && now >= (this.restartAt ?? 0)) {
      // a routine that gives no commands would otherwise run every frame
      if (s?.isRoutine && !s.commanded && !s.waited) {
        s.waited = true;
        this.restartAt = now + 1000;
      } else {
        this.session = this.run(this.def.routine, {});
        this.session.isRoutine = true;
      }
    }
    this.act(dt, now, game);
  }

  watchPlayers() {
    const radius = this.def.nearRadius ?? NEAR_RADIUS;
    const n = this.npc;
    const now = new Set();
    for (const p of this.game.players.values()) {
      if (!p.alive || !p.pos) continue;
      if (Math.hypot(p.pos.x - n.x, p.pos.z - n.z) <= radius) now.add(p.id);
    }
    for (const id of now) if (!this.near.has(id)) this.emit('playerNear', { player: this.playerInfo(this.game.players.get(id)) });
    for (const id of this.near) {
      const p = this.game.players.get(id);
      if (!now.has(id) && p) this.emit('playerLeft', { player: this.playerInfo(p) });
    }
    this.near = now;
  }

  act(dt, now, game) {
    const n = this.npc, c = this.cfg, cmd = this.cmd;
    let mx = 0, mz = 0, speed = 0, anim = 0, face = null;
    const toward = (x, z, spd, a) => {
      const dx = x - n.x, dz = z - n.z, d = Math.hypot(dx, dz) || 1e-6;
      mx = dx / d; mz = dz / d; speed = spd; anim = a;
      return d;
    };

    switch (cmd?.kind) {
      case 'move': {
        const d = Math.hypot(cmd.to.x - n.x, cmd.to.z - n.z);
        if (d < ARRIVE) this.finish(true);
        else toward(cmd.to.x, cmd.to.z, Math.min(cmd.run ? c.run ?? c.flee : c.walk, d / dt), cmd.run ? 2 : 1);
        break;
      }
      case 'wait':
        if (now >= cmd.until) this.finish(true);
        break;
      case 'wander':
        if (now >= cmd.until) {
          this.finish(true);
          break;
        }
        if (now >= cmd.dirAt) {
          cmd.dir = Math.random() * Math.PI * 2;
          cmd.dirAt = now + 2000 + Math.random() * 3000;
        }
        mx = -Math.sin(cmd.dir); mz = -Math.cos(cmd.dir); speed = c.walk; anim = 1;
        break;
      case 'flee': {
        if (now >= cmd.until) {
          this.finish(true);
          break;
        }
        const dx = n.x - cmd.from.x, dz = n.z - cmd.from.z, d = Math.hypot(dx, dz) || 1;
        mx = dx / d; mz = dz / d; speed = c.flee ?? c.run; anim = 2;
        break;
      }
      case 'follow': {
        const p = game.players.get(cmd.id);
        if (!p?.alive || !p.pos) {
          this.finish(false);
          break;
        }
        const d = Math.hypot(p.pos.x - n.x, p.pos.z - n.z);
        if (d > cmd.distance) toward(p.pos.x, p.pos.z, d > cmd.distance * 3 && cmd.run ? c.run ?? c.flee : c.walk, d > cmd.distance * 3 && cmd.run ? 2 : 1);
        else face = geo.yawTo(p.pos.x - n.x, p.pos.z - n.z);
        break;
      }
      case 'attack': {
        const p = game.players.get(cmd.id);
        if (!p?.alive || !p.pos) {
          this.finish(!p?.alive);
          break;
        }
        const dx = p.pos.x - n.x, dz = p.pos.z - n.z, d = Math.hypot(dx, dz);
        if (d > c.sight * 1.5) {
          this.finish(false); // lost them
          break;
        }
        face = geo.yawTo(dx, dz);
        if (d <= c.engage && game.lineOfSight(n, p.pos)) {
          if (now - this.lastShot >= c.interval * (1.05 + Math.random() * 0.4)) {
            this.lastShot = now;
            shootAt(n, c, p.pos, face, game);
          }
        } else {
          toward(p.pos.x, p.pos.z, c.run, 2);
        }
        break;
      }
    }

    if (speed > 0) {
      const f = walkStep(this, n, mx, mz, speed, dt, now, game);
      if (face === null) face = f;
    }
    if (face !== null) n.r = face;
    n.a = anim;
  }
}
