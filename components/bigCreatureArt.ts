/**
 * Sharks, octopus and crabs.
 *
 * Same rules as the rest of the illustration layer: grey fills, outlines
 * lifting toward white, purple kept for things that should glow. All three
 * animate off state the simulation already has — the shark's body wave is its
 * swim phase, the octopus's arms splay from its jet timer, the crab's legs step
 * from the same phase that drives every tail in the scene.
 */

import type { Creature } from '@/lib/physics/creatures';

function shade(lit: number, base: number): string {
  const v = Math.round(base + lit * 70);
  return `rgb(${v},${v + 4},${v + 8})`;
}

// ── Shark ────────────────────────────────────────────────────────────────────
// A long body with a travelling wave down it, like the fish but slower and with
// far less amplitude at the head. That difference is most of what makes a big
// animal look heavy rather than like a scaled-up small one.
export function drawShark(
  ctx: CanvasRenderingContext2D,
  c: Creature,
  L: number,
  lit: number,
) {
  const steps = 10;
  const amp = L * 0.055;
  const top: [number, number][] = [];
  const bottom: [number, number][] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = L * (0.52 - t);
    const wave = Math.sin(c.phase * 0.55 - t * 2.6) * amp * (0.05 + t * t * 1.1);
    // Fat a third of the way back, tapering to the tail: a shark silhouette.
    const w = L * 0.13 * Math.sin(Math.PI * Math.pow(1 - t, 0.75)) + L * 0.012;
    top.push([x, wave - w]);
    bottom.push([x, wave + w * 0.85]);
  }

  ctx.beginPath();
  ctx.moveTo(top[0][0], top[0][1]);
  for (const [x, y] of top) ctx.lineTo(x, y);
  for (let i = bottom.length - 1; i >= 0; i--) ctx.lineTo(bottom[i][0], bottom[i][1]);
  ctx.closePath();
  ctx.fillStyle = shade(lit, 84);
  ctx.fill();
  ctx.strokeStyle = `rgba(255,255,255,${0.42 + lit * 0.45})`;
  ctx.stroke();

  // Dorsal fin.
  const d = top[3];
  ctx.beginPath();
  ctx.moveTo(d[0] + L * 0.06, d[1] + L * 0.01);
  ctx.lineTo(d[0] - L * 0.02, d[1] - L * 0.17);
  ctx.lineTo(d[0] - L * 0.12, d[1] + L * 0.01);
  ctx.closePath();
  ctx.fillStyle = shade(lit, 70);
  ctx.fill();
  ctx.stroke();

  // Pectoral fin.
  const pf = bottom[3];
  ctx.beginPath();
  ctx.moveTo(pf[0] + L * 0.03, pf[1] - L * 0.01);
  ctx.lineTo(pf[0] - L * 0.08, pf[1] + L * 0.13);
  ctx.lineTo(pf[0] - L * 0.1, pf[1] - L * 0.01);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Crescent tail.
  const tl = top[steps];
  ctx.beginPath();
  ctx.moveTo(tl[0] + L * 0.04, tl[1] + L * 0.02);
  ctx.lineTo(tl[0] - L * 0.14, tl[1] - L * 0.19);
  ctx.quadraticCurveTo(tl[0] - L * 0.06, tl[1] + L * 0.02, tl[0] - L * 0.14, tl[1] + L * 0.22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Gill slits and eye.
  ctx.strokeStyle = `rgba(255,255,255,${0.25 + lit * 0.3})`;
  ctx.lineWidth = Math.max(0.6, L * 0.008);
  for (let i = 0; i < 4; i++) {
    const gx = L * 0.3 - i * L * 0.035;
    ctx.beginPath();
    ctx.moveTo(gx, -L * 0.05);
    ctx.lineTo(gx - L * 0.01, L * 0.03);
    ctx.stroke();
  }
  if (L > 28) {
    ctx.fillStyle = '#0d0d0d';
    ctx.fillRect(L * 0.39, -L * 0.035, L * 0.028, L * 0.028);
  }
}

// ── Octopus ──────────────────────────────────────────────────────────────────
// The arms splay when it is drifting and stream behind when it has just jetted,
// which is read straight off the same pulse timer that applied the impulse.
export function drawOctopus(
  ctx: CanvasRenderingContext2D,
  c: Creature,
  L: number,
  lit: number,
) {
  const jetted = Math.max(0, Math.min(1, 1 - c.pulse / 3));
  const splay = 1 - jetted;

  // Arms first, so the mantle sits over where they join.
  ctx.strokeStyle = `rgba(206,186,196,${0.5 + lit * 0.4})`;
  ctx.lineCap = 'round';
  for (let i = -3; i <= 4; i++) {
    const base = (i / 4) * 1.5;
    ctx.lineWidth = Math.max(1, L * 0.055 * (1 - Math.abs(i) * 0.08));
    ctx.beginPath();
    ctx.moveTo(-L * 0.04, L * 0.02);
    const curl = Math.sin(c.phase * 0.5 + i * 1.3) * 0.5;
    for (let sgm = 1; sgm <= 4; sgm++) {
      const t = sgm / 4;
      const ang = base * (0.35 + splay * 0.9) + curl * t * 0.5;
      const len = L * 0.52 * t;
      ctx.lineTo(
        -L * 0.04 - Math.cos(ang) * len * (0.55 + jetted * 0.7),
        L * 0.02 + Math.sin(ang) * len * (0.3 + splay * 0.8),
      );
    }
    ctx.stroke();
  }
  ctx.lineCap = 'butt';

  // Mantle: a bulb that squeezes as it jets.
  const mw = L * (0.3 + splay * 0.07);
  const mh = L * (0.24 - splay * 0.03);
  ctx.beginPath();
  ctx.moveTo(L * 0.3, 0);
  ctx.quadraticCurveTo(L * 0.26, -mh * 1.5, L * 0.02, -mh * 1.2);
  ctx.quadraticCurveTo(-mw, -mh * 0.8, -L * 0.06, 0);
  ctx.quadraticCurveTo(-mw, mh * 0.8, L * 0.02, mh * 1.2);
  ctx.quadraticCurveTo(L * 0.26, mh * 1.5, L * 0.3, 0);
  ctx.closePath();
  ctx.fillStyle = shade(lit, 118);
  ctx.fill();
  ctx.strokeStyle = `rgba(255,255,255,${0.45 + lit * 0.4})`;
  ctx.stroke();

  // Eye, which on an octopus is the whole character.
  if (L > 20) {
    ctx.fillStyle = `rgba(241,241,239,${0.7 + lit * 0.3})`;
    ctx.beginPath();
    ctx.ellipse(L * 0.1, -L * 0.05, L * 0.07, L * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#0d0d0d';
    ctx.fillRect(L * 0.07, -L * 0.065, L * 0.06, L * 0.022);
  }
}

// ── Crab ─────────────────────────────────────────────────────────────────────
// Always side-on, always on the rock. The legs step in two alternating sets at
// the swim phase, so a scuttling crab's legs move faster than a resting one's.
export function drawCrab(
  ctx: CanvasRenderingContext2D,
  c: Creature,
  L: number,
  lit: number,
) {
  const step = Math.sin(c.phase * 1.4);
  const body = shade(lit, 126);
  ctx.strokeStyle = `rgba(255,255,255,${0.5 + lit * 0.4})`;
  ctx.lineWidth = Math.max(1, L * 0.04);
  ctx.lineCap = 'round';

  // Legs, four a side, alternating.
  for (let i = -2; i <= 1; i++) {
    const lift = (i % 2 === 0 ? step : -step) * 0.3;
    const bx = (i + 0.5) * L * 0.17;
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(bx, 0);
      ctx.lineTo(bx + dir * L * 0.16, L * 0.16 - lift * L * 0.1);
      ctx.lineTo(bx + dir * L * 0.26, L * 0.3);
      ctx.stroke();
    }
  }

  // Claws, held forward and slightly open.
  const pinch = 0.5 + Math.sin(c.phase * 0.8) * 0.5;
  for (const dir of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(dir * L * 0.2, -L * 0.02);
    ctx.lineTo(dir * L * 0.38, -L * 0.12);
    ctx.stroke();
    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.moveTo(dir * L * 0.36, -L * 0.1);
    ctx.lineTo(dir * L * 0.5, -L * (0.14 + pinch * 0.04));
    ctx.lineTo(dir * L * 0.47, -L * 0.07);
    ctx.lineTo(dir * L * 0.5, -L * (0.02 - pinch * 0.02));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Carapace: wider than it is tall, as a crab is.
  ctx.beginPath();
  ctx.ellipse(0, -L * 0.06, L * 0.3, L * 0.17, 0, 0, Math.PI * 2);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.stroke();

  // Eyes on stalks.
  if (L > 16) {
    ctx.lineWidth = Math.max(0.8, L * 0.025);
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * L * 0.09, -L * 0.16);
      ctx.lineTo(dir * L * 0.11, -L * 0.26);
      ctx.stroke();
      ctx.fillStyle = '#0d0d0d';
      ctx.fillRect(dir * L * 0.11 - L * 0.02, -L * 0.29, L * 0.04, L * 0.04);
    }
  }
  ctx.lineCap = 'butt';
}
