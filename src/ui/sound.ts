/**
 * Synthesised sound: no audio files, tiny payload, and every effect can be tuned in code.
 * Card contacts are short filtered noise bursts; foundation plays climb a pentatonic scale
 * so building a suit sounds like progress.
 */
let ctx: AudioContext | null = null;
let noise: AudioBuffer;
let out: GainNode;
let room: ConvolverNode;
let enabled = true;

export function setSoundEnabled(on: boolean): void {
  enabled = on;
}

/**
 * Browsers only start audio from inside a genuine gesture, and iOS parks it again after a call
 * or a spell in the background, so this runs on every touch rather than once.
 */
function unlock(): void {
  if (!enabled) return;
  try {
    if (!ctx) build();
    if (ctx!.state !== 'running') void ctx!.resume().catch(() => {});
  } catch {
    ctx = null;
  }
}
for (const type of ['pointerdown', 'pointerup', 'keydown']) window.addEventListener(type, unlock, { capture: true, passive: true });

function build(): void {
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const c = new AC();
  noise = c.createBuffer(1, c.sampleRate * 0.5, c.sampleRate);
  const d = noise.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  out = c.createGain();
  out.connect(c.destination);
  // A small wooden room for the notes to ring in.
  const len = Math.floor(c.sampleRate * 1.1);
  const ir = c.createBuffer(2, len, c.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const x = ir.getChannelData(ch);
    let low = 0;
    for (let i = 0; i < len; i++) {
      low += (Math.random() * 2 - 1 - low) * 0.35;
      x[i] = low * Math.pow(1 - i / len, 3.5);
    }
  }
  room = c.createConvolver();
  room.buffer = ir;
  const wet = c.createGain();
  wet.gain.value = 0.5;
  room.connect(wet).connect(out);
  ctx = c;
}

function burst(opts: { freq: number; q: number; dur: number; gain: number; type?: BiquadFilterType; delay?: number; sweepTo?: number }): void {
  if (!enabled || !ctx) return;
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
  src.connect(f).connect(g).connect(out);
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
  g.gain.linearRampToValueAtTime(gain, t + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(out);
  g.connect(room);
  o.start(t);
  o.stop(t + dur + 0.05);
}

const PENTA = [0, 2, 4, 7, 9];
/** Each deal is tuned to its own key, within a warm middle range. */
let root = 392;
export function tuneTo(seed: number): void {
  root = 392 * Math.pow(2, ((seed % 7) - 3) / 12);
}
const noteFreq = (step: number) => root * Math.pow(2, (PENTA[step % 5] + 12 * Math.floor(step / 5)) / 12);

/** A struck metal tine: a pure fundamental with two quick, slightly sharp overtones. */
function tine(freq: number, gain: number, delay = 0, ring = 0.9): void {
  tone(freq, ring, gain, delay);
  tone(freq * 2.76, ring * 0.22, gain * 0.28, delay);
  tone(freq * 5.4, 0.07, gain * 0.14, delay);
}

export const sfx = {
  /** Card on baize: the snap of the stock, then the soft thud of the table under it. */
  place(delay = 0) {
    burst({ freq: 2200, q: 0.8, dur: 0.035, gain: 0.34, delay });
    burst({ freq: 260, q: 0.9, dur: 0.09, gain: 0.5, delay: delay + 0.004, type: 'lowpass' });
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
    tine(noteFreq(rank - 1), 0.085, 0.01);
    if (rank === 13) [0, 2, 4].forEach((n, i) => tine(noteFreq(10 + n), 0.05, 0.12 + i * 0.09, 1.4));
  },
  invalid() {
    burst({ freq: 180, q: 1.4, dur: 0.09, gain: 0.5, type: 'lowpass' });
  },
  deal(count: number, spacing: number) {
    for (let i = 0; i < count; i++) burst({ freq: 2600, q: 0.8, dur: 0.04, gain: 0.25, delay: i * spacing });
  },
  undo() {
    burst({ freq: 1500, q: 0.8, dur: 0.06, gain: 0.22, sweepTo: 700 });
  },
  win() {
    [0, 2, 4, 5, 7, 9, 10, 12].forEach((n, i) => tine(noteFreq(n), 0.07, i * 0.13, 1.6));
    [0, 4, 7].forEach((n) => tine(noteFreq(n), 0.05, 1.25, 2.6));
  },
};

export function haptic(ms = 8): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* unsupported */
  }
}
