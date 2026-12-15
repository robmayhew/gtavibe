// Entry point: loads content, runs the lobby, and hands over to Game on `welcome`.

import { Net } from './net.js';
import { loadContent } from './content.js';
import { Game } from './game.js';
import { Hud } from './hud.js';
import * as sfx from './audio.js';

const SERVERS = {
  production: 'wss://gtavibeserver.cl1p.net/ws',
  local: 'ws://localhost:8080/ws',
};

const $ = (id) => document.getElementById(id);
const store = {
  get: (k, d) => localStorage.getItem(`vibe.${k}`) ?? d,
  set: (k, v) => localStorage.setItem(`vibe.${k}`, v),
};

const ui = {
  lobby: $('lobby'),
  server: $('server'),
  customUrl: $('customUrl'),
  status: $('status'),
  name: $('name'),
  color: $('color'),
  list: $('instances'),
  error: $('lobbyError'),
  newName: $('newName'),
  newHost: $('newHost'),
  contentInfo: $('contentInfo'),
};

const content = await loadContent();
const hud = new Hud();
const game = new Game({ canvas: $('game'), content, hud });

ui.contentInfo.textContent =
  `Content: ${content.characters.length} character(s), ${content.buildings.length} building style(s), ${content.vehicles.length} vehicle(s), ${content.scenes.length} scene(s), ${content.npcs.length} scripted NPC(s)` +
  (content.errors.length ? ` · ${content.errors.length} failed to load (see console)` : '');

// ---------------------------------------------------------------- settings

ui.name.value = store.get('name', `Player${Math.floor(Math.random() * 1000)}`);
ui.color.value = store.get('color', `#${Math.floor(Math.random() * 0xffffff).toString(16).padStart(6, '0')}`);
ui.server.value = store.get('server', 'production');
ui.customUrl.value = store.get('customUrl', 'ws://localhost:8080/ws');
ui.customUrl.hidden = ui.server.value !== 'custom';

ui.name.addEventListener('change', () => store.set('name', ui.name.value.trim()));
ui.color.addEventListener('change', () => store.set('color', ui.color.value));
ui.server.addEventListener('change', () => {
  store.set('server', ui.server.value);
  ui.customUrl.hidden = ui.server.value !== 'custom';
  connect();
});
ui.customUrl.addEventListener('change', () => {
  store.set('customUrl', ui.customUrl.value.trim());
  connect();
});

const serverUrl = () => (ui.server.value === 'custom' ? ui.customUrl.value.trim() : SERVERS[ui.server.value]);
const identity = () => ({ name: ui.name.value.trim().slice(0, 16), color: ui.color.value });

// ---------------------------------------------------------------- connection

let net = null;

function connect() {
  net?.close();
  game.exit();
  showLobby();
  renderInstances([]);
  setStatus('Connecting…');
  let url;
  try {
    url = new URL(serverUrl()).href;
  } catch {
    setStatus('Invalid server URL', true);
    return;
  }
  net = new Net(url, {
    onOpen: () => setStatus('Connected'),
    onMessage,
    onClose: () => {
      game.exit();
      showLobby();
      renderInstances([]);
      setStatus('Disconnected. Retrying in 3 s…', true);
      setTimeout(() => {
        if (!net?.open) connect();
      }, 3000);
    },
  });
  game.send = (m) => net.send(m);
}

function onMessage(m) {
  switch (m.t) {
    case 'instances':
      game.exit(); // also the reply to `leave`
      showLobby();
      renderInstances(m.list ?? []);
      break;
    case 'welcome':
      ui.lobby.hidden = true;
      ui.error.textContent = '';
      game.enter(m);
      break;
    case 'error':
      if (game.active) game.handle(m);
      else ui.error.textContent = m.message;
      break;
    default:
      game.handle(m);
  }
}

// ---------------------------------------------------------------- lobby UI

function showLobby() {
  ui.lobby.hidden = false;
}

function setStatus(text, bad = false) {
  ui.status.textContent = text;
  ui.status.classList.toggle('bad', bad);
}

function join(instance, role) {
  sfx.unlock();
  store.set('name', ui.name.value.trim());
  ui.error.textContent = '';
  net?.send({ t: 'join', instance, role, ...identity() });
}

function renderInstances(list) {
  const rows = list.map((inst) => {
    const tr = document.createElement('tr');
    const cell = (text) => {
      const td = document.createElement('td');
      td.textContent = text;
      tr.append(td);
      return td;
    };
    cell(inst.name);
    cell(`${inst.players} / ${inst.max}`);
    cell(inst.host ?? '—');
    cell(inst.npcs);
    const actions = cell('');
    const play = document.createElement('button');
    play.textContent = 'Join';
    play.disabled = inst.players >= inst.max;
    play.onclick = () => join(inst.id, 'player');
    const host = document.createElement('button');
    host.textContent = 'Join as host';
    host.className = 'secondary';
    host.disabled = inst.host != null || inst.players >= inst.max;
    host.title = inst.host != null ? 'This instance already has a host' : 'Run the NPCs for everyone';
    host.onclick = () => join(inst.id, 'host');
    actions.append(play, host);
    return tr;
  });
  if (!rows.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');
    td.colSpan = 5;
    td.className = 'empty';
    td.textContent = net?.open ? 'No instances yet. Create one below.' : 'Not connected';
    tr.append(td);
    rows.push(tr);
  }
  ui.list.replaceChildren(...rows);
}

$('refresh').onclick = () => net?.send({ t: 'list' });
$('createForm').onsubmit = (e) => {
  e.preventDefault();
  const instanceName = ui.newName.value.trim();
  if (!instanceName) {
    ui.error.textContent = 'Give the instance a name';
    return;
  }
  sfx.unlock();
  net?.send({ t: 'create', instanceName: instanceName.slice(0, 24), role: ui.newHost.checked ? 'host' : 'player', ...identity() });
};

// handy from the browser console when debugging content
window.vibe = { game, content };

connect();
