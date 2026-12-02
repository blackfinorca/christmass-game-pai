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

/** Lateral current at a given depth and time. Two superposed components. */
export function currentAt(y: number, t: number): number {
  return (
    C.CURRENT_A1 * Math.sin(y * C.CURRENT_K1 + t * C.CURRENT_W1) +
    C.CURRENT_A2 * Math.sin(y * C.CURRENT_K2 + t * C.CURRENT_W2 + 1.7)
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

  private boostTimer = 0;
  private seabed: number;
  private tierDepths: number[];

  /** Events the renderer and audio consume, cleared each frame by the world. */
  events: { type: 'tier' | 'seabed' | 'creak'; depth: number; strength: number }[] = [];

  // Cached derived quantities.
  readonly buoyantMass = C.RHO * C.PROBE_VOLUME;
  readonly staticForce = (C.PROBE_MASS - C.RHO * C.PROBE_VOLUME) * C.G; // N, negative = upward
  readonly mEffAxial = C.PROBE_MASS + C.ADDED_MASS_AXIAL * C.RHO * C.PROBE_VOLUME;
  readonly mEffLateral = C.PROBE_MASS + C.ADDED_MASS_LATERAL * C.RHO * C.PROBE_VOLUME;
  readonly kdAxial = 0.5 * C.RHO * C.DRAG_CD_AXIAL * C.DRAG_AREA_AXIAL;
  readonly kdLateral = 0.5 * C.RHO * C.DRAG_CD_LATERAL * C.DRAG_AREA_LATERAL;
  readonly inertia =
    ((1 / 12) * C.PROBE_MASS * C.PROBE_LENGTH ** 2) * 1.8; // + fluid added inertia
  readonly aMaxDown = (C.THRUST_MAX - Math.max(0, -this.staticForce)) / this.mEffAxial;
  readonly aMaxUp = (C.THRUST_REVERSE + Math.max(0, -this.staticForce)) / this.mEffAxial;
  /** Terminal velocity at full thrust, m/s. */
  readonly terminalVelocity = Math.sqrt(
    Math.max(0, (C.THRUST_MAX + this.staticForce) / this.kdAxial),
  );

  private lastTierIndex = 0;

  constructor(seabedDepth: number, tierDepths: number[]) {
    this.seabed = seabedDepth;
    this.tierDepths = [...tierDepths].sort((a, b) => a - b);
  }

  /** Points have landed: kick the body and move the setpoint. */
  applyScore(points: number, newTargetDepth: number) {
    this.target = newTargetDepth;
    if (points <= 0) return;
    this.state.vy += Math.min(C.IMPULSE_DV_MAX, points * C.IMPULSE_DV_PER_POINT);
    this.boostTimer = C.BOOST_SECONDS;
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
    const brakeAccel = (error > 0 ? this.aMaxUp : this.aMaxDown) * C.BRAKE_OPTIMISM;
    const vStop = Math.sqrt(2 * brakeAccel * Math.abs(error));
    // Three limits, lowest wins: the cruise ceiling, the stopping curve, and a
    // plain proportional term that takes over near the target to stop the
    // bang-bang chatter the stopping curve would otherwise produce.
    const vDesired =
      Math.sign(error) * Math.min(C.V_MAX, vStop, C.KP_POSITION * Math.abs(error));

    // Inner loop: commanded acceleration from velocity error.
    const aCmd = C.KP_VELOCITY * (vDesired - s.vy);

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
    if (this.boostTimer > 0) {
      this.boostTimer -= dt;
      wanted = Math.max(wanted, C.THRUST_MAX * 0.92);
    }
    wanted = Math.min(C.THRUST_MAX, Math.max(-C.THRUST_REVERSE, wanted));
    // Slew: the thruster cannot change output instantly.
    const maxDelta = C.THRUST_SLEW * dt;
    s.thrust += Math.min(maxDelta, Math.max(-maxDelta, wanted - s.thrust));

    // ── Vertical ─────────────────────────────────────────────────────────────
    const pyc = this.pycnoclineFactor(s.y);
    const dragY =
      -this.kdAxial * pyc * s.vy * Math.abs(s.vy) - C.LINEAR_DRAG_AXIAL * s.vy;
    const fy = this.staticForce + dragY + s.thrust;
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
      0.5 * C.RHO * C.LIFT_COEFFICIENT * C.DRAG_AREA_AXIAL * speed * speed * Math.sin(2 * alpha);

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
    const righting = -C.PROBE_MASS * C.G * C.RIGHTING_ARM * Math.sin(s.pitch);
    const weather = -C.WEATHERVANE * speed * speed * Math.sin(s.pitch - flowAngle);
    const damping = -(C.ANGULAR_DAMPING * (1 + C.ANGULAR_DAMPING_SPEED * speed)) * s.omega;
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
      s.thrust >= 0 ? s.thrust / C.THRUST_MAX : s.thrust / C.THRUST_REVERSE;
    this.telemetry.drag = Math.abs(dragY);
    this.telemetry.boosting = this.boostTimer > 0;
  }
}
