'use client';

/**
 * Picks the descent renderer.
 *
 * Normally that is the simulated canvas scene. If the viewer asks for reduced
 * motion we give them a calm, static depth column instead — same depth, same
 * tiers, same information, no camera movement and no particles. Reduced motion
 * must never mean less information.
 */

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import type { Tier } from '@/lib/types';
import type { Insets, ScoreEvent } from './DescentScene';
import type { World } from '@/lib/physics/world';

const DescentScene = dynamic(() => import('./DescentScene'), { ssr: false });

export type { Insets, ScoreEvent };

interface Props {
  tiers: Tier[];
  seabed: number;
  targetDepth: number;
  scoreEvent: ScoreEvent | null;
  insets?: Insets;
  onWorldReady?: (world: World) => void;
  onEvent?: (type: 'tier' | 'seabed' | 'creak', strength: number) => void;
}

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(mq.matches);
    update();
    mq.addEventListener('change', update);
    return () => mq.removeEventListener('change', update);
  }, []);
  return reduced;
}

function tierAt(tiers: Tier[], depth: number): Tier {
  let current = tiers[0];
  for (const t of tiers) if (depth >= t.depth) current = t;
  return current;
}

function ReducedDescent({ tiers, seabed, targetDepth }: Props) {
  const depth = Math.min(targetDepth, seabed);
  const tier = tierAt(tiers, depth);
  const pct = (depth / seabed) * 100;

  return (
    <div className="absolute inset-0 overflow-hidden bg-acc-black">
      <div
        className="absolute inset-0"
        style={{ background: 'linear-gradient(to bottom, #103038 0%, #071824 45%, #02050b 100%)' }}
      />
      <div className="absolute inset-0 flex">
        <div className="relative ml-6 w-px bg-line-strong sm:ml-10">
          {tiers.map((t) => (
            <div
              key={t.name}
              className="absolute left-0 w-[60vw] max-w-[22rem] border-t border-acc-purple-light/35"
              style={{ top: `${(t.depth / seabed) * 100}%` }}
            >
              <div className="pt-1 pl-3">
                <div className="text-xs font-semibold text-acc-purple-light">{t.name}</div>
                <div className="text-[0.7rem] text-acc-gray">{t.label}</div>
              </div>
            </div>
          ))}
          <div
            className="absolute -left-[7px] h-[14px] w-[14px] border border-acc-white bg-acc-purple transition-[top] duration-700 ease-out"
            style={{ top: `calc(${pct}% - 7px)` }}
          />
        </div>
      </div>

      <div className="pointer-events-none absolute top-0 right-0 p-4 sm:p-5">
        <div className="border-l-[3px] border-acc-purple bg-acc-black/70 px-3 py-2">
          <div className="eyebrow">Depth</div>
          <div className="flex items-baseline gap-1">
            <span className="num text-[2rem] leading-none font-bold">{depth.toFixed(1)}</span>
            <span className="num text-sm text-acc-gray">m</span>
          </div>
          <div className="mt-1 text-xs font-semibold text-acc-purple-light">{tier.name}</div>
        </div>
      </div>
    </div>
  );
}

export default function Descent(props: Props) {
  const reduced = usePrefersReducedMotion();
  return reduced ? <ReducedDescent {...props} /> : <DescentScene {...props} />;
}
