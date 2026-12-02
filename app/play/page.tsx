import { Suspense } from 'react';
import PlayClient from '@/components/PlayClient';
import { SEABED_DEPTH, TIERS } from '@/lib/content';

export const dynamic = 'force-dynamic';

export default function PlayPage() {
  return (
    <Suspense fallback={<div className="p-6 text-acc-gray">Lowering the probe…</div>}>
      <PlayClient tiers={TIERS} seabed={SEABED_DEPTH} />
    </Suspense>
  );
}
