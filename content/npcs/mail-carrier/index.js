// A mail carrier who walks a round of the plaza next to the spawn point,
// greets people, and runs off if things get dangerous. Then gets back to work.

const ROUND = [
  [6, 6],   // north-west corner of the plaza
  [54, 6],
  [54, 54],
  [6, 54],
];

export default {
  id: 'mail-carrier',
  name: 'Mail carrier',
  type: 'civilian',        // the server type: health and whether it has a gun
  model: 'blocky',         // a folder in content/characters (optional)
  color: '#2b4c9c',
  spawn: [[6, 6]],         // one mail carrier, starting here
  respawn: 30,             // seconds after dying

  // What it does when nothing else is going on. Runs again whenever it finishes
  // or after something interrupted it.
  async routine(npc) {
    npc.memory.stop ??= 0;
    while (true) {
      const [x, z] = ROUND[npc.memory.stop];
      if (!(await npc.moveTo(x, z))) return; // interrupted
      npc.say(npc.memory.stop % 2 ? 'Mail!' : 'Another day, another letter.');
      await npc.wait(2500);
      npc.memory.stop = (npc.memory.stop + 1) % ROUND.length;
    }
  },

  nearRadius: 5,
  on: {
    // a player came within nearRadius
    playerNear(npc, { player }) {
      npc.face(player);
      npc.say(`Morning, ${player.name}!`);
    },

    // a player said something in chat nearby
    chat(npc, { player, text }) {
      if (/\b(hi|hello|hey)\b/i.test(text)) npc.say(`Hello, ${player.name}. Nothing for you today.`);
      else if (/mail|letter|post/i.test(text)) npc.say('I deliver round the plaza, every day.');
    },

    // gunfire nearby
    shot(npc, { from, distance }) {
      if (distance > 30) return;
      npc.say('Yikes!');
      npc.flee(from, 5000);
    },

    damaged(npc, { by }) {
      npc.say("Ow! I'm telling the post office!");
      npc.flee(by, 8000);
    },

    runOver(npc) {
      npc.say('Watch where you are driving!');
    },
  },
};
