'use client';

/**
 * Sound, synthesised with WebAudio. No asset files, nothing to download.
 * Off by default, as the brief requires — the context is only created after the
 * player turns it on, so a muted player never pays for it.
 */

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
/** Music sits on its own bus, well under the effects, and fades rather than cuts. */
let musicBus: GainNode | null = null;
let enabled = false;

function ensure(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
    master = ctx.createGain();
    master.gain.value = 0.3;
    master.connect(ctx.destination);
    musicBus = ctx.createGain();
    musicBus.gain.value = 0;
    musicBus.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export function setSoundEnabled(on: boolean) {
  enabled = on;
  if (on) ensure();
}

/**
 * The context and the music bus, created on demand.
 *
 * The music scheduler needs the same context the effects use: a second
 * AudioContext would be a second hardware stream, and on Safari a second one is
 * simply refused. Returns null before hydration or where WebAudio is absent.
 */
export function musicOutput(): { ctx: AudioContext; bus: GainNode } | null {
  const c = ensure();
  if (!c || !musicBus) return null;
  return { ctx: c, bus: musicBus };
}

/** Nudges a suspended context, for the autoplay-policy unlock. */
export function resumeAudio() {
  if (ctx && ctx.state === 'suspended') void ctx.resume();
}

export function isSoundEnabled() {
  return enabled;
}

function tone(freq: number, dur: number, type: OscillatorType, gain: number, slideTo?: number) {
  if (!enabled) return;
  const c = ensure();
  if (!c || !master) return;
  const osc = c.createOscillator();
  const g = c.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, c.currentTime);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), c.currentTime + dur);
  g.gain.setValueAtTime(0.0001, c.currentTime);
  g.gain.exponentialRampToValueAtTime(gain, c.currentTime + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, c.currentTime + dur);
  osc.connect(g).connect(master);
  osc.start();
  osc.stop(c.currentTime + dur + 0.02);
}

function noise(dur: number, gain: number, filterHz: number) {
  if (!enabled) return;
  const c = ensure();
  if (!c || !master) return;
  const frames = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, frames, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < frames; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / frames);
  const src = c.createBufferSource();
  src.buffer = buf;
  const filter = c.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = filterHz;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(filter).connect(g).connect(master);
  src.start();
}

export const sfx = {
  correct: () => {
    tone(523.25, 0.12, 'triangle', 0.16);
    setTimeout(() => tone(784, 0.2, 'triangle', 0.14), 90);
  },
  wrong: () => tone(190, 0.26, 'sawtooth', 0.09, 110),
  gem: () => {
    tone(659, 0.1, 'triangle', 0.16);
    setTimeout(() => tone(880, 0.1, 'triangle', 0.15), 80);
    setTimeout(() => tone(1319, 0.3, 'triangle', 0.13), 170);
  },
  thrust: () => noise(0.5, 0.12, 700),
  creak: (strength: number) => tone(70 + strength * 40, 0.5, 'sine', 0.05 + strength * 0.05, 48),
  contact: (strength: number) => {
    noise(0.35, 0.1 + strength * 0.14, 420);
    tone(90, 0.3, 'sine', 0.08 * strength, 50);
  },
  tick: () => tone(1200, 0.04, 'square', 0.04),
};
