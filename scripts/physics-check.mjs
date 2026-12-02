#!/usr/bin/env node
/**
 * Headless check on the descent simulation. Runs the real World class at the
 * real fixed timestep and prints the response characteristics, so the constants
 * can be tuned against numbers rather than vibes.
 *
 *   node scripts/physics-check.mjs
 *
 * Needs the TypeScript compiled first; run via `npm run physics` which does it.
 */

import { World } from '../.physics-build/world.js';
import * as C from '../.physics-build/constants.js';

const TIERS = [0, 40, 95, 155, 215, 280, 340];
const SEABED = 400;
const M_PER_POINT = 0.25;

function run(label, points, { startScore = 0 } = {}) {
  const w = new World(SEABED, TIERS);
  // Settle at the starting depth first.
  w.snapTo(startScore * M_PER_POINT);
  w.setTarget(startScore * M_PER_POINT);

  const target = (startScore + points) * M_PER_POINT;
  w.score(points, target);

  const dt = 1 / 60; // render at 60 fps, sim still steps at 1/120
  let t = 0;
  let peakV = 0;
  let overshoot = 0;
  let settleTime = null;
  let settledFor = 0;
  // The impulse phase: how far the body travels on the shove alone, before the
  // thruster has spooled back up. This is what makes a gem feel unlike a common,
  // so it is worth a number rather than a hope.
  // Sampled partway through the spool, where the thruster is still at about a
  // third of its ceiling, so this is mostly the impulse and drag.
  const coastWindow = C.SPOOL_SECONDS * 0.55;
  const kick = Math.min(C.IMPULSE_DV_MAX, points * C.IMPULSE_DV_PER_POINT);
  let coastDistance = null;
  let coastV = null;
  const band = Math.max(0.15, Math.abs(target - startScore * M_PER_POINT) * 0.02);
  const start = w.probe.state.y;

  for (let i = 0; i < 60 * 25; i++) {
    const s = w.advance(dt);
    t += dt;
    if (coastDistance === null && t >= coastWindow) {
      coastDistance = s.depth - start;
      coastV = s.vy;
    }
    peakV = Math.max(peakV, s.vy);
    overshoot = Math.max(overshoot, s.depth - target);
    if (Math.abs(s.depth - target) <= band && Math.abs(s.vy) < 0.25) {
      settledFor += dt;
      if (settleTime === null && settledFor > 0.3) settleTime = t - settledFor;
    } else {
      settledFor = 0;
    }
    if (settleTime !== null && t - settleTime > 2) break;
  }

  const move = target - startScore * M_PER_POINT;
  console.log(
    `${label.padEnd(26)} move ${move.toFixed(1).padStart(6)} m | ` +
      `kick ${kick.toFixed(1).padStart(4)} m/s -> coast ${(coastDistance ?? 0).toFixed(1).padStart(4)} m @ ${(coastV ?? 0).toFixed(1).padStart(4)} m/s | ` +
      `peak v ${peakV.toFixed(1).padStart(5)} m/s | ` +
      `overshoot ${overshoot.toFixed(2).padStart(5)} m (${((overshoot / Math.max(move, 0.01)) * 100).toFixed(1)}%) | ` +
      `settle ${settleTime === null ? '  >25' : settleTime.toFixed(2).padStart(5)} s`,
  );
  return { peakV, overshoot, settleTime, coastDistance };
}

console.log('\nDeep Tier — descent simulation check');
console.log('='.repeat(96));

const w0 = new World(SEABED, TIERS);
console.log(`terminal velocity (full thrust) : ${w0.probe.terminalVelocity.toFixed(2)} m/s`);
console.log(`free rise (no thrust)           : ${Math.sqrt(Math.abs(w0.probe.staticForce) / w0.probe.kdAxial).toFixed(2)} m/s`);
console.log(`effective mass (axial)          : ${w0.probe.mEffAxial.toFixed(1)} kg  (dry ${C.PROBE_MASS}, added ${(w0.probe.mEffAxial - C.PROBE_MASS).toFixed(1)})`);
console.log(`max accel down / up             : ${w0.probe.aMaxDown.toFixed(1)} / ${w0.probe.aMaxUp.toFixed(1)} m/s^2`);
console.log(`net static force                : ${w0.probe.staticForce.toFixed(1)} N (negative = buoyant)`);
console.log(
  `buoyancy with depth            : ` +
    [0, 100, 200, 300, 400]
      .map((d) => `${d}m ${(-w0.probe.staticForceAt(d)).toFixed(0)}N`)
      .join('  ') +
    `  (hull compression ${C.HULL_COMPRESSION} m)`,
);
console.log('-'.repeat(96));

run('deep dive common   (50)', 50);
run('multiple choice    (100)', 100);
run('multiple choice +  (150)', 150);
run('deep dive uncommon (100)', 100, { startScore: 300 });
run('deep dive rare     (200)', 200, { startScore: 500 });
run('deep dive gem      (300)', 300, { startScore: 700 });
run('perfect round      (1350)', 1350);

console.log('-'.repeat(96));

// Integration guards.
const w1 = new World(SEABED, TIERS);
w1.score(1350, 1350 * M_PER_POINT);
const before = w1.steps;
w1.advance(30); // a tab that was backgrounded for thirty seconds
console.log(`backgrounded tab: 30 s frame ran ${w1.steps - before} substeps (cap ${C.MAX_SUBSTEPS}), depth ${w1.probe.state.y.toFixed(1)} m — finite: ${Number.isFinite(w1.probe.state.y)}`);

// Determinism: same inputs, same output.
const mk = () => {
  const w = new World(SEABED, TIERS);
  w.score(300, 75);
  for (let i = 0; i < 600; i++) w.advance(1 / 120);
  return w.probe.state.y;
};
const a = mk();
const b = mk();
console.log(`determinism at fixed dt: ${a.toFixed(9)} vs ${b.toFixed(9)} — ${Math.abs(a - b) < 1e-9 ? 'identical' : 'DIVERGED'}`);

// Framerate independence: 30 fps and 144 fps should land in the same place.
const atFps = (fps) => {
  const w = new World(SEABED, TIERS);
  w.score(600, 150);
  for (let i = 0; i < fps * 12; i++) w.advance(1 / fps);
  return w.probe.state.y;
};
const f30 = atFps(30);
const f60 = atFps(60);
const f144 = atFps(144);
console.log(`framerate independence : 30fps ${f30.toFixed(3)} m | 60fps ${f60.toFixed(3)} m | 144fps ${f144.toFixed(3)} m | spread ${(Math.max(f30, f60, f144) - Math.min(f30, f60, f144)).toFixed(4)} m`);

// Seabed contact.
const w2 = new World(SEABED, TIERS);
w2.probe.state.y = SEABED - 30;
w2.probe.state.vy = 22;
w2.setTarget(SEABED + 50);
let bounced = false;
for (let i = 0; i < 600; i++) {
  w2.advance(1 / 120);
  if (w2.probe.state.vy < -0.5) bounced = true;
}
console.log(`seabed contact         : rests at ${w2.probe.state.y.toFixed(2)} m (floor ${SEABED}), bounced: ${bounced}`);

// Lateral drift, sway and attitude under the cross-current.
const w3 = new World(SEABED, TIERS);
w3.snapTo(0);
w3.setTarget(120);
let maxX = 0;
let maxPitch = 0;
let maxVx = 0;
for (let i = 0; i < 60 * 30; i++) {
  w3.advance(1 / 60);
  const s = w3.probe.state;
  maxX = Math.max(maxX, Math.abs(s.x));
  maxVx = Math.max(maxVx, Math.abs(s.vx));
  maxPitch = Math.max(maxPitch, Math.abs(s.pitch));
}
const st = w3.probe.state;
const deg = (r) => ((r * 180) / Math.PI).toFixed(1);
console.log(
  `lateral and attitude   : peak offset ${maxX.toFixed(2)} m (clamp ${C.MAX_LATERAL}), peak sway ${maxVx.toFixed(2)} m/s, ` +
    `peak tilt ${deg(maxPitch)} deg (clamp ${deg(C.MAX_PITCH)}), settled x ${st.x.toFixed(2)} m / ${deg(st.pitch)} deg`,
);

// Free body: with the controller off it must float back up and stay there.
const w4 = new World(SEABED, TIERS);
w4.probe.state.y = 200;
w4.probe.target = 200;
w4.probe.controlDisabled = true;
let riseV = 0;
for (let i = 0; i < 60 * 150; i++) {
  w4.advance(1 / 60);
  riseV = Math.min(riseV, w4.probe.state.vy);
}
console.log(
  `free body, no control  : 200 m -> ${w4.probe.state.y.toFixed(1)} m, peak rise ${(-riseV).toFixed(2)} m/s ` +
    `(closed form ${Math.sqrt(Math.abs(w4.probe.staticForce) / w4.probe.kdAxial).toFixed(2)} m/s)`,
);

// Per-frame cost of the whole world at a true 60 fps cadence.
const w5 = new World(SEABED, TIERS);
w5.score(300, 75);
const t0 = process.hrtime.bigint();
let frames = 0;
while (Number(process.hrtime.bigint() - t0) / 1e6 < 1000) {
  w5.advance(1 / 60);
  frames++;
}
const msPerFrame = Number(process.hrtime.bigint() - t0) / 1e6 / frames;
console.log(
  `simulation cost        : ${msPerFrame.toFixed(3)} ms per 60 fps frame ` +
    `(${((msPerFrame / 16.67) * 100).toFixed(2)}% of the frame budget), ${w5.particles.bubbles.length} bubbles live`,
);

console.log('='.repeat(96) + '\n');
