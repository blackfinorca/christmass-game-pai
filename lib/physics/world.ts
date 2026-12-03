/**
 * The world. Owns the probe, the tether, the particles and the camera, and runs
 * them all on ONE fixed timestep behind a variable-rate render.
 *
 * The loop is the standard accumulator:
 *
 *   accumulator += clamp(frameDelta, 0, MAX_FRAME_DELTA)
 *   while (accumulator >= FIXED_DT && steps < MAX_SUBSTEPS) { step(FIXED_DT); accumulator -= FIXED_DT }
 *   alpha = accumulator / FIXED_DT          // render between previous and current
 *
 * Two guards matter. The delta clamp means a backgrounded tab that returns after
 * thirty seconds does not try to run 3,600 substeps — it runs at most 30 and
 * carries on. The substep cap means a device that cannot keep up falls behind in
 * simulated time rather than spiralling into an ever-longer frame.
 *
 * Nothing in here touches the DOM, so it can be unit tested and it never fights
 * React's render cycle.
 */

import * as C from './constants';
import { Creatures } from './creatures';
import { ParticleSystem } from './particles';
import { Probe, type ProbeState, currentAt } from './probe';
import { Tether } from './tether';
import { TUNING as T } from './tuning';

export interface RenderState {
  /** Interpolated probe pose for this frame. */
  y: number;
  x: number;
  pitch: number;
  vy: number;
  vx: number;
  thrust: number;
  throttle: number;
  accel: number;
  /** Interpolated camera depth, metres. */
  cameraY: number;
  /** Scale for this frame, derived from speed. */
  pxPerM: number;
  /** 0..1 shake amount from acceleration and contact. */
  shake: number;
  depth: number;
  maxDepth: number;
  target: number;
  current: number;
  time: number;
}

/**
 * A tuning aid: what the body actually did in response to one scoring impulse.
 * Sampled every fixed step rather than every rendered frame, so the peak is the
 * real peak and the timings are in simulated seconds — which means the numbers
 * stay honest on a slow device or in a throttled background tab.
 */
export interface MoveMeasurement {
  label: string;
  start: number;
  target: number;
  /** The instantaneous velocity the impulse added, m/s. */
  kick: number;
  /** Simulated seconds since the impulse. */
  t: number;
  peakV: number;
  overshoot: number;
  settle: number | null;
  done: boolean;
}

export interface WorldEvent {
  type: 'tier' | 'seabed' | 'creak';
  depth: number;
  strength: number;
}

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}

/**
 * Critically damped follow (Game Programming Gems 4, 1.10). Reaches the target
 * without overshoot for any timestep, unlike a naive exponential lerp, and it is
 * framerate independent because it is derived from the analytic solution.
 */
function smoothDamp(
  current: number,
  target: number,
  velocity: { v: number },
  smoothTime: number,
  dt: number,
): number {
  const omega = 2 / Math.max(0.0001, smoothTime);
  const x = omega * dt;
  const exp = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  const change = current - target;
  const temp = (velocity.v + omega * change) * dt;
  velocity.v = (velocity.v - omega * temp) * exp;
  return target + (change + temp) * exp;
}

export class World {
  probe: Probe;
  tether: Tether;
  particles: ParticleSystem;
  creatures: Creatures;

  time = 0;
  /** Simulation steps run since construction. Useful when checking the loop. */
  steps = 0;
  /** Substeps run during the most recent frame. */
  lastFrameSteps = 0;

  private accumulator = 0;
  private prev: ProbeState;
  private cameraY = 0;
  private cameraPrev = 0;
  private cameraVel = { v: 0 };
  private pxPerM = C.PX_PER_M_SLOW;
  private shake = 0;
  /** Half the visible height in metres. Set by the renderer so particles only
   *  ever exist where they can be seen. */
  viewHalfHeightM = 45;
  /** Half the strip that is genuinely on screen, metres. Creatures live here. */
  creatureBandY = 8;
  /** Half the visible width in metres, so they can enter from the sides. */
  creatureBandX = 20;

  readonly events: WorldEvent[] = [];

  constructor(
    readonly seabedDepth: number,
    tierDepths: number[],
  ) {
    this.probe = new Probe(seabedDepth, tierDepths);
    this.tether = new Tether(0, 0);
    this.particles = new ParticleSystem(0);
    this.creatures = new Creatures();
    this.prev = { ...this.probe.state };
  }

  /** Points landed. Kicks the body and moves the controller setpoint. */
  score(points: number, targetDepth: number) {
    this.probe.applyScore(points, targetDepth);
  }

  /** The most recent measured move, or null. Used by the tuning panel. */
  measurement: MoveMeasurement | null = null;
  private settledFor = 0;

  /** Score, and record the response. */
  measureScore(label: string, points: number, targetDepth: number) {
    this.measurement = {
      label,
      start: this.probe.state.y,
      target: targetDepth,
      kick: Math.min(C.IMPULSE_DV_MAX, points * T.impulsePerPoint),
      t: 0,
      peakV: 0,
      overshoot: 0,
      settle: null,
      done: false,
    };
    this.settledFor = 0;
    this.score(points, targetDepth);
  }

  private sampleMeasurement(dt: number) {
    const m = this.measurement;
    if (!m || m.done) return;
    const s = this.probe.state;
    m.t += dt;
    m.peakV = Math.max(m.peakV, s.vy);
    m.overshoot = Math.max(m.overshoot, s.y - m.target);
    const band = Math.max(0.15, Math.abs(m.target - m.start) * 0.02);
    if (Math.abs(s.y - m.target) <= band && Math.abs(s.vy) < 0.25) {
      this.settledFor += dt;
      if (m.settle === null && this.settledFor > 0.3) m.settle = m.t - this.settledFor;
    } else {
      this.settledFor = 0;
    }
    if (m.settle !== null || m.t > 25) m.done = true;
  }

  setTarget(depth: number) {
    this.probe.target = depth;
  }

  /** Snap everything to a depth, no dynamics. Used for the reduced-motion path. */
  snapTo(depth: number) {
    this.probe.teleport(depth);
    this.prev = { ...this.probe.state };
    this.cameraY = this.cameraPrev = depth;
    this.cameraVel.v = 0;
    this.tether.reset(this.probe.state.x, depth - C.PROBE_LENGTH * 0.5);
    this.particles.reseed(depth);
    this.creatures.reset();
  }

  /** One fixed simulation step: probe, then tether, then particles, then camera. */
  private step(dt: number) {
    this.time += dt;
    this.probe.step(dt, this.time);

    const s = this.probe.state;
    const sin = Math.sin(s.pitch);
    const cos = Math.cos(s.pitch);
    // The probe runs nose-down. The cable gland and the ducted thruster are both
    // in the tail, and both rotate with the hull.
    const half = C.PROBE_LENGTH / 2;
    const attachX = s.x - sin * half - cos * 0.16;
    const attachY = s.y - cos * half + sin * 0.16;
    this.tether.step(dt, this.time, attachX, attachY);

    // Pushing the vehicle DOWN means accelerating water UP, so the wake and the
    // bubbles it entrains leave the duct at the tail, above the hull.
    const nozzleX = s.x - sin * (half + 0.12);
    const nozzleY = s.y - cos * (half + 0.12);
    const throttle = this.probe.telemetry.throttle;
    const rate = 14 + Math.abs(throttle) * 190;
    this.particles.emit(dt, rate, nozzleX, nozzleY, s.vx, s.vy);
    this.particles.step(dt, this.time, this.cameraY, this.viewHalfHeightM);
    this.creatures.step(dt, this.time, this.cameraY, this.creatureBandY, this.creatureBandX, {
      x: s.x,
      y: s.y,
      vy: s.vy,
    });

    // Camera: follow the probe, looking ahead in the direction of travel.
    const lead = Math.max(
      -C.CAMERA_LEAD_CLAMP,
      Math.min(C.CAMERA_LEAD_CLAMP, s.vy * C.CAMERA_LEAD),
    );
    this.cameraY = smoothDamp(this.cameraY, s.y + lead, this.cameraVel, C.CAMERA_SMOOTH_TIME, dt);

    // Scale and shake both come from the sim, not from a timer.
    const speedFrac = Math.min(1, Math.abs(s.vy) / Math.max(1, this.probe.terminalVelocity));
    const targetPx = lerp(T.pxPerMSlow, T.pxPerMFast, speedFrac * speedFrac);
    this.pxPerM += (targetPx - this.pxPerM) * Math.min(1, dt * 3.2);

    this.shake = Math.max(
      this.shake * Math.max(0, 1 - dt * 5.5),
      Math.min(1, Math.abs(this.probe.telemetry.accel) / 40),
    );

    // Drain probe events into the world queue, spawning contact bursts.
    for (const e of this.probe.events) {
      this.events.push(e);
      if (e.type === 'seabed' || e.type === 'tier') {
        this.particles.burst(s.x, s.y + C.PROBE_LENGTH * 0.4, e.strength);
        this.shake = Math.min(1, this.shake + e.strength * 0.9);
      }
    }
    this.probe.events.length = 0;

    this.sampleMeasurement(dt);
    this.steps += 1;
  }

  /**
   * Advance by one rendered frame's worth of real time and return the state to
   * draw. `frameDelta` is seconds; it is clamped before it reaches the sim.
   */
  advance(frameDelta: number): RenderState {
    const dt = Math.min(Math.max(frameDelta, 0), C.MAX_FRAME_DELTA);
    this.accumulator += dt;

    let steps = 0;
    while (this.accumulator >= C.FIXED_DT && steps < C.MAX_SUBSTEPS) {
      this.prev = { ...this.probe.state };
      this.cameraPrev = this.cameraY;
      this.step(C.FIXED_DT);
      this.accumulator -= C.FIXED_DT;
      steps += 1;
    }
    if (steps === C.MAX_SUBSTEPS) {
      // Could not keep up. Drop the backlog rather than compounding it.
      this.accumulator = 0;
    }
    this.lastFrameSteps = steps;

    const alpha = Math.min(1, this.accumulator / C.FIXED_DT);
    const s = this.probe.state;

    return {
      y: lerp(this.prev.y, s.y, alpha),
      x: lerp(this.prev.x, s.x, alpha),
      pitch: lerp(this.prev.pitch, s.pitch, alpha),
      vy: s.vy,
      vx: s.vx,
      thrust: s.thrust,
      throttle: this.probe.telemetry.throttle,
      accel: this.probe.telemetry.accel,
      cameraY: lerp(this.cameraPrev, this.cameraY, alpha),
      pxPerM: this.pxPerM,
      shake: this.shake,
      depth: s.y,
      maxDepth: this.probe.maxDepth,
      target: this.probe.target,
      current: currentAt(s.y, this.time),
      time: this.time,
    };
  }

  /** Events since the last drain. The renderer and the audio both pull from here. */
  drainEvents(): WorldEvent[] {
    const out = this.events.slice();
    this.events.length = 0;
    return out;
  }
}
