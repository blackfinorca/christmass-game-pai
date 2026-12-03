/**
 * Life in the water column.
 *
 * Everything here swims rather than slides. Each creature carries velocity and a
 * heading, steers toward a desired velocity under a capped acceleration, and is
 * slowed by quadratic drag, so nothing changes direction instantly and
 * everything has a terminal speed it cannot exceed. The schooling fish run a
 * small boids model — separation, alignment, cohesion — against the other
 * members of their own school. The jellyfish and the squid genuinely propel
 * themselves: a pulse is an impulse along the body axis, and between pulses they
 * coast and sink, which is why their motion has a rhythm rather than a speed.
 *
 * Body animation is derived, never keyframed. A fish's tail beats at a frequency
 * proportional to how fast it is actually swimming; a jellyfish's bell is drawn
 * from the same pulse timer that applied the impulse. Slow the animal down and
 * the animation slows with it, because they are the same number.
 *
 * Nothing in here touches the DOM. Drawing lives in DescentScene.
 */

import { currentAt } from './probe';
import { mulberry32 } from './particles';

export type CreatureKind =
  | 'fish'
  | 'jelly'
  | 'squid'
  | 'anglerfish'
  | 'robofish'
  | 'submersible'
  | 'alien'
  | 'oddity'
  | 'shark'
  | 'octopus'
  | 'crab';

/**
 * The things that have no business being down here. Mostly they sink and
 * tumble; the cyclist is the exception, and pedals.
 */
export type OddityVariant = 'cyclist' | 'trolley' | 'duck' | 'cone' | 'bottle' | 'chair';

const ODDITIES: OddityVariant[] = ['cyclist', 'trolley', 'duck', 'cone', 'bottle', 'chair'];

export interface Creature {
  kind: CreatureKind;
  /** World position, metres. x is lateral, y is depth. */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Facing direction, radians. 0 points along +x. */
  heading: number;
  /** Body length, metres. */
  size: number;
  /** Undulation phase, advanced by swim speed. */
  phase: number;
  /** Pulse timer for the jet swimmers, seconds. */
  pulse: number;
  /** 0..1 startle response to the probe. */
  flee: number;
  /** Wander target angle. */
  wander: number;
  /** Lamp and lure flicker. */
  glow: number;
  /** School id, or -1 for a solitary animal. */
  school: number;
  /** Preferred depth, metres. They steer back toward it. */
  home: number;
  seed: number;
  age: number;
  /** Only set when kind is 'oddity'. */
  variant?: OddityVariant;
}

interface Spec {
  /** Shallowest and deepest depth this kind appears at. */
  band: [number, number];
  /**
   * Relative spawn weight inside its band. Weighted per SPAWN EVENT, not per
   * animal: a fish event brings a whole school, so its weight has to be far
   * lower than its share of the population, or nothing else ever appears.
   */
  weight: number;
  /** Body length range, metres. */
  size: [number, number];
  /** Cruise speed, m/s. */
  cruise: number;
  /** Hard speed ceiling, m/s. */
  topSpeed: number;
  /** Steering acceleration, m/s^2. */
  accel: number;
  /** Quadratic drag coefficient, 1/m. */
  drag: number;
  /** True for the boids school. */
  schools: boolean;
}

export const SPECS: Record<CreatureKind, Spec> = {
  // The common ones, in rough order of how often you should see them.
  fish: { band: [0, 230], weight: 30, size: [0.26, 0.55], cruise: 1.4, topSpeed: 6, accel: 5.5, drag: 0.5, schools: true },
  jelly: { band: [25, 400], weight: 10, size: [0.35, 0.95], cruise: 0.35, topSpeed: 2.2, accel: 1.4, drag: 0.9, schools: false },
  squid: { band: [110, 400], weight: 13, size: [0.5, 1.1], cruise: 0.7, topSpeed: 7, accel: 3, drag: 0.55, schools: false },
  anglerfish: { band: [230, 400], weight: 11, size: [0.4, 0.8], cruise: 0.3, topSpeed: 3.2, accel: 2.4, drag: 0.8, schools: false },
  // The rare ones.
  robofish: { band: [0, 400], weight: 7, size: [0.6, 1.0], cruise: 2.1, topSpeed: 4.5, accel: 7, drag: 0.35, schools: false },
  submersible: { band: [30, 400], weight: 3, size: [2.1, 3.2], cruise: 1.5, topSpeed: 3, accel: 1.2, drag: 0.22, schools: false },
  // Big, unhurried, and the only thing down here that nothing else flees from.
  shark: { band: [0, 260], weight: 4, size: [2.2, 3.6], cruise: 2.2, topSpeed: 9, accel: 4, drag: 0.28, schools: false },
  // Jets like a squid but splays its arms, and prefers to be near the rock.
  octopus: { band: [40, 340], weight: 7, size: [0.8, 1.6], cruise: 0.5, topSpeed: 6, accel: 3, drag: 0.75, schools: false },
  // Scuttles sideways along the ledges. Never swims anywhere.
  crab: { band: [10, 400], weight: 9, size: [0.3, 0.7], cruise: 0.5, topSpeed: 2.4, accel: 6, drag: 1.4, schools: false },
  alien: { band: [190, 400], weight: 1.5, size: [1.1, 1.9], cruise: 0.5, topSpeed: 9, accel: 14, drag: 0.6, schools: false },
  // Litter, and one commuter. Sinks slowly at any depth.
  oddity: { band: [0, 400], weight: 3, size: [0.7, 1.7], cruise: 0.4, topSpeed: 3, accel: 1.6, drag: 0.7, schools: false },
};

const KINDS = Object.keys(SPECS) as CreatureKind[];

/**
 * How many of each may exist at once. Rarity is only rarity if you cannot see
 * two of them at the same time: a lone cyclist pedalling past is a surprise,
 * two is a theme, and the joke dies the moment it looks deliberate.
 */
const MAX_ALIVE: Partial<Record<CreatureKind, number>> = {
  // Schools arrive several at a time and will otherwise fill the cap on their
  // own, evicting every solitary animal and leaving nothing but fish.
  fish: 48,
  shark: 2,
  crab: 5,
  oddity: 2,
  submersible: 1,
  alien: 1,
  robofish: 3,
  anglerfish: 5,
};

/** Population target. Kept small: these are scenery, not a simulation budget. */
export const MAX_CREATURES = 80;

/** How close the probe has to be, in metres, before anything reacts to it. */
const STARTLE_RADIUS = 9;

// Boids weights for the schooling fish.
const SEPARATION_RADIUS = 0.9;
const NEIGHBOUR_RADIUS = 4.5;
const W_SEPARATION = 2.6;
const W_ALIGNMENT = 0.9;
const W_COHESION = 0.7;
const W_WANDER = 0.5;
const W_HOME = 0.9;
/** How many should be in frame at once. The cap below is just a safety net. */
const IN_VIEW_TARGET = 44;

/** A stable per-creature phase offset, so bobbing bodies are not in lockstep. */
function paint0(seed: number, t: number): number {
  return t + seed * 0.01;
}

export class Creatures {
  list: Creature[] = [];
  private rand = mulberry32(0xc0ffee);
  private spawnDebt = 0;
  private schoolSeq = 0;

  /** Total spawned since the start, so the renderer can tell a rare sighting. */
  seen: Record<CreatureKind, number> = {
      fish: 0, jelly: 0, squid: 0, anglerfish: 0, robofish: 0, submersible: 0, alien: 0, oddity: 0,
    shark: 0, octopus: 0, crab: 0,
  };

  /** Pick a kind that can live at this depth, by weight. */
  /** How many of a kind are currently alive. */
  private countOf(kind: CreatureKind): number {
    let n = 0;
    for (const c of this.list) if (c.kind === kind) n++;
    return n;
  }

  private pickKind(depth: number): CreatureKind | null {
    const eligible = KINDS.filter(
      (k) =>
        depth >= SPECS[k].band[0] &&
        depth <= SPECS[k].band[1] &&
        this.countOf(k) < (MAX_ALIVE[k] ?? Infinity),
    );
    if (!eligible.length) return null;
    const total = eligible.reduce((a, k) => a + SPECS[k].weight, 0);
    let r = this.rand() * total;
    for (const k of eligible) {
      r -= SPECS[k].weight;
      if (r <= 0) return k;
    }
    return eligible[eligible.length - 1];
  }

  private spawn(kind: CreatureKind, x: number, y: number, school: number): Creature {
    const spec = SPECS[kind];
    const size = spec.size[0] + this.rand() * (spec.size[1] - spec.size[0]);
    const heading = this.rand() < 0.5 ? 0 : Math.PI;
    this.seen[kind] += 1;
    let variant: OddityVariant | undefined;
    if (kind === 'oddity') {
      const hasCyclist = this.list.some((c) => c.variant === 'cyclist');
      const pool = hasCyclist ? ODDITIES.filter((v) => v !== 'cyclist') : ODDITIES;
      variant = pool[Math.floor(this.rand() * pool.length)];
    }
    return {
      kind,
      x,
      y,
      vx: Math.cos(heading) * spec.cruise,
      vy: 0,
      heading,
      size,
      phase: this.rand() * Math.PI * 2,
      pulse: this.rand() * 2,
      flee: 0,
      wander: this.rand() * Math.PI * 2,
      glow: this.rand(),
      school,
      home: y,
      seed: this.rand() * 1000,
      age: 0,
      variant,
    };
  }

  /**
   * Top the population up, spawning just outside what the player can see.
   *
   * The target is how many are *in frame*, not how many exist. Counting the
   * whole list instead lets animals that have wandered off into the dark hold
   * the population cap while the visible water empties out.
   */
  private populate(dt: number, cameraY: number, bandY: number, bandX: number) {
    let inView = 0;
    for (const c of this.list) {
      if (Math.abs(c.y - cameraY) < bandY && Math.abs(c.x) < bandX) inView++;
    }
    const deficit = Math.max(0, IN_VIEW_TARGET - inView);
    if (deficit === 0) {
      this.spawnDebt = 0;
      return;
    }
    this.spawnDebt += dt * (1 + deficit * 0.8);

    while (this.spawnDebt >= 1 && this.list.length < MAX_CREATURES) {
      this.spawnDebt -= 1;
      // Anywhere in the strip that is actually on screen, entering from one
      // side. Spawning above and below instead leaves them in the dark, because
      // the visible strip is far shorter than it is wide.
      const y = Math.max(0, cameraY + (this.rand() - 0.5) * 2 * bandY * 1.05);
      const kind = this.pickKind(y);
      if (!kind) continue;
      const spec = SPECS[kind];
      const side = this.rand() < 0.5 ? -1 : 1;
      const x = side * bandX * (1.05 + this.rand() * 0.3);

      // A submersible is large enough to dominate the frame if it crosses
      // through the middle, so it passes well above or below the probe.
      const spawnY =
        kind === 'submersible'
          ? cameraY + (this.rand() < 0.5 ? -1 : 1) * bandY * (0.6 + this.rand() * 0.45)
          : y;

      if (spec.schools) {
        // Guarantee the room a school needs by dropping whichever solitary
        // animals are furthest out of frame. Without this the cap fills with
        // drifters and a school never gets four slots, so the flocking that
        // makes fish look like fish simply never appears.
        while (MAX_CREATURES - this.list.length < 7) {
          let worst = -1;
          let worstD = -1;
          for (let i = 0; i < this.list.length; i++) {
            const o = this.list[i];
            if (o.school >= 0) continue;
            const d = Math.abs(o.y - cameraY) / bandY + Math.abs(o.x) / bandX;
            if (d > worstD) { worstD = d; worst = i; }
          }
          // Only evict something genuinely out of frame. A lower bar here and
          // the schools quietly clear the water of everything else.
          if (worst < 0 || worstD < 1.6) break;
          this.list.splice(worst, 1);
        }
      }

      if (spec.schools && MAX_CREATURES - this.list.length >= 6) {
        // Fish arrive as a school, which is the only way boids reads as boids.
        // Skipped entirely when there is no room for a real one, because a
        // school of two is just two fish and the flocking never shows.
        const n = 7 + Math.floor(this.rand() * 7);
        const id = this.schoolSeq++;
        for (let i = 0; i < n && this.list.length < MAX_CREATURES; i++) {
          const f = this.spawn(kind, x + (this.rand() - 0.5) * 2.5, y + (this.rand() - 0.5) * 2, id);
          // Head into frame rather than straight back out of it.
          f.heading = side > 0 ? Math.PI : 0;
          f.vx = -side * spec.cruise;
          this.list.push(f);
        }
      } else {
        const solo = this.spawn(kind, x, spawnY, -1);
        solo.heading = side > 0 ? Math.PI : 0;
        solo.vx = -side * spec.cruise;
        this.list.push(solo);
      }
    }
  }

  /** One fixed step. `probe` is the vehicle, which everything reacts to. */
  step(
    dt: number,
    t: number,
    cameraY: number,
    bandY: number,
    bandX: number,
    probe: { x: number; y: number; vy: number },
  ) {
    this.populate(dt, cameraY, bandY, bandX);

    const probeSpeed = Math.abs(probe.vy);

    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i];
      const spec = SPECS[c.kind];
      c.age += dt;

      // Cull anything well outside the band, so the cast keeps turning over.
      // Cull tightly. A wide cull lets the population drift into the dark and
      // sit there, so the cast ages out instead of turning over near the player.
      if (Math.abs(c.y - cameraY) > bandY * 1.8 || Math.abs(c.x) > bandX * 1.5 || c.y < -5) {
        this.list.splice(i, 1);
        continue;
      }

      // ── Startle ────────────────────────────────────────────────────────────
      // A probe going past at thirty metres a second is alarming; one hanging
      // still is not. The response decays, so they drift back afterwards.
      const dxp = c.x - probe.x;
      const dyp = c.y - probe.y;
      const distP = Math.hypot(dxp, dyp);
      if (distP < STARTLE_RADIUS && c.kind !== 'submersible') {
        const proximity = 1 - distP / STARTLE_RADIUS;
        const alarm = proximity * (0.25 + Math.min(1, probeSpeed / 18));
        c.flee = Math.min(1, Math.max(c.flee, alarm));
      }
      c.flee = Math.max(0, c.flee - dt * 0.55);

      // ── Desired velocity ───────────────────────────────────────────────────
      let dvx = 0;
      let dvy = 0;

      if (spec.schools) {
        let sepX = 0, sepY = 0;
        let alignX = 0, alignY = 0;
        let cohX = 0, cohY = 0;
        let neighbours = 0;

        for (const o of this.list) {
          if (o === c || o.school !== c.school) continue;
          const dx = c.x - o.x;
          const dy = c.y - o.y;
          const d = Math.hypot(dx, dy);
          if (d > NEIGHBOUR_RADIUS || d < 1e-5) continue;
          neighbours++;
          alignX += o.vx;
          alignY += o.vy;
          cohX += o.x;
          cohY += o.y;
          if (d < SEPARATION_RADIUS) {
            sepX += (dx / d) * (1 - d / SEPARATION_RADIUS);
            sepY += (dy / d) * (1 - d / SEPARATION_RADIUS);
          }
        }

        if (neighbours > 0) {
          dvx += sepX * W_SEPARATION * spec.cruise;
          dvy += sepY * W_SEPARATION * spec.cruise;
          dvx += (alignX / neighbours) * W_ALIGNMENT;
          dvy += (alignY / neighbours) * W_ALIGNMENT;
          const cx = cohX / neighbours - c.x;
          const cy = cohY / neighbours - c.y;
          const cd = Math.hypot(cx, cy) || 1;
          dvx += (cx / cd) * W_COHESION * spec.cruise;
          dvy += (cy / cd) * W_COHESION * spec.cruise;
        }

        c.wander += (this.rand() - 0.5) * dt * 3;
        dvx += Math.cos(c.wander) * W_WANDER * spec.cruise;
        dvy += Math.sin(c.wander) * W_WANDER * spec.cruise * 0.4;
      } else if (c.kind === 'jelly' || c.kind === 'squid') {
        // Pulse swimmers: an impulse, then a long coast. No steady cruise at all.
        const period = c.kind === 'jelly' ? 2.4 + c.seed * 0.001 : 3.6 + c.seed * 0.002;
        c.pulse -= dt * (1 + c.flee * 2.5);
        if (c.pulse <= 0) {
          c.pulse = period;
          const thrust = c.kind === 'jelly' ? 1.5 : 5.2;
          // A jelly pulses mostly upward; a squid jets along its heading.
          const ang = c.kind === 'jelly' ? -Math.PI / 2 + (this.rand() - 0.5) * 0.9 : c.heading;
          const kick = thrust * (1 + c.flee * 1.6);
          c.vx += Math.cos(ang) * kick;
          c.vy += Math.sin(ang) * kick;
        }
        // Between pulses they sink gently, which is what makes the rhythm read.
        dvy += 0.35;
        c.wander += (this.rand() - 0.5) * dt * 1.2;
        dvx += Math.cos(c.wander) * 0.2;
      } else if (c.kind === 'robofish') {
        // Servo-driven: holds a heading precisely, then commits to a new one.
        c.pulse -= dt;
        if (c.pulse <= 0) {
          c.pulse = 2.2 + this.rand() * 3;
          c.wander = (this.rand() - 0.5) * 1.1 + (this.rand() < 0.5 ? 0 : Math.PI);
        }
        dvx += Math.cos(c.wander) * spec.cruise;
        dvy += Math.sin(c.wander) * spec.cruise * 0.5;
      } else if (c.kind === 'submersible') {
        // Holds a station-keeping depth and crosses slowly. Unbothered.
        dvx += Math.cos(c.heading) * spec.cruise;
        dvy += (c.home - c.y) * 0.1;
      } else if (c.kind === 'alien') {
        // Hovers, then darts. Nothing else in the water moves like this.
        c.pulse -= dt;
        if (c.pulse <= 0) {
          c.pulse = 1.6 + this.rand() * 3.4;
          const ang = this.rand() * Math.PI * 2;
          c.vx += Math.cos(ang) * 7;
          c.vy += Math.sin(ang) * 5;
        }
        dvy += Math.sin(t * 1.3 + c.seed) * 0.25;
      } else if (c.kind === 'shark') {
        // Long, unhurried patrol with the occasional surge. It never flees, so
        // the startle term below is zeroed out for it.
        c.flee = 0;
        c.pulse -= dt;
        if (c.pulse <= 0) {
          c.pulse = 5 + this.rand() * 7;
          c.wander = (this.rand() - 0.5) * 0.5 + (this.rand() < 0.5 ? 0 : Math.PI);
        }
        const surge = Math.sin(t * 0.4 + c.seed) > 0.86 ? 2.4 : 1;
        dvx += Math.cos(c.wander) * spec.cruise * surge;
        dvy += Math.sin(c.wander) * spec.cruise * 0.35;
      } else if (c.kind === 'octopus') {
        // Jets in bursts like a squid, then hangs with its arms out and sinks.
        c.pulse -= dt * (1 + c.flee * 3);
        if (c.pulse <= 0) {
          c.pulse = 3 + this.rand() * 3.5;
          const ang = c.heading + (this.rand() - 0.5) * 0.8;
          const kick = 4.5 * (1 + c.flee * 1.5);
          c.vx += Math.cos(ang) * kick;
          c.vy += Math.sin(ang) * kick;
        }
        dvy += 0.45;
      } else if (c.kind === 'crab') {
        // Sideways along the rock, in short scuttles, and it stays down there.
        c.pulse -= dt;
        if (c.pulse <= 0) {
          c.pulse = 1.2 + this.rand() * 2.6;
          c.wander = this.rand() < 0.5 ? 0 : Math.PI;
        }
        const scuttling = c.pulse > 1.4 || c.flee > 0.2;
        dvx += Math.cos(c.wander) * (scuttling ? spec.cruise * 2.4 : 0.05);
        // Hugs its ledge: it would rather be on rock than in open water, which
        // means holding both its depth and the outer edge where the rock is. A
        // crab hanging in mid-water is the one thing that gives it away.
        dvy += (c.home - c.y) * 2.2;
        const wantAbsX = bandX * 0.85;
        dvx += Math.sign(c.x || 1) * (wantAbsX - Math.abs(c.x)) * 0.6;
      } else if (c.kind === 'oddity') {
        if (c.variant === 'cyclist') {
          // Pedalling steadily across, entirely unbothered. The joke only works
          // if he is going somewhere, so he holds a heading and a cadence.
          dvx += Math.cos(c.heading) * 1.3;
          dvy += Math.sin(paint0(c.seed, t) * 0.6) * 0.12;
        } else {
          // Everything else is litter: it sinks, drifts and tumbles.
          dvy += 0.5;
          c.wander += dt * (0.4 + c.seed * 0.002);
          dvx += Math.cos(c.wander) * 0.25;
        }
      } else {
        // Anglerfish and anything else: slow, deliberate, with an occasional lunge.
        c.wander += (this.rand() - 0.5) * dt * 1.6;
        dvx += Math.cos(c.wander) * spec.cruise;
        dvy += Math.sin(c.wander) * spec.cruise * 0.35;
      }

      // Hold their depth layer. Weak enough and they simply swim away and the
      // water empties; animals really do hold a depth, so this is not a cheat.
      dvy += Math.max(-3, Math.min(3, (c.home - c.y) * W_HOME));

      // Flee straight away from the probe, hard.
      if (c.flee > 0.01 && distP > 1e-4) {
        const esc = spec.topSpeed * c.flee;
        dvx += (dxp / distP) * esc;
        dvy += (dyp / distP) * esc;
      }

      // ── Integrate ──────────────────────────────────────────────────────────
      // Accelerate toward the desired velocity, capped. Nothing snaps.
      const accel = spec.accel * (1 + c.flee * 2);
      let ax = (dvx - c.vx) * accel * 0.5;
      let ay = (dvy - c.vy) * accel * 0.5;

      // Quadratic drag, and the current carries them like everything else.
      const cur = currentAt(c.y, t) * (c.kind === 'submersible' ? 0.2 : 0.8);
      const relX = c.vx - cur;
      ax -= spec.drag * relX * Math.abs(relX);
      ay -= spec.drag * c.vy * Math.abs(c.vy);

      c.vx += ax * dt;
      c.vy += ay * dt;

      const speed = Math.hypot(c.vx, c.vy);
      const ceiling = spec.topSpeed * (1 + c.flee);
      if (speed > ceiling) {
        c.vx = (c.vx / speed) * ceiling;
        c.vy = (c.vy / speed) * ceiling;
      }

      c.x += c.vx * dt;
      c.y += c.vy * dt;
      if (c.y < 0.5) {
        c.y = 0.5;
        c.vy = Math.abs(c.vy) * 0.3;
      }

      // ── Facing and animation ───────────────────────────────────────────────
      // Turn toward travel at a finite rate, so nothing pivots instantly.
      const fixedFacing =
        c.kind === 'crab' || (c.kind === 'oddity' && c.variant === 'cyclist');
      if (speed > 0.05 && !fixedFacing) {
        const want = Math.atan2(c.vy, c.vx);
        let delta = want - c.heading;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        const turnRate = c.kind === 'robofish' ? 5 : c.kind === 'submersible' ? 0.5 : 3.2;
        c.heading += Math.max(-turnRate * dt, Math.min(turnRate * dt, delta));
      }
      // Tail beat frequency follows swim speed. Same number, same motion.
      c.phase += dt * (2 + (speed / Math.max(0.1, spec.cruise)) * 5);
      c.glow += dt;
    }
  }

  /** Clear and re-seed around a depth, for a teleport. */
  reset() {
    this.list.length = 0;
    this.spawnDebt = 0;
  }
}
