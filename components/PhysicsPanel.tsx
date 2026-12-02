'use client';

/**
 * Live physics tuning panel. Opens with `?tune=1` on the play route, never
 * otherwise, so it cannot appear during a demo.
 *
 * The sliders write straight into the mutable TUNING object the simulation
 * reads every step, so a change is felt on the next frame with no reload. The
 * test buttons fire a scoring impulse of each rarity and then measure what the
 * body actually did — kick, peak velocity, overshoot, settle time — so the feel
 * can be tuned against numbers as well as against the eye. "Copy changes" hands
 * back pasteable lines for `lib/physics/constants.ts`.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  SLIDERS,
  TUNING,
  TUNING_DEFAULTS,
  changedConstants,
  resetTuning,
  type SliderSpec,
  type Tuning,
} from '@/lib/physics/tuning';
import type { World } from '@/lib/physics/world';

const GROUPS: { id: SliderSpec['group']; title: string; blurb: string }[] = [
  { id: 'feel', title: 'Feel', blurb: 'What a point landing does to the body.' },
  { id: 'vehicle', title: 'Vehicle', blurb: 'Thruster and hull.' },
  { id: 'controller', title: 'Controller', blurb: 'How it decides to fly there.' },
  { id: 'water', title: 'Water and attitude', blurb: 'Current, lift, wobble.' },
  { id: 'camera', title: 'Camera', blurb: 'Zoom range, which is what sells speed.' },
];

const TESTS: { label: string; points: number; note: string }[] = [
  { label: 'Common', points: 50, note: '50' },
  { label: 'Choice', points: 150, note: '150' },
  { label: 'Rare', points: 200, note: '200' },
  { label: 'Gem', points: 300, note: '300' },
];

const METRES_PER_POINT = 0.25;

interface Measurement {
  label: string;
  kick: number;
  peakV: number;
  overshoot: number;
  settle: number | null;
  move: number;
}

export default function PhysicsPanel({ world }: { world: World | null }) {
  const [, forceRender] = useState(0);
  const [open, setOpen] = useState(true);
  const [copied, setCopied] = useState<string | null>(null);
  const [measurement, setMeasurement] = useState<Measurement | null>(null);
  const [live, setLive] = useState({ depth: 0, vy: 0, throttle: 0, pitch: 0, fps: 0, steps: 0 });

  const [measuringNow, setMeasuringNow] = useState(false);

  // Live telemetry, sampled off the running world rather than React state.
  useEffect(() => {
    if (!world) return;
    let raf = 0;
    let frames = 0;
    let windowStart = performance.now();
    let lastPoll = performance.now();

    const poll = () => {
      // The simulation does the measuring, one sample per fixed step. All the
      // panel does is notice when it has finished and show the result.
      const m = world.measurement;
      if (m?.done) {
        setMeasurement({
          label: m.label,
          kick: m.kick,
          peakV: m.peakV,
          overshoot: m.overshoot,
          settle: m.settle,
          move: m.target - m.start,
        });
        setMeasuringNow(false);
        world.measurement = null;
      }

      const now = performance.now();
      if (now - lastPoll < 250) return;
      lastPoll = now;
      const elapsed = (now - windowStart) / 1000;
      const s = world.probe.state;
      setLive({
        depth: s.y,
        vy: s.vy,
        throttle: world.probe.telemetry.throttle,
        pitch: (s.pitch * 180) / Math.PI,
        fps: elapsed > 0 ? frames / elapsed : 0,
        steps: world.lastFrameSteps,
      });
      frames = 0;
      windowStart = now;
    };

    const tick = () => {
      raf = requestAnimationFrame(tick);
      frames += 1;
      poll();
    };
    raf = requestAnimationFrame(tick);

    // A tab that loses requestAnimationFrame altogether must not leave the panel
    // looking frozen, so a slow interval guarantees the readouts keep moving and
    // a finished measurement is always picked up. It reports 0 fps, which is the
    // honest answer when no frames are being drawn.
    const id = window.setInterval(poll, 250);

    return () => {
      cancelAnimationFrame(raf);
      window.clearInterval(id);
    };
  }, [world]);

  const fire = useCallback(
    (label: string, points: number) => {
      if (!world) return;
      const start = world.probe.state.y;
      const target = Math.min(world.seabedDepth, start + points * METRES_PER_POINT);
      setMeasurement(null);
      setMeasuringNow(true);
      world.measureScore(label, points, target);
    },
    [world],
  );

  const setValue = (key: keyof Tuning, value: number) => {
    TUNING[key] = value;
    forceRender((n) => n + 1);
  };

  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  };

  const changes = changedConstants();

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed top-1/2 right-0 z-50 -translate-y-1/2 border border-line-strong border-r-0 bg-acc-black px-2 py-4 text-xs font-semibold tracking-wide text-acc-purple-light [writing-mode:vertical-rl]"
      >
        Physics
      </button>
    );
  }

  return (
    <aside className="fixed top-0 right-0 z-50 flex h-dvh w-[20.5rem] flex-col border-l border-line-strong bg-acc-black/97 backdrop-blur-md">
      <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div>
          <div className="eyebrow">Tuning</div>
          <h2 className="text-sm font-semibold">Descent physics</h2>
        </div>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="border border-line-strong px-2 py-1 text-xs text-acc-gray-mid hover:border-acc-purple hover:text-acc-white"
        >
          Hide
        </button>
      </header>

      {/* Live telemetry */}
      <div className="grid grid-cols-3 gap-px border-b border-line bg-line">
        <Readout label="Depth" value={`${live.depth.toFixed(1)}`} unit="m" />
        <Readout label="Rate" value={`${live.vy >= 0 ? '+' : ''}${live.vy.toFixed(1)}`} unit="m/s" />
        <Readout label="Throttle" value={`${Math.round(live.throttle * 100)}`} unit="%" />
        <Readout label="Pitch" value={`${live.pitch.toFixed(1)}`} unit="deg" />
        <Readout label="Frames" value={live.fps.toFixed(live.fps < 10 ? 1 : 0)} unit="fps" />
        <Readout label="Substeps" value={`${live.steps}`} unit="/frame" />
      </div>

      {/* Test impulses */}
      <div className="border-b border-line px-4 py-3">
        <div className="eyebrow mb-2">Fire a score</div>
        <div className="mb-2 grid grid-cols-4 gap-px bg-line">
          {TESTS.map((t) => (
            <button
              key={t.label}
              type="button"
              onClick={() => fire(t.label, t.points)}
              className="bg-surface-raised px-1 py-2 text-xs font-semibold text-acc-gray-mid hover:bg-acc-purple hover:text-acc-white"
              title={`${t.points} points`}
            >
              {t.label}
            </button>
          ))}
        </div>
        <div className="flex gap-px bg-line">
          <button
            type="button"
            onClick={() => world?.snapTo(0)}
            className="flex-1 bg-surface-raised px-2 py-1.5 text-xs text-acc-gray hover:text-acc-white"
          >
            To surface
          </button>
          <button
            type="button"
            onClick={() => {
              if (!world) return;
              world.setTarget(world.seabedDepth + 40);
            }}
            className="flex-1 bg-surface-raised px-2 py-1.5 text-xs text-acc-gray hover:text-acc-white"
          >
            Drive into seabed
          </button>
        </div>

        {measuringNow && !measurement && (
          <p className="mt-2 text-xs text-acc-purple-light">Measuring…</p>
        )}
        {measurement && (
          <dl className="mt-2 border-l-[3px] border-acc-purple bg-surface-raised px-3 py-2 text-xs">
            <div className="mb-1 font-semibold text-acc-white">
              {measurement.label} · {measurement.move.toFixed(1)} m
            </div>
            <Row k="Kick" v={`${measurement.kick.toFixed(1)} m/s`} />
            <Row k="Peak rate" v={`${measurement.peakV.toFixed(1)} m/s`} />
            <Row
              k="Overshoot"
              v={`${measurement.overshoot.toFixed(2)} m (${(
                (measurement.overshoot / Math.max(0.01, measurement.move)) *
                100
              ).toFixed(1)}%)`}
            />
            <Row
              k="Settle"
              v={measurement.settle === null ? 'over 25 s' : `${measurement.settle.toFixed(2)} s`}
            />
          </dl>
        )}
      </div>

      {/* Sliders */}
      <div className="flex-1 overflow-y-auto px-4 py-3">
        {GROUPS.map((g) => (
          <section key={g.id} className="mb-5">
            <h3 className="text-xs font-semibold text-acc-purple-light">{g.title}</h3>
            <p className="mb-3 text-[0.7rem] text-acc-gray">{g.blurb}</p>
            {SLIDERS.filter((s) => s.group === g.id).map((spec) => (
              <Slider
                key={spec.key}
                spec={spec}
                value={TUNING[spec.key]}
                changed={TUNING[spec.key] !== TUNING_DEFAULTS[spec.key]}
                onChange={(v) => setValue(spec.key, v)}
              />
            ))}
          </section>
        ))}
      </div>

      {/* Footer */}
      <footer className="border-t border-line px-4 py-3">
        <p className="mb-2 text-[0.7rem] text-acc-gray">
          {changes.length === 0
            ? 'Nothing changed from the shipped defaults.'
            : `${changes.length} constant${changes.length === 1 ? '' : 's'} changed.`}
        </p>
        <div className="flex gap-2">
          <button
            type="button"
            disabled={changes.length === 0}
            onClick={() => copy(changes.join('\n'), 'constants')}
            className="flex-1 border border-acc-purple bg-acc-purple px-2 py-1.5 text-xs font-semibold text-acc-white disabled:opacity-40"
          >
            {copied === 'constants' ? 'Copied' : 'Copy changes'}
          </button>
          <button
            type="button"
            onClick={() => {
              resetTuning();
              forceRender((n) => n + 1);
            }}
            className="border border-line-strong px-2 py-1.5 text-xs text-acc-gray-mid hover:border-acc-purple hover:text-acc-white"
          >
            Reset
          </button>
        </div>
      </footer>
    </aside>
  );
}

function Readout({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div className="bg-acc-black px-3 py-2">
      <div className="text-[0.65rem] text-acc-gray">{label}</div>
      <div className="num text-sm font-bold text-acc-white">
        {value}
        <span className="ml-0.5 text-[0.65rem] font-normal text-acc-gray">{unit}</span>
      </div>
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-2 py-0.5">
      <dt className="text-acc-gray">{k}</dt>
      <dd className="num text-acc-gray-mid">{v}</dd>
    </div>
  );
}

function Slider({
  spec,
  value,
  changed,
  onChange,
}: {
  spec: SliderSpec;
  value: number;
  changed: boolean;
  onChange: (v: number) => void;
}) {
  const decimals = spec.step < 0.01 ? 3 : spec.step < 1 ? 2 : 0;
  return (
    <div className="mb-3">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={`t-${spec.key}`} className="text-xs text-acc-gray-mid">
          {spec.label}
        </label>
        <span
          className={`num text-xs font-semibold ${changed ? 'text-acc-purple-light' : 'text-acc-gray'}`}
        >
          {value.toFixed(decimals)}
        </span>
      </div>
      <input
        id={`t-${spec.key}`}
        type="range"
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1 h-1 w-full cursor-pointer appearance-none bg-line-strong accent-[#a100ff]"
      />
      <p className="mt-1 text-[0.68rem] leading-snug text-acc-gray">{spec.hint}</p>
    </div>
  );
}
