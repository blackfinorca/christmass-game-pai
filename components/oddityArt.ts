/**
 * The things that have no business being down here.
 *
 * Drawn to the same rules as everything else — grey fills, outlines lifting
 * toward white, purple only where something should catch the eye — so they read
 * as part of the world rather than as stickers pasted onto it. The joke is that
 * they are rendered perfectly seriously.
 */

import type { Creature } from '@/lib/physics/creatures';

function shade(lit: number, base: number): string {
  const v = Math.round(base + lit * 70);
  return `rgb(${v},${v + 4},${v + 8})`;
}

export function drawOddity(
  ctx: CanvasRenderingContext2D,
  c: Creature,
  L: number,
  lit: number,
) {
  const body = shade(lit, 112);
  const line = `rgba(255,255,255,${0.5 + lit * 0.4})`;
  ctx.strokeStyle = line;
  ctx.lineCap = 'round';

  switch (c.variant) {
    case 'cyclist':
      drawCyclist(ctx, c, L, lit, body, line);
      break;
    case 'trolley':
      drawTrolley(ctx, L, lit, line);
      break;
    case 'duck':
      drawDuck(ctx, L, lit, line);
      break;
    case 'cone':
      drawCone(ctx, L, lit, line);
      break;
    case 'bottle':
      drawBottle(ctx, L, lit, line);
      break;
    default:
      drawChair(ctx, L, body, line);
      break;
  }
  ctx.lineCap = 'butt';
}

/**
 * Still pedalling. Cadence comes from the same phase that drives every tail in
 * the scene, so he pedals faster when he is actually moving faster — and the
 * cranks are half a turn apart, because they have to be.
 */
function drawCyclist(
  ctx: CanvasRenderingContext2D,
  c: Creature,
  L: number,
  lit: number,
  body: string,
  line: string,
) {
  const crank = c.phase * 0.9;
  const wheelR = L * 0.2;
  const hubY = L * 0.2;
  ctx.strokeStyle = line;
  ctx.lineWidth = Math.max(1, L * 0.022);

  for (const wx of [-L * 0.26, L * 0.26]) {
    ctx.beginPath();
    ctx.arc(wx, hubY, wheelR, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const a = crank + (i / 4) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(wx, hubY);
      ctx.lineTo(wx + Math.cos(a) * wheelR, hubY + Math.sin(a) * wheelR);
      ctx.stroke();
    }
  }

  // Frame.
  ctx.beginPath();
  ctx.moveTo(-L * 0.26, hubY);
  ctx.lineTo(-L * 0.02, hubY);
  ctx.lineTo(L * 0.12, -L * 0.1);
  ctx.lineTo(-L * 0.14, -L * 0.08);
  ctx.closePath();
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(L * 0.26, hubY);
  ctx.lineTo(L * 0.12, -L * 0.1);
  ctx.moveTo(-L * 0.02, hubY);
  ctx.lineTo(-L * 0.14, -L * 0.08);
  ctx.moveTo(L * 0.12, -L * 0.1);
  ctx.lineTo(L * 0.23, -L * 0.15);
  ctx.stroke();

  // Cranks.
  for (const off of [0, Math.PI]) {
    const a = crank + off;
    ctx.beginPath();
    ctx.moveTo(-L * 0.02, hubY);
    ctx.lineTo(-L * 0.02 + Math.cos(a) * L * 0.09, hubY + Math.sin(a) * L * 0.09);
    ctx.stroke();
  }

  // Rider, on the drops.
  const hipX = -L * 0.13;
  const hipY = -L * 0.11;
  ctx.lineWidth = Math.max(1.2, L * 0.038);
  ctx.beginPath();
  ctx.moveTo(hipX, hipY);
  ctx.lineTo(L * 0.17, -L * 0.21);
  ctx.stroke();
  for (const off of [0, Math.PI]) {
    const a = crank + off;
    const px = -L * 0.02 + Math.cos(a) * L * 0.09;
    const py = hubY + Math.sin(a) * L * 0.09;
    ctx.beginPath();
    ctx.moveTo(hipX, hipY);
    ctx.lineTo((hipX + px) / 2 + L * 0.05, (hipY + py) / 2);
    ctx.lineTo(px, py);
    ctx.stroke();
  }

  // Head and helmet. The helmet is the one purple thing on him.
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(L * 0.22, -L * 0.27, L * 0.07, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#a100ff';
  ctx.fillRect(L * 0.16, -L * 0.35, L * 0.12, L * 0.04);
}

function drawTrolley(ctx: CanvasRenderingContext2D, L: number, lit: number, line: string) {
  ctx.lineWidth = Math.max(1, L * 0.03);
  ctx.fillStyle = `rgba(150,156,164,${0.22 + lit * 0.28})`;
  ctx.beginPath();
  ctx.moveTo(-L * 0.3, -L * 0.22);
  ctx.lineTo(L * 0.34, -L * 0.26);
  ctx.lineTo(L * 0.28, L * 0.14);
  ctx.lineTo(-L * 0.26, L * 0.14);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  for (let i = 1; i < 4; i++) {
    const x = -L * 0.3 + (i / 4) * L * 0.64;
    ctx.beginPath();
    ctx.moveTo(x, -L * 0.24);
    ctx.lineTo(x - L * 0.02, L * 0.14);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(L * 0.34, -L * 0.26);
  ctx.lineTo(L * 0.43, -L * 0.4);
  ctx.stroke();
  ctx.strokeStyle = line;
  for (const wx of [-L * 0.2, L * 0.22]) {
    ctx.beginPath();
    ctx.arc(wx, L * 0.22, L * 0.06, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawDuck(ctx: CanvasRenderingContext2D, L: number, lit: number, line: string) {
  ctx.fillStyle = shade(lit, 150);
  ctx.strokeStyle = line;
  ctx.beginPath();
  ctx.moveTo(-L * 0.3, L * 0.08);
  ctx.quadraticCurveTo(-L * 0.36, -L * 0.18, -L * 0.05, -L * 0.2);
  ctx.quadraticCurveTo(L * 0.26, -L * 0.22, L * 0.3, L * 0.02);
  ctx.quadraticCurveTo(L * 0.1, L * 0.2, -L * 0.3, L * 0.08);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(L * 0.24, -L * 0.26, L * 0.14, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#c16b02';
  ctx.fillRect(L * 0.34, -L * 0.29, L * 0.12, L * 0.06);
  ctx.fillStyle = '#0d0d0d';
  ctx.fillRect(L * 0.26, -L * 0.31, L * 0.035, L * 0.035);
}

function drawCone(ctx: CanvasRenderingContext2D, L: number, lit: number, line: string) {
  ctx.fillStyle = shade(lit, 128);
  ctx.strokeStyle = line;
  ctx.beginPath();
  ctx.moveTo(0, -L * 0.42);
  ctx.lineTo(L * 0.2, L * 0.22);
  ctx.lineTo(-L * 0.2, L * 0.22);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = shade(lit, 96);
  ctx.fillRect(-L * 0.3, L * 0.22, L * 0.6, L * 0.1);
  ctx.strokeRect(-L * 0.3, L * 0.22, L * 0.6, L * 0.1);
  ctx.fillStyle = `rgba(241,241,239,${0.45 + lit * 0.4})`;
  ctx.fillRect(-L * 0.11, -L * 0.15, L * 0.22, L * 0.08);
}

function drawBottle(ctx: CanvasRenderingContext2D, L: number, lit: number, line: string) {
  ctx.fillStyle = `rgba(150,170,165,${0.26 + lit * 0.3})`;
  ctx.strokeStyle = line;
  ctx.beginPath();
  ctx.moveTo(-L * 0.3, -L * 0.12);
  ctx.lineTo(L * 0.1, -L * 0.12);
  ctx.lineTo(L * 0.3, -L * 0.05);
  ctx.lineTo(L * 0.3, L * 0.05);
  ctx.lineTo(L * 0.1, L * 0.12);
  ctx.lineTo(-L * 0.3, L * 0.12);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  // The message, which is the only reason to draw a bottle.
  ctx.fillStyle = `rgba(241,241,239,${0.55 + lit * 0.3})`;
  ctx.fillRect(-L * 0.18, -L * 0.07, L * 0.16, L * 0.14);
}

function drawChair(ctx: CanvasRenderingContext2D, L: number, body: string, line: string) {
  ctx.fillStyle = body;
  ctx.strokeStyle = line;
  ctx.fillRect(-L * 0.22, -L * 0.06, L * 0.44, L * 0.1);
  ctx.strokeRect(-L * 0.22, -L * 0.06, L * 0.44, L * 0.1);
  ctx.fillRect(-L * 0.27, -L * 0.42, L * 0.1, L * 0.38);
  ctx.strokeRect(-L * 0.27, -L * 0.42, L * 0.1, L * 0.38);
  ctx.lineWidth = Math.max(1, L * 0.028);
  ctx.beginPath();
  ctx.moveTo(0, L * 0.04);
  ctx.lineTo(0, L * 0.24);
  ctx.stroke();
  for (const a of [-0.95, -0.32, 0.32, 0.95]) {
    ctx.beginPath();
    ctx.moveTo(0, L * 0.24);
    ctx.lineTo(Math.sin(a) * L * 0.21, L * 0.3);
    ctx.stroke();
  }
}
