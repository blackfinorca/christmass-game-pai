/**
 * Drawing the reef, the wrecks and the vents.
 *
 * Same dark-mode illustration rules as the creatures: outlines lift toward
 * white, fills come from the grey spectrum, and purple is kept for the few
 * things that should glow. Colour comes almost entirely from how far away a
 * thing is — the haze multiplier washes distant props toward the water colour,
 * which is what gives the scene depth without needing a separate palette per
 * zone.
 *
 * Anything flexible sways from the current at its own depth, so the kelp and the
 * sea fans move with the same field that pushes the probe around. The props
 * themselves are generated in lib/physics/scenery.ts and hold no state.
 */

import type { Prop } from '@/lib/physics/scenery';

export interface SceneryPaint {
  /** The water colour at this depth, for hazing distant props toward it. */
  water: [number, number, number];
  /** 0 = crisp and near, 1 = washed out and far. */
  haze: number;
  /** Lateral current in m/s at this prop's depth, for sway. */
  current: number;
  /** Seconds, for anything that animates. */
  time: number;
  lineW: number;
}

/** Mix a colour toward the surrounding water by the haze amount. */
function hazed(c: [number, number, number], water: [number, number, number], haze: number, alpha = 1) {
  const r = Math.round(c[0] + (water[0] - c[0]) * haze);
  const g = Math.round(c[1] + (water[1] - c[1]) * haze);
  const b = Math.round(c[2] + (water[2] - c[2]) * haze);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function drawProp(
  ctx: CanvasRenderingContext2D,
  p: Prop,
  sx: number,
  sy: number,
  pxPerM: number,
  paint: SceneryPaint,
) {
  const H = p.size * pxPerM;
  if (H < 3) return;

  ctx.save();
  ctx.translate(sx, sy);
  ctx.lineWidth = paint.lineW;
  ctx.lineJoin = 'round';

  switch (p.kind) {
    case 'ledge': drawLedge(ctx, p, H, paint); break;
    case 'kelp': drawKelp(ctx, p, H, paint); break;
    case 'coralBranch': drawCoralBranch(ctx, p, H, paint); break;
    case 'coralBrain': drawCoralBrain(ctx, p, H, paint); break;
    case 'seaFan': drawSeaFan(ctx, p, H, paint); break;
    case 'anemone': drawAnemone(ctx, p, H, paint); break;
    case 'rock': drawRock(ctx, p, H, paint); break;
    case 'wreck': drawWreck(ctx, p, H, paint); break;
    case 'vent': drawVent(ctx, p, H, paint); break;
    case 'debris': drawDebris(ctx, p, H, paint); break;
  }

  ctx.restore();
}

// ── Ledge ────────────────────────────────────────────────────────────────────
// An outcrop jutting in from the side wall, falling away below. Everything else
// in the reef sits on one of these, which is the difference between a reef and
// a set of stickers floating in open water.
function drawLedge(ctx: CanvasRenderingContext2D, p: Prop, H: number, paint: SceneryPaint) {
  const reach = H * (0.55 + p.seed * 0.45);
  const dir = -p.lean; // jut inward, away from its wall

  ctx.beginPath();
  ctx.moveTo(dir * -H * 0.35, -H * 0.85);
  // The top surface, where things grow.
  const steps = 5;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const jag = 0.82 + ((Math.sin(i * 23.17 + p.seed * 91.3) * 43758.5453) % 1) * 0.3;
    ctx.lineTo(dir * reach * t, -H * 0.12 * jag - H * 0.04);
  }
  // Fall away into the dark below.
  ctx.lineTo(dir * reach * 0.7, H * 0.75);
  ctx.lineTo(dir * -H * 0.35, H * 1.3);
  ctx.closePath();

  const g = ctx.createLinearGradient(0, -H * 0.25, 0, H * 1.1);
  g.addColorStop(0, hazed([44, 48, 55], paint.water, paint.haze, 1));
  g.addColorStop(1, hazed([16, 19, 24], paint.water, paint.haze * 0.6, 1));
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = hazed([136, 148, 160], paint.water, paint.haze, 0.3);
  ctx.stroke();
}

// ── Kelp ─────────────────────────────────────────────────────────────────────
// A stipe that bends with the current, more the further from its holdfast,
// with blades hanging off it. The bend is the current, not a loop.
function drawKelp(ctx: CanvasRenderingContext2D, p: Prop, H: number, paint: SceneryPaint) {
  const sway = paint.current * 0.5 + Math.sin(paint.time * 0.6 + p.seed * 10) * 0.12;
  const steps = 7;
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const bend = sway * H * 0.42 * t * t;
    pts.push([bend, -H * t]);
  }

  ctx.strokeStyle = hazed([96, 122, 74], paint.water, paint.haze, 0.9);
  ctx.lineWidth = Math.max(1, H * 0.035);
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (const [x, y] of pts) ctx.lineTo(x, y);
  ctx.stroke();

  // Blades.
  ctx.fillStyle = hazed([78, 104, 62], paint.water, paint.haze, 0.78);
  for (let i = 1; i < steps; i++) {
    const [x, y] = pts[i];
    const dir = i % 2 === 0 ? 1 : -1;
    const bl = H * 0.16;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + dir * bl * 0.7, y + bl * 0.15, x + dir * bl + sway * bl, y + bl * 0.6);
    ctx.quadraticCurveTo(x + dir * bl * 0.5, y + bl * 0.2, x, y + bl * 0.1);
    ctx.closePath();
    ctx.fill();
  }
}

// ── Branching coral ──────────────────────────────────────────────────────────
function drawCoralBranch(ctx: CanvasRenderingContext2D, p: Prop, H: number, paint: SceneryPaint) {
  const stroke = hazed([188, 150, 170], paint.water, paint.haze, 0.85);
  ctx.strokeStyle = stroke;
  ctx.lineCap = 'round';

  const branch = (x: number, y: number, len: number, ang: number, depth: number) => {
    if (depth > 3 || len < H * 0.07) return;
    const x2 = x + Math.sin(ang) * len;
    const y2 = y - Math.cos(ang) * len;
    ctx.lineWidth = Math.max(1, len * 0.22);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    const spread = 0.5 + p.seed * 0.35;
    branch(x2, y2, len * 0.68, ang - spread, depth + 1);
    branch(x2, y2, len * 0.68, ang + spread * 0.8, depth + 1);
  };
  branch(0, 0, H * 0.42, (p.seed - 0.5) * 0.3, 0);
  ctx.lineCap = 'butt';
}

// ── Brain coral ──────────────────────────────────────────────────────────────
function drawCoralBrain(ctx: CanvasRenderingContext2D, p: Prop, H: number, paint: SceneryPaint) {
  const w = H * 0.85;
  ctx.beginPath();
  ctx.moveTo(-w / 2, 0);
  ctx.quadraticCurveTo(-w / 2, -H * 0.95, 0, -H * 0.95);
  ctx.quadraticCurveTo(w / 2, -H * 0.95, w / 2, 0);
  ctx.closePath();
  ctx.fillStyle = hazed([150, 132, 120], paint.water, paint.haze, 0.9);
  ctx.fill();
  ctx.strokeStyle = hazed([214, 200, 190], paint.water, paint.haze, 0.5);
  ctx.stroke();

  // The grooves that give it its name.
  ctx.strokeStyle = hazed([108, 94, 86], paint.water, paint.haze, 0.7);
  ctx.lineWidth = Math.max(0.6, H * 0.03);
  for (let i = 1; i <= 3; i++) {
    const t = i / 4;
    ctx.beginPath();
    ctx.moveTo(-w / 2 + w * 0.1, -H * 0.9 * t);
    ctx.quadraticCurveTo(0, -H * 0.9 * t + H * 0.12, w / 2 - w * 0.1, -H * 0.9 * t);
    ctx.stroke();
  }
}

// ── Sea fan ──────────────────────────────────────────────────────────────────
// A flat gorgonian, side-on to the flow, flexing with it.
function drawSeaFan(ctx: CanvasRenderingContext2D, p: Prop, H: number, paint: SceneryPaint) {
  const flex = paint.current * 0.25 + Math.sin(paint.time * 0.5 + p.seed * 8) * 0.06;
  ctx.strokeStyle = hazed([176, 136, 158], paint.water, paint.haze, 0.8);
  ctx.lineCap = 'round';

  const rib = (ang: number, len: number) => {
    ctx.lineWidth = Math.max(0.8, H * 0.025);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    const cx = Math.sin(ang) * len * 0.5 + flex * len * 0.3;
    const cy = -Math.cos(ang) * len * 0.5;
    ctx.quadraticCurveTo(cx, cy, Math.sin(ang) * len + flex * len * 0.6, -Math.cos(ang) * len);
    ctx.stroke();
  };
  const n = 7;
  for (let i = 0; i < n; i++) {
    const ang = (i / (n - 1) - 0.5) * 1.5;
    rib(ang, H * (0.65 + Math.cos(ang) * 0.3));
  }
  // Cross-weave, which is what makes it read as a fan and not a bush.
  ctx.lineWidth = Math.max(0.5, H * 0.012);
  for (let r = 0.4; r < 1; r += 0.3) {
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const ang = (i / (n - 1) - 0.5) * 1.5;
      const len = H * (0.65 + Math.cos(ang) * 0.3) * r;
      const x = Math.sin(ang) * len + flex * len * 0.6;
      const y = -Math.cos(ang) * len;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

// ── Anemone ──────────────────────────────────────────────────────────────────
function drawAnemone(ctx: CanvasRenderingContext2D, p: Prop, H: number, paint: SceneryPaint) {
  const wave = Math.sin(paint.time * 1.1 + p.seed * 12) * 0.2 + paint.current * 0.3;
  ctx.fillStyle = hazed([120, 108, 104], paint.water, paint.haze, 0.9);
  ctx.fillRect(-H * 0.18, -H * 0.35, H * 0.36, H * 0.35);
  ctx.strokeStyle = hazed([198, 170, 190], paint.water, paint.haze, 0.75);
  ctx.lineWidth = Math.max(0.7, H * 0.055);
  ctx.lineCap = 'round';
  for (let i = -3; i <= 3; i++) {
    const a = (i / 3) * 0.9 + wave * 0.5;
    ctx.beginPath();
    ctx.moveTo(0, -H * 0.3);
    ctx.quadraticCurveTo(Math.sin(a) * H * 0.3, -H * 0.62, Math.sin(a) * H * 0.55, -H * 0.72);
    ctx.stroke();
  }
  ctx.lineCap = 'butt';
}

// ── Rock ─────────────────────────────────────────────────────────────────────
function drawRock(ctx: CanvasRenderingContext2D, p: Prop, H: number, paint: SceneryPaint) {
  const w = H * (0.9 + p.seed * 0.7);
  ctx.beginPath();
  const n = 7;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = Math.PI * t;
    const jag = 0.78 + ((Math.sin(i * 12.9898 + p.seed * 78.233) * 43758.5453) % 1) * 0.3;
    const x = -Math.cos(a) * (w / 2) * jag;
    const y = -Math.sin(a) * H * jag;
    i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fillStyle = hazed([58, 62, 70], paint.water, paint.haze, 0.95);
  ctx.fill();
  ctx.strokeStyle = hazed([130, 140, 150], paint.water, paint.haze, 0.35);
  ctx.stroke();
}

// ── Shipwreck ────────────────────────────────────────────────────────────────
// A broken hull section, listing, with ribs showing through the hole.
function drawWreck(ctx: CanvasRenderingContext2D, p: Prop, H: number, paint: SceneryPaint) {
  const L = H * 2.1;
  ctx.rotate((p.seed - 0.5) * 0.45 * p.lean);

  const hull = hazed([48, 52, 58], paint.water, paint.haze, 0.95);
  const edge = hazed([132, 142, 152], paint.water, paint.haze, 0.4);

  // Hull.
  ctx.beginPath();
  ctx.moveTo(-L * 0.5, 0);
  ctx.lineTo(-L * 0.36, -H * 0.42);
  ctx.lineTo(L * 0.18, -H * 0.5);
  ctx.lineTo(L * 0.5, -H * 0.2);
  ctx.lineTo(L * 0.42, 0);
  ctx.closePath();
  ctx.fillStyle = hull;
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.stroke();

  // The break, with ribs.
  ctx.save();
  ctx.beginPath();
  ctx.rect(-L * 0.08, -H * 0.5, L * 0.26, H * 0.5);
  ctx.clip();
  ctx.fillStyle = hazed([18, 20, 24], paint.water, paint.haze, 0.95);
  ctx.fillRect(-L * 0.08, -H * 0.5, L * 0.26, H * 0.5);
  ctx.strokeStyle = edge;
  ctx.lineWidth = Math.max(0.8, H * 0.02);
  for (let i = 0; i < 4; i++) {
    const x = -L * 0.06 + (i / 4) * L * 0.24;
    ctx.beginPath();
    ctx.moveTo(x, -H * 0.46);
    ctx.lineTo(x, 0);
    ctx.stroke();
  }
  ctx.restore();

  // A leaning mast, with growth on it.
  ctx.strokeStyle = edge;
  ctx.lineWidth = Math.max(1, H * 0.035);
  ctx.beginPath();
  ctx.moveTo(L * 0.2, -H * 0.48);
  ctx.lineTo(L * 0.42, -H * 1.25);
  ctx.stroke();

  // Portholes, catching what light there is.
  ctx.fillStyle = hazed([150, 170, 185], paint.water, paint.haze, 0.5);
  for (let i = 0; i < 3; i++) {
    const x = -L * 0.3 + i * L * 0.12;
    ctx.fillRect(x, -H * 0.3, H * 0.07, H * 0.07);
  }
}

// ── Hydrothermal vent ────────────────────────────────────────────────────────
function drawVent(ctx: CanvasRenderingContext2D, p: Prop, H: number, paint: SceneryPaint) {
  // Chimney.
  ctx.beginPath();
  ctx.moveTo(-H * 0.26, 0);
  ctx.lineTo(-H * 0.12, -H * 0.9);
  ctx.lineTo(H * 0.1, -H * 0.9);
  ctx.lineTo(H * 0.24, 0);
  ctx.closePath();
  ctx.fillStyle = hazed([40, 38, 42], paint.water, paint.haze, 0.95);
  ctx.fill();
  ctx.strokeStyle = hazed([120, 112, 118], paint.water, paint.haze, 0.4);
  ctx.stroke();

  // The plume: hot mineral smoke, rising and spreading.
  const t = paint.time * 0.5 + p.seed * 9;
  const plume = ctx.createLinearGradient(0, -H * 0.9, 0, -H * 2.4);
  plume.addColorStop(0, `rgba(70,60,66,${0.5 * (1 - paint.haze)})`);
  plume.addColorStop(1, 'rgba(70,60,66,0)');
  ctx.fillStyle = plume;
  ctx.beginPath();
  ctx.moveTo(-H * 0.1, -H * 0.9);
  ctx.lineTo(H * 0.08, -H * 0.9);
  for (let i = 1; i <= 4; i++) {
    const f = i / 4;
    ctx.lineTo(H * (0.08 + f * 0.5) + Math.sin(t + f * 3) * H * 0.18, -H * (0.9 + f * 1.5));
  }
  for (let i = 4; i >= 1; i--) {
    const f = i / 4;
    ctx.lineTo(-H * (0.1 + f * 0.5) + Math.sin(t + f * 3) * H * 0.18, -H * (0.9 + f * 1.5));
  }
  ctx.closePath();
  ctx.fill();

  // The vent mouth glows faintly.
  const glow = ctx.createRadialGradient(0, -H * 0.9, 0, 0, -H * 0.9, H * 0.4);
  glow.addColorStop(0, `rgba(193,107,2,${0.5 * (1 - paint.haze)})`);
  glow.addColorStop(1, 'rgba(193,107,2,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(-H * 0.4, -H * 1.3, H * 0.8, H * 0.8);
}

// ── Debris ───────────────────────────────────────────────────────────────────
// Crates, drums, the odd anchor. Square, which suits the rest of the design.
function drawDebris(ctx: CanvasRenderingContext2D, p: Prop, H: number, paint: SceneryPaint) {
  ctx.rotate((p.seed - 0.5) * 0.6);
  const fill = hazed([62, 64, 70], paint.water, paint.haze, 0.95);
  const edge = hazed([140, 148, 158], paint.water, paint.haze, 0.35);
  ctx.fillStyle = fill;
  ctx.strokeStyle = edge;

  if (p.seed < 0.5) {
    ctx.fillRect(-H * 0.45, -H * 0.9, H * 0.9, H * 0.9);
    ctx.strokeRect(-H * 0.45, -H * 0.9, H * 0.9, H * 0.9);
    ctx.beginPath();
    ctx.moveTo(-H * 0.45, -H * 0.9);
    ctx.lineTo(H * 0.45, 0);
    ctx.moveTo(H * 0.45, -H * 0.9);
    ctx.lineTo(-H * 0.45, 0);
    ctx.stroke();
  } else {
    ctx.fillRect(-H * 0.32, -H, H * 0.64, H);
    ctx.strokeRect(-H * 0.32, -H, H * 0.64, H);
    for (let i = 1; i <= 2; i++) {
      ctx.beginPath();
      ctx.moveTo(-H * 0.32, -H * (i / 3));
      ctx.lineTo(H * 0.32, -H * (i / 3));
      ctx.stroke();
    }
  }
}
