/**
 * Scoring. Runs on the server only.
 *
 * Multiple choice: 100 for a correct answer, plus up to 50 speed bonus that
 * decays linearly across the 20 second timer.
 * Deep dive: 50 / 100 / 200 / 300 by rarity tier, 0 for an unlisted answer.
 */

import type { Rarity } from './types';

export const MC_TIME_LIMIT_SEC = 20;
export const DEEP_TIME_LIMIT_SEC = 45;

export const MC_BASE_POINTS = 100;
export const MC_MAX_SPEED_BONUS = 50;

export const RARITY_POINTS: Record<Rarity, number> = {
  common: 50,
  uncommon: 100,
  rare: 200,
  gem: 300,
};

export const RARITY_LABEL: Record<Rarity, string> = {
  common: 'Common',
  uncommon: 'Uncommon',
  rare: 'Rare',
  gem: 'Gem',
};

/** Theoretical maximum for a 5 MC + 2 deep dive week. */
export const MAX_WEEK_SCORE =
  5 * (MC_BASE_POINTS + MC_MAX_SPEED_BONUS) + 2 * RARITY_POINTS.gem;

/**
 * Speed bonus for a multiple choice answer.
 * `elapsedSec` is the server-observed time since the question was issued,
 * clamped so neither a slow network nor a lying client can change the result.
 */
export function speedBonus(elapsedSec: number): number {
  const t = Math.min(Math.max(elapsedSec, 0), MC_TIME_LIMIT_SEC);
  const fraction = 1 - t / MC_TIME_LIMIT_SEC;
  return Math.round(MC_MAX_SPEED_BONUS * fraction);
}
