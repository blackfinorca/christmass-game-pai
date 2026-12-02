/**
 * The tether: a Verlet rope hanging from the winch down to the probe.
 *
 * Position-based Verlet with Gauss-Seidel distance constraints. The rope has no
 * keyframes — it follows because its nodes are integrated against the same
 * current field the probe feels, then pulled back onto their rest lengths. Pin
 * the bottom node to the hull and the whole cable inherits the hull's motion,
 * which is where the trailing whip comes from.
 */

import * as C from './constants';
import { currentAt } from './probe';

export interface TetherNode {
  x: number;
  y: number;
  px: number;
  py: number;
}

export class Tether {
  nodes: TetherNode[] = [];
  /** Total visible cable length in metres. */
  readonly span = (C.TETHER_NODES - 1) * C.TETHER_SEGMENT_LENGTH;

  constructor(attachX: number, attachY: number) {
    for (let i = 0; i < C.TETHER_NODES; i++) {
      const y = attachY - i * C.TETHER_SEGMENT_LENGTH;
      this.nodes.push({ x: attachX, y, px: attachX, py: y });
    }
  }

  /** Re-seat the whole rope above a point, used when the probe teleports. */
  reset(attachX: number, attachY: number) {
    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      n.x = n.px = attachX;
      n.y = n.py = attachY - i * C.TETHER_SEGMENT_LENGTH;
    }
  }

  /**
   * One fixed step. `attachX/attachY` is the probe's cable gland; the far end is
   * pinned to where the cable disappears into the gloom, offset by the current
   * at that depth so the whole rope leans with the water.
   */
  step(dt: number, t: number, attachX: number, attachY: number) {
    const last = this.nodes.length - 1;
    const dt2 = dt * dt;

    for (let i = 0; i < this.nodes.length; i++) {
      const n = this.nodes[i];
      if (i === 0 || i === last) continue;

      const vx = (n.x - n.px) * C.TETHER_DAMPING;
      const vy = (n.y - n.py) * C.TETHER_DAMPING;

      // Drag against the local current, quadratic in relative speed.
      const cur = currentAt(n.y, t);
      const relX = vx / dt - cur;
      const relY = vy / dt;
      const ax = -C.TETHER_DRAG * relX * Math.abs(relX);
      const ay = C.TETHER_SINK - C.TETHER_DRAG * relY * Math.abs(relY);

      n.px = n.x;
      n.py = n.y;
      n.x += vx + ax * dt2;
      n.y += vy + ay * dt2;
    }

    // Pins.
    this.nodes[0].x = attachX;
    this.nodes[0].y = attachY;
    const topY = attachY - this.span;
    this.nodes[last].x = currentAt(topY, t) * 2.4;
    this.nodes[last].y = topY;

    // Relaxation. Each pass pulls every segment back onto its rest length; the
    // pinned ends are immovable, so tension propagates along the rope.
    for (let k = 0; k < C.TETHER_ITERATIONS; k++) {
      for (let i = 0; i < last; i++) {
        const a = this.nodes[i];
        const b = this.nodes[i + 1];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy) || 1e-6;
        const diff = (dist - C.TETHER_SEGMENT_LENGTH) / dist;
        const aFixed = i === 0;
        const bFixed = i + 1 === last;
        if (aFixed && bFixed) continue;
        const share = aFixed || bFixed ? 1 : 0.5;
        if (!aFixed) {
          a.x += dx * diff * share;
          a.y += dy * diff * share;
        }
        if (!bFixed) {
          b.x -= dx * diff * share;
          b.y -= dy * diff * share;
        }
      }
    }
  }
}
