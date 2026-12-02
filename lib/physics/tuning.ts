/**
 * The live-tunable subset of the simulation.
 *
 * `constants.ts` holds the defaults and the reasoning. This holds the handful of
 * numbers worth changing while the probe is actually moving, in a mutable object
 * the sim reads every step. Open the game with `?tune=1` to get sliders bound to
 * them, feel the change immediately, then copy the result back into
 * `constants.ts` with the panel's copy button.
 *
 * Nothing else in the app imports this, so dropping the panel costs nothing.
 */

import * as C from './constants';

export interface Tuning {
  // Vehicle and thruster
  thrustMax: number;
  thrustReverse: number;
  thrustSlew: number;
  dragCd: number;
  // Controller
  vMax: number;
  kpVelocity: number;
  kpPosition: number;
  brakeOptimism: number;
  // The feel of a point landing
  impulsePerPoint: number;
  spoolSeconds: number;
  // Water
  hullCompression: number;
  currentScale: number;
  // Attitude
  rightingArm: number;
  angularDamping: number;
  liftCoefficient: number;
  // Camera
  pxPerMSlow: number;
  pxPerMFast: number;
}

export const TUNING: Tuning = {
  thrustMax: C.THRUST_MAX,
  thrustReverse: C.THRUST_REVERSE,
  thrustSlew: C.THRUST_SLEW,
  dragCd: C.DRAG_CD_AXIAL,
  vMax: C.V_MAX,
  kpVelocity: C.KP_VELOCITY,
  kpPosition: C.KP_POSITION,
  brakeOptimism: C.BRAKE_OPTIMISM,
  impulsePerPoint: C.IMPULSE_DV_PER_POINT,
  spoolSeconds: C.SPOOL_SECONDS,
  hullCompression: C.HULL_COMPRESSION,
  currentScale: 1,
  rightingArm: C.RIGHTING_ARM,
  angularDamping: C.ANGULAR_DAMPING,
  liftCoefficient: C.LIFT_COEFFICIENT,
  pxPerMSlow: C.PX_PER_M_SLOW,
  pxPerMFast: C.PX_PER_M_FAST,
};

export const TUNING_DEFAULTS: Tuning = { ...TUNING };

/** The constant in `constants.ts` each field maps to, for the copy button. */
export const TUNING_CONSTANT_NAMES: Record<keyof Tuning, string> = {
  thrustMax: 'THRUST_MAX',
  thrustReverse: 'THRUST_REVERSE',
  thrustSlew: 'THRUST_SLEW',
  dragCd: 'DRAG_CD_AXIAL',
  vMax: 'V_MAX',
  kpVelocity: 'KP_VELOCITY',
  kpPosition: 'KP_POSITION',
  brakeOptimism: 'BRAKE_OPTIMISM',
  impulsePerPoint: 'IMPULSE_DV_PER_POINT',
  spoolSeconds: 'SPOOL_SECONDS',
  hullCompression: 'HULL_COMPRESSION',
  currentScale: '(current amplitudes, CURRENT_A1..A3)',
  rightingArm: 'RIGHTING_ARM',
  angularDamping: 'ANGULAR_DAMPING',
  liftCoefficient: 'LIFT_COEFFICIENT',
  pxPerMSlow: 'PX_PER_M_SLOW',
  pxPerMFast: 'PX_PER_M_FAST',
};

export interface SliderSpec {
  key: keyof Tuning;
  label: string;
  min: number;
  max: number;
  step: number;
  /** One line on what moving it does. */
  hint: string;
  group: 'feel' | 'vehicle' | 'controller' | 'water' | 'camera';
}

export const SLIDERS: SliderSpec[] = [
  {
    key: 'impulsePerPoint',
    label: 'Impulse per point',
    min: 0,
    max: 0.14,
    step: 0.002,
    hint: 'How hard a point shoves. This is what makes a gem feel unlike a common.',
    group: 'feel',
  },
  {
    key: 'spoolSeconds',
    label: 'Thruster spool',
    min: 0,
    max: 1.2,
    step: 0.02,
    hint: 'How long the body coasts on the impulse before the thruster bites. 0 hides the shove.',
    group: 'feel',
  },
  {
    key: 'brakeOptimism',
    label: 'Brake optimism',
    min: 0.85,
    max: 1.5,
    step: 0.01,
    hint: 'Above 1 it brakes later than it can, so it overshoots and settles back.',
    group: 'feel',
  },
  {
    key: 'thrustMax',
    label: 'Max thrust',
    min: 3000,
    max: 30000,
    step: 100,
    hint: 'Acceleration, and the top speed with drag. Raise for a snappier descent.',
    group: 'vehicle',
  },
  {
    key: 'thrustReverse',
    label: 'Reverse thrust',
    min: 1000,
    max: 20000,
    step: 100,
    hint: 'Braking authority. Lower it for more overshoot and a heavier feel.',
    group: 'vehicle',
  },
  {
    key: 'thrustSlew',
    label: 'Thruster slew',
    min: 10000,
    max: 400000,
    step: 5000,
    hint: 'How fast thrust can change. Low values add lag on every reversal.',
    group: 'vehicle',
  },
  {
    key: 'dragCd',
    label: 'Drag coefficient',
    min: 0.05,
    max: 1.2,
    step: 0.01,
    hint: 'Terminal velocity is sqrt(T / k). Lower drag, faster probe, longer stops.',
    group: 'vehicle',
  },
  {
    key: 'vMax',
    label: 'Cruise ceiling',
    min: 5,
    max: 60,
    step: 1,
    hint: 'The speed the controller asks for. Above terminal velocity it does nothing.',
    group: 'controller',
  },
  {
    key: 'kpVelocity',
    label: 'Velocity gain',
    min: 1,
    max: 16,
    step: 0.2,
    hint: 'Inner loop. Higher tracks the demanded speed harder.',
    group: 'controller',
  },
  {
    key: 'kpPosition',
    label: 'Position gain',
    min: 1,
    max: 12,
    step: 0.1,
    hint: 'Outer loop near the target. Too low feels spongy, too high chatters.',
    group: 'controller',
  },
  {
    key: 'hullCompression',
    label: 'Hull compression',
    min: 1500,
    max: 40000,
    step: 250,
    hint: 'Lower means buoyancy fades faster with depth, so the descent commits.',
    group: 'water',
  },
  {
    key: 'currentScale',
    label: 'Current strength',
    min: 0,
    max: 3,
    step: 0.05,
    hint: 'Cross-current. Drives the drift, the sway and the lean of the tether.',
    group: 'water',
  },
  {
    key: 'liftCoefficient',
    label: 'Lift coefficient',
    min: 0,
    max: 0.4,
    step: 0.005,
    hint: 'Fishtailing. Water is dense, so this diverges well below the textbook value.',
    group: 'water',
  },
  {
    key: 'rightingArm',
    label: 'Righting arm',
    min: 0.01,
    max: 0.4,
    step: 0.005,
    hint: 'How bottom-heavy it is. Higher snaps it upright faster.',
    group: 'water',
  },
  {
    key: 'angularDamping',
    label: 'Angular damping',
    min: 10,
    max: 400,
    step: 5,
    hint: 'Wobble. Low values let it swing, high values make it stiff.',
    group: 'water',
  },
  {
    key: 'pxPerMSlow',
    label: 'Zoom at rest',
    min: 10,
    max: 90,
    step: 1,
    hint: 'Pixels per metre when stationary. Sets how big the probe reads.',
    group: 'camera',
  },
  {
    key: 'pxPerMFast',
    label: 'Zoom at speed',
    min: 4,
    max: 60,
    step: 1,
    hint: 'Pixels per metre at terminal velocity. The gap is what sells the speed.',
    group: 'camera',
  },
];

export function resetTuning() {
  Object.assign(TUNING, TUNING_DEFAULTS);
}

/** The fields that differ from the shipped defaults, as pasteable source lines. */
export function changedConstants(): string[] {
  const out: string[] = [];
  for (const key of Object.keys(TUNING) as (keyof Tuning)[]) {
    if (TUNING[key] === TUNING_DEFAULTS[key]) continue;
    out.push(`export const ${TUNING_CONSTANT_NAMES[key]} = ${TUNING[key]};`);
  }
  return out;
}
