import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ScriptBrain, npcKindAnim, decodeNpcAnim, npcKindCode } from '../src/npcScript.js';
import { isVehicleAnim } from '../src/vehicles.js';

// A stand-in for Game with just what scripts touch.
function fakeGame() {
  return {
    buildings: [], players: new Map(), npcs: new Map(), myId: 1, driving: null,
    shots: [], said: [],
    npcFire(n, o, d) { this.shots.push({ o, d }); },
    npcSay(n, text) { this.said.push(text); },
    lineOfSight: () => true,
  };
}
const npcAt = (x, z, type = 'civilian') => ({ id: 5, type, x, y: 0, z, r: 0, a: 0, hp: 30, alive: true });
const tick = () => new Promise((r) => setImmediate(r));

// Runs the brain with a fake clock, letting promises settle between frames.
async function run(brain, game, seconds, clock) {
  for (let i = 0; i < seconds * 30; i++) {
    clock.now += 1000 / 30;
    brain.update(1 / 30, clock.now, game);
    await tick();
  }
}
function withClock(fn) {
  const real = performance.now;
  const clock = { now: 0 };
  performance.now = () => clock.now;
  return fn(clock).finally(() => (performance.now = real));
}

test('anim values carry the NPC kind and survive the round trip', () => {
  for (const anim of [0, 1, 2, 3]) {
    const a = npcKindAnim('mail-carrier', anim);
    assert.deepEqual(decodeNpcAnim(a), { code: npcKindCode('mail-carrier'), anim });
    assert.ok(!isVehicleAnim(anim));
  }
  assert.deepEqual(decodeNpcAnim(2), { code: null, anim: 2 });
});

test('a routine walks from point to point and starts over when it ends', () =>
  withClock(async (clock) => {
    const game = fakeGame(), n = npcAt(0, 0);
    const visits = [];
    const def = {
      id: 't', type: 'civilian',
      async routine(npc) {
        await npc.moveTo(5, 0);
        visits.push('a');
        await npc.moveTo([5, 5]);
        visits.push('b');
      },
    };
    const brain = new ScriptBrain(n, def, game);
    await run(brain, game, 2, clock); // walk speed 1.8: 5 units takes ~2.5 s
    assert.ok(n.x > 3 && n.x < 5 && Math.abs(n.z) < 0.01, `x ${n.x}`);
    assert.equal(n.a, 1, 'walking');
    await run(brain, game, 8, clock);
    assert.deepEqual(visits.slice(0, 2), ['a', 'b']);
    assert.ok(visits.length >= 3, 'routine ran again');
  }));

test('a handler that gives a command interrupts the routine, which resumes afterwards', () =>
  withClock(async (clock) => {
    const game = fakeGame(), n = npcAt(0, 0);
    let routineStarts = 0, afterInterrupt = false;
    const def = {
      id: 't', type: 'civilian',
      async routine(npc) {
        routineStarts++;
        await npc.moveTo(100, 0);
        afterInterrupt = true; // must never run: the routine was cancelled
      },
      on: { shot(npc, { from }) { npc.flee(from, 1000); } },
    };
    const brain = new ScriptBrain(n, def, game);
    await run(brain, game, 1, clock);
    brain.onShot([n.x + 5, 1.4, 0], ['p', 2]);
    await run(brain, game, 0.5, clock);
    assert.equal(brain.cmd.kind, 'flee');
    assert.equal(n.a, 2, 'running');
    const fledTo = n.x;
    await run(brain, game, 1, clock);
    assert.ok(fledTo < 1.8, 'ran away from the shot');
    assert.equal(routineStarts, 2, 'back to the routine after fleeing');
    assert.equal(brain.cmd.kind, 'move');
    assert.equal(afterInterrupt, false);
  }));

test('handlers that only talk do not interrupt', () =>
  withClock(async (clock) => {
    const game = fakeGame(), n = npcAt(0, 0);
    game.players.set(2, { id: 2, name: 'Ana', alive: true, pos: { x: 3, y: 0, z: 0 } });
    const def = {
      id: 't', type: 'civilian',
      routine: (npc) => npc.moveTo(0, 50),
      on: {
        playerNear(npc, { player }) { npc.say(`Hi ${player.name}`); },
        chat(npc, { text }) { npc.say(`You said ${text}`); },
      },
    };
    const brain = new ScriptBrain(n, def, game);
    await run(brain, game, 0.5, clock);
    brain.onChat(game.players.get(2), 'yo');
    await run(brain, game, 0.5, clock);
    assert.deepEqual(game.said, ['Hi Ana', 'You said yo']);
    assert.equal(brain.cmd.kind, 'move');
  }));

test('attack chases and shoots; unscripted damage makes armed NPCs fight back', () =>
  withClock(async (clock) => {
    const game = fakeGame(), n = { ...npcAt(0, 0, 'guard'), hp: 120 };
    game.players.set(2, { id: 2, name: 'Ana', alive: true, pos: { x: 0, y: 0, z: -80 } });
    const brain = new ScriptBrain(n, { id: 't', type: 'guard', routine: (npc) => npc.stop() }, game);
    await run(brain, game, 0.2, clock);
    brain.onDamaged(['p', 2], game);
    await run(brain, game, 1, clock);
    assert.equal(brain.cmd.kind, 'attack');
    assert.ok(n.z < -3, 'runs toward the target');
    await run(brain, game, 6, clock);
    assert.ok(game.shots.length > 0, 'opened fire once in range');
    game.players.get(2).alive = false;
    await run(brain, game, 0.2, clock);
    assert.equal(brain.cmd.kind, 'hold', 'target dead: back to the routine');
  }));

test('a broken script is logged, not fatal', () =>
  withClock(async (clock) => {
    const game = fakeGame(), n = npcAt(0, 0);
    const errors = [];
    const orig = console.error;
    console.error = (...a) => errors.push(a);
    try {
      const brain = new ScriptBrain(n, { id: 'bad', type: 'civilian', routine() { throw new Error('oops'); } }, game);
      await run(brain, game, 2.5, clock);
    } finally {
      console.error = orig;
    }
    assert.ok(errors.length >= 1 && errors.length <= 3, `${errors.length} errors`);
  }));
