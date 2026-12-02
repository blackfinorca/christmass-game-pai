/**
 * Deep Tier descent simulation — tunable constants.
 *
 * Everything here is SI: metres, kilograms, seconds, newtons. The vertical axis
 * `y` is positive DOWNWARD, so a positive velocity is a descent and gravity is a
 * positive force. Lateral axis `x` is positive to the right of screen.
 *
 * The model is a real one. A probe of known mass and displaced volume hangs in
 * seawater; it is slightly positively buoyant, so left alone it rises. A vertical
 * thruster under a saturating depth-hold controller flies it down. Quadratic drag
 * sets terminal velocity. Scoring fires an impulse and moves the controller's
 * setpoint, and the probe arrives through genuine dynamics: a kick, a drag-limited
 * cruise, a braking phase the reverse thruster cannot quite win, a small overshoot
 * and a settle.
 *
 * These numbers are internally consistent but they are not a real ROV. A real
 * deep-sea vehicle descends at around 1 m/s; this one does 24, because a weekly
 * quiz cannot spend six minutes on a descent. Everything else — the force terms,
 * the integration, the response shape — is the physics you would actually write.
 *
 * HOW TO TUNE (see README > Physics for the longer version):
 *   Want the descent snappier?       Raise THRUST_MAX, or lower DRAG_CD.
 *   Want a higher top speed?         Lower DRAG_CD or DRAG_AREA (v_t = sqrt(T/kd)).
 *   Want more overshoot?             Raise BRAKE_OPTIMISM above 1, or lower THRUST_REVERSE.
 *   Want it to stop dead?            BRAKE_OPTIMISM = 0.9 and raise KP_VELOCITY.
 *   Want a bigger kick per point?    Raise IMPULSE_DV_PER_POINT.
 *   Probe wobbling too much?         Raise ANGULAR_DAMPING or RIGHTING_ARM.
 *   Tether too stiff / too floppy?   TETHER_ITERATIONS and TETHER_DAMPING.
 */

// ── Fluid and gravity ────────────────────────────────────────────────────────
export const G = 9.81; // m/s^2
export const RHO = 1026; // kg/m^3, seawater

// ── The probe ────────────────────────────────────────────────────────────────
/** Dry mass of the vehicle. */
export const PROBE_MASS = 168; // kg
/** Displaced volume. Buoyant mass is RHO * this = 179.6 kg, so it floats by 11.6 kg. */
export const PROBE_VOLUME = 0.175; // m^3
/**
 * Depth at which the hull would compress to half its surface volume, in the
 * model V(y) = V0 / (1 + y/HULL_COMPRESSION). Real hulls barely move over 400 m;
 * this is exaggerated, and deliberately set so the probe reaches almost exactly
 * neutral buoyancy at the seabed.
 *
 * It matters far more than it looks. Net buoyancy is (m - ρ·V)·g — the small
 * difference between 168 kg and 179.6 kg — so a 6% squeeze on V is a 75% cut in
 * the force holding the probe up. Near the surface it fights to go down; near
 * the seabed it hangs. Lower this number to make the descent more committing.
 */
export const HULL_COMPRESSION = 6000; // m

export const PROBE_LENGTH = 1.8; // m, hull length (used for inertia and drawing)
export const PROBE_DIAMETER = 0.34; // m

/**
 * Added mass. A body accelerating through a fluid has to accelerate some of the
 * fluid with it. Axially a slender body carries very little (~0.1 of displaced
 * mass); broadside it carries roughly its full displacement.
 */
export const ADDED_MASS_AXIAL = 0.12;
export const ADDED_MASS_LATERAL = 1.0;

// ── Drag ─────────────────────────────────────────────────────────────────────
/** Frontal area for vertical motion: pi * (d/2)^2. */
export const DRAG_AREA_AXIAL = Math.PI * (PROBE_DIAMETER / 2) ** 2; // 0.0908 m^2
export const DRAG_CD_AXIAL = 0.25; // streamlined nose-on
/** Side-on area for lateral motion: length * diameter. */
export const DRAG_AREA_LATERAL = PROBE_LENGTH * PROBE_DIAMETER; // 0.612 m^2
export const DRAG_CD_LATERAL = 1.0; // a bluff cylinder broadside

/** Small linear (viscous) terms. They do nothing at speed but kill jitter near rest. */
export const LINEAR_DRAG_AXIAL = 9; // N·s/m
export const LINEAR_DRAG_LATERAL = 90; // N·s/m

// ── Thruster ─────────────────────────────────────────────────────────────────
/** Maximum downward thrust. With the drag above this gives v_terminal ≈ 34 m/s. */
export const THRUST_MAX = 13_500; // N
/** Reverse (braking) thrust. Deliberately weaker, as on a real ducted thruster. */
export const THRUST_REVERSE = 7400; // N
/** Thruster spool rate: thrust cannot change instantly. */
export const THRUST_SLEW = 140_000; // N/s

// ── Depth-hold controller ────────────────────────────────────────────────────
/**
 * Cascaded controller. The outer loop turns depth error into a desired velocity
 * using the braking curve v = sqrt(2·a·e) — the fastest approach that can still
 * stop. The inner loop turns velocity error into commanded acceleration.
 */
export const V_MAX = 34; // m/s, requested cruise ceiling
export const KP_VELOCITY = 6.0; // 1/s, inner loop gain
/**
 * Outer loop proportional gain, used near the target. The braking curve
 * sqrt(2·a·e) has unbounded slope as the error goes to zero, which turns the
 * controller into a bang-bang one and makes the probe chatter around the
 * setpoint. Blending in a linear branch — whichever of the two asks for less
 * speed wins — gives a clean first-order approach over the last few metres.
 * Crossover sits at 2·a/KP_POSITION^2, about 3 m here.
 */
export const KP_POSITION = 3.6; // 1/s
/**
 * How optimistic the braking curve is about available deceleration. Above 1 the
 * controller commits to a later brake than it can actually make, so the probe
 * overshoots and settles back. This is the single constant that decides whether
 * the descent feels heavy or twitchy. 1.0 = no overshoot, 1.3 = wallowy.
 */
export const BRAKE_OPTIMISM = 1.06;
/** Below this depth error the controller stops fighting and lets drag settle it. */
export const DEADBAND_M = 0.06;

// ── Scoring impulse ──────────────────────────────────────────────────────────
/**
 * Velocity added the instant points land, before the controller does anything.
 * A common deep dive (50 pts) is a 2.5 m/s nudge; a gem (300 pts) is 15 m/s —
 * a genuinely harder shove that the body then carries.
 */
export const IMPULSE_DV_PER_POINT = 0.062; // (m/s) per point
/** Ceiling on a single impulse, so a huge score cannot launch the probe. */
export const IMPULSE_DV_MAX = 20; // m/s
/**
 * How long the thruster takes to come back up after the ballast pulse.
 *
 * This is the constant that makes rarity readable. Without it the controller
 * saturates the thruster the instant points land, so a common and a gem both go
 * to full throttle and only the duration of the burn differs — the impulse is
 * swallowed before you can see it. Holding the thruster down for a moment makes
 * the body coast on the impulse alone first, so the size of the shove is the
 * first thing you see, and drag visibly bleeds it off.
 */
export const SPOOL_SECONDS = 0.38;

// ── Current field ────────────────────────────────────────────────────────────
/** Two superposed sine components, varying with depth and time. Amplitudes in m/s. */
export const CURRENT_A1 = 0.95;
export const CURRENT_K1 = 0.021; // rad/m
export const CURRENT_W1 = 0.31; // rad/s
export const CURRENT_A2 = 0.45;
export const CURRENT_K2 = 0.047;
export const CURRENT_W2 = -0.19;
/** A third, faster, much smaller component. The two slow ones have periods of
 *  20 and 33 seconds, which leaves the probe looking parked between swells;
 *  this one is what keeps it alive without reading as jitter. */
export const CURRENT_A3 = 0.17;
export const CURRENT_K3 = 0.19;
export const CURRENT_W3 = 1.05;

/**
 * Lift from angle of attack: the hull fishtails when it meets the flow at an
 * angle. Water is dense, so this term is large — at 33 m/s a textbook CL of 0.8
 * diverges and slams the probe into its lateral clamp. 0.08 keeps the fishtail
 * visible and bounded. Raise it for a looser, twitchier vehicle.
 */
export const LIFT_COEFFICIENT = 0.08;

/**
 * Tether tension pulling the probe back under the winch. A slack cable barely
 * resists; a cable going taut resists hard, so there is a cubic term on top of
 * the linear one. Without enough of this the cross-current simply carries the
 * probe out of frame.
 */
export const TETHER_LATERAL_K = 220; // N/m
export const TETHER_LATERAL_K3 = 40; // N/m^3, the cable going taut
export const TETHER_LATERAL_C = 260; // N·s/m
/** How far the cable gland sits from the centre of mass, as a moment arm.
 *  The cable pulls on the tail, so a drifting probe leans nose-out. */
export const TETHER_TORQUE_ARM = 0.13; // m
/** Hard limit on lateral offset so the probe can never leave the frame. */
export const MAX_LATERAL = 5; // m

// ── Attitude ─────────────────────────────────────────────────────────────────
/** Distance the centre of gravity sits below the centre of buoyancy. Bottom-heavy. */
export const RIGHTING_ARM = 0.09; // m
export const ANGULAR_DAMPING = 120; // N·m·s
export const ANGULAR_DAMPING_SPEED = 0.3; // extra damping per (m/s) of speed
/** How hard the hull weathervanes into the relative flow, per (m/s)^2. */
export const WEATHERVANE = 0.9; // N·m/(m/s)^2
export const MAX_PITCH = 0.55; // rad, hard clamp so it never reads as a glitch

// ── Contact ──────────────────────────────────────────────────────────────────
/** Coefficient of restitution at the seabed. 0 = dead stop, 1 = perfect bounce. */
export const SEABED_RESTITUTION = 0.28;
/** Restitution at the surface, if the probe is driven up into it. */
export const SURFACE_RESTITUTION = 0.15;
/**
 * Tier boundaries are pycnoclines — thin layers of denser water. Crossing one
 * costs real momentum, which is why hitting a tier floor reads as contact.
 */
export const PYCNOCLINE_THICKNESS = 2.4; // m
export const PYCNOCLINE_DRAG = 3.1; // multiplier on drag inside the layer

// ── Integration ──────────────────────────────────────────────────────────────
/** Fixed simulation timestep. Never integrate off a rAF delta. */
export const FIXED_DT = 1 / 120; // s
/** Longest frame delta we will believe. A backgrounded tab must not explode the sim. */
export const MAX_FRAME_DELTA = 0.25; // s
/** Hard cap on substeps per frame, so a slow device degrades instead of spiralling. */
export const MAX_SUBSTEPS = 12;

// ── Tether ───────────────────────────────────────────────────────────────────
export const TETHER_NODES = 26;
export const TETHER_SEGMENT_LENGTH = 2.4; // m
export const TETHER_ITERATIONS = 6; // Gauss-Seidel relaxation passes per step
export const TETHER_DAMPING = 0.985; // verlet velocity retention
export const TETHER_SINK = 0.45; // m/s^2, cable is slightly negatively buoyant
export const TETHER_DRAG = 0.55; // 1/m, lumped quadratic drag against the current

// ── Particles ────────────────────────────────────────────────────────────────
export const MAX_BUBBLES = 220;
export const MAX_SNOW = 150;
/** Bubble rise acceleration before drag. Gas in water accelerates hard. */
export const BUBBLE_BUOYANCY = 7.5; // m/s^2 upward
export const BUBBLE_DRAG = 1.9; // 1/m

// ── Camera ───────────────────────────────────────────────────────────────────
/** Critically damped follow. Smaller = tighter, larger = laggier. */
export const CAMERA_SMOOTH_TIME = 0.26; // s
/** How far ahead of the probe the camera looks, per (m/s) of descent. */
export const CAMERA_LEAD = 0.34; // s
export const CAMERA_LEAD_CLAMP = 14; // m
/** Pixels per metre at rest, and at full speed. Zooming out sells the speed. */
export const PX_PER_M_SLOW = 46;
export const PX_PER_M_FAST = 20;
