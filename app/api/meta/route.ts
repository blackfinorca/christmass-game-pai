import { json } from '@/lib/api';
import {
  MARKETS,
  METRES_PER_POINT,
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

export async function GET() {
  const week = currentWeek();
  const weeks = availableWeeks().map((w) => ({
    week: w,
    title: weekTitle(w),
    dates: weekDateLabel(SEASON_START_SGT, w),
    live: w === week,
    playable: w <= week,
  }));

  return json({
    currentWeek: week,
    currentWeekTitle: weekTitle(week),
    weeks,
    markets: MARKETS,
    tiers: TIERS,
    metresPerPoint: METRES_PER_POINT,
    seabedDepth: SEABED_DEPTH,
    maxWeekScore: MAX_WEEK_SCORE,
    msUntilRollover: msUntilRollover(SEASON_START_SGT),
  });
}
