// A bouncer who guards the door of the tower east of the spawn plaza.
// Polite until someone starts trouble.

const POST = [66, 18];      // in front of the tower's west wall
const STREET = [40, 18];    // looks out across the road at the plaza

export default {
  id: 'bouncer',
  name: 'Bouncer',
  type: 'guard',            // armed, 120 health
  color: '#1b1b1b',
  spawn: [[...POST, Math.PI / 2]],   // [x, z, facing]
  walk: 3,

  // Go back to the door and stand there.
  async routine(npc) {
    if (npc.distanceTo(POST) > 1 && !(await npc.moveTo(POST))) return;
    npc.face(STREET);
    await npc.stop(); // stand still until something happens
  },

  nearRadius: 7,
  on: {
    playerNear(npc, { player }) {
      npc.face(player);
      npc.say(player.driving ? 'No parking here.' : 'Members only.');
    },

    playerLeft(npc) {
      npc.face(STREET);
    },

    chat(npc, { player, text }) {
      if (/please/i.test(text)) npc.say(`Fine, ${player.name}. Just this once.`);
      else if (/\b(hi|hello|hey)\b/i.test(text)) npc.say('Name on the list?');
    },

    // shot at, or hit by a car: deal with whoever did it, then go back to the door
    async damaged(npc, { by }) {
      if (by?.kind !== 'player') return;
      npc.say("You'll regret that.");
      const won = await npc.attack(by);
      if (won) npc.say('Anyone else?');
    },

    async runOver(npc, { by }) {
      if (by?.kind !== 'player') return;
      npc.say('Hey!');
      await npc.attack(by);
    },

    died(npc) {
      npc.say('Ugh…');
    },
  },
};
