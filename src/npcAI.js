// NPC AI. Only the host runs this; everyone else sees NPCs through `snap`.
// Values follow API.md §8 "NPC types".

import * as geo from './geometry.js';
import { flyStep, KNOCKED_ANIM } from './vehicles.js';

export const NPC_TYPES = {
  // thugs attack any player they can see
  thug: { hp: 60, damage: 8, armed: true, hostile: true, interval: 700, range: 60, walk: 3, run: 7.5, sight: 55, engage: 35, spread: 0.025 },
  // guards only fight back against players who attack them or shoot nearby
  guard: { hp: 120, damage: 14, armed: true, hostile: false, interval: 1000, range: 90, walk: 2.5, run: 6, sight: 75, engage: 55, spread: 0.015 },
  civilian: { hp: 30, armed: false, walk: 1.8, flee: 8 },
};

const CITY_RADIUS = 250;
const BOUND = 495;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

export class NpcBrain {
  constructor(npc) {
    this.npc = npc;
    this.cfg = NPC_TYPES[npc.type] ?? NPC_TYPES.civilian;
    this.wanderDir = Math.random() * Math.PI * 2;
    this.wanderUntil = 0;
    this.walking = false;
    this.targetId = null;
    this.attacker = null;
    this.thinkAt = 0;
    this.lastShot = 0;
    this.fleeFrom = null;
    this.fleeUntil = 0;
    this.stuck = 0;
    this.detour = null;
    this.detourUntil = 0;
  }

  /** The server reported damage to this NPC. */
  onDamaged(by, game) {
    if (by?.[0] === 'p') this.attacker = by[1];
    if (!this.cfg.armed) {
      const pos = game.posOf(by);
      if (pos) this.flee(pos, 8000);
    }
    this.thinkAt = 0;
  }

  /** Someone fired at origin o. */
  onShot(o, by) {
    const n = this.npc;
    const d = Math.hypot(o[0] - n.x, o[2] - n.z);
    if (!this.cfg.armed) {
      if (d < 40) this.flee({ x: o[0], z: o[2] }, 6000);
      return;
    }
    if (by?.[0] === 'p' && this.attacker == null && d < this.cfg.sight * 0.5) {
      this.attacker = by[1];
      this.thinkAt = 0;
    }
  }

  /** A car sent this NPC flying. by: ['p', driverId] */
  onRunOver(by, game) {
    if (this.cfg.armed) this.attacker = by[1];
    else this.flee(game.posOf(by) ?? this.npc, 8000);
    this.thinkAt = 0;
  }

  flee(from, ms) {
    this.fleeFrom = { x: from.x, z: from.z };
    this.fleeUntil = performance.now() + ms;
  }

  pickTarget(game) {
    const n = this.npc, c = this.cfg;
    const distTo = (p) => Math.hypot(p.pos.x - n.x, p.pos.z - n.z);

    if (this.attacker != null) {
      const a = game.players.get(this.attacker);
      if (a?.alive && a.pos && distTo(a) < c.sight * 1.5) return a.id;
      this.attacker = null;
    }
    if (!c.hostile) return null;

    // stick with the current target while it's close, even out of sight (chase it)
    const cur = this.targetId != null ? game.players.get(this.targetId) : null;
    if (cur?.alive && cur.pos && distTo(cur) < c.sight * 1.2) return cur.id;

    let best = null, bestD = c.sight;
    for (const p of game.players.values()) {
      if (!p.alive || !p.pos) continue;
      const d = distTo(p);
      if (d < bestD && game.lineOfSight(n, p.pos)) {
        best = p.id;
        bestD = d;
      }
    }
    return best;
  }

  update(dt, now, game) {
    const n = this.npc, c = this.cfg;
    if (n.knock) {
      // flying after a car hit: no control until it lands and gets up
      if (!flyStep(n, game.buildings, dt)) n.knock = null;
      n.a = n.alive ? KNOCKED_ANIM : 0;
      return;
    }
    n.y = 0;
    if (!n.alive) {
      n.a = 0;
      return;
    }

    let mx = 0, mz = 0, speed = 0, anim = 0, face = null;

    if (c.armed) {
      if (now >= this.thinkAt) {
        this.thinkAt = now + 250;
        this.targetId = this.pickTarget(game);
      }
      const t = this.targetId != null ? game.players.get(this.targetId) : null;
      if (t?.alive && t.pos) {
        const dx = t.pos.x - n.x, dz = t.pos.z - n.z;
        const dist = Math.hypot(dx, dz) || 0.001;
        face = geo.yawTo(dx, dz);
        if (dist <= c.engage && game.lineOfSight(n, t.pos)) {
          if (now - this.lastShot >= c.interval * (1.05 + Math.random() * 0.4)) {
            this.lastShot = now;
            this.fire(game, t.pos, face);
          }
        } else {
          mx = dx / dist; mz = dz / dist; speed = c.run; anim = 2;
        }
      }
    } else if (now < this.fleeUntil && this.fleeFrom) {
      const dx = n.x - this.fleeFrom.x, dz = n.z - this.fleeFrom.z;
      const d = Math.hypot(dx, dz) || 1;
      mx = dx / d; mz = dz / d; speed = c.flee; anim = 2;
    }

    if (!speed && face === null) {
      if (now >= this.wanderUntil) {
        this.walking = Math.random() < 0.7;
        this.wanderDir = Math.random() * Math.PI * 2;
        if (Math.hypot(n.x, n.z) > CITY_RADIUS) {
          this.walking = true;
          this.wanderDir = geo.yawTo(-n.x, -n.z); // head back to the city
        }
        this.wanderUntil = now + 2000 + Math.random() * 4000;
      }
      if (this.walking) {
        mx = -Math.sin(this.wanderDir); mz = -Math.cos(this.wanderDir); speed = c.walk; anim = 1;
      }
    }

    if (speed > 0) {
      const f = walkStep(this, n, mx, mz, speed, dt, now, game);
      if (face === null) face = f;
    }

    if (face !== null) n.r = face;
    n.a = anim;
  }

  fire(game, targetPos, yaw) {
    shootAt(this.npc, this.cfg, targetPos, yaw, game);
  }
}

/**
 * Moves an NPC one frame in direction (mx, mz) with building collision. When
 * it's stuck on a corner it sidesteps for a moment. state keeps the stuck timer
 * between frames. Returns the yaw it moved toward, or null if it didn't move.
 */
export function walkStep(state, n, mx, mz, speed, dt, now, game) {
  if (now < (state.detourUntil ?? 0) && state.detour) [mx, mz] = state.detour;
  const step = speed * dt;
  const px = n.x, pz = n.z;
  const p = { x: n.x + mx * step, y: 0, z: n.z + mz * step };
  geo.collide(p, game.buildings);
  n.x = clamp(p.x, -BOUND, BOUND);
  n.z = clamp(p.z, -BOUND, BOUND);
  const moved = Math.hypot(n.x - px, n.z - pz);
  state.stuck ??= 0;
  if (moved < step * 0.3) {
    state.stuck += dt;
    if (state.stuck > 0.4) {
      // walk sideways for a moment to get around the corner
      state.stuck = 0;
      const side = Math.random() < 0.5 ? 1 : -1;
      state.detour = [-mz * side, mx * side];
      state.detourUntil = now + 900;
      state.wanderDir = Math.random() * Math.PI * 2;
    }
  } else {
    state.stuck = Math.max(0, state.stuck - dt);
  }
  return moved > 1e-4 ? geo.yawTo(n.x - px, n.z - pz) : null;
}

/** Fires one shot from an armed NPC at a target position (feet). */
export function shootAt(n, cfg, targetPos, yaw, game) {
  const o = [n.x - Math.sin(yaw) * 0.4, n.y + geo.MUZZLE_HEIGHT, n.z - Math.cos(yaw) * 0.4];
  let d = geo.normalize([targetPos.x - o[0], targetPos.y + geo.CHEST_HEIGHT - o[1], targetPos.z - o[2]]);
  d = geo.normalize(d.map((v) => v + (Math.random() * 2 - 1) * cfg.spread));
  game.npcFire(n, o, d, cfg.range);
}
