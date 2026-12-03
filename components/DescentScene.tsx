'use client';

/**
 * The descent scene.
 *
 * Canvas 2D, one requestAnimationFrame loop, one fixed-timestep World behind it.
 * React never re-renders this component during play: the HUD numbers are written
 * straight into DOM nodes through refs, so a 60 fps descent costs zero React work.
 *
 * Everything that moves here moves because the simulation moved it. The parallax
 * rate is the camera's rate, which is the probe's velocity. The bubbles carry the
 * hull's velocity out of the duct. The tether is a Verlet rope pinned to the hull.
 * The hull's tilt is the integral of its angular acceleration. Nothing is keyframed.
 */

import { useEffect, useRef } from 'react';
import * as C from '@/lib/physics/constants';
import { drawCreature } from './creatureArt';
import { drawProp } from './sceneryArt';
import { LAYER_HAZE, LAYER_PARALLAX, LAYER_SCALE, MIN_PARALLAX, propsNear } from '@/lib/physics/scenery';
import { World } from '@/lib/physics/world';
import { currentAt } from '@/lib/physics/probe';
import type { Tier } from '@/lib/types';

export interface ScoreEvent {
  seq: number;
  points: number;
  targetDepth: number;
}

/** Pixels of the canvas hidden by the question panel. */
export interface Insets {
  left: number;
  top: number;
  bottom: number;
}

interface Props {
  tiers: Tier[];
  seabed: number;
  targetDepth: number;
  scoreEvent: ScoreEvent | null;
  insets?: Insets;
  /** Handed the live simulation once, for the tuning panel. */
  onWorldReady?: (world: World) => void;
  onEvent?: (type: 'tier' | 'seabed' | 'creak', strength: number) => void;
}

// ── Depth palette. Desaturated blue-greens so purple stays the only chroma. ──
const WATER_STOPS: [number, [number, number, number]][] = [
  [0, [16, 48, 56]],
  [60, [11, 35, 46]],
  [140, [7, 24, 36]],
  [230, [5, 15, 26]],
  [320, [3, 9, 18]],
  [420, [2, 5, 11]],
];

function waterColour(depth: number): [number, number, number] {
  const d = Math.max(0, depth);
  for (let i = 0; i < WATER_STOPS.length - 1; i++) {
    const [d0, c0] = WATER_STOPS[i];
    const [d1, c1] = WATER_STOPS[i + 1];
    if (d <= d1) {
      const t = (d - d0) / (d1 - d0);
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * t),
        Math.round(c0[1] + (c1[1] - c0[1]) * t),
        Math.round(c0[2] + (c1[2] - c0[2]) * t),
      ];
    }
  }
  return WATER_STOPS[WATER_STOPS.length - 1][1];
}

const rgb = (c: [number, number, number], a = 1) =>
  a >= 1 ? `rgb(${c[0]},${c[1]},${c[2]})` : `rgba(${c[0]},${c[1]},${c[2]},${a})`;

/** Deterministic 1-D value noise, used for the canyon walls. */
function hash(i: number, seed: number): number {
  const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
  return x - Math.floor(x);
}
function vnoise(x: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const u = f * f * (3 - 2 * f);
  return hash(i, seed) * (1 - u) + hash(i + 1, seed) * u;
}
function fbm(x: number, seed: number): number {
  return vnoise(x, seed) * 0.6 + vnoise(x * 2.3, seed + 7) * 0.26 + vnoise(x * 5.1, seed + 19) * 0.14;
}

export default function DescentScene({
  tiers,
  seabed,
  targetDepth,
  scoreEvent,
  insets,
  onWorldReady,
  onEvent,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const depthRef = useRef<HTMLSpanElement>(null);
  const tierRef = useRef<HTMLSpanElement>(null);
  const rateRef = useRef<HTMLSpanElement>(null);
  const worldRef = useRef<World | null>(null);
  const eventCb = useRef(onEvent);
  eventCb.current = onEvent;
  // Read inside the loop through a ref, so changing the layout never tears the
  // animation loop down and restarts the simulation.
  const insetsRef = useRef<Insets>({ left: 0, top: 0, bottom: 0 });
  insetsRef.current = insets ?? { left: 0, top: 0, bottom: 0 };
  const readyCb = useRef(onWorldReady);
  readyCb.current = onWorldReady;

  // One World for the lifetime of the scene.
  if (!worldRef.current) {
    worldRef.current = new World(seabed, tiers.map((t) => t.depth));
    // Debug handle: `__deepTierWorld` in the console exposes the live sim so the
    // constants can be poked at while it runs. See README > Physics.
    if (typeof window !== 'undefined') {
      (window as unknown as { __deepTierWorld?: World }).__deepTierWorld = worldRef.current;
    }
  }

  useEffect(() => {
    if (worldRef.current) readyCb.current?.(worldRef.current);
  }, []);

  // Score events drive the sim. Keyed on `seq` so the same points can land twice.
  const lastSeq = useRef(-1);
  useEffect(() => {
    const world = worldRef.current!;
    if (!scoreEvent || scoreEvent.seq === lastSeq.current) return;
    lastSeq.current = scoreEvent.seq;
    world.score(scoreEvent.points, scoreEvent.targetDepth);
  }, [scoreEvent]);

  useEffect(() => {
    worldRef.current!.setTarget(targetDepth);
  }, [targetDepth]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    const world = worldRef.current;
    if (!canvas || !wrap || !world) return;

    const ctx2d = canvas.getContext('2d', { alpha: false });
    if (!ctx2d) return;
    // Bind to a const after the guard so the narrowing survives into the closures below.
    const ctx = ctx2d;

    let w = 0;
    let h = 0;
    let dpr = 1;
    let lineW = 1;
    // The question panel covers part of the canvas: a left column on a laptop,
    // a bottom sheet on a phone. The scene centres the probe in what is left,
    // so the descent is never hidden behind the panel.
    /** Width of the depth gauge reserved on the right edge. */
    const GAUGE_W = 46;
    let viewLeft = 0;
    let viewTop = 0;
    let viewBottom = 0;
    let cx = 0;
    let cy = 0;

    const layout = () => {
      const inset = insetsRef.current;
      viewLeft = inset.left;
      viewTop = inset.top;
      viewBottom = Math.max(inset.top + 80, h - inset.bottom);
      cx = (viewLeft + (w - GAUGE_W)) / 2;
      cy = (viewTop + viewBottom) / 2;
    };

    const resize = () => {
      const r = wrap.getBoundingClientRect();
      // Cap the pixel ratio: a 3x phone display is not worth triple the fill rate.
      dpr = Math.min(2, window.devicePixelRatio || 1);
      w = Math.max(1, Math.round(r.width));
      h = Math.max(1, Math.round(r.height));
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // Brand illustration rule: line weight = 0.001 x largest canvas dimension.
      lineW = Math.max(1, 0.001 * Math.max(w, h));
      layout();
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    const tierDepths = tiers.map((t) => t.depth);
    const tierName = (d: number) => {
      let name = tiers[0]?.name ?? '';
      for (const t of tiers) if (d >= t.depth) name = t.name;
      return name;
    };

    // ── The gauge on the right edge. Fixed scale, never scrolls. ───────────────
    function drawGauge(depth: number, target: number, maxDepth: number) {
      const x = w - GAUGE_W + 18;
      const top = viewTop + 16;
      const bottom = viewBottom - 20;
      const span = bottom - top;
      const at = (d: number) => top + (Math.min(d, seabed) / seabed) * span;

      ctx.save();
      ctx.lineWidth = lineW;
      ctx.strokeStyle = 'rgba(255,255,255,0.18)';
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.stroke();

      ctx.font = `500 9px ${getComputedStyle(document.body).getPropertyValue('--font-mono') || 'monospace'}`;
      ctx.textAlign = 'right';
      for (const t of tiers) {
        const y = at(t.depth);
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.beginPath();
        ctx.moveTo(x - 6, y);
        ctx.lineTo(x, y);
        ctx.stroke();
        ctx.fillStyle = 'rgba(129,129,128,0.9)';
        ctx.fillText(String(t.depth), x - 9, y + 3);
      }

      // Ghost marker: where the controller is flying to.
      if (Math.abs(target - depth) > 0.5) {
        const ty = at(target);
        ctx.strokeStyle = 'rgba(194,163,255,0.55)';
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(x - 10, ty);
        ctx.lineTo(x + 8, ty);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Deepest reached.
      if (maxDepth > 1) {
        const my = at(maxDepth);
        ctx.strokeStyle = 'rgba(161,0,255,0.35)';
        ctx.beginPath();
        ctx.moveTo(x - 10, my);
        ctx.lineTo(x + 8, my);
        ctx.stroke();
      }

      // Live marker: a square, not a dot.
      const dy = at(depth);
      ctx.fillStyle = '#a100ff';
      ctx.fillRect(x - 4, dy - 4, 8, 8);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = lineW;
      ctx.strokeRect(x - 4, dy - 4, 8, 8);
      ctx.restore();
    }

    // ── Canyon walls. Procedural, sampled from the same noise every frame. ────
    function drawWalls(
      cam: number,
      pxPerM: number,
      factor: number,
      seed: number,
      alpha: number,
      inset: number,
      shadeK: number,
    ) {
      const top = cam - cy / pxPerM;
      const bottom = cam + (h - cy) / pxPerM;
      const steps = 26;
      const span = bottom - top;
      const base = waterColour(cam);
      // Canyon walls read as silhouettes: darker than the water between them.
      const shade = (k: number) =>
        `rgba(${Math.round(base[0] * k)},${Math.round(base[1] * k)},${Math.round(base[2] * k)},${alpha})`;
      // Never let the two sides meet; the channel always stays open.
      const maxInset = Math.min(inset, w * 0.22);

      for (const side of [-1, 1] as const) {
        ctx.beginPath();
        const edge = side < 0 ? 0 : w;
        ctx.moveTo(edge, -40);
        for (let i = 0; i <= steps; i++) {
          const wy = top + (span * i) / steps;
          const n = fbm(wy * 0.035 * factor + seed * 3, seed + (side < 0 ? 0 : 41));
          const width = maxInset * (0.45 + n * 0.8);
          const sy = (wy - cam) * pxPerM + cy;
          ctx.lineTo(edge + side * width, sy);
        }
        ctx.lineTo(edge, h + 40);
        ctx.closePath();
        ctx.fillStyle = shade(shadeK);
        ctx.fill();
        ctx.strokeStyle = `rgba(255,255,255,${alpha * 0.09})`;
        ctx.lineWidth = lineW;
        ctx.stroke();
      }
    }

    // ── Tier boundaries in world space ────────────────────────────────────────
    function drawTiers(cam: number, pxPerM: number) {
      ctx.save();
      ctx.lineWidth = lineW;
      ctx.font = `600 11px ${getComputedStyle(document.body).fontFamily}`;
      for (const t of tiers) {
        // Depth 0 is the water surface, not a boundary between tiers.
        if (t.depth <= 0) continue;
        const sy = (t.depth - cam) * pxPerM + cy;
        if (sy < viewTop - 60 || sy > viewBottom + 60) continue;
        // The pycnocline itself: a thin band of denser water.
        const bandPx = C.PYCNOCLINE_THICKNESS * pxPerM;
        const g = ctx.createLinearGradient(0, sy - bandPx, 0, sy + bandPx);
        g.addColorStop(0, 'rgba(161,0,255,0)');
        g.addColorStop(0.5, 'rgba(161,0,255,0.14)');
        g.addColorStop(1, 'rgba(161,0,255,0)');
        ctx.fillStyle = g;
        ctx.fillRect(viewLeft, sy - bandPx, w - GAUGE_W - viewLeft, bandPx * 2);

        ctx.strokeStyle = 'rgba(194,163,255,0.4)';
        ctx.beginPath();
        ctx.moveTo(viewLeft, sy);
        ctx.lineTo(w - GAUGE_W, sy);
        ctx.stroke();

        // Right-aligned, clear of the question panel on every breakpoint.
        const lx = w - GAUGE_W - 12;
        ctx.textAlign = 'right';
        ctx.fillStyle = 'rgba(230,220,255,0.86)';
        ctx.fillText(t.name, lx, sy - 8);
        ctx.fillStyle = 'rgba(129,129,128,0.95)';
        ctx.font = `400 10px ${getComputedStyle(document.body).fontFamily}`;
        ctx.fillText(t.label, lx, sy + 14);
        ctx.font = `600 11px ${getComputedStyle(document.body).fontFamily}`;
        ctx.textAlign = 'left';
      }

      // Seabed.
      const sy = (seabed - cam) * pxPerM + cy;
      if (sy < h + 80) {
        ctx.fillStyle = 'rgba(6,10,16,1)';
        ctx.beginPath();
        ctx.moveTo(0, h + 80);
        ctx.lineTo(0, sy + 6);
        for (let x = 0; x <= w; x += 22) {
          ctx.lineTo(x, sy + fbm(x * 0.03, 91) * 10 - 2);
        }
        ctx.lineTo(w, h + 80);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.lineWidth = lineW;
        ctx.stroke();
      }
      ctx.restore();
    }

    // ── The probe. Angular, faceted, white outline, grey fills, purple accent. ─
    function drawProbe(px: number, py: number, pitch: number, pxPerM: number, throttle: number) {
      const L = C.PROBE_LENGTH * pxPerM;
      const Wd = 0.5 * pxPerM;

      ctx.save();
      ctx.translate(px, py);
      ctx.rotate(pitch);
      ctx.lineWidth = lineW;
      ctx.lineJoin = 'miter';

      // Lamp cone from the nose, downward. Drawn first so the hull sits on top.
      const coneLen = L * 5.5;
      const cone = ctx.createLinearGradient(0, L / 2, 0, L / 2 + coneLen);
      cone.addColorStop(0, 'rgba(194,163,255,0.22)');
      cone.addColorStop(1, 'rgba(194,163,255,0)');
      ctx.fillStyle = cone;
      ctx.beginPath();
      ctx.moveTo(-Wd * 0.22, L / 2);
      ctx.lineTo(Wd * 0.22, L / 2);
      ctx.lineTo(Wd * 3.4, L / 2 + coneLen);
      ctx.lineTo(-Wd * 3.4, L / 2 + coneLen);
      ctx.closePath();
      ctx.fill();

      // Thruster wake at the tail. Up for descent thrust, flipped for braking.
      const t = Math.abs(throttle);
      if (t > 0.02) {
        const up = throttle > 0;
        const len = L * (0.35 + t * 1.5) * (up ? 1 : 0.55);
        const dir = up ? -1 : 1;
        const originY = -L / 2;
        const plume = ctx.createLinearGradient(0, originY, 0, originY + dir * len);
        const hot = up ? '161,0,255' : '251,191,36';
        plume.addColorStop(0, `rgba(${hot},${0.5 * t + 0.12})`);
        plume.addColorStop(1, `rgba(${hot},0)`);
        ctx.fillStyle = plume;
        ctx.beginPath();
        ctx.moveTo(-Wd * 0.34, originY);
        ctx.lineTo(Wd * 0.34, originY);
        ctx.lineTo(Wd * 1.1, originY + dir * len);
        ctx.lineTo(-Wd * 1.1, originY + dir * len);
        ctx.closePath();
        ctx.fill();
      }

      // Tail fins.
      ctx.fillStyle = '#4a4a49';
      ctx.strokeStyle = '#ffffff';
      for (const s of [-1, 1] as const) {
        ctx.beginPath();
        ctx.moveTo(s * Wd * 0.4, -L * 0.18);
        ctx.lineTo(s * Wd * 1.5, -L * 0.42);
        ctx.lineTo(s * Wd * 1.5, -L * 0.5);
        ctx.lineTo(s * Wd * 0.4, -L * 0.36);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }

      // Hull: a faceted dart, nose down. Grey spectrum, white outline.
      ctx.beginPath();
      ctx.moveTo(0, L * 0.5); // nose
      ctx.lineTo(Wd * 0.5, L * 0.22);
      ctx.lineTo(Wd * 0.5, -L * 0.34);
      ctx.lineTo(Wd * 0.3, -L * 0.5); // tail
      ctx.lineTo(-Wd * 0.3, -L * 0.5);
      ctx.lineTo(-Wd * 0.5, -L * 0.34);
      ctx.lineTo(-Wd * 0.5, L * 0.22);
      ctx.closePath();
      ctx.fillStyle = '#cfcfcf';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      // Shaded side, so the form reads as a solid.
      ctx.beginPath();
      ctx.moveTo(0, L * 0.5);
      ctx.lineTo(Wd * 0.5, L * 0.22);
      ctx.lineTo(Wd * 0.5, -L * 0.34);
      ctx.lineTo(Wd * 0.3, -L * 0.5);
      ctx.lineTo(0, -L * 0.5);
      ctx.closePath();
      ctx.fillStyle = '#818180';
      ctx.fill();

      // Equipment band.
      ctx.fillStyle = '#2a2a2a';
      ctx.fillRect(-Wd * 0.5, -L * 0.1, Wd, L * 0.14);
      ctx.strokeRect(-Wd * 0.5, -L * 0.1, Wd, L * 0.14);

      // Duct at the tail.
      ctx.fillStyle = '#1a1a1a';
      ctx.fillRect(-Wd * 0.34, -L * 0.5, Wd * 0.68, L * 0.07);
      ctx.strokeRect(-Wd * 0.34, -L * 0.5, Wd * 0.68, L * 0.07);

      // The one purple accent on the vehicle: the lamp.
      ctx.fillStyle = '#c2a3ff';
      ctx.fillRect(-Wd * 0.16, L * 0.3, Wd * 0.32, L * 0.08);

      ctx.restore();
    }

    // ── Main loop ─────────────────────────────────────────────────────────────
    let raf = 0;
    let last = performance.now();
    let hudTick = 0;
    // Rolling cost of a frame, readable as `__deepTierPerf` in the console.
    // What matters for 60 fps is this number staying well under 16.7 ms, which
    // is measurable even when the browser throttles requestAnimationFrame.
    const perf = {
      frameMs: 0, simMs: 0, drawMs: 0, substeps: 0, particles: 0, frames: 0,
      // Layout the loop is actually using, for debugging from the console.
      viewLeft: 0, viewTop: 0, viewBottom: 0, cx: 0, cy: 0, pxPerM: 0,
      bandY: 0, bandX: 0, creatures: 0, creaturesDrawn: 0,
    };
    if (typeof window !== 'undefined') {
      (window as unknown as { __deepTierPerf?: typeof perf }).__deepTierPerf = perf;
    }

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const frameStart = performance.now();
      const delta = (now - last) / 1000;
      last = now;

      const s = world.advance(delta);
      // Keep the particle band matched to what is actually visible.
      layout();
      world.viewHalfHeightM = Math.max(10, (viewBottom - viewTop) / 2 / s.pxPerM);
      // Floors only guard against a degenerate band. Set them much above the
      // real viewport and a phone populates water the player cannot see.
      world.creatureBandY = Math.max(2.5, (viewBottom - viewTop) / 2 / s.pxPerM);
      world.creatureBandX = Math.max(3, (w - viewLeft - GAUGE_W) / 2 / s.pxPerM);
      const simEnd = performance.now();

      for (const e of world.drainEvents()) eventCb.current?.(e.type, e.strength);

      const pxPerM = s.pxPerM;
      const cam = s.cameraY;
      const toScreenY = (wy: number) => (wy - cam) * pxPerM + cy;
      const toScreenX = (wx: number) => cx + wx * pxPerM;

      // Scenery is projected with a per-layer parallax rate, so the far reef
      // slides by more slowly than the near one. The rate is still the camera's,
      // and the camera's rate is the probe's velocity.
      const drawOneProp = (prop: ReturnType<typeof propsNear>[number]) => {
        const f = LAYER_PARALLAX[prop.layer];
        const py = (prop.y - cam) * pxPerM * f + cy;
        const px = cx + prop.x * pxPerM * f;
        const scale = pxPerM * LAYER_SCALE[prop.layer];
        const h = prop.size * scale;
        const marginY = h * 2.4 + 90;
        const marginX = h * 2 + 90;
        if (py < viewTop - marginY || py > viewBottom + marginY) return;
        if (px < viewLeft - marginX || px > w + marginX) return;

        // Fade over the last stretch before the cull, so nothing ever blinks on
        // or off even when the generation boundary is reached.
        const fadeY = Math.min(
          1,
          Math.min(py - (viewTop - marginY), viewBottom + marginY - py) / 120,
        );
        const fadeX = Math.min(1, Math.min(px - (viewLeft - marginX), w + marginX - px) / 120);
        const fade = Math.max(0, Math.min(fadeY, fadeX));
        if (fade <= 0.01) return;

        const prevAlpha = ctx.globalAlpha;
        ctx.globalAlpha = prevAlpha * fade;
        drawProp(ctx, prop, px, py, scale, {
          water: waterHere,
          haze: LAYER_HAZE[prop.layer],
          current: currentAt(prop.y, s.time),
          time: s.time,
          lineW,
        });
        ctx.globalAlpha = prevAlpha;
      };

      // Camera shake, from acceleration. Scaled down hard so it never nauseates.
      const shake = s.shake;
      const sx = (Math.sin(s.time * 61) * shake * 2.4) | 0;
      const sy = (Math.sin(s.time * 47 + 1.3) * shake * 2.4) | 0;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 1. Water column.
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, rgb(waterColour(cam - cy / pxPerM)));
      grad.addColorStop(1, rgb(waterColour(cam + (h - cy) / pxPerM)));
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);

      ctx.translate(sx, sy);

      // 1b. Sunlight shafts. Only near the surface, angled, drifting slowly and
      //     fading out by the time the light has gone. This is most of what
      //     makes shallow water read as water rather than as a dark field.
      if (cam < 150) {
        const strength = Math.max(0, 1 - cam / 150);
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        const shafts = 9;
        for (let i = 0; i < shafts; i++) {
          const phase = i * 1.7;
          const drift = Math.sin(s.time * 0.09 + phase) * w * 0.06;
          const baseX = ((i + 0.5) / shafts) * (w - viewLeft) + viewLeft + drift;
          const topW = w * 0.006 + Math.sin(s.time * 0.13 + phase) * w * 0.0025;
          const lean = w * 0.07;
          // Light does not reach the bottom of the frame; fading it out well
          // before then is what stops a shaft reading as a searchlight.
          const reach = viewTop + (viewBottom - viewTop) * 0.8;
          const g = ctx.createLinearGradient(baseX, viewTop, baseX + lean, reach);
          const a0 = 0.014 * strength * (0.6 + Math.sin(s.time * 0.21 + phase) * 0.4);
          g.addColorStop(0, `rgba(176,214,226,${a0})`);
          g.addColorStop(0.45, `rgba(150,196,214,${a0 * 0.35})`);
          g.addColorStop(1, 'rgba(150,196,214,0)');
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.moveTo(baseX - topW, viewTop);
          ctx.lineTo(baseX + topW, viewTop);
          ctx.lineTo(baseX + lean + topW * 2.4, reach);
          ctx.lineTo(baseX + lean - topW * 2.4, reach);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }

      // 2-3. Parallax walls. Their scroll rate is the camera's rate times the
      //      layer factor, and the camera's rate is the probe's velocity.
      // Far layer is hazier and lighter than the water (light scatters between
      // you and it); the near layer is a dark silhouette. That is aerial
      // perspective, and underwater it is far stronger than in air.
      drawWalls(cam * 0.18, pxPerM, 0.5, 3, 0.55, w * 0.17, 1.9);
      drawWalls(cam * 0.42, pxPerM, 0.8, 11, 0.75, w * 0.1, 0.42);

      // 4. Tier boundaries and seabed.
      drawTiers(cam, pxPerM);

      // 5. Scenery. Generated from the depth, so the same reef is always in the
      //    same place. Far layers first; the near layer is drawn last of all.
      // Parallax compresses a far prop's apparent position toward the centre of
      // the screen: at a rate of 0.5, a prop generated one screen-height away
      // is drawn only half a screen away. Generating the same span for every
      // layer therefore leaves the far ones filling just the middle of the
      // frame and snapping into existence at that boundary — which is the
      // rocks appearing out of nowhere. Reach further by exactly the amount the
      // slowest layer compresses by.
      const halfH = (viewBottom - viewTop) / 2 / pxPerM;
      const halfW = (w - viewLeft - GAUGE_W) / 2 / pxPerM;
      const spanM = halfH / MIN_PARALLAX + 24;
      const widthM = halfW / MIN_PARALLAX + 8;
      const props = propsNear(cam, spanM, widthM);
      const nearProps: typeof props = [];
      const waterHere = waterColour(cam);
      for (const prop of props) {
        if (prop.layer === 2) { nearProps.push(prop); continue; }
        drawOneProp(prop);
      }

      // 6. Marine snow, behind the probe.
      const snow = world.particles.snow;
      for (const p of snow) {
        if (p.layer > 0.72) continue;
        const y = toScreenY(p.y);
        if (y < -10 || y > h + 10) continue;
        const r = Math.max(1, p.r * pxPerM * (0.5 + p.layer));
        ctx.fillStyle = `rgba(200,214,224,${0.08 + p.layer * 0.16})`;
        ctx.fillRect(toScreenX(p.x) - r, y - r, r * 2, r * 2);
      }

      // 7. Creatures. Behind the probe, lit a little when its lamp is on them.
      let drawn = 0;
      for (const cr of world.creatures.list) {
        const y = toScreenY(cr.y);
        const lengthPx = Math.max(9, cr.size * pxPerM);
        if (y < -lengthPx * 2 || y > h + lengthPx * 2) continue;
        const x = toScreenX(cr.x);
        if (x < viewLeft - lengthPx * 2 || x > w + lengthPx * 2) continue;
        // The probe's lamp points down, so things below it catch the light.
        const dx = cr.x - s.x;
        const dy = cr.y - s.y;
        const dist = Math.hypot(dx, dy);
        const inCone = dy > 0 && Math.abs(dx) < 1.2 + dy * 0.55;
        const lit = inCone ? Math.max(0, 1 - dist / 14) * 0.85 : Math.max(0, 1 - dist / 7) * 0.3;
        drawCreature(ctx, cr, x, y, pxPerM, lineW, lit);
        drawn += 1;
      }
      perf.creaturesDrawn = drawn;

      // 8. Tether.
      const nodes = world.tether.nodes;
      ctx.beginPath();
      ctx.moveTo(toScreenX(nodes[0].x), toScreenY(nodes[0].y));
      for (let i = 1; i < nodes.length; i++) {
        ctx.lineTo(toScreenX(nodes[i].x), toScreenY(nodes[i].y));
      }
      ctx.strokeStyle = 'rgba(230,220,255,0.5)';
      ctx.lineWidth = Math.max(1, lineW * 1.6);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.lineWidth = Math.max(0.5, lineW * 0.6);
      ctx.stroke();

      // 9. Probe.
      drawProbe(toScreenX(s.x), toScreenY(s.y), s.pitch, pxPerM, s.throttle);

      // 10. Bubbles.
      for (const b of world.particles.bubbles) {
        const y = toScreenY(b.y);
        if (y < -20 || y > h + 20) continue;
        const r = Math.max(0.7, b.r * pxPerM);
        const fade = 1 - b.life / b.maxLife;
        ctx.beginPath();
        ctx.arc(toScreenX(b.x), y, r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(226,240,248,${0.1 + fade * 0.3})`;
        ctx.fill();
        if (r > 2.2) {
          ctx.strokeStyle = `rgba(255,255,255,${fade * 0.35})`;
          ctx.lineWidth = Math.max(0.5, lineW * 0.6);
          ctx.stroke();
        }
      }

      // 11. Scenery that is nearer than the probe, drawn over it.
      for (const prop of nearProps) drawOneProp(prop);

      // 12. Foreground snow, larger and dimmer, for depth.
      for (const p of snow) {
        if (p.layer <= 0.72) continue;
        const y = toScreenY(p.y);
        if (y < -20 || y > h + 20) continue;
        const r = Math.max(1.4, p.r * pxPerM * 1.6);
        ctx.fillStyle = `rgba(190,205,218,${0.07 + (p.layer - 0.72) * 0.3})`;
        ctx.fillRect(toScreenX(p.x) - r, y - r, r * 2, r * 2);
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // 13. Vignette, and surface light when shallow.
      if (cam < 90) {
        const surf = ctx.createLinearGradient(0, 0, 0, h * 0.45);
        const k = Math.max(0, 1 - cam / 90);
        surf.addColorStop(0, `rgba(150,200,210,${0.085 * k})`);
        surf.addColorStop(1, 'rgba(150,200,210,0)');
        ctx.fillStyle = surf;
        ctx.fillRect(0, 0, w, h * 0.45);
      }
      const vigR = Math.max(w - viewLeft, viewBottom - viewTop);
      const vig = ctx.createRadialGradient(cx, cy, vigR * 0.22, cx, cy, vigR * 0.78);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(0,0,0,0.72)');
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, w, h);

      // 14. Gauge.
      drawGauge(s.depth, s.target, s.maxDepth);

      // Rolling averages, cheap exponential smoothing.
      const end = performance.now();
      const k = 0.08;
      perf.frames += 1;
      perf.simMs += (simEnd - frameStart - (end - end)) * k - perf.simMs * k;
      perf.drawMs += (end - simEnd) * k - perf.drawMs * k;
      perf.frameMs += (end - frameStart) * k - perf.frameMs * k;
      perf.substeps = world.lastFrameSteps;
      perf.particles = world.particles.bubbles.length + world.particles.snow.length;
      perf.viewLeft = viewLeft;
      perf.viewTop = viewTop;
      perf.viewBottom = viewBottom;
      perf.cx = cx;
      perf.cy = cy;
      perf.pxPerM = s.pxPerM;
      perf.bandY = world.creatureBandY;
      perf.bandX = world.creatureBandX;
      perf.creatures = world.creatures.list.length;

      // HUD text, written straight into the DOM at 10 Hz.
      hudTick += delta;
      if (hudTick > 0.1) {
        hudTick = 0;
        if (depthRef.current) depthRef.current.textContent = s.depth.toFixed(1);
        if (tierRef.current) tierRef.current.textContent = tierName(s.depth);
        if (rateRef.current) {
          const v = s.vy;
          rateRef.current.textContent = `${v >= 0 ? '+' : ''}${v.toFixed(1)}`;
        }
      }
    };

    const onVisibility = () => {
      // Returning from a hidden tab: reset the clock so the delta clamp has a
      // sane value to clamp rather than a thirty-second jump.
      last = performance.now();
    };

    raf = requestAnimationFrame(frame);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisibility);
      ro.disconnect();
    };
    // The loop owns its own state; it must not be torn down on prop changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seabed]);

  return (
    <div ref={wrapRef} className="absolute inset-0 overflow-hidden bg-acc-black">
      <canvas ref={canvasRef} className="block h-full w-full" aria-hidden="true" />

      {/* Depth readout. Lives over the canvas, square, left-aligned, mono digits. */}
      <div className="pointer-events-none absolute top-0 left-0 p-4 sm:p-5">
        <div className="border-l-[3px] border-acc-purple bg-acc-black/70 px-3 py-2 backdrop-blur-sm">
          <div className="eyebrow">Depth</div>
          <div className="flex items-baseline gap-1">
            <span ref={depthRef} className="num text-[2rem] leading-none font-bold text-acc-white">
              0.0
            </span>
            <span className="num text-sm text-acc-gray">m</span>
          </div>
          <div className="mt-1 flex items-center gap-2 text-xs">
            <span ref={tierRef} className="font-semibold text-acc-purple-light">
              Surface
            </span>
            <span className="text-acc-gray">·</span>
            <span className="num text-acc-gray">
              <span ref={rateRef}>0.0</span> m/s
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
