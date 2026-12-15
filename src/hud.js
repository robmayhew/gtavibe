// On-screen HUD, chat, kill feed, pause menu and minimap.
// Names and chat come from other players: always insert them as text, never HTML.

import { ROAD_SPACING, ROAD_WIDTH, CITY_EXTENT } from './city.js';
import { NPC_TYPES } from './npcAI.js';

const $ = (id) => document.getElementById(id);

export class Hud {
  constructor() {
    this.root = $('hud');
    this.chatInput = $('chatInput');
    this.pause = $('pause');
    this.map = $('minimap');
    this.cache = {};
  }

  enterGame(name) {
    this.root.hidden = false;
    $('instName').textContent = name;
    $('feed').replaceChildren();
    $('chatLog').replaceChildren();
    this.center('');
    this.cache = {};
  }

  exitGame() {
    this.root.hidden = true;
    this.pause.hidden = true;
  }

  bindPause(actions) {
    $('btnResume').onclick = actions.resume;
    $('btnClaim').onclick = actions.claimHost;
    $('btnThug').onclick = () => actions.spawn('thug');
    $('btnGuard').onclick = () => actions.spawn('guard');
    $('btnCivilian').onclick = () => actions.spawn('civilian');
    $('btnPopulate').onclick = actions.populate;
    $('btnClear').onclick = actions.clear;
    $('btnLeave').onclick = actions.leave;
    // one button per scripted NPC in content/npcs
    $('scriptedRow').replaceChildren(
      ...actions.scripted.map((def) => {
        const b = document.createElement('button');
        b.className = 'secondary';
        b.textContent = `Spawn ${def.name ?? def.id}`;
        b.onclick = () => actions.spawn(def.id);
        return b;
      }),
    );
    $('scriptedRow').hidden = !actions.scripted.length;
  }

  showPause(show, isHost, hostFree, me) {
    this.pause.hidden = !show;
    $('hostTools').hidden = !isHost;
    $('btnClaim').hidden = !hostFree;
    // handy when writing NPC routes or editing the map
    if (show && me) $('where').textContent = `You are at x ${me.x.toFixed(1)}, z ${me.z.toFixed(1)}`;
  }

  #set(key, value, apply) {
    if (this.cache[key] === value) return;
    this.cache[key] = value;
    apply(value);
  }

  stats({ hp, weapon, ammo, mag, reloading, players, npcs, host, isHost, speed, carHp }) {
    this.#set('hp', hp, (v) => {
      $('hpFill').style.width = `${Math.max(0, v)}%`;
      $('hpFill').style.background = v > 50 ? '#4cd964' : v > 25 ? '#ffcc00' : '#ff3b30';
      $('hpText').textContent = Math.max(0, Math.round(v));
    });
    const driving = speed != null;
    this.#set('driving', driving, (v) => ($('crosshair').hidden = v));
    this.#set('weapon', driving ? `CAR ${Math.max(0, carHp)}%` : weapon.toUpperCase(), (v) => ($('weapon').textContent = v));
    this.#set('ammo', driving ? `${Math.round(speed)} km/h` : reloading ? 'RELOADING' : `${ammo} / ${mag}`, (v) => ($('ammo').textContent = v));
    this.#set('players', `${players} player${players === 1 ? '' : 's'} · ${npcs} NPC${npcs === 1 ? '' : 's'}`, (v) => ($('counts').textContent = v));
    this.#set('host', isHost ? 'You are the host' : host ? `Host: ${host}` : 'No host (press H)', (v) => {
      $('hostLabel').textContent = v;
      $('hostLabel').classList.toggle('me', isHost);
    });
  }

  feed(text) {
    const feed = $('feed');
    const div = document.createElement('div');
    div.textContent = text;
    feed.append(div);
    while (feed.children.length > 6) feed.firstChild.remove();
    setTimeout(() => div.remove(), 7000);
  }

  chat(name, text, color) {
    const log = $('chatLog');
    const div = document.createElement('div');
    const who = document.createElement('b');
    who.textContent = `${name}: `;
    who.style.color = /^#[0-9a-f]{6}$/i.test(color) ? color : '#fff';
    div.append(who, document.createTextNode(text));
    log.append(div);
    while (log.children.length > 8) log.firstChild.remove();
    setTimeout(() => div.classList.add('old'), 15000);
  }

  openChat() {
    this.chatInput.hidden = false;
    this.chatInput.value = '';
    $('chatLog').classList.add('open');
    this.chatInput.focus();
  }

  closeChat() {
    this.chatInput.hidden = true;
    this.chatInput.blur();
    $('chatLog').classList.remove('open');
  }

  prompt(text) {
    this.#set('prompt', text, (v) => {
      $('prompt').textContent = v;
      $('prompt').hidden = !v;
    });
  }

  center(text) {
    $('centerMsg').textContent = text;
  }

  hitmarker() {
    const el = $('hitmarker');
    el.classList.remove('show');
    void el.offsetWidth; // restart the animation
    el.classList.add('show');
  }

  damage() {
    const el = $('damage');
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
  }

  /** North-up is replaced by heading-up: the player's forward always points up. */
  minimap(game) {
    const c = this.map, ctx = c.getContext('2d');
    const S = c.width, half = S / 2, scale = S / 220;
    const me = game.me;

    ctx.save();
    ctx.clearRect(0, 0, S, S);
    ctx.beginPath();
    ctx.arc(half, half, half - 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = 'rgba(30, 36, 30, 0.85)';
    ctx.fillRect(0, 0, S, S);

    ctx.translate(half, half);
    ctx.scale(scale, scale);
    ctx.rotate(me.yaw);
    ctx.translate(-me.x, -me.z);

    ctx.fillStyle = '#3a3d42';
    const ext = CITY_EXTENT + 20;
    for (let k = -CITY_EXTENT; k <= CITY_EXTENT; k += ROAD_SPACING) {
      ctx.fillRect(-ext, k - ROAD_WIDTH / 2, ext * 2, ROAD_WIDTH);
      ctx.fillRect(k - ROAD_WIDTH / 2, -ext, ROAD_WIDTH, ext * 2);
    }
    ctx.fillStyle = '#8a93a0';
    for (const b of game.buildings) {
      if (Math.abs(b.x - me.x) > 170 || Math.abs(b.z - me.z) > 170) continue;
      ctx.fillRect(b.minX, b.minZ, b.w, b.d);
    }
    const dot = (x, z, r, color) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, z, r, 0, Math.PI * 2);
      ctx.fill();
    };
    ctx.fillStyle = '#5fa8d3';
    for (const c of game.parked.values()) {
      ctx.fillStyle = c.wrecked ? '#555' : '#5fa8d3';
      if (Math.abs(c.x - me.x) > 170 || Math.abs(c.z - me.z) > 170) continue;
      ctx.save();
      ctx.translate(c.x, c.z);
      ctx.rotate(-c.heading);
      ctx.fillRect(-c.stats.width / 2, -c.stats.length / 2, c.stats.width, c.stats.length);
      ctx.restore();
    }
    for (const n of game.npcs.values()) {
      if (!n.alive || !n.pos) continue;
      dot(n.pos.x, n.pos.z, 2.2, NPC_TYPES[n.type]?.armed ? '#ff4d4f' : '#e8e8e8');
    }
    for (const p of game.players.values()) {
      if (p.id === game.myId || !p.alive || !p.pos) continue;
      dot(p.pos.x, p.pos.z, 3, p.color);
    }
    ctx.restore();

    // you: arrow pointing up
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(half, half - 7);
    ctx.lineTo(half + 5, half + 5);
    ctx.lineTo(half, half + 2);
    ctx.lineTo(half - 5, half + 5);
    ctx.closePath();
    ctx.fill();
  }
}
