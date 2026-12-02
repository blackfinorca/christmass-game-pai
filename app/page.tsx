import Lobby from '@/components/Lobby';
import {
  MARKETS,
  SEABED_DEPTH,
  SEASON_START_SGT,
  TIERS,
  availableWeeks,
  currentWeek,
  weekTitle,
} from '@/lib/content';
import { MAX_WEEK_SCORE } from '@/lib/scoring';
import { msUntilRollover, weekDateLabel } from '@/lib/week';

export const dynamic = 'force-dynamic';

export default function HomePage() {
  const live = currentWeek();
  const weeks = availableWeeks()
    .filter((w) => w <= live)
    .map((w) => ({
      week: w,
      title: weekTitle(w),
      dates: weekDateLabel(SEASON_START_SGT, w),
      live: w === live,
    }));

  return (
    <Lobby
      markets={MARKETS}
      tiers={TIERS}
      seabed={SEABED_DEPTH}
      weeks={weeks}
      liveWeek={live}
      liveWeekTitle={weekTitle(live)}
      maxScore={MAX_WEEK_SCORE}
      msUntilRollover={msUntilRollover(SEASON_START_SGT)}
    />
  );
}
