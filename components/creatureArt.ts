/**
 * Drawing the creatures.
 *
 * Dark-mode illustration rules from the brand guidance: white outlines, fills
 * from the grey spectrum, purple reserved for the few things that should glow.
 * The alien is the one place a secondary colour appears, which is allowed in
 * dark mode and stays far under the five per cent ceiling because it is the
 * rarest thing in the water.
 *
 * Every shape is drawn from the creature's own state. The fish's body curve is
 * its undulation phase, the jellyfish's bell is the same pulse timer that
 * applied the impulse, the robofish's tail hinges on a quantised version of the
 * phase so it reads as servo-driven rather than alive. Nothing is on a timer of
 * its own.
 */

import type { Creature } from '@/lib/physics/creatures';
import { drawOddity } from './oddityArt';
import { drawCrab, drawOctopus, drawShark } from './bigCreatureArt';

/** Keeps small animals from collapsing to a sub-pixel smudge when zoomed out. */
const MIN_LENGTH_PX = 9;

export function drawCreature(
  ctx: CanvasRenderingContext2D,
  c: Creature,
  sx: number,
  sy: number,
  pxPerM: number,
  lineW: number,
  /** 0..1, how strongly the probe's lamp is falling on it. */
  lit: number,
) {
  const L = Math.max(MIN_LENGTH_PX, c.size * pxPerM);

  ctx.save();
  ctx.translate(sx, sy);
  // Face along the heading, then mirror about the long axis if that would have
  // left the animal belly-up. Rotating by heading - PI instead would point a
  // left-swimming fish to the right, which is worse than upside down.
  if (c.kind === 'crab') {
    // Side-on, feet down, always. A crab banking into a turn is not a crab.
    if (Math.cos(c.heading) < 0) ctx.scale(-1, 1);
  } else if (c.kind === 'oddity' && c.variant === 'cyclist') {
    // Upright, always. A cyclist pitching nose-down with his heading would be
    // a different joke entirely.
    if (Math.cos(c.heading) < 0) ctx.scale(-1, 1);
  } else {
    ctx.rotate(c.heading);
    if (Math.abs(c.heading) > Math.PI / 2) ctx.scale(1, -1);
  }
  ctx.lineWidth = lineW;
  ctx.lineJoin = 'round';

  switch (c.kind) {
    case 'fish': drawFish(ctx, c, L, lit); break;
    case 'jelly': drawJelly(ctx, c, L, lit); break;
    case 'squid': drawSquid(ctx, c, L, lit); break;
    case 'anglerfish': drawAngler(ctx, c, L, lit); break;
    case 'robofish': drawRobofish(ctx, c, L, lit); break;
    case 'submersible': drawSubmersible(ctx, c, L, lit); break;
    case 'alien': drawAlien(ctx, c, L, lit); break;
    case 'oddity': drawOddity(ctx, c, L, lit); break;
    case 'shark': drawShark(ctx, c, L, lit); break;
    case 'octopus': drawOctopus(ctx, c, L, lit); break;
    case 'crab': drawCrab(ctx, c, L, lit); break;
  }

  ctx.restore();
}

/** Grey that lifts a little when the probe's lamp catches it. */
function hull(lit: number, base: number): string {
  const v = Math.round(base + lit * 70);
  return `rgb(${v},${v + 4},${v + 8})`;
}

// ── Fish ─────────────────────────────────────────────────────────────────────
// A tapered body swept by a travelling sine wave. Amplitude grows toward the
// tail, which is what makes it look like swimming rather than wobbling.
function drawFish(ctx: CanvasRenderingContext2D, c: Creature, L: number, lit: number) {
  const steps = 9;
  const amp = L * 0.1;
  const top: [number, number][] = [];
  const bottom: [number, number][] = [];

  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = L * (0.5 - t);
    const wave = Math.sin(c.phase - t * 3.4) * amp * (0.15 + t * t);
    const w = L * 0.17 * Math.sin(Math.PI * Math.pow(1 - t, 0.55)) + 0.4;
    top.push([x, wave - w]);
    bottom.push([x, wave + w]);
  }

  ctx.beginPath();
  ctx.moveTo(top[0][0], top[0][1]);
  for (const [x, y] of top) ctx.lineTo(x, y);
  for (let i = bottom.length - 1; i >= 0; i--) ctx.lineTo(bottom[i][0], bottom[i][1]);
  ctx.closePath();
  ctx.fillStyle = hull(lit, 108);
  ctx.fill();
  ctx.strokeStyle = `rgba(255,255,255,${0.42 + lit * 0.5})`;
  ctx.stroke();

  // Tail fin, hinged off the last spine point.
  const [tx, ty] = top[steps];
  const spread = L * 0.17;
  ctx.beginPath();
  ctx.moveTo(tx, ty + spread * 0.3);
  ctx.lineTo(tx - L * 0.19, ty - spread * 0.7);
  ctx.lineTo(tx - L * 0.19, ty + spread * 1.5);
  ctx.closePath();
  ctx.fillStyle = hull(lit, 86);
  ctx.fill();
  ctx.stroke();

  if (L > 16) {
    ctx.fillStyle = '#0d0d0d';
    ctx.fillRect(L * 0.3, -L * 0.055, L * 0.055, L * 0.055);
  }
}

// ── Jellyfish ────────────────────────────────────────────────────────────────
// The bell is the pulse timer: contracted right after the impulse, relaxed as
// it coasts. Same number that moved it, so the two can never disagree.
function drawJelly(ctx: CanvasRenderingContext2D, c: Creature, L: number, lit: number) {
  // Just-pulsed is near 1, fully relaxed near 0.
  const squeeze = Math.max(0, Math.min(1, 1 - c.pulse / 2.4));
  const w = L * (0.42 + squeeze * 0.16);
  const h = L * (0.42 - squeeze * 0.12);

  ctx.rotate(-Math.PI / 2); // bells point along their travel, which is upward

  ctx.beginPath();
  ctx.moveTo(-w, 0);
  ctx.quadraticCurveTo(-w, -h * 1.7, 0, -h * 1.7);
  ctx.quadraticCurveTo(w, -h * 1.7, w, 0);
  ctx.quadraticCurveTo(0, h * 0.42, -w, 0);
  ctx.closePath();
  ctx.fillStyle = `rgba(206,196,235,${0.17 + lit * 0.3})`;
  ctx.fill();
  ctx.strokeStyle = `rgba(230,220,255,${0.4 + lit * 0.45})`;
  ctx.stroke();

  ctx.strokeStyle = `rgba(230,220,255,${0.26 + lit * 0.3})`;
  for (let i = -2; i <= 2; i++) {
    const ox = (i / 2) * w * 0.7;
    ctx.beginPath();
    ctx.moveTo(ox, h * 0.18);
    for (let s = 1; s <= 4; s++) {
      const t = s / 4;
      ctx.lineTo(ox + Math.sin(c.phase * 0.5 + t * 3 + i) * L * 0.09 * t, h * 0.18 + t * L * 0.75);
    }
    ctx.stroke();
  }
}

// ── Squid ────────────────────────────────────────────────────────────────────
function drawSquid(ctx: CanvasRenderingContext2D, c: Creature, L: number, lit: number) {
  const jet = Math.max(0, Math.min(1, 1 - c.pulse / 3.6));
  const w = L * (0.17 + (1 - jet) * 0.05);

  // Mantle, tapering to the tail.
  ctx.beginPath();
  ctx.moveTo(L * 0.42, 0);
  ctx.lineTo(L * 0.1, -w);
  ctx.lineTo(-L * 0.42, -w * 0.25);
  ctx.lineTo(-L * 0.42, w * 0.25);
  ctx.lineTo(L * 0.1, w);
  ctx.closePath();
  ctx.fillStyle = hull(lit, 96);
  ctx.fill();
  ctx.strokeStyle = `rgba(255,255,255,${0.4 + lit * 0.5})`;
  ctx.stroke();

  // Tail fins.
  ctx.beginPath();
  ctx.moveTo(-L * 0.28, -w * 0.5);
  ctx.lineTo(-L * 0.46, -w * 1.5);
  ctx.lineTo(-L * 0.46, w * 1.5);
  ctx.lineTo(-L * 0.28, w * 0.5);
  ctx.closePath();
  ctx.fillStyle = hull(lit, 74);
  ctx.fill();
  ctx.stroke();

  // Arms stream behind during a jet and splay when drifting.
  ctx.strokeStyle = `rgba(226,226,230,${0.4 + lit * 0.4})`;
  for (let i = -3; i <= 3; i++) {
    const splay = (i / 3) * (1 - jet) * 0.6;
    ctx.beginPath();
    ctx.moveTo(L * 0.42, (i / 3) * w * 0.5);
    ctx.lineTo(
      L * (0.42 + 0.3 + jet * 0.12),
      (i / 3) * w * 0.5 + Math.sin(c.phase * 0.6 + i) * L * 0.05 + splay * L * 0.3,
    );
    ctx.stroke();
  }
}

// ── Anglerfish ───────────────────────────────────────────────────────────────
function drawAngler(ctx: CanvasRenderingContext2D, c: Creature, L: number, lit: number) {
  // Bulbous body.
  ctx.beginPath();
  ctx.moveTo(L * 0.38, 0);
  ctx.quadraticCurveTo(L * 0.2, -L * 0.3, -L * 0.05, -L * 0.26);
  ctx.quadraticCurveTo(-L * 0.4, -L * 0.14, -L * 0.48, 0);
  ctx.quadraticCurveTo(-L * 0.4, L * 0.14, -L * 0.05, L * 0.26);
  ctx.quadraticCurveTo(L * 0.2, L * 0.3, L * 0.38, 0);
  ctx.closePath();
  ctx.fillStyle = hull(lit, 62);
  ctx.fill();
  ctx.strokeStyle = `rgba(255,255,255,${0.38 + lit * 0.5})`;
  ctx.stroke();

  // Jaw, with teeth.
  ctx.beginPath();
  ctx.moveTo(L * 0.38, 0);
  for (let i = 0; i < 5; i++) {
    const t = i / 5;
    ctx.lineTo(L * (0.38 - t * 0.3), (i % 2 === 0 ? 1 : 0.4) * L * 0.07);
  }
  ctx.strokeStyle = `rgba(255,255,255,${0.5 + lit * 0.4})`;
  ctx.stroke();

  // The illicium, and its lure. The only purple on the animal.
  const bob = Math.sin(c.phase * 0.5) * L * 0.06;
  ctx.beginPath();
  ctx.moveTo(L * 0.1, -L * 0.24);
  ctx.quadraticCurveTo(L * 0.5, -L * 0.6 + bob, L * 0.62, -L * 0.3 + bob);
  ctx.strokeStyle = 'rgba(230,220,255,0.55)';
  ctx.stroke();

  const flicker = 0.6 + Math.sin(c.glow * 5) * 0.25;
  const r = L * 0.08;
  const g = ctx.createRadialGradient(L * 0.62, -L * 0.3 + bob, 0, L * 0.62, -L * 0.3 + bob, r * 3.5);
  g.addColorStop(0, `rgba(194,163,255,${0.85 * flicker})`);
  g.addColorStop(1, 'rgba(161,0,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(L * 0.62 - r * 3.5, -L * 0.3 + bob - r * 3.5, r * 7, r * 7);
  ctx.fillStyle = '#e6dcff';
  ctx.fillRect(L * 0.62 - r / 2, -L * 0.3 + bob - r / 2, r, r);
}

// ── Robotic fish ─────────────────────────────────────────────────────────────
// Faceted and hard-edged, with a tail that hinges in two rigid segments on a
// quantised phase, so it reads as a machine imitating a fish.
function drawRobofish(ctx: CanvasRenderingContext2D, c: Creature, L: number, lit: number) {
  const beat = Math.sin(c.phase * 0.8);
  const hinge = Math.round(beat * 3) / 3; // stepped, not smooth

  // Chassis.
  ctx.beginPath();
  ctx.moveTo(L * 0.5, 0);
  ctx.lineTo(L * 0.28, -L * 0.17);
  ctx.lineTo(-L * 0.05, -L * 0.19);
  ctx.lineTo(-L * 0.08, L * 0.19);
  ctx.lineTo(L * 0.28, L * 0.17);
  ctx.closePath();
  ctx.fillStyle = hull(lit, 128);
  ctx.fill();
  ctx.strokeStyle = `rgba(255,255,255,${0.55 + lit * 0.4})`;
  ctx.stroke();

  // Panel seam.
  ctx.beginPath();
  ctx.moveTo(L * 0.26, -L * 0.16);
  ctx.lineTo(L * 0.26, L * 0.16);
  ctx.strokeStyle = `rgba(255,255,255,${0.3 + lit * 0.3})`;
  ctx.stroke();

  // Two hinged tail segments.
  ctx.save();
  ctx.translate(-L * 0.07, 0);
  ctx.rotate(hinge * 0.33);
  ctx.beginPath();
  ctx.moveTo(0, -L * 0.15);
  ctx.lineTo(-L * 0.18, -L * 0.1);
  ctx.lineTo(-L * 0.18, L * 0.1);
  ctx.lineTo(0, L * 0.15);
  ctx.closePath();
  ctx.fillStyle = hull(lit, 96);
  ctx.fill();
  ctx.strokeStyle = `rgba(255,255,255,${0.5 + lit * 0.4})`;
  ctx.stroke();

  ctx.translate(-L * 0.18, 0);
  ctx.rotate(hinge * 0.45);
  ctx.beginPath();
  ctx.moveTo(0, -L * 0.1);
  ctx.lineTo(-L * 0.2, -L * 0.22);
  ctx.lineTo(-L * 0.2, L * 0.22);
  ctx.lineTo(0, L * 0.1);
  ctx.closePath();
  ctx.fillStyle = hull(lit, 70);
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  // Running lights: a hard blink on a fixed period, the way avionics blink.
  const on = Math.floor(c.glow * 1.6) % 2 === 0;
  ctx.fillStyle = on ? '#a100ff' : 'rgba(161,0,255,0.22)';
  ctx.fillRect(L * 0.34, -L * 0.04, L * 0.08, L * 0.08);
  if (on && L > 20) {
    const g = ctx.createRadialGradient(L * 0.38, 0, 0, L * 0.38, 0, L * 0.4);
    g.addColorStop(0, 'rgba(161,0,255,0.5)');
    g.addColorStop(1, 'rgba(161,0,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(L * 0.38 - L * 0.4, -L * 0.4, L * 0.8, L * 0.8);
  }
}

// ── Crewed submersible ───────────────────────────────────────────────────────
function drawSubmersible(ctx: CanvasRenderingContext2D, c: Creature, L: number, lit: number) {
  const w = L * 0.17;

  // Forward lamps, drawn first so the hull sits on top of them.
  const cone = ctx.createLinearGradient(L * 0.4, 0, L * 1.5, 0);
  cone.addColorStop(0, 'rgba(226,240,248,0.2)');
  cone.addColorStop(1, 'rgba(226,240,248,0)');
  ctx.fillStyle = cone;
  ctx.beginPath();
  ctx.moveTo(L * 0.4, -w * 0.5);
  ctx.lineTo(L * 0.4, w * 0.5);
  ctx.lineTo(L * 1.5, w * 1.6);
  ctx.lineTo(L * 1.5, -w * 1.6);
  ctx.closePath();
  ctx.fill();

  // Hull: angular, in keeping with the rest of the design language.
  ctx.beginPath();
  ctx.moveTo(L * 0.46, 0);
  ctx.lineTo(L * 0.3, -w);
  ctx.lineTo(-L * 0.34, -w);
  ctx.lineTo(-L * 0.46, -w * 0.4);
  ctx.lineTo(-L * 0.46, w * 0.4);
  ctx.lineTo(-L * 0.34, w);
  ctx.lineTo(L * 0.3, w);
  ctx.closePath();
  ctx.fillStyle = hull(lit, 118);
  ctx.fill();
  ctx.strokeStyle = `rgba(255,255,255,${0.55 + lit * 0.35})`;
  ctx.stroke();

  // Conning tower.
  ctx.fillStyle = hull(lit, 92);
  ctx.fillRect(-L * 0.1, -w * 2, L * 0.22, w);
  ctx.strokeRect(-L * 0.1, -w * 2, L * 0.22, w);

  // Viewport.
  ctx.fillStyle = 'rgba(194,163,255,0.75)';
  ctx.fillRect(L * 0.26, -w * 0.4, L * 0.08, w * 0.8);
  ctx.strokeRect(L * 0.26, -w * 0.4, L * 0.08, w * 0.8);

  // Thruster housing at the stern.
  ctx.fillStyle = '#1a1a1a';
  ctx.fillRect(-L * 0.5, -w * 0.45, L * 0.06, w * 0.9);
  ctx.strokeRect(-L * 0.5, -w * 0.45, L * 0.06, w * 0.9);
}

// ── Alien ────────────────────────────────────────────────────────────────────
// The one place a secondary colour appears. It is the rarest thing down here,
// so it stays well under the five per cent the brand allows in dark mode.
function drawAlien(ctx: CanvasRenderingContext2D, c: Creature, L: number, lit: number) {
  const pulse = 0.55 + Math.sin(c.glow * 2.4) * 0.45;

  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, L * 0.9);
  halo.addColorStop(0, `rgba(5,242,219,${0.3 * pulse})`);
  halo.addColorStop(0.55, `rgba(161,0,255,${0.16 * pulse})`);
  halo.addColorStop(1, 'rgba(161,0,255,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(-L * 0.9, -L * 0.9, L * 1.8, L * 1.8);

  // Ovoid body.
  ctx.beginPath();
  ctx.moveTo(L * 0.34, 0);
  ctx.quadraticCurveTo(L * 0.18, -L * 0.3, -L * 0.1, -L * 0.24);
  ctx.quadraticCurveTo(-L * 0.38, -L * 0.1, -L * 0.38, 0);
  ctx.quadraticCurveTo(-L * 0.38, L * 0.1, -L * 0.1, L * 0.24);
  ctx.quadraticCurveTo(L * 0.18, L * 0.3, L * 0.34, 0);
  ctx.closePath();
  ctx.fillStyle = `rgba(40,46,58,${0.85})`;
  ctx.fill();
  ctx.strokeStyle = `rgba(5,242,219,${0.5 + lit * 0.3})`;
  ctx.stroke();

  // Dome.
  ctx.beginPath();
  ctx.moveTo(L * 0.16, -L * 0.04);
  ctx.quadraticCurveTo(L * 0.04, -L * 0.26, -L * 0.1, -L * 0.1);
  ctx.closePath();
  ctx.fillStyle = `rgba(5,242,219,${0.3 * pulse + 0.12})`;
  ctx.fill();
  ctx.stroke();

  // Filaments, trailing with the undulation.
  ctx.strokeStyle = `rgba(5,242,219,${0.4 * pulse + 0.15})`;
  for (let i = -1; i <= 1; i++) {
    ctx.beginPath();
    ctx.moveTo(-L * 0.3, i * L * 0.1);
    for (let s = 1; s <= 4; s++) {
      const t = s / 4;
      ctx.lineTo(
        -L * (0.3 + t * 0.55),
        i * L * 0.1 + Math.sin(c.phase * 0.7 + t * 3.2 + i * 1.4) * L * 0.1 * t,
      );
    }
    ctx.stroke();
  }
}
