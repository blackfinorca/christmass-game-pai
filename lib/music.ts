'use client';

/**
 * Music.
 *
 * Three tracks, one picked at random when a round begins, looping until the
 * player leaves. They are *played*, not loaded: every note is synthesised from
 * oscillators at runtime, so the whole soundtrack costs nothing to download and
 * loops with no seam, which a trimmed audio file almost never does.
 *
 * The brief asked for Star Wars, Rocky and YMCA. Those three are among the most
 * actively enforced copyrights in music, and a quiz anyone in ANZ or SEA can
 * open on a link is a public performance, not private listening. So these are
 * original pieces written in those three moods - a brass march, a training
 * montage, a disco floor-filler. If Accenture holds a licence for the real
 * recordings, drop the files in /public/music and list them in LICENSED_TRACKS
 * below: the player prefers them over the synth whenever the list is not empty.
 */

import { musicOutput } from './audio';

/**
 * Licensed audio files, served from /public/music. Leave empty to use the
 * synthesised tracks. Example: ['/music/fanfare.mp3', '/music/montage.mp3'].
 * One is chosen at random per session and looped, exactly like the synth set.
 */
export const LICENSED_TRACKS: string[] = [];

// -- Notes -------------------------------------------------------------------

const SEMITONE: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** 'A4' -> 440. Sharps and flats allowed: 'Bb3', 'F#5'. */
function n(name: string): number {
  const m = /^([A-G])([#b]?)(-?\d)$/.exec(name);
  if (!m) throw new Error(`bad note ${name}`);
  const semi = SEMITONE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  const midi = (Number(m[3]) + 1) * 12 + semi;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

// -- Instruments -------------------------------------------------------------

type Instrument = 'brass' | 'lead' | 'bass' | 'pad' | 'pluck' | 'strings';

interface Patch {
  /** Oscillator layers: waveform and detune in cents. */
  layers: [OscillatorType, number][];
  /** Peak level before the note velocity. */
  level: number;
  attack: number;
  /** Fraction of the note held before the release begins. */
  hold: number;
  release: number;
  /** Lowpass corner at the note's start and after the sweep. */
  cutoff: [number, number];
  /** How far the cutoff tracks pitch, so high notes are not dull. */
  track: number;
}

const PATCH: Record<Instrument, Patch> = {
  // Round and loud, with the slow front edge a blown instrument has.
  brass: {
    layers: [['sawtooth', -7], ['sawtooth', 7], ['square', 0]],
    level: 0.14, attack: 0.045, hold: 0.82, release: 0.14, cutoff: [700, 2600], track: 1.6,
  },
  // Brighter and faster, for a riff that has to cut through the drums.
  lead: {
    layers: [['square', -4], ['sawtooth', 5]],
    level: 0.13, attack: 0.012, hold: 0.86, release: 0.1, cutoff: [1200, 3200], track: 2.0,
  },
  bass: {
    layers: [['sawtooth', 0], ['sine', -1200]],
    level: 0.3, attack: 0.006, hold: 0.7, release: 0.06, cutoff: [260, 620], track: 0.6,
  },
  pad: {
    layers: [['triangle', -9], ['triangle', 9], ['sine', 0]],
    level: 0.075, attack: 0.28, hold: 0.9, release: 0.5, cutoff: [600, 1500], track: 1.1,
  },
  // Short and percussive: a clav, for disco stabs.
  pluck: {
    layers: [['square', -6], ['square', 6]],
    level: 0.14, attack: 0.003, hold: 0.22, release: 0.12, cutoff: [2800, 420], track: 1.4,
  },
  strings: {
    layers: [['sawtooth', -8], ['sawtooth', 8]],
    level: 0.1, attack: 0.14, hold: 0.88, release: 0.3, cutoff: [900, 2200], track: 1.3,
  },
};

type Drum = 'kick' | 'snare' | 'hat' | 'open' | 'clap' | 'timp';

// -- Track shape -------------------------------------------------------------

/**
 * A note: beat within the loop, pitch, length in beats, velocity. The pitch is
 * a note name where it was written by hand, or a frequency where it was worked
 * out by interval - which is how the chord pad builds its triads.
 */
type Note = [number, string | number, number, number?];
/** A drum hit: beat within the loop, which drum, velocity. */
type Hit = [number, Drum, number?];

interface Part {
  instrument: Instrument;
  notes: Note[];
}

interface Track {
  id: string;
  /** Shown on the sound button so a player knows what they are hearing. */
  name: string;
  bpm: number;
  bars: number;
  parts: Part[];
  drums: Hit[];
  /** Chord per bar: root note name, and whether it is minor. */
  chords: [string, boolean][];
  /** How the bass walks the chord. */
  bassStyle: 'march' | 'drive' | 'octave';
}

/** Repeats a one-bar drum figure across the whole loop. */
function everyBar(bars: number, bar: Hit[]): Hit[] {
  const out: Hit[] = [];
  for (let b = 0; b < bars; b++) {
    for (const [t, d, v] of bar) out.push([b * 4 + t, d, v]);
  }
  return out;
}

// -- The tracks --------------------------------------------------------------

/**
 * A brass march. Dotted rhythms, a melody that climbs an octave and a half
 * across eight bars, and timpani on the strong beats.
 */
const FANFARE: Track = {
  id: 'fanfare',
  name: 'Full ahead',
  bpm: 104,
  bars: 8,
  chords: [['C', false], ['G', false], ['C', false], ['A', true],
           ['F', false], ['C', false], ['G', false], ['C', false]],
  bassStyle: 'march',
  parts: [
    {
      instrument: 'brass',
      notes: [
        [0, 'C5', 1.5], [1.5, 'D5', 0.5], [2, 'E5', 2],
        [4, 'G5', 1.5], [5.5, 'F5', 0.5], [6, 'E5', 1], [7, 'D5', 1],
        [8, 'E5', 1.5], [9.5, 'F5', 0.5], [10, 'G5', 2],
        [12, 'A5', 1], [13, 'G5', 1], [14, 'E5', 2],
        [16, 'F5', 1.5], [17.5, 'G5', 0.5], [18, 'A5', 2],
        [20, 'C6', 1.5], [21.5, 'B5', 0.5], [22, 'A5', 1], [23, 'G5', 1],
        [24, 'A5', 1], [25, 'G5', 1], [26, 'F5', 1], [27, 'E5', 1],
        [28, 'D5', 1], [29, 'E5', 1], [30, 'C5', 2],
      ],
    },
    {
      // A counter-line well below the tune, which is most of what makes a horn
      // section sound like a section rather than one loud horn. Strings rather
      // than another pad, so it is not competing with the chord underneath it.
      instrument: 'strings',
      notes: [
        [0, 'E4', 4], [4, 'D4', 4], [8, 'G4', 4], [12, 'C4', 4],
        [16, 'A3', 4], [20, 'E4', 4], [24, 'D4', 4], [28, 'G3', 4],
      ],
    },
  ],
  drums: everyBar(8, [
    [0, 'timp', 1], [1, 'snare', 0.5], [2, 'timp', 0.8], [3, 'snare', 0.5],
    [3.5, 'snare', 0.35],
  ]),
};

/**
 * The training montage. Minor key, eighth-note bass, horn stabs that keep
 * reaching a step higher than you expect them to.
 */
const MONTAGE: Track = {
  id: 'montage',
  name: 'Step count',
  bpm: 126,
  bars: 8,
  chords: [['A', true], ['A', true], ['F', false], ['G', false],
           ['F', false], ['C', false], ['G', false], ['A', true]],
  bassStyle: 'drive',
  parts: [
    {
      instrument: 'lead',
      notes: [
        [0, 'A4', 0.5], [0.5, 'A4', 0.5], [1, 'C5', 0.5], [1.5, 'D5', 1],
        [2.5, 'C5', 0.5], [3, 'A4', 1],
        [4, 'E5', 0.75], [4.75, 'D5', 0.25], [5, 'C5', 1], [6, 'A4', 2],
        [8, 'A4', 0.5], [8.5, 'C5', 0.5], [9, 'D5', 0.5], [9.5, 'E5', 1],
        [10.5, 'G5', 0.5], [11, 'E5', 1],
        [12, 'D5', 1], [13, 'C5', 1], [14, 'D5', 2],
        [16, 'F5', 1], [17, 'E5', 1], [18, 'C5', 1], [19, 'D5', 1],
        [20, 'E5', 1.5], [21.5, 'G5', 0.5], [22, 'A5', 2],
        [24, 'G5', 1], [25, 'E5', 1], [26, 'D5', 1], [27, 'C5', 1],
        [28, 'A4', 1.5], [29.5, 'C5', 0.5], [30, 'A4', 2],
      ],
    },
    {
      instrument: 'brass',
      // Stabs on the last off-beat of each bar, sparse, so they punctuate
      // rather than compete with the riff.
      notes: [
        [3.5, 'A3', 0.5, 0.7], [7.5, 'A3', 0.5, 0.7],
        [11.5, 'C4', 0.5, 0.7], [15.5, 'D4', 0.5, 0.7],
        [19.5, 'F3', 0.5, 0.7], [23.5, 'E4', 0.5, 0.7],
        [27.5, 'G3', 0.5, 0.8], [31.5, 'A3', 0.5, 0.9],
      ],
    },
  ],
  drums: everyBar(8, [
    [0, 'kick', 1], [1, 'snare', 0.9], [1.5, 'kick', 0.7], [2.5, 'kick', 0.8],
    [3, 'snare', 0.9],
    [0, 'hat', 0.4], [0.5, 'hat', 0.25], [1, 'hat', 0.4], [1.5, 'hat', 0.25],
    [2, 'hat', 0.4], [2.5, 'hat', 0.25], [3, 'hat', 0.4], [3.5, 'open', 0.3],
  ]),
};

/**
 * Four on the floor. Octave bass, clav stabs on the off-beats, a string line
 * over the top, and a clap that lands slightly louder than a snare would.
 */
const DISCO: Track = {
  id: 'disco',
  name: 'Pressure party',
  bpm: 118,
  bars: 8,
  chords: [['D', true], ['Bb', false], ['F', false], ['C', false],
           ['D', true], ['Bb', false], ['C', false], ['A', false]],
  bassStyle: 'octave',
  parts: [
    {
      instrument: 'strings',
      notes: [
        [0, 'D5', 1], [1, 'F5', 0.5], [1.5, 'A5', 1.5], [3, 'G5', 1],
        [4, 'F5', 1], [5, 'D5', 1], [6, 'F5', 2],
        [8, 'A5', 0.5], [8.5, 'C6', 0.5], [9, 'D6', 2], [11, 'A5', 1],
        [12, 'G5', 1], [13, 'F5', 1], [14, 'E5', 2],
        [16, 'F5', 0.5], [16.5, 'G5', 0.5], [17, 'A5', 1], [18, 'C6', 2],
        [20, 'A5', 1], [21, 'G5', 1], [22, 'F5', 2],
        [24, 'E5', 0.5], [24.5, 'F5', 0.5], [25, 'G5', 1], [26, 'A5', 2],
        [28, 'D5', 2], [30, 'A4', 2],
      ],
    },
    {
      instrument: 'pluck',
      // Every off-beat eighth of every bar, which is the whole genre.
      notes: ((): Note[] => {
        const out: Note[] = [];
        const voicing = ['D4', 'Bb3', 'F4', 'C4', 'D4', 'Bb3', 'C4', 'A3'];
        for (let b = 0; b < 8; b++) {
          for (const off of [0.5, 1.5, 2.5, 3.5]) {
            out.push([b * 4 + off, voicing[b], 0.4, 0.75]);
          }
        }
        return out;
      })(),
    },
  ],
  drums: everyBar(8, [
    [0, 'kick', 1], [1, 'kick', 0.95], [2, 'kick', 1], [3, 'kick', 0.95],
    [1, 'clap', 0.8], [3, 'clap', 0.8],
    [0.5, 'open', 0.35], [1.5, 'open', 0.35], [2.5, 'open', 0.35], [3.5, 'open', 0.35],
  ]),
};

const TRACKS: Track[] = [FANFARE, MONTAGE, DISCO];

// -- Voices ------------------------------------------------------------------

function playNote(
  ctx: AudioContext,
  out: GainNode,
  instrument: Instrument,
  freq: number,
  at: number,
  dur: number,
  vel: number,
) {
  const p = PATCH[instrument];
  const g = ctx.createGain();
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.value = 1.1;

  // The cutoff tracks pitch, then sweeps. Without the tracking, a patch tuned
  // at the bottom of its range sounds like a blanket two octaves up.
  const base = p.cutoff[0] + freq * p.track;
  const peak = p.cutoff[1] + freq * p.track;
  filter.frequency.setValueAtTime(Math.min(16000, base), at);
  filter.frequency.linearRampToValueAtTime(Math.min(16000, peak), at + p.attack + 0.06);

  const level = p.level * vel;
  const held = Math.max(0.03, dur * p.hold);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(level, at + p.attack);
  g.gain.setValueAtTime(level, at + held);
  g.gain.exponentialRampToValueAtTime(0.0001, at + held + p.release);

  filter.connect(g).connect(out);

  for (const [type, detune] of p.layers) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, at);
    osc.detune.setValueAtTime(detune, at);
    osc.connect(filter);
    osc.start(at);
    osc.stop(at + held + p.release + 0.05);
  }
}

/** One shared noise buffer: generating two seconds of noise per hat is absurd. */
let noiseBuffer: AudioBuffer | null = null;
function noise(ctx: AudioContext): AudioBuffer {
  if (!noiseBuffer) {
    const frames = ctx.sampleRate * 2;
    noiseBuffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const d = noiseBuffer.getChannelData(0);
    for (let i = 0; i < frames; i++) d[i] = Math.random() * 2 - 1;
  }
  return noiseBuffer;
}

function noiseHit(
  ctx: AudioContext, out: GainNode, at: number,
  dur: number, gain: number, type: BiquadFilterType, hz: number, q = 1,
) {
  const src = ctx.createBufferSource();
  src.buffer = noise(ctx);
  src.loop = true;
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = hz;
  f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  src.connect(f).connect(g).connect(out);
  src.start(at, Math.random() * 1.5);
  src.stop(at + dur + 0.02);
}

function playDrum(ctx: AudioContext, out: GainNode, drum: Drum, at: number, vel: number) {
  switch (drum) {
    case 'kick':
    case 'timp': {
      // A sine whose pitch falls away fast is a kick; fall slower and lower and
      // the same two nodes are a timpani.
      const deep = drum === 'timp';
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(deep ? 180 : 150, at);
      osc.frequency.exponentialRampToValueAtTime(deep ? 62 : 46, at + (deep ? 0.22 : 0.09));
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(0.5 * vel, at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, at + (deep ? 0.7 : 0.3));
      osc.connect(g).connect(out);
      osc.start(at);
      osc.stop(at + (deep ? 0.75 : 0.35));
      if (!deep) noiseHit(ctx, out, at, 0.03, 0.12 * vel, 'lowpass', 2200);
      break;
    }
    case 'snare': {
      noiseHit(ctx, out, at, 0.13, 0.19 * vel, 'bandpass', 1900, 0.8);
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(205, at);
      g.gain.setValueAtTime(0.11 * vel, at);
      g.gain.exponentialRampToValueAtTime(0.0001, at + 0.1);
      osc.connect(g).connect(out);
      osc.start(at);
      osc.stop(at + 0.12);
      break;
    }
    case 'clap':
      // Three bursts a few milliseconds apart: one pair of hands never sounds
      // like a clap, which is why drum machines fake a room full of them.
      for (const d of [0, 0.011, 0.023]) {
        noiseHit(ctx, out, at + d, 0.09, 0.14 * vel, 'bandpass', 1500, 1.4);
      }
      break;
    case 'hat':
      noiseHit(ctx, out, at, 0.035, 0.1 * vel, 'highpass', 8200);
      break;
    case 'open':
      noiseHit(ctx, out, at, 0.19, 0.075 * vel, 'highpass', 7600);
      break;
  }
}

// -- Bass and pad, derived from the chords -----------------------------------

function bassFor(track: Track): Note[] {
  const out: Note[] = [];
  for (let b = 0; b < track.bars; b++) {
    const [name] = track.chords[b];
    const root = `${name}2`;
    if (track.bassStyle === 'march') {
      // Oom-pah: root on the strong beats, an octave below on the weak ones.
      out.push([b * 4, root, 0.8], [b * 4 + 2, root, 0.8]);
      out.push([b * 4 + 1, `${name}1`, 0.8, 0.8], [b * 4 + 3, `${name}1`, 0.8, 0.8]);
    } else if (track.bassStyle === 'drive') {
      for (let e = 0; e < 8; e++) {
        const octave = e === 3 || e === 7;
        out.push([b * 4 + e * 0.5, octave ? `${name}3` : root, 0.45, octave ? 0.9 : 1]);
      }
    } else {
      // Disco octaves: low, high, low, high.
      for (let e = 0; e < 8; e++) {
        out.push([b * 4 + e * 0.5, e % 2 ? `${name}3` : root, 0.42, e % 2 ? 0.85 : 1]);
      }
    }
  }
  return out;
}

/**
 * The chord as a held triad under everything. Root, third and fifth, with the
 * third moved down a semitone for a minor bar - which is the whole difference
 * between the march sounding triumphant and the montage sounding like work.
 */
function padFor(track: Track): Note[] {
  const out: Note[] = [];
  for (let b = 0; b < track.bars; b++) {
    const [name, minor] = track.chords[b];
    const root = n(`${name}3`);
    for (const semis of [0, minor ? 3 : 4, 7]) {
      out.push([b * 4, root * Math.pow(2, semis / 12), 3.8, 0.5]);
    }
  }
  return out;
}

// -- Scheduler ---------------------------------------------------------------

/**
 * Notes are scheduled a beat at a time, well ahead of the playhead. The
 * lookahead is deliberately over a second: browsers clamp timers to once a
 * second in a background tab, and anything shorter leaves audible holes the
 * moment a player switches away to look something up.
 */
const LOOKAHEAD = 1.4;
const TICK_MS = 220;
/**
 * Playing level of the music bus. The effects bus peaks at 0.3 and the two sum
 * before the output, so this is set to keep the worst case - a brass-and-
 * timpani downbeat landing on a gem chime - comfortably under full scale.
 */
const LEVEL = 0.4;

let timer: ReturnType<typeof setInterval> | null = null;
let current: Track | null = null;
let element: HTMLAudioElement | null = null;
let enabled = true;
let beat = 0;
let nextBeatAt = 0;

function scheduleBeat(ctx: AudioContext, bus: GainNode, track: Track, index: number, at: number) {
  const spb = 60 / track.bpm;
  const parts: Part[] = [
    ...track.parts,
    { instrument: 'bass', notes: bassFor(track) },
    { instrument: 'pad', notes: padFor(track) },
  ];
  for (const part of parts) {
    for (const [t, name, len, vel] of part.notes) {
      if (Math.floor(t) !== index) continue;
      const freq = typeof name === 'number' ? name : n(name);
      playNote(ctx, bus, part.instrument, freq, at + (t - index) * spb, len * spb, vel ?? 1);
    }
  }
  for (const [t, drum, vel] of track.drums) {
    if (Math.floor(t) !== index) continue;
    playDrum(ctx, bus, drum, at + (t - index) * spb, vel ?? 1);
  }
}

function tick() {
  const io = musicOutput();
  if (!io || !current) return;
  const { ctx, bus } = io;
  const spb = 60 / current.bpm;
  const loopBeats = current.bars * 4;
  while (nextBeatAt < ctx.currentTime + LOOKAHEAD) {
    // A beat that has already gone past means the tab was asleep. Skip over it
    // rather than scheduling a burst of notes all at the same instant.
    if (nextBeatAt > ctx.currentTime - 0.1) {
      scheduleBeat(ctx, bus, current, beat % loopBeats, nextBeatAt);
    }
    beat++;
    nextBeatAt += spb;
  }
}

/** The track chosen for this session, or null while nothing is playing. */
export function currentTrackName(): string | null {
  if (element) return 'Licensed track';
  return current?.name ?? null;
}

/**
 * Starts the music, picking one track at random. Calling it twice is a no-op,
 * so it is safe under React's double-invoked effects.
 */
export function startMusic(onStart?: (name: string) => void) {
  // Already running. Returning without touching the gain matters: the unlock
  // listener calls this on every click, and re-ramping would keep interrupting
  // the two-second fade-in.
  if (current || element) return;
  const announce = () => onStart?.(currentTrackName() ?? '');

  if (LICENSED_TRACKS.length > 0) {
    const src = LICENSED_TRACKS[Math.floor(Math.random() * LICENSED_TRACKS.length)];
    element = new Audio(src);
    element.loop = true;
    element.volume = enabled ? 0.35 : 0;
    void element.play().catch(() => {});
    announce();
    return;
  }

  const io = musicOutput();
  if (!io) return;
  const { ctx, bus } = io;

  // A context the autoplay policy has not released yet has a frozen clock, so
  // scheduling against it would pile the whole first bar onto one instant.
  // Wait for the resume instead, and if it is refused, leave it to the unlock
  // listener on the first real interaction.
  if (ctx.state !== 'running') {
    void ctx
      .resume()
      .then(() => {
        if (!current && !element) startMusic(onStart);
      })
      .catch(() => {});
    return;
  }

  current = TRACKS[Math.floor(Math.random() * TRACKS.length)];
  beat = 0;
  nextBeatAt = ctx.currentTime + 0.12;
  bus.gain.cancelScheduledValues(ctx.currentTime);
  bus.gain.setValueAtTime(0.0001, ctx.currentTime);
  if (enabled) {
    // Up over two seconds: music that arrives at full level on the first beat
    // sounds like a mistake, however good the first beat is.
    bus.gain.exponentialRampToValueAtTime(LEVEL, ctx.currentTime + 2);
  }
  tick();
  timer = setInterval(tick, TICK_MS);
  announce();
}

export function setMusicEnabled(on: boolean) {
  enabled = on;
  if (element) {
    element.volume = on ? 0.35 : 0;
    if (on) void element.play().catch(() => {});
    return;
  }
  const io = musicOutput();
  if (!io) return;
  const { ctx, bus } = io;
  bus.gain.cancelScheduledValues(ctx.currentTime);
  bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), ctx.currentTime);
  bus.gain.exponentialRampToValueAtTime(on ? LEVEL : 0.0001, ctx.currentTime + 0.4);
}

export function stopMusic() {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  current = null;
  if (element) {
    element.pause();
    element.src = '';
    element = null;
  }
  const io = musicOutput();
  if (!io) return;
  // Notes already scheduled inside the lookahead window cannot be unscheduled,
  // so the bus is faded instead and they play out silently.
  const { ctx, bus } = io;
  bus.gain.cancelScheduledValues(ctx.currentTime);
  bus.gain.setValueAtTime(Math.max(0.0001, bus.gain.value), ctx.currentTime);
  bus.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.3);
}
