import Link from 'next/link';
import { Suspense } from 'react';
import Leaderboards from '@/components/Leaderboards';
import { SEASON_START_SGT, availableWeeks, currentWeek, weekTitle } from '@/lib/content';
import { weekDateLabel } from '@/lib/week';

export const dynamic = 'force-dynamic';

export default function LeaderboardPage() {
  const live = currentWeek();
  const weeks = availableWeeks()
    .filter((w) => w <= live)
    .map((w) => ({ week: w, title: weekTitle(w), dates: weekDateLabel(SEASON_START_SGT, w) }));

  return (
    <main className="min-h-dvh bg-acc-black">
      <div
        className="pointer-events-none fixed inset-0"
        style={{
          background:
            'radial-gradient(ellipse 70% 45% at 85% 0%, rgba(117,0,192,0.14) 0%, transparent 60%)',
        }}
      />
      <div className="relative mx-auto max-w-5xl px-5 py-10 sm:px-8 sm:py-14">
        <div className="reveal mb-2 flex items-center gap-4">
          <Link href="/" className="eyebrow hover:text-acc-white">
            ← Deep tier
          </Link>
        </div>
        <h1 className="reveal reveal-1 mb-4 text-[clamp(2rem,5vw,3rem)] leading-tight font-bold">
          Leaderboards
        </h1>
        <div className="accent-line mb-8 h-[3px] w-20 bg-acc-purple" />

        <Suspense fallback={<p className="text-acc-gray">Reading the logs…</p>}>
          <Leaderboards weeks={weeks} liveWeek={live} />
        </Suspense>
      </div>
    </main>
  );
}
