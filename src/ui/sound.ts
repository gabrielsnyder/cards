/**
 * Synthesised sound: no audio files, tiny payload, and every effect can be tuned in code.
 * Card contacts are short filtered noise bursts; foundation plays climb a pentatonic scale
 * so building a suit sounds like progress.
 */
let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;
let enabled = true;

export function setSoundEnabled(on: boolean): void {
  enabled = on;
}

export function unlockAudio(): void {
  if (!enabled) return;
  try {
    if (!ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      ctx = new AC();
      noise = ctx.createBuffer(1, ctx.sampleRate * 0.5, ctx.sampleRate);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === 'suspended') void ctx.resume();
  } catch {
    ctx = null;
  }
}

function burst(opts: { freq: number; q: number; dur: number; gain: number; type?: BiquadFilterType; delay?: number; sweepTo?: number }): void {
  if (!enabled || !ctx || !noise) return;
  const t = ctx.currentTime + (opts.delay ?? 0);
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter();
  f.type = opts.type ?? 'bandpass';
  f.frequency.setValueAtTime(opts.freq, t);
  if (opts.sweepTo) f.frequency.exponentialRampToValueAtTime(opts.sweepTo, t + opts.dur);
  f.Q.value = opts.q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(opts.gain, t + 0.004);
  g.gain.exponentialRampToValueAtTime(0.0001, t + opts.dur);
  src.connect(f).connect(g).connect(ctx.destination);
  src.start(t, Math.random() * 0.3, opts.dur + 0.05);
}

function tone(freq: number, dur: number, gain: number, delay = 0, type: OscillatorType = 'sine'): void {
  if (!enabled || !ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

const PENTA = [0, 2, 4, 7, 9];
const noteFreq = (step: number) => 523.25 * Math.pow(2, (PENTA[step % 5] + 12 * Math.floor(step / 5)) / 12);

export const sfx = {
  place(delay = 0) {
    burst({ freq: 2400, q: 0.9, dur: 0.05, gain: 0.5, delay });
    burst({ freq: 300, q: 1.2, dur: 0.06, gain: 0.25, delay, type: 'lowpass' });
  },
  flip(delay = 0) {
    burst({ freq: 4200, q: 0.6, dur: 0.035, gain: 0.28, type: 'highpass', delay });
  },
  draw() {
    burst({ freq: 1800, q: 0.7, dur: 0.09, gain: 0.3, sweepTo: 3600 });
  },
  recycle() {
    burst({ freq: 900, q: 0.5, dur: 0.22, gain: 0.25, sweepTo: 3000 });
  },
  foundation(rank: number) {
    this.place();
    tone(noteFreq(rank - 1), 0.35, 0.07, 0.01);
    tone(noteFreq(rank - 1) * 2, 0.2, 0.025, 0.01);
  },
  invalid() {
    tone(150, 0.12, 0.12, 0, 'triangle');
  },
  deal(count: number, spacing: number) {
    for (let i = 0; i < count; i++) burst({ freq: 2600, q: 0.8, dur: 0.04, gain: 0.25, delay: i * spacing });
  },
  undo() {
    burst({ freq: 1500, q: 0.8, dur: 0.06, gain: 0.22, sweepTo: 700 });
  },
  win() {
    [0, 2, 4, 5, 7, 9, 10].forEach((s, i) => tone(noteFreq(s), 0.6, 0.08, i * 0.09));
    tone(noteFreq(12), 1.2, 0.08, 0.7);
  },
};

export function haptic(ms = 8): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* unsupported */
  }
}
