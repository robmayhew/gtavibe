// A character in the world: a model from content/characters plus a name tag.

import * as THREE from 'three';
import { pick, asObject, fallbackCharacter } from './content.js';
import { KNOCKED_ANIM } from './vehicles.js';

export class Avatar {
  /**
   * role: 'player' | 'thug' | 'guard' | 'civilian'
   * key: used to pick a model deterministically (player name or NPC id)
   */
  constructor(content, { role, name, color, key, tag = true, max = null, hp = null, model = null }) {
    const options = content.characters.filter((c) => !c.appliesTo || c.appliesTo.includes(role));
    const mod = content.characters.find((c) => c.id === model) ?? pick(options.length ? options : content.characters, key);

    this.root = new THREE.Group();
    this.body = new THREE.Group(); // tipped over when dead
    this.root.add(this.body);

    const opts = { kind: role === 'player' ? 'player' : 'npc', type: role, color, name };
    let made;
    try {
      made = mod.create(THREE, opts);
    } catch (e) {
      console.error(`character "${mod.id}" failed`, e);
      made = fallbackCharacter.create(THREE, opts);
    }
    const object = asObject(made) ?? asObject(fallbackCharacter.create(THREE, opts));
    this.animate = typeof made?.update === 'function' ? made.update : null;
    // tumbling spins the model around its middle, not its feet
    this.spin = new THREE.Group();
    this.spin.position.y = 1;
    object.position.y -= 1;
    this.spin.add(object);
    this.body.add(this.spin);

    this.alive = true;
    this.anim = 0;
    this.fall = 0;
    this.tumble = 0;
    this.name = name;
    this.hp = hp;
    this.max = max;

    if (tag) {
      this.canvas = document.createElement('canvas');
      this.canvas.width = 256;
      this.canvas.height = 64;
      this.texture = new THREE.CanvasTexture(this.canvas);
      this.texture.colorSpace = THREE.SRGBColorSpace;
      this.tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.texture, depthWrite: false, transparent: true }));
      this.tag.scale.set(2.4, 0.6, 1);
      this.tag.position.y = 2.9;
      this.root.add(this.tag);
      this.drawTag();
    }
  }

  /** A speech bubble above the head for a few seconds. */
  say(text, ms = 4500) {
    if (!this.bubble) {
      this.bubbleCanvas = document.createElement('canvas');
      this.bubbleCanvas.width = 512;
      this.bubbleCanvas.height = 96;
      this.bubbleTex = new THREE.CanvasTexture(this.bubbleCanvas);
      this.bubbleTex.colorSpace = THREE.SRGBColorSpace;
      this.bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.bubbleTex, depthWrite: false, transparent: true }));
      this.bubble.scale.set(4.8, 0.9, 1);
      this.bubble.position.y = 3.6;
      this.root.add(this.bubble);
    }
    const ctx = this.bubbleCanvas.getContext('2d');
    ctx.clearRect(0, 0, 512, 96);
    ctx.font = '30px system-ui, sans-serif';
    let line = text.length > 34 ? `${text.slice(0, 33)}…` : text;
    const w = Math.min(500, ctx.measureText(line).width + 36);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.beginPath();
    ctx.roundRect(256 - w / 2, 8, w, 62, 18);
    ctx.moveTo(244, 70); ctx.lineTo(256, 90); ctx.lineTo(268, 70);
    ctx.fill();
    ctx.fillStyle = '#111';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(line, 256, 40);
    this.bubbleTex.needsUpdate = true;
    this.bubble.visible = true;
    this.bubbleUntil = performance.now() + ms;
  }

  setHp(hp) {
    this.hp = hp;
    this.drawTag();
  }

  drawTag() {
    if (!this.canvas) return;
    const ctx = this.canvas.getContext('2d');
    ctx.clearRect(0, 0, 256, 64);
    ctx.font = 'bold 28px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(0,0,0,0.7)';
    ctx.strokeText(this.name, 128, 24);
    ctx.fillStyle = '#fff';
    ctx.fillText(this.name, 128, 24);
    if (this.max && this.hp != null) {
      const f = Math.max(0, Math.min(1, this.hp / this.max));
      ctx.fillStyle = 'rgba(0,0,0,0.6)';
      ctx.fillRect(48, 46, 160, 10);
      ctx.fillStyle = f > 0.5 ? '#4cd964' : f > 0.25 ? '#ffcc00' : '#ff3b30';
      ctx.fillRect(50, 48, 156 * f, 6);
    }
    this.texture.needsUpdate = true;
  }

  setPose(pos) {
    if (!pos) return;
    this.root.position.set(pos.x, pos.y, pos.z);
    this.root.rotation.y = pos.r;
    this.anim = pos.a;
  }

  setAlive(alive) {
    this.alive = alive;
    if (alive) this.fall = 0;
    if (this.tag) this.tag.visible = alive;
  }

  update(dt, time) {
    if (this.bubble?.visible && performance.now() > this.bubbleUntil) this.bubble.visible = false;
    const target = this.alive ? 0 : Math.PI / 2;
    this.fall += (target - this.fall) * Math.min(1, dt * 8);
    // anim 3: sent flying by a car, so tumble head over heels
    const flying = this.alive && this.anim === KNOCKED_ANIM;
    if (flying) this.tumble += dt * 9;
    else {
      const rest = Math.round(this.tumble / (Math.PI * 2)) * Math.PI * 2;
      this.tumble += (rest - this.tumble) * Math.min(1, dt * 10);
    }
    this.body.rotation.x = this.fall;
    this.body.position.y = 0.25 * (this.fall / (Math.PI / 2));
    this.spin.rotation.x = this.tumble;
    this.spin.rotation.z = flying ? Math.sin(this.tumble * 0.7) * 0.6 : 0;
    if (this.animate) {
      try {
        const anim = this.alive && this.anim >= 0 && this.anim <= 2 ? this.anim : 0;
        this.animate({ anim, dt, time, alive: this.alive });
      } catch (e) {
        console.error(e);
        this.animate = null;
      }
    }
  }
}
