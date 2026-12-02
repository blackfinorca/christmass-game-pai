'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import Game from './Game';
import { loadPlayer, type Player } from '@/lib/client';
import type { Tier } from '@/lib/types';

export default function PlayClient({ tiers, seabed }: { tiers: Tier[]; seabed: number }) {
  const router = useRouter();
  const params = useSearchParams();
  const [player, setPlayer] = useState<Player | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    const p = loadPlayer();
    if (!p) router.replace('/');
    else setPlayer(p);
    setChecked(true);
  }, [router]);

  if (!checked || !player) {
    return <div className="p-6 text-acc-gray">Lowering the probe…</div>;
  }

  const week = Number(params.get('week'));
  const mode = params.get('mode') === 'practice' ? 'practice' : 'scored';
  // The physics tuning panel is opt-in through the URL, so it can never appear
  // in front of an audience by accident.
  const tune = params.get('tune') === '1';

  return (
    <Game
      player={player}
      tiers={tiers}
      seabed={seabed}
      week={Number.isFinite(week) && week > 0 ? week : 1}
      mode={mode}
      tune={tune}
    />
  );
}
