/**
 * Particles. Bubbles from the thruster and marine snow in the water column.
 *
 * Both are simulated, not keyframed. A bubble leaves the nozzle carrying the
 * hull's velocity, then rises under its own buoyancy against quadratic drag and
 * is pushed sideways by the same current field the probe feels. Marine snow
 * sinks slowly and drifts with the current; the apparent speed of it streaming
 * past comes from the probe's actual velocity, nothing else.
 */

import * as C from './constants';
import { currentAt } from './probe';

export interface Bubble {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  life: number;
  maxLife: number;
  wobble: number;
  seed: number;
}

export interface Snow {
  x: number;
  y: number;
  vy: number;
  r: number;
  layer: number;
  seed: number;
}

/** Small deterministic RNG so the scene looks the same on every machine. */
export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class ParticleSystem {
  bubbles: Bubble[] = [];
  snow: Snow[] = [];
  private rand = mulberry32(0x5eed);
  private spawnDebt = 0;

  constructor(seedDepth: number) {
    for (let i = 0; i < C.MAX_SNOW; i++) {
      this.snow.push(this.makeSnow(seedDepth + (this.rand() - 0.5) * 120));
    }
  }

  private makeSnow(y: number): Snow {
    const layer = this.rand();
    return {
      x: (this.rand() - 0.5) * 60,
      y,
      vy: 0.12 + this.rand() * 0.38,
      r: 0.014 + layer * 0.055,
      layer,
      seed: this.rand() * 1000,
    };
  }

  /**
   * Emit from the thruster nozzle. `rate` is bubbles per second, driven by the
   * throttle. Bubbles inherit part of the hull velocity, which is why the plume
   * trails behind during a fast descent instead of hanging under the nozzle.
   */
  emit(
    dt: number,
    rate: number,
    nozzleX: number,
    nozzleY: number,
    hullVx: number,
    hullVy: number,
  ) {
    this.spawnDebt += rate * dt;
    while (this.spawnDebt >= 1) {
      this.spawnDebt -= 1;
      if (this.bubbles.length >= C.MAX_BUBBLES) this.bubbles.shift();
      const r = 0.012 + this.rand() * 0.055;
      this.bubbles.push({
        x: nozzleX + (this.rand() - 0.5) * 0.22,
        y: nozzleY + (this.rand() - 0.5) * 0.12,
        vx: hullVx * 0.5 + (this.rand() - 0.5) * 1.4,
        vy: hullVy * 0.45 - (1.2 + this.rand() * 2.6),
        r,
        life: 0,
        maxLife: 2.2 + this.rand() * 2.8,
        wobble: this.rand() * Math.PI * 2,
        seed: this.rand() * 1000,
      });
    }
  }

  /** A one-off puff, for contact with the seabed or a tier boundary. */
  burst(x: number, y: number, strength: number) {
    const n = Math.round(6 + strength * 26);
    for (let i = 0; i < n; i++) {
      if (this.bubbles.length >= C.MAX_BUBBLES) this.bubbles.shift();
      const ang = this.rand() * Math.PI * 2;
      const spd = 1 + this.rand() * 6 * strength;
      this.bubbles.push({
        x: x + (this.rand() - 0.5) * 0.8,
        y: y + (this.rand() - 0.5) * 0.4,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd * 0.6 - 1,
        r: 0.02 + this.rand() * 0.07,
        life: 0,
        maxLife: 1.6 + this.rand() * 2.4,
        wobble: this.rand() * Math.PI * 2,
        seed: this.rand() * 1000,
      });
    }
  }

  step(dt: number, t: number, cameraY: number, bandM = 70) {
    // Bubbles.
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.life += dt;
      if (b.life > b.maxLife) {
        this.bubbles.splice(i, 1);
        continue;
      }
      const cur = currentAt(b.y, t);
      const relX = b.vx - cur;
      // Bigger bubbles rise faster and are dragged less, as they do.
      const buoy = C.BUBBLE_BUOYANCY * (0.6 + b.r * 9);
      const kd = C.BUBBLE_DRAG / Math.max(0.015, b.r * 8);
      b.vx += (-kd * relX * Math.abs(relX)) * dt;
      b.vy += (-buoy - kd * b.vy * Math.abs(b.vy)) * dt;
      // Path wobble: a rising bubble does not go straight up.
      b.wobble += dt * (3.4 + b.seed * 0.004);
      b.x += (b.vx + Math.sin(b.wobble) * 0.42) * dt;
      b.y += b.vy * dt;
      // Expansion as pressure drops on the way up.
      b.r *= 1 + 0.06 * dt;
      if (b.y < 0) {
        this.bubbles.splice(i, 1);
      }
    }

    // Marine snow: recycled around the camera so the band is always populated.
    for (const s of this.snow) {
      const cur = currentAt(s.y, t);
      s.x += cur * (0.3 + s.layer) * dt;
      s.y += s.vy * dt;
      // Recycle around the camera so the visible band is always populated and
      // we never pay for particles outside it.
      const spread = bandM * 0.9;
      if (s.y < cameraY - bandM) {
        s.y = cameraY + bandM * (0.6 + this.rand() * 0.4);
        s.x = (this.rand() - 0.5) * spread;
      } else if (s.y > cameraY + bandM) {
        s.y = cameraY - bandM * (0.6 + this.rand() * 0.4);
        s.x = (this.rand() - 0.5) * spread;
      }
      if (Math.abs(s.x) > spread) s.x = -Math.sign(s.x) * spread;
    }
  }

  reseed(cameraY: number) {
    this.bubbles.length = 0;
    for (const s of this.snow) {
      s.y = cameraY + (this.rand() - 0.5) * 140;
      s.x = (this.rand() - 0.5) * 60;
    }
  }
}
