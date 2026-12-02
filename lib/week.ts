/**
 * Week rollover.
 *
 * A Deep Tier week starts every Monday at 00:00 Singapore time (UTC+8) and runs
 * for exactly seven days. Singapore does not observe daylight saving and has had
 * a fixed +08:00 offset since 1982, so a constant offset is correct here and we
 * do not need a timezone database.
 */

export const SGT_OFFSET_MINUTES = 8 * 60;
const MS_PER_DAY = 86_400_000;
const MS_PER_WEEK = 7 * MS_PER_DAY;

/** Parse a `YYYY-MM-DD` date, interpreted as 00:00 Singapore time, to a UTC epoch. */
export function sgtMidnightToUtcMs(isoDate: string): number {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) throw new Error(`Invalid season start date: ${isoDate}`);
  return Date.UTC(y, m - 1, d, 0, 0, 0) - SGT_OFFSET_MINUTES * 60_000;
}

/**
 * The Monday-00:00-SGT instant at or before `seasonStartSgt`, used as the anchor
 * for week 1. If the configured date is not a Monday we snap backwards to one so
 * that rollover always lands on a Monday.
 */
export function seasonAnchorUtcMs(seasonStartSgt: string): number {
  const raw = sgtMidnightToUtcMs(seasonStartSgt);
  // Day of week in SGT terms: shift into SGT, then read the UTC weekday.
  const sgt = new Date(raw + SGT_OFFSET_MINUTES * 60_000);
  const dow = sgt.getUTCDay(); // 0 = Sunday, 1 = Monday
  const daysSinceMonday = (dow + 6) % 7;
  return raw - daysSinceMonday * MS_PER_DAY;
}

/** Which week number is live at `nowMs`. Week 1 is the first week of the season. */
export function weekNumberAt(seasonStartSgt: string, nowMs: number = Date.now()): number {
  const anchor = seasonAnchorUtcMs(seasonStartSgt);
  if (nowMs < anchor) return 1;
  return Math.floor((nowMs - anchor) / MS_PER_WEEK) + 1;
}

/** UTC epoch range `[start, end)` for a given week number. */
export function weekRangeUtcMs(seasonStartSgt: string, week: number): { start: number; end: number } {
  const anchor = seasonAnchorUtcMs(seasonStartSgt);
  const start = anchor + (week - 1) * MS_PER_WEEK;
  return { start, end: start + MS_PER_WEEK };
}

/** Milliseconds until the next Monday 00:00 SGT. */
export function msUntilRollover(seasonStartSgt: string, nowMs: number = Date.now()): number {
  const week = weekNumberAt(seasonStartSgt, nowMs);
  return Math.max(0, weekRangeUtcMs(seasonStartSgt, week).end - nowMs);
}

/** Human label for a week, e.g. "24 Nov – 1 Dec". Rendered in Singapore time. */
export function weekDateLabel(seasonStartSgt: string, week: number): string {
  const { start, end } = weekRangeUtcMs(seasonStartSgt, week);
  const fmt = (ms: number) =>
    new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      timeZone: 'Asia/Singapore',
    }).format(new Date(ms));
  return `${fmt(start)} – ${fmt(end - 1)}`;
}
