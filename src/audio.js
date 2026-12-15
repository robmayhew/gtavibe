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

let engineNodes = null;

/** Engine hum while driving. level: 0..1 (speed / max speed), or null to stop. */
export function engine(level) {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  if (level == null) {
    if (engineNodes) {
      engineNodes.gain.gain.setTargetAtTime(0, t, 0.08);
      engineNodes.osc.stop(t + 0.4);
      engineNodes = null;
    }
    return;
  }
  if (!engineNodes) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 500;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    osc.connect(filter).connect(gain).connect(ctx.destination);
    osc.start();
    engineNodes = { osc, gain };
  }
  engineNodes.osc.frequency.setTargetAtTime(40 + 120 * level, t, 0.05);
  engineNodes.gain.gain.setTargetAtTime(0.04 + 0.05 * level, t, 0.05);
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

/** A car hitting someone. */
export function thump(distance) {
  burst(distance, 420, 0.7, 0.25, 120);
}

/** A car blowing up. */
export function boom(distance) {
  burst(distance, 260, 1.0, 1.2, 400);
}

function burst(distance, freq, loud, length, reach) {
  if (!ctx || ctx.state !== 'running') return;
  const vol = Math.max(0, 1 - distance / reach);
  if (vol < 0.02) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.4;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = freq;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(loud * vol, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + length);
  src.connect(filter).connect(gain).connect(ctx.destination);
  src.start(t);
  src.stop(t + length + 0.05);
}
