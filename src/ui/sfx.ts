/**
 * Tiny synthesised UI sounds (no audio files): a dry mechanical tick for focus moves, a heavier
 * clunk for confirm, a low thud for back. Audio starts only after the first user gesture.
 */
let ctx: AudioContext | null = null;
let enabled = true;

export const setUiSounds = (on: boolean) => {
  enabled = on;
};

function ac(): AudioContext | null {
  if (!enabled) return null;
  try {
    if (!ctx) {
      const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!C) return null;
      ctx = new C();
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function blip(freq: number, dur: number, gain: number, type: OscillatorType = "square", sweep = 0.5) {
  const a = ac();
  if (!a) return;
  const t = a.currentTime;
  const o = a.createOscillator();
  const g = a.createGain();
  const f = a.createBiquadFilter();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * sweep), t + dur);
  f.type = "lowpass";
  f.frequency.value = 2400;
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(f).connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.02);
}

export const sfx = {
  move: () => blip(1300, 0.035, 0.035, "square", 0.7),
  select: () => {
    blip(420, 0.09, 0.08, "triangle", 0.45);
    blip(1800, 0.03, 0.03, "square", 0.8);
  },
  back: () => blip(260, 0.1, 0.07, "triangle", 0.5),
  tab: () => blip(900, 0.05, 0.04, "square", 0.6),
  toggle: () => blip(700, 0.05, 0.05, "square", 0.55),
};
