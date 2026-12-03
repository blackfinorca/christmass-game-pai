/**
 * The seabed and everything growing on it.
 *
 * Scenery is generated, not stored. Every prop's kind, position, size and shape
 * is derived by hashing its cell index, so the same depth always produces the
 * same reef and there is nothing to keep in memory, nothing to spawn or cull,
 * and no way for the world to drift between one pass and the next. Swim back up
 * and the same wreck is where you left it.
 *
 * Depth decides what grows. Kelp and hard coral need light and stop not far
 * below the surface; sea fans and sponges take over through the twilight; below
 * that it is rock, wreckage and hydrothermal vents. The zones overlap rather
 * than switching, so no boundary reads as a line.
 */

export type PropKind =
  | 'ledge'
  | 'kelp'
  | 'coralBranch'
  | 'coralBrain'
  | 'seaFan'
  | 'anemone'
  | 'rock'
  | 'wreck'
  | 'vent'
  | 'debris';

export interface Prop {
  kind: PropKind;
  /** World position. x is lateral metres, y is depth. */
  x: number;
  y: number;
  /** Metres tall. */
  size: number;
  /** 0 far, 1 mid, 2 near. Drives parallax, scale and haze. */
  layer: number;
  /** Stable per-prop randomness, 0..1. */
  seed: number;
  /** -1 leans left, 1 leans right. */
  lean: number;
}

/** Metres of depth per generation cell. Smaller means denser scenery. */
const CELL_M = 5;
/** Props considered per cell before the depth filter rejects any. */
const PER_CELL = 4;

/** Deterministic hash: same inputs, same prop, for ever. */
function hash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b ^ 0xc2b2ae35, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x2545f491);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

/** How well each kind does at a given depth, 0 = absent. */
function suitability(kind: PropKind, depth: number): number {
  // A soft window: full inside [a,b], tapering to nothing by [a-f, b+f].
  const band = (a: number, b: number, f: number) => {
    if (depth >= a && depth <= b) return 1;
    if (depth < a) return Math.max(0, 1 - (a - depth) / f);
    return Math.max(0, 1 - (depth - b) / f);
  };
  switch (kind) {
    // Light-dependent: these stop not far down.
    case 'kelp': return band(0, 45, 25) * 1.1;
    case 'coralBranch': return band(8, 85, 35);
    case 'coralBrain': return band(15, 100, 40);
    case 'anemone': return band(10, 160, 60) * 0.8;
    // Filter feeders carry on into the twilight.
    case 'seaFan': return band(40, 210, 70);
    // Rock is everywhere, and the only thing left at the bottom.
    case 'rock': return 0.55 + band(150, 400, 80) * 0.5;
    // The deep: wreckage and vents.
    case 'wreck': return band(170, 360, 60) * 0.5;
    case 'vent': return band(280, 400, 50) * 0.7;
    case 'debris': return band(60, 400, 60) * 0.45;
    case 'ledge': return 1;
  }
}

/** The things that grow on a ledge. A ledge itself is placed, not grown. */
const KINDS: PropKind[] = [
  'kelp', 'coralBranch', 'coralBrain', 'seaFan', 'anemone', 'rock', 'wreck', 'vent', 'debris',
];

/** Typical height in metres, before the per-prop size roll. */
const BASE_SIZE: Record<PropKind, [number, number]> = {
  ledge: [3, 9],
  kelp: [3.5, 9],
  coralBranch: [0.9, 2.4],
  coralBrain: [0.7, 1.8],
  seaFan: [1.2, 3.2],
  anemone: [0.4, 1.1],
  rock: [1.2, 4.5],
  wreck: [7, 16],
  vent: [2.5, 6],
  debris: [0.6, 1.8],
};

/**
 * Props visible around a camera depth. Pure: no state, no allocation beyond the
 * returned array, safe to call every frame.
 *
 * `halfSpanM` is how far above and below to generate, `halfWidthM` how far to
 * either side.
 */
export function propsNear(cameraY: number, halfSpanM: number, halfWidthM: number): Prop[] {
  const out: Prop[] = [];
  const first = Math.floor((cameraY - halfSpanM) / CELL_M);
  const last = Math.ceil((cameraY + halfSpanM) / CELL_M);

  for (let cell = first; cell <= last; cell++) {
    const cellDepth = cell * CELL_M;
    if (cellDepth < -2) continue;

    for (let slot = 0; slot < PER_CELL; slot++) {
      const r0 = hash(cell, slot * 11 + 1);
      // Thin the field out so the walls are not uniformly lined with reef.
      if (r0 > 0.5) continue;

      const y = cellDepth + hash(cell, slot * 11 + 2) * CELL_M;
      const side = hash(cell, slot * 11 + 3) < 0.5 ? -1 : 1;
      const layerRoll = hash(cell, slot * 11 + 4);
      const layer = layerRoll < 0.5 ? 0 : layerRoll < 0.85 ? 1 : 2;

      // An outcrop jutting in from the side wall. Everything else sits on it,
      // which is the whole point: coral growing out of open water reads as a
      // sticker, coral growing out of rock reads as a reef.
      const ledgeSize = 3 + hash(cell, slot * 11 + 5) * 6;
      const reach = halfWidthM * (0.72 + hash(cell, slot * 11 + 6) * 0.5);
      const ledgeX = side * reach;

      out.push({
        kind: 'ledge',
        x: ledgeX,
        y,
        size: ledgeSize,
        layer,
        seed: hash(cell, slot * 11 + 7),
        lean: side,
      });

      // What grows on it. Placed along the ledge top, leaning away from the wall.
      const growth = 1 + Math.floor(hash(cell, slot * 11 + 8) * 3);
      for (let g = 0; g < growth; g++) {
        const gy = y - ledgeSize * (0.28 + hash(cell, slot * 31 + g) * 0.3);
        const weights = KINDS.map((k) => suitability(k, gy));
        const total = weights.reduce((a, b) => a + b, 0);
        if (total <= 0) continue;
        let pick = hash(cell, slot * 41 + g * 3) * total;
        let kind: PropKind = 'rock';
        for (let i = 0; i < KINDS.length; i++) {
          pick -= weights[i];
          if (pick <= 0) { kind = KINDS[i]; break; }
        }

        const [lo, hi] = BASE_SIZE[kind];
        const size = lo + hash(cell, slot * 41 + g * 3 + 1) * (hi - lo);
        // Spread along the ledge, biased inward so growth faces open water.
        const along = (hash(cell, slot * 41 + g * 3 + 2) - 0.65) * ledgeSize * 0.75;

        out.push({
          kind,
          x: ledgeX - side * Math.abs(along),
          y: gy,
          size: kind === 'wreck' ? size : Math.min(size, ledgeSize * 1.3),
          layer,
          seed: hash(cell, slot * 41 + g * 3 + 4),
          lean: side,
        });
      }
    }
  }

  // Far layers first, and within a layer the ledge before whatever grows on it.
  out.sort((a, b) => a.layer - b.layer || (a.kind === 'ledge' ? -1 : 1));
  return out;
}

/** Parallax rate per layer. Far scenery slides by more slowly. */
export const LAYER_PARALLAX = [0.5, 0.78, 1] as const;
/** The slowest layer. Generation has to reach further to fill the screen with it. */
export const MIN_PARALLAX = 0.5;
/** Scale multiplier per layer, so near things read as near. */
export const LAYER_SCALE = [0.72, 0.95, 1.3] as const;
/** How much the water washes each layer out. */
export const LAYER_HAZE = [0.62, 0.3, 0] as const;
