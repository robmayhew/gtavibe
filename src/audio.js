// Synthesized gunshot sounds (no audio files needed).

let ctx = null;
let noise = null;

/** Browsers only allow audio after a user gesture; call this from one. */
export function unlock() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return;
  }
  try {
    ctx = new AudioContext();
    const len = Math.floor(ctx.sampleRate * 0.4);
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3;
  } catch {
    ctx = null;
  }
}

const TONE = { pistol: 2600, rifle: 3800, npc: 1900 };

export function shot(distance, kind = 'npc') {
  if (!ctx || ctx.state !== 'running') return;
  const vol = Math.max(0, 1 - distance / 180);
  if (vol < 0.02) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = (TONE[kind] ?? TONE.npc) * (0.35 + 0.65 * vol);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.45 * vol, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start(t);
  src.stop(t + 0.35);
}
