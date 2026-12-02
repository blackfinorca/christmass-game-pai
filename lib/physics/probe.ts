/**
 * The probe: a rigid body in seawater with a saturating depth-hold controller.
 *
 * Integrated with semi-implicit (symplectic) Euler at a fixed timestep. Semi-
 * implicit rather than explicit because it updates velocity first and position
 * from the new velocity, which does not pump energy into oscillating systems the
 * way explicit Euler does — and this body is an oscillator the moment the
 * controller starts fighting its own momentum.
 */

import * as C from './constants';
import { TUNING as T } from './tuning';

export interface ProbeState {
  /** Depth in metres, positive down. */
  y: number;
  /** Vertical velocity, m/s, positive down. */
  vy: number;
  /** Lateral offset from the winch line, metres. */
  x: number;
  vx: number;
  /** Hull tilt from vertical, radians. */
  pitch: number;
  /** Angular velocity, rad/s. */
  omega: number;
  /** Current thruster output, N. Positive pushes the probe down. */
  thrust: number;
}

export interface ProbeTelemetry {
  /** Depth the controller is flying to. */
  target: number;
  /** Signed acceleration this step, m/s^2. Drives creaks and camera shake. */
  accel: number;
  /** Fraction of maximum thrust, -1..1. Drives the plume and the bubble rate. */
  throttle: number;
  /** Drag force magnitude, N. */
  drag: number;
  /** True while a scoring boost is still burning. */
  boosting: boolean;
}

const EPS = 1e-6;

/**
 * Lateral current at a given depth and time. Three superposed components: two
 * slow swells with 20 and 33 second periods, and a small fast one so the probe
 * is never quite parked between them.
 */
export function currentAt(y: number, t: number): number {
  return (
    T.currentScale *
    (C.CURRENT_A1 * Math.sin(y * C.CURRENT_K1 + t * C.CURRENT_W1) +
      C.CURRENT_A2 * Math.sin(y * C.CURRENT_K2 + t * C.CURRENT_W2 + 1.7) +
      C.CURRENT_A3 * Math.sin(y * C.CURRENT_K3 + t * C.CURRENT_W3 + 0.4))
  );
}

export class Probe {
  state: ProbeState = { y: 0, vy: 0, x: 0, vx: 0, pitch: 0, omega: 0, thrust: 0 };
  telemetry: ProbeTelemetry = { target: 0, accel: 0, throttle: 0, drag: 0, boosting: false };

  /** Depth the controller flies to. Set from the score. */
  target = 0;
  /** Deepest point reached this run. */
  maxDepth = 0;

  /** Test hook: switch the depth-hold controller off to watch the raw body. */
  controlDisabled = false;

  private spoolTimer = 0;
  private seabed: number;
  private tierDepths: number[];

  /** Events the renderer and audio consume, cleared each frame by the world. */
  events: { type: 'tier' | 'seabed' | 'creak'; depth: number; strength: number }[] = [];

  // Derived quantities. Several depend on live tuning, so they are getters
  // rather than cached fields; they are all a handful of multiplications.

  /**
   * Displaced volume at depth. The hull compresses under pressure, so it carries
   * less buoyancy the deeper it goes.
   */
  volumeAt(y: number): number {
    return C.PROBE_VOLUME / (1 + Math.max(0, y) / T.hullCompression);
  }

  /**
   * Net static force at depth, N. Positive is downward.
   *
   * This is where hull compression earns its place. The force is (m - rho*V)*g,
   * the small difference between 168 kg and 179.6 kg, so squeezing V by a few
   * per cent changes the result by most of itself. Near the surface the probe is
   * firmly buoyant; near the seabed it hangs close to neutral.
   */
  staticForceAt(y: number): number {
    return (C.PROBE_MASS - C.RHO * this.volumeAt(y)) * C.G;
  }

  /** Surface value, which is the controller's nominal model of itself. */
  get staticForce(): number {
    return this.staticForceAt(0);
  }

  get mEffAxial(): number {
    return C.PROBE_MASS + C.ADDED_MASS_AXIAL * C.RHO * C.PROBE_VOLUME;
  }
  get mEffLateral(): number {
    return C.PROBE_MASS + C.ADDED_MASS_LATERAL * C.RHO * C.PROBE_VOLUME;
  }
  get kdAxial(): number {
    return 0.5 * C.RHO * T.dragCd * C.DRAG_AREA_AXIAL;
  }
  get kdLateral(): number {
    return 0.5 * C.RHO * C.DRAG_CD_LATERAL * C.DRAG_AREA_LATERAL;
  }
  readonly inertia =
    ((1 / 12) * C.PROBE_MASS * C.PROBE_LENGTH ** 2) * 1.8; // + fluid added inertia

  // The controller plans with surface values. At depth the body is a little
  // heavier than its own model believes, so it brakes a shade late, which is
  // what happens to any real controller carrying a nominal parameter set.
  get aMaxDown(): number {
    return (T.thrustMax - Math.max(0, -this.staticForce)) / this.mEffAxial;
  }
  get aMaxUp(): number {
    return (T.thrustReverse + Math.max(0, -this.staticForce)) / this.mEffAxial;
  }
  /** Terminal velocity at full thrust at the surface, m/s. */
  get terminalVelocity(): number {
    return Math.sqrt(Math.max(0, (T.thrustMax + this.staticForce) / this.kdAxial));
  }

  private lastTierIndex = 0;

  constructor(seabedDepth: number, tierDepths: number[]) {
    this.seabed = seabedDepth;
    this.tierDepths = [...tierDepths].sort((a, b) => a - b);
  }

  /** Points have landed: kick the body and move the setpoint. */
  applyScore(points: number, newTargetDepth: number) {
    this.target = newTargetDepth;
    if (points <= 0) return;
    this.state.vy += Math.min(C.IMPULSE_DV_MAX, points * T.impulsePerPoint);
    // The ballast pulse interrupts the thruster, so it has to spool back up.
    // Until it does the body is coasting on the impulse alone, which is the one
    // moment where the size of the shove is visible on its own.
    this.spoolTimer = T.spoolSeconds;
    this.state.thrust = Math.min(this.state.thrust, 0);
    // A hard burn kicks the nose off axis a little. Direction from the current.
    // The burn is never perfectly on axis; which way it kicks follows the flow.
    this.state.omega += Math.sign(this.state.vx || 1) * 0.22;
  }

  /** Jump straight to a depth without dynamics. Used by the reduced-motion path. */
  teleport(depth: number) {
    this.state.y = depth;
    this.state.vy = 0;
    this.target = depth;
    this.maxDepth = Math.max(this.maxDepth, depth);
  }

  /**
   * How much extra drag applies at this depth. Tier boundaries are pycnoclines:
   * a thin layer of denser water that costs momentum to punch through.
   */
  private pycnoclineFactor(y: number): number {
    for (const d of this.tierDepths) {
      if (d <= 0) continue;
      const dist = Math.abs(y - d);
      if (dist < C.PYCNOCLINE_THICKNESS) {
        // Smooth bump so the layer does not switch on as a step.
        const u = 1 - dist / C.PYCNOCLINE_THICKNESS;
        return 1 + (C.PYCNOCLINE_DRAG - 1) * u * u * (3 - 2 * u);
      }
    }
    return 1;
  }

  /** Thrust the controller asks for, before slew limiting and saturation. */
  private controlThrust(): number {
    const s = this.state;
    const error = this.target - s.y; // positive = need to go deeper

    if (Math.abs(error) < C.DEADBAND_M && Math.abs(s.vy) < 0.15) {
      // Hold station: cancel the static buoyancy only.
      return -this.staticForce;
    }

    // Outer loop: the fastest velocity from which we could still stop in time.
    const brakeAccel = (error > 0 ? this.aMaxUp : this.aMaxDown) * T.brakeOptimism;
    const vStop = Math.sqrt(2 * brakeAccel * Math.abs(error));
    // Three limits, lowest wins: the cruise ceiling, the stopping curve, and a
    // plain proportional term that takes over near the target to stop the
    // bang-bang chatter the stopping curve would otherwise produce.
    const vDesired =
      Math.sign(error) * Math.min(T.vMax, vStop, T.kpPosition * Math.abs(error));

    // Inner loop: commanded acceleration from velocity error.
    const aCmd = T.kpVelocity * (vDesired - s.vy);

    // Feedforward cancels what we already know: static buoyancy and drag.
    const dragNow = this.kdAxial * s.vy * Math.abs(s.vy) * this.pycnoclineFactor(s.y)
      + C.LINEAR_DRAG_AXIAL * s.vy;
    return this.mEffAxial * aCmd - this.staticForce + dragNow;
  }

  /** Advance one fixed timestep. */
  step(dt: number, t: number) {
    const s = this.state;

    // ── Thruster ─────────────────────────────────────────────────────────────
    let wanted = this.controlDisabled ? 0 : this.controlThrust();
    // While the thruster spools back up its ceiling rises from nothing, in both
    // directions, so the body carries the impulse on its own first.
    let ceiling = 1;
    if (this.spoolTimer > 0) {
      this.spoolTimer -= dt;
      const u = 1 - Math.max(0, this.spoolTimer) / Math.max(1e-6, T.spoolSeconds);
      ceiling = u * u;
    }
    wanted = Math.min(T.thrustMax * ceiling, Math.max(-T.thrustReverse * ceiling, wanted));
    // Slew: the thruster cannot change output instantly.
    const maxDelta = T.thrustSlew * dt;
    s.thrust += Math.min(maxDelta, Math.max(-maxDelta, wanted - s.thrust));

    // ── Vertical ─────────────────────────────────────────────────────────────
    const pyc = this.pycnoclineFactor(s.y);
    const dragY =
      -this.kdAxial * pyc * s.vy * Math.abs(s.vy) - C.LINEAR_DRAG_AXIAL * s.vy;
    const fy = this.staticForceAt(s.y) + dragY + s.thrust;
    const ay = fy / this.mEffAxial;

    s.vy += ay * dt;
    s.y += s.vy * dt; // semi-implicit: position uses the NEW velocity

    // ── Contact ──────────────────────────────────────────────────────────────
    if (s.y > this.seabed) {
      const impact = s.vy;
      s.y = this.seabed;
      s.vy = -s.vy * C.SEABED_RESTITUTION;
      s.omega += (Math.random() - 0.5) * 1.4;
      if (impact > 1.5) this.events.push({ type: 'seabed', depth: s.y, strength: Math.min(1, impact / 20) });
    } else if (s.y < 0) {
      const impact = -s.vy;
      s.y = 0;
      s.vy = -s.vy * C.SURFACE_RESTITUTION;
      if (impact > 1.5) this.events.push({ type: 'tier', depth: 0, strength: Math.min(1, impact / 20) });
    }

    // Tier crossings, for the creak and the ring pulse.
    let idx = 0;
    for (let i = 0; i < this.tierDepths.length; i++) if (s.y >= this.tierDepths[i]) idx = i;
    if (idx !== this.lastTierIndex) {
      this.events.push({
        type: 'tier',
        depth: this.tierDepths[Math.max(idx, this.lastTierIndex)],
        strength: Math.min(1, Math.abs(s.vy) / 18),
      });
      this.lastTierIndex = idx;
    }

    if (Math.abs(ay) > 14 && Math.random() < dt * 5) {
      this.events.push({ type: 'creak', depth: s.y, strength: Math.min(1, Math.abs(ay) / 36) });
    }

    // ── Lateral ──────────────────────────────────────────────────────────────
    const cur = currentAt(s.y, t);
    const relVx = s.vx - cur;
    const dragX = -this.kdLateral * relVx * Math.abs(relVx) - C.LINEAR_DRAG_LATERAL * relVx;

    // Lift from angle of attack. The hull meets the flow at (pitch - flow angle);
    // a cambered angle of attack pushes it sideways, which is what fishtailing is.
    const speed = Math.hypot(s.vy, relVx);
    const flowAngle = Math.atan2(relVx, Math.abs(s.vy) + EPS);
    const alpha = s.pitch - flowAngle;
    const lift =
      0.5 * C.RHO * T.liftCoefficient * C.DRAG_AREA_AXIAL * speed * speed * Math.sin(2 * alpha);

    // Tether tension pulling it back under the winch, stiffening as it tautens.
    const tether =
      -C.TETHER_LATERAL_K * s.x - C.TETHER_LATERAL_K3 * s.x ** 3 - C.TETHER_LATERAL_C * s.vx;

    const ax = (dragX + lift + tether) / this.mEffLateral;
    s.vx += ax * dt;
    s.x += s.vx * dt;
    if (Math.abs(s.x) > C.MAX_LATERAL) {
      s.x = Math.sign(s.x) * C.MAX_LATERAL;
      s.vx = 0;
    }

    // ── Attitude ─────────────────────────────────────────────────────────────
    const righting = -C.PROBE_MASS * C.G * T.rightingArm * Math.sin(s.pitch);
    const weather = -C.WEATHERVANE * speed * speed * Math.sin(s.pitch - flowAngle);
    const damping = -(T.angularDamping * (1 + C.ANGULAR_DAMPING_SPEED * speed)) * s.omega;
    // The cable pulls on the tail, above the centre of mass, so a probe that has
    // drifted downstream hangs nose-out. At speed the weathervane wins and it
    // straightens up, which is exactly how a towed body behaves. Only the
    // tension term tilts it: the damper is cable drag and acts along the cable,
    // so feeding it into the moment would make the tilt chase velocity instead
    // of displacement, and the probe would slam into its pitch clamp.
    const tension = C.TETHER_LATERAL_K * s.x + C.TETHER_LATERAL_K3 * s.x ** 3;
    const cableTorque = tension * C.TETHER_TORQUE_ARM;
    const alphaAng = (righting + weather + damping + cableTorque) / this.inertia;

    s.omega += alphaAng * dt;
    s.pitch += s.omega * dt;
    if (s.pitch > C.MAX_PITCH) {
      s.pitch = C.MAX_PITCH;
      s.omega = Math.min(0, s.omega);
    } else if (s.pitch < -C.MAX_PITCH) {
      s.pitch = -C.MAX_PITCH;
      s.omega = Math.max(0, s.omega);
    }

    // ── Telemetry ────────────────────────────────────────────────────────────
    this.maxDepth = Math.max(this.maxDepth, s.y);
    this.telemetry.target = this.target;
    this.telemetry.accel = ay;
    this.telemetry.throttle =
      s.thrust >= 0 ? s.thrust / T.thrustMax : s.thrust / T.thrustReverse;
    this.telemetry.drag = Math.abs(dragY);
    this.telemetry.boosting = this.spoolTimer > 0;
  }
}
