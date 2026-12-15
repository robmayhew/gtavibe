// The in-instance game: local player, other players and NPCs, bullets,
// camera, and the network protocol from API.md.

import * as THREE from 'three';
import { World } from './world.js';
import { Avatar } from './avatar.js';
import { NpcBrain, NPC_TYPES } from './npcAI.js';
import { ScriptBrain, npcKindCode, npcKindAnim, decodeNpcAnim } from './npcScript.js';
import * as geo from './geometry.js';
import * as sfx from './audio.js';
import * as veh from './vehicles.js';
import { CarModel } from './carModel.js';
import { pick } from './util.js';

export const WEAPONS = {
  pistol: { damage: 25, interval: 300, range: 250, mag: 12, reload: 1200, auto: false, spread: 0.006 },
  rifle: { damage: 15, interval: 110, range: 250, mag: 30, reload: 2000, auto: true, spread: 0.018 },
};

const BULLET_SPEED = 220;
const GRAVITY = 25, JUMP_SPEED = 9, WALK = 7, SPRINT = 16;
const INTERP_DELAY = 100; // ms: render others slightly in the past
const SEND_MS = 50;       // 20 Hz
const BOUND = 500;
const MOUSE_SENS = 0.0024;
const LOBBY_CITY = 'downtown';

const r2 = (v) => Math.round(v * 100) / 100;
const r4 = (v) => Math.round(v * 10000) / 10000;
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const NPC_SAY = /^\[npc (\d+)\] ([\s\S]*)$/; // how scripted NPCs talk: a chat line from the host
const HIT_COOLDOWN = 1200; // ms before the same car can hit the same person again
const CIVILIAN_COLORS = ['#c0504d', '#4f81bd', '#9bbb59', '#8064a2', '#4bacc6', '#f79646', '#d4c94a', '#e07bb5'];

export class Game {
  constructor({ canvas, content, hud }) {
    this.canvas = canvas;
    this.content = content;
    this.hud = hud;
    this.send = () => {};

    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.world = new World();
    this.world.build(LOBBY_CITY, content);

    this.active = false;
    this.keys = new Set();
    this.mouseDown = false;
    this.firePressed = false;
    this.chatting = false;
    this.lastMouse = 0;
    this.vehicleTypes = new Map(content.vehicles.map((v) => [v.id, v]));
    this.vehicleByCode = new Map(content.vehicles.map((v) => [veh.vehicleCode(v.id), v]));
    this.npcKinds = new Map(content.npcs.map((d) => [d.id, d]));
    this.npcKindByCode = new Map(content.npcs.map((d) => [npcKindCode(d.id), d]));

    this.bulletMat = new THREE.LineBasicMaterial({ color: 0xffe08a });
    this.sparkGeo = new THREE.SphereGeometry(0.15, 6, 4);
    this.sparkMat = new THREE.MeshBasicMaterial({ color: 0xffcc66 });
    this.puffGeo = new THREE.SphereGeometry(0.5, 6, 4);
    this.smokeMat = new THREE.MeshBasicMaterial({ color: 0x3a3a3a, transparent: true, opacity: 0.55, depthWrite: false });
    this.fireMat = new THREE.MeshBasicMaterial({ color: 0xff7a1a, transparent: true, opacity: 0.85, depthWrite: false });
    this.blastMat = new THREE.MeshBasicMaterial({ color: 0xffb347, transparent: true, opacity: 0.9, depthWrite: false });

    this.resize();
    addEventListener('resize', () => this.resize());
    this.bindInput();
    this.hud.bindPause({
      resume: () => this.lock(),
      claimHost: () => this.send({ t: 'claimHost' }),
      spawn: (type) => this.spawnNpc(type),
      scripted: content.npcs,
      populate: () => this.populate(),
      clear: () => this.send({ t: 'npcClear' }),
      leave: () => this.send({ t: 'leave' }),
    });

    this.last = performance.now();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  // ---------------------------------------------------------------- setup

  resize() {
    this.renderer.setSize(innerWidth, innerHeight);
    this.world.camera.aspect = innerWidth / innerHeight;
    this.world.camera.updateProjectionMatrix();
  }

  get locked() {
    return document.pointerLockElement === this.canvas;
  }

  get isHost() {
    return this.active && this.hostId != null && this.hostId === this.myId;
  }

  lock() {
    sfx.unlock();
    if (this.active && !this.chatting && !this.locked) this.canvas.requestPointerLock();
  }

  bindInput() {
    this.canvas.addEventListener('click', () => this.lock());
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked) this.mouseDown = false;
      this.updatePause();
    });
    addEventListener('mousemove', (e) => {
      if (!this.active || !this.locked) return;
      this.lastMouse = performance.now();
      this.me.yaw -= e.movementX * MOUSE_SENS;
      this.me.pitch = clamp(this.me.pitch - e.movementY * MOUSE_SENS, -1.2, 0.85);
    });
    addEventListener('mousedown', (e) => {
      if (this.locked && e.button === 0) {
        this.mouseDown = true;
        this.firePressed = true;
      }
    });
    addEventListener('mouseup', (e) => {
      if (e.button === 0) this.mouseDown = false;
    });
    addEventListener('keydown', (e) => this.onKeyDown(e));
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = false;
    });

    this.hud.chatInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        const text = this.hud.chatInput.value.trim();
        if (text) this.send({ t: 'chat', text: text.slice(0, 200) });
        this.closeChat();
      } else if (e.key === 'Escape') {
        this.closeChat();
      }
    });
  }

  onKeyDown(e) {
    if (!this.active || this.chatting) return;
    if (e.target instanceof HTMLInputElement) return;
    switch (e.code) {
      case 'Enter':
      case 'KeyT':
        e.preventDefault();
        this.openChat();
        return;
      case 'Digit1': this.switchWeapon('pistol'); break;
      case 'Digit2': this.switchWeapon('rifle'); break;
      case 'KeyR': this.startReload(performance.now()); break;
      case 'KeyH': this.send({ t: 'claimHost' }); break;
      case 'KeyZ': this.spawnNpc('thug'); break;
      case 'KeyX': this.spawnNpc('guard'); break;
      case 'KeyC': this.spawnNpc('civilian'); break;
      case 'KeyV': if (this.isHost) this.send({ t: 'npcClear' }); break;
      case 'KeyF': this.toggleVehicle(); break;
      case 'Space': e.preventDefault(); break;
    }
    this.keys.add(e.code);
  }

  openChat() {
    this.chatting = true;
    this.keys.clear();
    this.mouseDown = false;
    this.hud.openChat();
  }

  closeChat() {
    this.chatting = false;
    this.hud.closeChat();
    this.updatePause();
  }

  updatePause() {
    this.hud.showPause(this.active && !this.locked && !this.chatting, this.isHost, this.hostId == null, this.me);
  }

  // ---------------------------------------------------------------- instance lifecycle

  enter(m) {
    this.teardown();
    this.myId = m.id;
    this.instance = m.instance;
    this.hostId = m.hostId;
    this.buildings = this.world.build(m.instance.id, this.content);
    this.players = new Map();
    this.npcs = new Map();
    this.bullets = [];
    this.effects = [];
    this.npcShots = [];
    this.npcHits = [];
    this.recentHits = new Map(); // "car:victim" → time, so one bump is one hit
    this.pendingSpawns = [];     // scripted NPCs we asked the server for
    this.spawnSlots = new Map(); // "kind:index" → { npcId, goneAt } for each spawn point
    this.sayQueue = [];
    this.lastSay = 0;
    this.hostSince = m.hostId === m.id ? performance.now() : null;
    this.lastMaintain = 0;

    for (const p of m.players) this.addPlayer(p);
    for (const n of m.npcs) this.addNpc(n);

    this.parked = new Map();
    this.parkedSeq = 0;
    this.driving = null;
    for (const c of veh.parkedLayout(m.instance.id, this.content.vehicles)) {
      this.addParked({ ...c, mod: this.vehicleTypes.get(c.type) });
    }

    const self = this.players.get(this.myId);
    const p = self?.p ?? [30, 0, 30];
    this.me = {
      x: p[0], y: p[1], z: p[2], vy: 0,
      yaw: self?.r ?? 0, pitch: -0.1,
      anim: 0, onGround: true, knock: null,
      alive: self?.alive ?? true, hp: self?.hp ?? 100,
      weapon: 'rifle',
      ammo: { pistol: WEAPONS.pistol.mag, rifle: WEAPONS.rifle.mag },
      reloading: false, reloadUntil: 0, lastShot: 0,
    };
    if (self) self.avatar.setAlive(this.me.alive);

    this.active = true;
    this.lastState = 0;
    this.lastMap = 0;
    this.hud.enterGame(m.instance.name);
    this.hud.feed(this.isHost ? 'You are the host: you run the NPCs.' : 'Click to play. Esc for menu.');
    if (!this.me.alive) this.hud.center('Respawning…');
    this.updatePause();
  }

  teardown() {
    if (!this.active) return;
    this.active = false;
    this.driving = null;
    sfx.engine(null);
    if (this.locked) document.exitPointerLock();
    this.chatting = false;
    this.hud.closeChat();
    this.hud.exitGame();
    this.world.clear();
  }

  /** Back to the lobby (after `leave` or a disconnect). */
  exit() {
    if (!this.active) return;
    this.teardown();
    this.world.build(LOBBY_CITY, this.content);
    this.updatePause();
  }

  addPlayer(p) {
    this.removePlayer(p.id);
    const isMe = p.id === this.myId;
    const avatar = new Avatar(this.content, { role: 'player', name: p.name, color: p.color, key: p.name, tag: !isMe });
    avatar.setAlive(p.alive);
    this.world.level.add(avatar.root);
    const pos = { x: p.p[0], y: p.p[1], z: p.p[2], r: p.r, a: 0 };
    const rec = { id: p.id, name: p.name, color: p.color, hp: p.hp, alive: p.alive, avatar, pos, buf: [{ t: performance.now(), ...pos }] };
    this.players.set(p.id, rec);
    avatar.setPose(pos);
    return rec;
  }

  removePlayer(id) {
    const rec = this.players?.get(id);
    if (!rec) return;
    if (rec.vehicle) this.parkRemoteVehicle(rec);
    this.world.level.remove(rec.avatar.root);
    this.players.delete(id);
  }

  addNpc(n) {
    this.removeNpc(n.id);
    const alive = n.hp > 0;
    const pos = { x: n.p[0], y: n.p[1], z: n.p[2], r: n.r ?? 0, a: 0 };
    const rec = {
      id: n.id, type: n.type, hp: n.hp, max: n.max, alive, avatar: null,
      x: pos.x, y: pos.y, z: pos.z, r: pos.r, a: 0, // simulation state (host) / latest snapshot (others)
      pos, buf: [{ t: performance.now(), ...pos }], brain: null,
      kind: undefined, // scripted NPC definition; null = plain NPC; undefined = don't know yet
    };
    this.npcs.set(n.id, rec);
    // the host knows which scripted NPC it asked for; everyone else learns it from `snap`
    if (this.isHost) {
      const i = this.pendingSpawns.findIndex((s) => s.def.type === n.type && Math.hypot(s.x - pos.x, s.z - pos.z) < 1);
      if (i >= 0) {
        const [req] = this.pendingSpawns.splice(i, 1);
        rec.kind = req.def;
        if (req.slot) this.spawnSlots.set(req.slot, { npcId: n.id, goneAt: null });
      } else {
        rec.kind = null;
      }
    }
    this.buildNpcAvatar(rec);
    return rec;
  }

  buildNpcAvatar(rec) {
    if (rec.avatar) this.world.level.remove(rec.avatar.root);
    const def = rec.kind;
    const color = def?.color ?? CIVILIAN_COLORS[rec.id % CIVILIAN_COLORS.length];
    const avatar = new Avatar(this.content, {
      role: rec.type, name: def?.name ?? rec.type, color, key: `${rec.type}:${rec.id}`, hp: rec.hp, max: rec.max, model: def?.model,
    });
    avatar.setAlive(rec.alive);
    avatar.setPose(rec.pos);
    this.world.level.add(avatar.root);
    rec.avatar = avatar;
  }

  /** A scripted NPC's kind, from the anim value in `snap`. */
  learnNpcKind(rec, a) {
    const { code } = decodeNpcAnim(a);
    const def = code == null ? null : this.npcKindByCode.get(code) ?? null;
    if (rec.kind === def) return;
    if (def === null) {
      if (rec.kind === undefined) rec.kind = null; // a plain NPC (and never forget a scripted one)
      return;
    }
    rec.kind = def;
    rec.brain = null;
    this.buildNpcAvatar(rec);
  }

  removeNpc(id) {
    const rec = this.npcs?.get(id);
    if (!rec) return;
    this.world.level.remove(rec.avatar.root);
    this.npcs.delete(id);
  }

  setHost(id) {
    const wasHost = this.isHost;
    this.hostId = id;
    const nowHost = this.isHost;
    if (wasHost && !nowHost) {
      // hand NPCs back to snapshot interpolation
      const t = performance.now();
      for (const n of this.npcs.values()) {
        n.brain = null;
        n.buf = [{ t, x: n.x, y: n.y, z: n.z, r: n.r, a: n.a }];
      }
    }
    if (!wasHost && nowHost) {
      for (const n of this.npcs.values()) n.brain = null; // fresh brains, from current positions
      this.hostSince = performance.now();
      this.spawnSlots = new Map();
    }
    this.updatePause();
  }

  // ---------------------------------------------------------------- server messages

  handle(m) {
    if (!this.active) return;
    switch (m.t) {
      case 'join':
        this.addPlayer(m.player);
        this.hud.feed(`${m.player.name} joined`);
        break;
      case 'leave': {
        const p = this.players.get(m.id);
        if (p) this.hud.feed(`${p.name} left`);
        this.removePlayer(m.id);
        break;
      }
      case 'host':
        this.setHost(m.id);
        if (m.id == null) this.hud.feed('The host left. NPCs are frozen. Press H to take over.');
        else if (m.id === this.myId) this.hud.feed('You are now the host: you run the NPCs.');
        else this.hud.feed(`${m.name} is now the host`);
        break;
      case 'snap': this.onSnap(m); break;
      case 'shot': this.onShot(m); break;
      case 'dmg': this.onDmg(m); break;
      case 'die': this.onDie(m); break;
      case 'respawn': this.onRespawn(m); break;
      case 'npcAdd': this.addNpc(m.npc); break;
      case 'npcRemove': this.removeNpc(m.id); break;
      case 'chat': {
        const said = NPC_SAY.exec(m.text ?? '');
        const npc = said && this.npcs.get(Number(said[1]));
        if (npc) {
          npc.avatar.say(said[2]);
          this.hud.chat(npc.kind?.name ?? npc.type, said[2], '#f5d76e');
          break;
        }
        const p = this.players.get(m.id);
        this.hud.chat(m.name, m.text, p?.color ?? '#fff');
        if (this.isHost && p) for (const n of this.npcs.values()) n.brain?.onChat?.(p, m.text);
        break;
      }
      case 'error':
        this.hud.feed(`⚠ ${m.message}`);
        break;
    }
  }

  onSnap(m) {
    const t = performance.now();
    for (const [id, x, y, z, r, a] of m.players ?? []) {
      if (id === this.myId) continue; // we own our own position
      const p = this.players.get(id);
      if (p) pushSample(p, { t, x, y, z, r, a });
    }
    for (const [id, , , , , a] of m.npcs ?? []) {
      const n = this.npcs.get(id);
      if (n && (n.kind === undefined || (!this.isHost && decodeNpcAnim(a).code !== (n.kind ? npcKindCode(n.kind.id) : null)))) this.learnNpcKind(n, a);
    }
    if (this.isHost) return; // we simulate NPCs ourselves
    for (const [id, x, y, z, r, raw] of m.npcs ?? []) {
      const n = this.npcs.get(id);
      if (!n) continue;
      const a = decodeNpcAnim(raw).anim;
      pushSample(n, { t, x, y, z, r, a });
      Object.assign(n, { x, y, z, r, a });
    }
  }

  onShot(m) {
    if (!Array.isArray(m.o) || !Array.isArray(m.d)) return;
    if (m.by?.[0] === 'n' && this.isHost) return; // already simulated locally
    const range = m.by?.[0] === 'p'
      ? WEAPONS[m.w]?.range ?? 250
      : NPC_TYPES[this.npcs.get(m.by?.[1])?.type]?.range ?? 90;
    const d = geo.normalize(m.d);
    this.spawnBullet({ o: m.o, d, range, by: m.by, mode: null });
    this.shotAtMyCar(m.o, d, range, m.by?.[0] === 'p' ? WEAPONS[m.w]?.damage : NPC_TYPES[this.npcs.get(m.by[1])?.type]?.damage);
    this.playShot(m.o, m.w ?? 'npc');
    this.notifyShot(m.o, m.by);
  }

  onDmg(m) {
    if (m.k === 'p') {
      const p = this.players.get(m.id);
      if (p) p.hp = m.hp;
      if (m.id === this.myId) {
        if (m.hp < this.me.hp) this.hud.damage();
        this.me.hp = m.hp;
      }
    } else if (m.k === 'n') {
      const n = this.npcs.get(m.id);
      if (!n) return;
      n.hp = m.hp;
      n.avatar.setHp(m.hp);
      n.brain?.onDamaged(m.by, this);
    }
    if (m.by?.[0] === 'p' && m.by[1] === this.myId) this.hud.hitmarker();
  }

  onDie(m) {
    const rec = m.k === 'p' ? this.players.get(m.id) : this.npcs.get(m.id);
    if (rec) {
      rec.alive = false;
      rec.hp = 0;
      rec.avatar.setAlive(false);
    }
    if (m.k === 'n' && rec) {
      rec.knock = null;
      rec.brain?.onDied?.(m.by);
    }
    if (m.k === 'p' && m.id === this.myId) {
      if (this.driving) this.exitVehicle();
      this.me.knock = null;
      this.me.alive = false;
      this.me.hp = 0;
      this.hud.center('You died. Respawning…');
    }
    this.hud.feed(`${this.nameOf(m.by)} killed ${this.nameOf([m.k, m.id])}`);
  }

  onRespawn(m) {
    const p = this.players.get(m.id);
    if (!p) return;
    p.alive = true;
    p.hp = m.hp;
    p.avatar.setAlive(true);
    const pos = { x: m.p[0], y: m.p[1], z: m.p[2], r: p.pos?.r ?? 0, a: 0 };
    p.buf = [{ t: performance.now(), ...pos }];
    p.pos = pos;
    if (m.id === this.myId) {
      Object.assign(this.me, {
        x: m.p[0], y: m.p[1], z: m.p[2], vy: 0, alive: true, hp: m.hp, knock: null,
        reloading: false, ammo: { pistol: WEAPONS.pistol.mag, rifle: WEAPONS.rifle.mag },
      });
      this.hud.center('');
    }
  }

  nameOf(by) {
    if (!by) return 'someone';
    if (by[0] === 'p') return by[1] === this.myId ? 'You' : this.players.get(by[1])?.name ?? 'someone';
    const n = this.npcs.get(by[1]);
    return n?.kind?.name ?? `a ${n?.type ?? 'NPC'}`;
  }

  posOf(by) {
    if (!by) return null;
    const rec = by[0] === 'p' ? this.players.get(by[1]) : this.npcs.get(by[1]);
    return rec?.pos ?? null;
  }

  // ---------------------------------------------------------------- frame loop

  frame() {
    const now = performance.now();
    const dt = Math.min((now - this.last) / 1000, 0.05);
    this.last = now;
    if (this.active) {
      this.update(dt, now);
    } else {
      // slow fly-around behind the lobby
      const a = now / 30000;
      this.world.camera.position.set(Math.sin(a) * 220, 110, Math.cos(a) * 220);
      this.world.camera.lookAt(0, 10, 0);
    }
    this.world.update(dt, now / 1000);
    this.renderer.render(this.world.scene, this.world.camera);
  }

  update(dt, now) {
    const time = now / 1000;
    this.updateMe(dt, now);

    const rt = now - INTERP_DELAY;
    for (const p of this.players.values()) {
      if (p.id === this.myId) {
        const m = this.me;
        p.pos = { x: m.x, y: m.y, z: m.z, r: this.driving ? this.driving.heading : m.yaw, a: m.alive ? m.anim : 0 };
        p.avatar.body.visible = !this.driving;
      } else {
        interpolate(p, rt);
        this.syncRemoteVehicle(p, dt);
      }
      p.avatar.setPose(p.pos);
      p.avatar.update(dt, time);
    }

    this.carImpacts(now);
    if (this.isHost) this.maintainScripted(now);

    const host = this.isHost;
    for (const n of this.npcs.values()) {
      if (host) {
        n.brain ??= n.kind ? new ScriptBrain(n, n.kind, this) : new NpcBrain(n);
        n.brain.update(dt, now, this);
        n.pos = { x: n.x, y: n.y, z: n.z, r: n.r, a: n.a };
      } else {
        interpolate(n, rt);
      }
      n.avatar.setPose(n.pos);
      n.avatar.update(dt, time);
    }

    this.updateBullets(dt);
    this.carSmoke(dt, now);
    this.updateEffects(dt);
    this.updateCamera();
    this.netTick(now);
    this.hudTick(now);
  }

  updateMe(dt, now) {
    const m = this.me;
    if (m.reloading && now >= m.reloadUntil) {
      m.reloading = false;
      m.ammo[m.weapon] = WEAPONS[m.weapon].mag;
    }
    if (!m.alive) {
      m.anim = 0;
      return;
    }
    if (this.driving) {
      this.updateDriving(dt, now);
      return;
    }
    if (m.knock) {
      // sent flying: no control until we land and get up
      if (!veh.flyStep(m, this.buildings, dt)) {
        m.knock = null;
        m.vy = 0;
      }
      m.anim = veh.KNOCKED_ANIM;
      m.x = clamp(m.x, -BOUND, BOUND);
      m.z = clamp(m.z, -BOUND, BOUND);
      this.firePressed = false;
      return;
    }

    const k = this.keys;
    const f = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const s = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    const sin = Math.sin(m.yaw), cos = Math.cos(m.yaw);
    // forward = (-sin, 0, -cos), right = (cos, 0, -sin)
    let mx = -sin * f + cos * s, mz = -cos * f - sin * s;
    const len = Math.hypot(mx, mz);
    const sprint = k.has('ShiftLeft') || k.has('ShiftRight');
    if (len > 0) {
      const speed = (sprint ? SPRINT : WALK) / len;
      m.x += mx * speed * dt;
      m.z += mz * speed * dt;
    }
    m.anim = len > 0 ? (sprint ? 2 : 1) : 0;

    if (k.has('Space') && m.onGround) {
      m.vy = JUMP_SPEED;
      m.onGround = false;
    }
    m.vy -= GRAVITY * dt;
    m.y += m.vy * dt;
    if (m.y < 2) veh.collideWithCars(m, this.allCars());
    const floor = geo.collide(m, this.buildings);
    if (m.y <= floor) {
      m.y = floor;
      m.vy = 0;
      m.onGround = true;
    } else {
      m.onGround = false;
    }
    m.x = clamp(m.x, -BOUND, BOUND);
    m.z = clamp(m.z, -BOUND, BOUND);

    // shooting
    const w = WEAPONS[m.weapon];
    if (this.locked && !this.chatting && (this.firePressed || (w.auto && this.mouseDown))) this.tryFire(now);
    this.firePressed = false;
  }

  switchWeapon(name) {
    if (this.me.weapon === name) return;
    this.me.weapon = name;
    this.me.reloading = false;
  }

  startReload(now) {
    const m = this.me;
    const w = WEAPONS[m.weapon];
    if (m.reloading || m.ammo[m.weapon] >= w.mag || !m.alive) return;
    m.reloading = true;
    m.reloadUntil = now + w.reload;
  }

  tryFire(now) {
    const m = this.me;
    const w = WEAPONS[m.weapon];
    if (m.reloading || now - m.lastShot < w.interval) return;
    if (m.ammo[m.weapon] <= 0) {
      this.startReload(now);
      return;
    }
    m.lastShot = now;
    m.ammo[m.weapon]--;
    const { origin, dir } = this.aim(w.spread);
    this.send({ t: 'shoot', w: m.weapon, o: origin.map(r2), d: dir.map(r4) });
    this.spawnBullet({ o: origin, d: dir, range: w.range, by: ['p', this.myId], mode: 'me' });
    this.playShot(origin, m.weapon);
    this.notifyShot(origin, ['p', this.myId]);
    if (m.ammo[m.weapon] === 0) this.startReload(now);
  }

  /** Muzzle position and shot direction toward whatever is under the crosshair. */
  aim(spread) {
    const m = this.me;
    const cam = this.camPos, dir = this.camDir;
    const fwd = [-Math.sin(m.yaw), 0, -Math.cos(m.yaw)], right = [Math.cos(m.yaw), 0, -Math.sin(m.yaw)];
    const origin = [
      m.x + right[0] * 0.35 + fwd[0] * 0.3,
      m.y + geo.MUZZLE_HEIGHT,
      m.z + right[2] * 0.35 + fwd[2] * 0.3,
    ];

    // ray from the camera, starting level with the player so nothing behind us counts
    const s0 = Math.max(0, geo.dot(geo.sub([m.x, m.y + geo.MUZZLE_HEIGHT, m.z], cam), dir));
    const a = geo.add(cam, geo.scale(dir, s0)), e = geo.add(cam, geo.scale(dir, s0 + 300));
    let t = geo.segBuildings(a, e, this.buildings);
    if (e[1] < 0) t = Math.min(t, a[1] / (a[1] - e[1]));
    for (const [k, id, pos] of this.targets()) {
      if (k === 'p' && id === this.myId) continue;
      t = Math.min(t, geo.capsuleHit(a, e, pos));
    }
    for (const c of this.allCars()) t = Math.min(t, veh.segCar(a, e, c, c.stats));
    const target = geo.lerp(a, e, Math.min(t, 1));
    const toTarget = geo.sub(target, origin);
    let d = Math.hypot(...toTarget) > 1.5 ? geo.normalize(toTarget) : dir;
    d = geo.normalize(d.map((v) => v + (Math.random() * 2 - 1) * spread));
    return { origin, dir: d };
  }

  /** Living characters that bullets can hit: [kind, id, pos]. */
  targets() {
    const out = [];
    for (const p of this.players.values()) {
      const inCar = p.id === this.myId ? this.driving : p.vehicle;
      if (p.alive && p.pos && !inCar) out.push(['p', p.id, p.pos]);
    }
    for (const n of this.npcs.values()) if (n.alive && n.pos) out.push(['n', n.id, n.pos]);
    return out;
  }

  lineOfSight(npc, pos) {
    return geo.lineOfSight(
      [npc.x, npc.y + geo.EYE_HEIGHT, npc.z],
      [pos.x, pos.y + geo.CHEST_HEIGHT, pos.z],
      this.buildings,
    );
  }

  // ---------------------------------------------------------------- NPC hosting

  npcFire(n, o, d, range) {
    const origin = o.map(r2), dir = d.map(r4);
    this.npcShots.push([n.id, ...origin, ...dir]);
    this.spawnBullet({ o: origin, d, range, by: ['n', n.id], mode: 'npc' });
    this.shotAtMyCar(origin, d, range, NPC_TYPES[n.type]?.damage);
    this.playShot(origin, 'npc');
    this.notifyShot(origin, ['n', n.id]);
  }

  notifyShot(o, by) {
    if (!this.isHost) return;
    for (const n of this.npcs.values()) n.brain?.onShot(o, by);
  }

  /** Spawns a thug, guard or civilian, or a scripted NPC by its id, in front of me. */
  spawnNpc(type) {
    if (!this.isHost) {
      this.hud.feed('Only the host can spawn NPCs (press H to become host if there is none)');
      return;
    }
    const m = this.me;
    const p = { x: m.x - Math.sin(m.yaw) * 8, y: 0, z: m.z - Math.cos(m.yaw) * 8 };
    geo.collide(p, this.buildings);
    const def = this.npcKinds.get(type);
    if (def) this.spawnScripted(def, p.x, p.z, geo.wrapAngle(m.yaw + Math.PI));
    else this.send({ t: 'npcSpawn', type, p: [r2(p.x), 0, r2(p.z)], r: r4(geo.wrapAngle(m.yaw + Math.PI)) });
  }

  spawnScripted(def, x, z, r = 0, slot = null) {
    x = r2(x);
    z = r2(z);
    this.pendingSpawns.push({ def, x, z, slot, t: performance.now() });
    this.send({ t: 'npcSpawn', type: def.type, p: [x, 0, z], r: r4(r) });
  }

  /**
   * Host: keeps one of each scripted NPC at each of its `spawn` points, and
   * brings them back `respawn` seconds after they die (default 60).
   */
  maintainScripted(now) {
    if (now - this.lastMaintain < 1000 || now - this.hostSince < 2000) return; // wait for snapshots first
    this.lastMaintain = now;
    this.pendingSpawns = this.pendingSpawns.filter((s) => now - s.t < 5000);
    const claimed = new Set([...this.spawnSlots.values()].map((s) => s.npcId));
    for (const def of this.content.npcs) {
      (def.spawn ?? []).forEach((pt, i) => {
        const key = `${def.id}:${i}`;
        const at = Array.isArray(pt) ? { x: pt[0], z: pt[1], r: pt[2] ?? 0 } : pt;
        let slot = this.spawnSlots.get(key);
        if (!slot) {
          // after a host change: adopt an existing NPC of this kind, nearest first
          let best = null, bestD = Infinity;
          for (const n of this.npcs.values()) {
            if (n.kind !== def || !n.alive || claimed.has(n.id)) continue;
            const d = Math.hypot(n.x - at.x, n.z - at.z);
            if (d < bestD) [best, bestD] = [n, d];
          }
          slot = { npcId: best?.id ?? null, goneAt: best ? null : -Infinity };
          if (best) claimed.add(best.id);
          this.spawnSlots.set(key, slot);
        }
        const npc = slot.npcId != null ? this.npcs.get(slot.npcId) : null;
        if (npc?.alive) return;
        slot.goneAt ??= now;
        const wait = def.respawn === false ? Infinity : (def.respawn ?? 60) * 1000;
        if (slot.goneAt !== -Infinity && now - slot.goneAt < wait) return;
        if (this.pendingSpawns.some((s) => s.slot === key)) return;
        slot.npcId = null;
        slot.goneAt = now + 5000; // don't ask again while the server answers
        this.spawnScripted(def, at.x, at.z, at.r ?? 0, key);
      });
    }
  }

  /** A scripted NPC talks: a chat line everyone's client turns into a speech bubble. */
  npcSay(n, text) {
    this.sayQueue.push(`[npc ${n.id}] ${text.slice(0, 180)}`);
    if (this.sayQueue.length > 10) this.sayQueue.shift();
  }

  /** Spawn a mix of NPCs along the streets around the player. */
  populate() {
    if (!this.isHost) return;
    const types = ['thug', 'thug', 'thug', 'guard', 'guard', 'civilian', 'civilian', 'civilian', 'civilian', 'civilian', 'civilian', 'civilian'];
    const room = Math.max(0, 40 - this.npcs.size);
    for (const type of types.slice(0, room)) {
      const road = Math.round((this.me.x + (Math.random() * 2 - 1) * 120) / 60) * 60;
      const along = this.me.z + (Math.random() * 2 - 1) * 120;
      const [x, z] = Math.random() < 0.5 ? [road + (Math.random() * 6 - 3), along] : [along, road + (Math.random() * 6 - 3)];
      const p = { x: clamp(x, -260, 260), y: 0, z: clamp(z, -260, 260) };
      geo.collide(p, this.buildings);
      this.send({ t: 'npcSpawn', type, p: [r2(p.x), 0, r2(p.z)], r: r4(Math.random() * 6.28 - 3.14) });
    }
  }

  // ---------------------------------------------------------------- bullets & effects

  spawnBullet({ o, d, range, by, mode }) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...o, ...o], 3));
    const line = new THREE.Line(g, this.bulletMat);
    line.frustumCulled = false;
    this.world.level.add(line);
    this.bullets.push({ p: [...o], d, left: range, traveled: 0, by, mode, line, dead: false });
  }

  updateBullets(dt) {
    if (!this.bullets.length) return;
    const chars = this.targets();
    const cars = this.allCars();
    for (const b of this.bullets) {
      const step = Math.min(BULLET_SPEED * dt, b.left);
      const a = b.p, e = geo.add(a, geo.scale(b.d, step));
      let t = geo.segBuildings(a, e, this.buildings);
      let hit = null;
      if (e[1] < 0 && a[1] >= 0) t = Math.min(t, a[1] / (a[1] - e[1]));
      for (const [k, id, pos] of chars) {
        if (b.by && k === b.by[0] && id === b.by[1]) continue;
        const s = geo.capsuleHit(a, e, pos);
        if (s < t) {
          t = s;
          hit = [k, id];
        }
      }
      for (const c of cars) {
        if (Math.abs(c.x - a[0]) > step + 6 || Math.abs(c.z - a[2]) > step + 6) continue;
        const s = veh.segCar(a, e, c, c.stats);
        if (s < t) {
          t = s;
          hit = null; // the car takes it (the driver's client counts the damage)
        }
      }
      if (t <= 1) {
        b.p = geo.lerp(a, e, t);
        b.traveled += step * t;
        b.dead = true;
        this.spark(b.p);
        if (hit) this.reportHit(b, hit);
      } else {
        b.p = e;
        b.traveled += step;
        b.left -= step;
        if (b.left <= 0) b.dead = true;
      }
      const tail = geo.sub(b.p, geo.scale(b.d, Math.min(4, b.traveled)));
      const attr = b.line.geometry.attributes.position;
      attr.setXYZ(0, ...tail);
      attr.setXYZ(1, ...b.p);
      attr.needsUpdate = true;
    }
    for (const b of this.bullets) {
      if (!b.dead) continue;
      this.world.level.remove(b.line);
      b.line.geometry.dispose();
    }
    this.bullets = this.bullets.filter((b) => !b.dead);
  }

  reportHit(bullet, [k, id]) {
    if (bullet.mode === 'me') {
      this.send({ t: 'hit', k, id });
    } else if (bullet.mode === 'npc' && k === 'p') {
      this.npcHits.push([bullet.by[1], id]);
    }
  }

  spark(p) {
    const mesh = new THREE.Mesh(this.sparkGeo, this.sparkMat);
    mesh.position.set(...p);
    this.world.level.add(mesh);
    this.effects.push({ obj: mesh, ttl: 0.12, life: 0.12 });
  }

  updateEffects(dt) {
    for (const fx of this.effects) {
      fx.ttl -= dt;
      const left = Math.max(0.01, fx.ttl / fx.life);
      if (fx.grow) {
        // smoke, fire and blasts: rise, swell and fade
        fx.obj.position.y += (fx.rise ?? 0) * dt;
        fx.obj.scale.setScalar(0.4 + (1 - left) * fx.grow);
        if (fx.obj.material.transparent && !fx.rise) fx.obj.material.opacity = left;
      } else {
        fx.obj.scale.setScalar(left * 1.5);
      }
      if (fx.ttl <= 0) {
        this.world.level.remove(fx.obj);
        if (fx.obj.material !== this.smokeMat && fx.obj.material !== this.fireMat && fx.obj.material !== this.sparkMat) fx.obj.material.dispose();
      }
    }
    this.effects = this.effects.filter((fx) => fx.ttl > 0);
  }

  playShot(o, kind) {
    const m = this.me;
    sfx.shot(Math.hypot(o[0] - m.x, o[1] - m.y, o[2] - m.z), kind);
  }

  // ---------------------------------------------------------------- vehicles

  addParked({ x, z, heading, mod, color, model, hp = null, wrecked = false }) {
    mod ??= this.content.vehicles[0];
    model ??= new CarModel(mod, color);
    model.setPose(x, z, heading);
    if (!model.object.parent) this.world.level.add(model.object);
    const id = ++this.parkedSeq;
    const stats = veh.statsOf(mod);
    const car = { id, x, z, heading, mod, color, model, stats, hp: hp ?? stats.hp, wrecked, vx: 0, vz: 0 };
    if (wrecked) this.burnOut(car);
    this.parked.set(id, car);
    return car;
  }

  /** Takes a parked car off the street. Its model is kept for whoever is driving it. */
  takeParked(id) {
    const car = this.parked.get(id);
    this.parked.delete(id);
    return car;
  }

  /** Nearest drivable parked car (optionally of one type). reach=true: close enough to get in. */
  nearestParked(x, z, mod = null, reach = false) {
    let best = null, bestD = reach ? Infinity : 8;
    for (const c of this.parked.values()) {
      if (c.wrecked || (mod && c.mod !== mod)) continue;
      const d = Math.hypot(c.x - x, c.z - z);
      if (reach && d > c.stats.length / 2 + 1.6) continue;
      if (d < bestD) {
        best = c;
        bestD = d;
      }
    }
    return best;
  }

  /** Every car in the world: parked, mine, and other players'. */
  allCars() {
    const cars = [...this.parked.values()];
    if (this.driving) cars.push(this.driving);
    for (const p of this.players.values()) if (p.vehicle) cars.push(p.vehicle);
    return cars;
  }

  toggleVehicle() {
    if (!this.me.alive || this.me.knock) return;
    if (this.driving) {
      if (!this.driving.dying) this.exitVehicle();
      return;
    }
    const car = this.nearestParked(this.me.x, this.me.z, null, true);
    if (car && this.me.y < 2) this.enterVehicle(car);
  }

  enterVehicle(car) {
    this.takeParked(car.id);
    const m = this.me;
    this.driving = { ...car, speed: 0, steer: 0, vx: 0, vz: 0, hist: [], dying: 0 };
    Object.assign(m, { x: car.x, y: 0, z: car.z, vy: 0, yaw: car.heading, reloading: false });
    this.mouseDown = false;
  }

  exitVehicle({ wrecked = false } = {}) {
    const d = this.driving;
    const m = this.me;
    this.driving = null;
    sfx.engine(null);
    // step out on the driver's side (left)
    const out = d.stats.width / 2 + 0.7;
    const p = { x: d.x - Math.cos(d.heading) * out, y: 0, z: d.z + Math.sin(d.heading) * out };
    geo.collide(p, this.buildings);
    Object.assign(m, { x: p.x, y: 0, z: p.z, vy: 0, anim: 0, yaw: d.heading });
    this.addParked({ ...d, wrecked });
  }

  updateDriving(dt, now) {
    const d = this.driving, m = this.me, k = this.keys;
    const input = d.dying
      ? { throttle: 0, steer: 0, handbrake: false } // on fire: the engine's dead
      : {
          throttle: (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0),
          steer: (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0) - (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0),
          handbrake: k.has('Space'),
        };
    veh.driveCar(d, d.stats, input, dt);
    const others = this.allCars().filter((c) => c !== d);
    if (veh.collideCar(d, d.stats, this.buildings, others)) d.speed *= Math.max(0, 1 - dt * 12);
    d.x = clamp(d.x, -BOUND + 3, BOUND - 3);
    d.z = clamp(d.z, -BOUND + 3, BOUND - 3);
    d.vx = -Math.sin(d.heading) * d.speed;
    d.vz = -Math.cos(d.heading) * d.speed;
    // recent poses, because shooters aim at where they saw us a moment ago
    d.hist.push({ t: now, x: d.x, z: d.z, heading: d.heading });
    while (d.hist.length && d.hist[0].t < now - 400) d.hist.shift();

    const anim = veh.vehicleAnim(d.mod.id, d.dying ? 0 : d.hp / d.stats.hp);
    Object.assign(m, { x: d.x, y: 0, z: d.z, vy: 0, anim, onGround: true });
    // swing the camera back behind the car when the mouse is idle
    if (now - this.lastMouse > 1200 && Math.abs(d.speed) > 3) {
      m.yaw = lerpAngle(m.yaw, d.heading, Math.min(1, dt * 2.5));
      m.pitch += (-0.18 - m.pitch) * Math.min(1, dt * 2);
    }
    d.model.setPose(d.x, d.z, d.heading);
    d.model.update(dt, d.speed, d.steer);
    sfx.engine(d.dying ? null : Math.abs(d.speed) / d.stats.maxSpeed);

    // out of health: burn for a moment (so everyone sees it), then blow up
    if (d.dying && now >= d.dying) {
      this.explode(d.x, d.z);
      this.exitVehicle({ wrecked: true });
      const v = veh.blastImpact(d.x, d.z, this.me);
      if (v) this.me.knock = { ...v, t: 0 };
      this.hud.feed('Your car blew up!');
    }
  }

  /** A bullet was fired (o, unit direction d): if it hits the car I'm driving, the car takes the damage. */
  shotAtMyCar(o, d, range, damage) {
    const car = this.driving;
    if (!car || car.dying || !damage) return;
    if (Math.hypot(o[0] - car.x, o[2] - car.z) > range + 10) return;
    const e = geo.add(o, geo.scale(d, range));
    const wall = geo.segBuildings(o, e, this.buildings);
    // where I am now, and where the shooter probably saw me (~100-250 ms ago)
    const poses = [car, ...car.hist.filter((h, i) => i % 3 === 0)];
    const hit = poses.some((pose) => veh.segCar(o, e, pose, car.stats) < wall);
    if (!hit) return;
    car.hp = Math.max(0, car.hp - damage);
    this.hud.damage();
    if (car.hp <= 0) {
      car.dying = performance.now() + 700;
      this.hud.feed("Your car is on fire! It's going to blow!");
    }
  }

  /** Cars sending people flying. Each client launches only what it simulates: itself, and NPCs if it's the host. */
  carImpacts(now) {
    const me = this.me;
    const cars = [];
    if (this.driving) cars.push([this.driving, ['p', this.myId]]);
    for (const p of this.players.values()) if (p.vehicle) cars.push([p.vehicle, ['p', p.id]]);
    if (!cars.length) return;

    const fresh = (key) => {
      if (now - (this.recentHits.get(key) ?? -Infinity) < HIT_COOLDOWN) return false;
      this.recentHits.set(key, now);
      return true;
    };
    for (const [car, by] of cars) {
      const mine = car === this.driving;
      // me, on foot
      if (!mine && me.alive && !this.driving) {
        const v = veh.carImpact(car, me);
        if (v && fresh(`${by[1]}:me`)) {
          me.knock = { ...v, t: 0 };
          me.onGround = false;
          sfx.thump(0);
          this.hud.damage();
          this.hud.feed(`${this.nameOf(by)} ran you over`);
        }
      }
      // NPCs: the host moves them, so the host launches them
      for (const n of this.npcs.values()) {
        if (!n.alive) continue;
        const pos = this.isHost ? n : n.pos;
        if (!pos) continue;
        const v = veh.carImpact(car, pos);
        if (!v || !fresh(`${by[1]}:n${n.id}`)) continue;
        if (this.isHost) {
          n.knock = { ...v, t: 0 };
          n.brain?.onRunOver(by, this);
        }
        if (mine) this.bump();
      }
      // other players launch themselves; the driver just feels the bump
      if (mine) {
        for (const p of this.players.values()) {
          if (p.id === this.myId || !p.alive || p.vehicle || !p.pos) continue;
          if (veh.carImpact(car, p.pos) && fresh(`me:p${p.id}`)) this.bump();
        }
      }
    }
  }

  bump() {
    this.driving.speed *= 0.8;
    sfx.thump(0);
  }

  explode(x, z) {
    const flash = new THREE.Mesh(this.puffGeo, this.blastMat.clone());
    flash.position.set(x, 1.2, z);
    this.world.level.add(flash);
    this.effects.push({ obj: flash, ttl: 0.5, life: 0.5, grow: 14 });
    for (let i = 0; i < 8; i++) this.puff(x, z, true, 2.5);
    sfx.boom(Math.hypot(x - this.me.x, z - this.me.z));
    // the blast throws people around (no damage: the server only knows about bullets)
    const me = this.me;
    if (me.alive && !this.driving) {
      const v = veh.blastImpact(x, z, me);
      if (v) me.knock = { ...v, t: 0 };
    }
    if (this.isHost) {
      for (const n of this.npcs.values()) {
        const v = n.alive && veh.blastImpact(x, z, n);
        if (v) n.knock = { ...v, t: 0 };
      }
    }
  }

  /** Turns a parked car into a burnt-out wreck. */
  burnOut(car) {
    car.wrecked = true;
    car.burnUntil = performance.now() + 20000;
    car.model.object.traverse((o) => {
      if (!o.material?.color) return;
      o.material = o.material.clone();
      o.material.color.multiplyScalar(0.06); // colors are linear, so this is charcoal
    });
  }

  puff(x, z, fire, spread = 0.6) {
    const mesh = new THREE.Mesh(this.puffGeo, fire ? this.fireMat : this.smokeMat);
    mesh.position.set(x + (Math.random() - 0.5) * spread, 1.3, z + (Math.random() - 0.5) * spread);
    this.world.level.add(mesh);
    const life = fire ? 0.5 : 1.6;
    this.effects.push({ obj: mesh, ttl: life, life, rise: fire ? 2.5 : 2, grow: fire ? 1.2 : 2.5 });
  }

  /** Damaged cars smoke, badly damaged ones burn, wrecks smoulder. */
  carSmoke(dt, now) {
    for (const c of this.allCars()) {
      const hp = c.wrecked ? (now < c.burnUntil ? 0.1 : 1) : c.dying ? 0 : c.hp / c.stats.hp;
      if (hp >= 0.5) continue;
      c.smokeAt = (c.smokeAt ?? 0) - dt;
      if (c.smokeAt > 0) continue;
      c.smokeAt = hp < 0.2 ? 0.08 : 0.2;
      // from the engine, at the front
      const f = c.stats.length * 0.35;
      this.puff(c.x - Math.sin(c.heading) * f, c.z - Math.cos(c.heading) * f, hp < 0.2 && Math.random() < 0.5);
    }
  }

  /** Other players drive by sending a vehicle code as their anim value. */
  syncRemoteVehicle(p, dt) {
    const inCar = p.alive && veh.isVehicleAnim(p.pos.a);
    const info = inCar ? veh.decodeVehicleAnim(p.pos.a) : null;
    if (inCar && !p.vehicle) {
      const mod = this.vehicleByCode.get(info.code) ?? this.content.vehicles[0];
      // they probably took the parked car of that type next to them
      const near = this.nearestParked(p.pos.x, p.pos.z, mod);
      const car = near ? this.takeParked(near.id) : null;
      const color = car?.color ?? pick(mod.colors?.length ? mod.colors : veh.CAR_COLORS, p.name);
      const model = car?.model ?? new CarModel(mod, color);
      if (!model.object.parent) this.world.level.add(model.object);
      const stats = veh.statsOf(mod);
      p.vehicle = { mod, color, model, stats, hp: stats.hp, x: p.pos.x, z: p.pos.z, heading: p.pos.r, speed: 0, vx: 0, vz: 0 };
    } else if (!inCar && p.vehicle) {
      this.parkRemoteVehicle(p);
    }
    if (p.vehicle && inCar) {
      const v = p.vehicle;
      const dx = p.pos.x - v.x, dz = p.pos.z - v.z;
      if (dt > 0) {
        const s = Math.min(1, dt * 12); // smooth out snapshot jitter
        v.vx += (dx / dt - v.vx) * s;
        v.vz += (dz / dt - v.vz) * s;
      }
      v.speed = -Math.sin(v.heading) * v.vx - Math.cos(v.heading) * v.vz;
      v.hp = info.hp * v.stats.hp;
      v.lastHp = info.hp;
      Object.assign(v, { x: p.pos.x, z: p.pos.z, heading: p.pos.r });
      v.model.setPose(v.x, v.z, v.heading);
      v.model.update(dt, v.speed, 0);
    }
    p.avatar.body.visible = !p.vehicle;
  }

  parkRemoteVehicle(p) {
    const v = p.vehicle;
    p.vehicle = null;
    // their car was at zero health when they got out: it blew up
    const wrecked = v.lastHp === 0;
    if (wrecked) this.explode(v.x, v.z);
    this.addParked({ x: v.x, z: v.z, heading: v.heading, mod: v.mod, color: v.color, model: v.model, hp: v.hp, wrecked });
  }

  // ---------------------------------------------------------------- camera, network, HUD

  updateCamera() {
    const m = this.me;
    const cp = Math.cos(m.pitch);
    const dir = [-Math.sin(m.yaw) * cp, Math.sin(m.pitch), -Math.cos(m.yaw) * cp];
    const right = [Math.cos(m.yaw), 0, -Math.sin(m.yaw)];
    const side = this.driving ? 0 : 0.7;
    const pivot = [m.x + right[0] * side, m.y + (this.driving ? 2.4 : 1.75), m.z + right[2] * side];
    let cam = geo.sub(pivot, geo.scale(dir, this.driving ? 9 : 4.5));
    // don't let buildings get between the camera and the player
    const t = geo.segBuildings(pivot, cam, this.buildings);
    if (t < 1) cam = geo.lerp(pivot, cam, Math.max(0, t - 0.05));
    cam[1] = Math.max(cam[1], 0.3);
    this.camPos = cam;
    this.camDir = dir;
    const c = this.world.camera;
    c.position.set(...cam);
    c.lookAt(cam[0] + dir[0], cam[1] + dir[1], cam[2] + dir[2]);
  }

  netTick(now) {
    if (now - this.lastState < SEND_MS) return;
    this.lastState = now;
    const m = this.me;
    const yaw = this.driving ? this.driving.heading : m.yaw;
    if (m.alive) this.send({ t: 'state', p: [r2(m.x), r2(m.y), r2(m.z)], r: r4(geo.wrapAngle(yaw)), a: m.anim });
    if (this.isHost) this.sendNpcBatch();
    if (this.sayQueue.length && now - this.lastSay > 350) {
      this.lastSay = now;
      this.send({ t: 'chat', text: this.sayQueue.shift() });
    }
  }

  sendNpcBatch() {
    const msg = { t: 'npc' };
    const s = [];
    for (const n of this.npcs.values()) {
      // scripted NPCs add their kind to the anim value, so other clients know what they are
      if (n.alive) s.push([n.id, r2(n.x), r2(n.y), r2(n.z), r4(geo.wrapAngle(n.r)), n.kind ? npcKindAnim(n.kind.id, n.a) : n.a]);
    }
    if (s.length) msg.s = s;
    if (this.npcShots.length) msg.f = this.npcShots;
    if (this.npcHits.length) msg.h = this.npcHits;
    if (msg.s || msg.f || msg.h) this.send(msg);
    this.npcShots = [];
    this.npcHits = [];
  }

  hudTick(now) {
    const m = this.me;
    const host = this.hostId == null ? null : this.players.get(this.hostId)?.name ?? '?';
    let npcs = 0;
    for (const n of this.npcs.values()) if (n.alive) npcs++;
    this.hud.stats({
      hp: m.hp, weapon: m.weapon, ammo: m.ammo[m.weapon], mag: WEAPONS[m.weapon].mag,
      reloading: m.reloading, players: this.players.size, npcs, host, isHost: this.isHost,
      speed: this.driving ? Math.abs(this.driving.speed) * 3.6 : null,
      carHp: this.driving ? Math.ceil((100 * this.driving.hp) / this.driving.stats.hp) : null,
    });
    let prompt = '';
    if (this.driving) prompt = this.driving.dying ? '' : `F: get out of the ${this.driving.mod.name ?? this.driving.mod.id}`;
    else if (m.alive) {
      const c = this.nearestParked(m.x, m.z, null, true);
      if (c) prompt = `F: drive the ${c.mod.name ?? c.mod.id}`;
    }
    this.hud.prompt(prompt);
    if (now - this.lastMap > 100) {
      this.lastMap = now;
      this.hud.minimap(this);
    }
  }
}

// ---------------------------------------------------------------- interpolation

function pushSample(rec, s) {
  rec.buf.push(s);
  if (rec.buf.length > 30) rec.buf.shift();
}

function lerpAngle(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function interpolate(rec, rt) {
  const buf = rec.buf;
  if (!buf.length) return;
  // drop samples we no longer need
  while (buf.length > 2 && buf[1].t <= rt) buf.shift();
  const a = buf[0], b = buf[1];
  if (!b || rt <= a.t) {
    rec.pos = { x: a.x, y: a.y, z: a.z, r: a.r, a: a.a };
    return;
  }
  if (rt >= b.t) {
    rec.pos = { x: b.x, y: b.y, z: b.z, r: b.r, a: b.a };
    return;
  }
  const t = (rt - a.t) / (b.t - a.t);
  rec.pos = {
    x: a.x + (b.x - a.x) * t,
    y: a.y + (b.y - a.y) * t,
    z: a.z + (b.z - a.z) * t,
    r: lerpAngle(a.r, b.r, t),
    a: t < 0.5 ? a.a : b.a,
  };
}
