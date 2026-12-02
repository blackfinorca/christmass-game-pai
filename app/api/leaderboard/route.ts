import { json } from '@/lib/api';
import { MIN_ACTIVE_PLAYERS, currentWeek, depthForScore, marketName } from '@/lib/content';
import { getStore } from '@/lib/db';
import { LIMITS, clientKey, rateLimit } from '@/lib/ratelimit';
import { fail } from '@/lib/api';

export const dynamic = 'force-dynamic';

const LIMIT = 50;

export async function GET(req: Request) {
  const limit = rateLimit(clientKey(req, 'read'), LIMITS.read);
  if (!limit.ok) return fail('Too many requests.', 429, { retryAfterSec: limit.retryAfterSec });

  const url = new URL(req.url);
  const requested = Number(url.searchParams.get('week'));
  const week = Number.isFinite(requested) && requested > 0 ? requested : currentWeek();

  const store = await getStore();
  const [weekly, allTime, marketWeek, marketAll] = await Promise.all([
    store.weeklyIndividuals(week, LIMIT),
    store.allTimeIndividuals(LIMIT),
    store.marketAggregates(week),
    store.marketAggregates(null),
  ]);

  const shapeIndividuals = (rows: Awaited<ReturnType<typeof store.weeklyIndividuals>>) =>
    rows.map((r, i) => ({
      rank: i + 1,
      name: r.displayName,
      marketId: r.marketId,
      marketName: marketName(r.marketId),
      score: r.score,
      depth: Math.round(depthForScore(r.score) * 10) / 10,
      week: r.week,
    }));

  const shapeMarkets = (rows: Awaited<ReturnType<typeof store.marketAggregates>>) =>
    rows
      .filter((m) => m.players >= MIN_ACTIVE_PLAYERS)
      .map((m) => ({
        marketId: m.marketId,
        marketName: marketName(m.marketId),
        players: m.players,
        totalScore: m.totalScore,
        averageScore: Math.round((m.totalScore / Math.max(1, m.players)) * 10) / 10,
      }))
      .sort((a, b) => b.averageScore - a.averageScore || b.players - a.players)
      .map((m, i) => ({ ...m, rank: i + 1 }));

  return json({
    week,
    individualsWeek: shapeIndividuals(weekly),
    individualsAllTime: shapeIndividuals(allTime),
    marketsWeek: shapeMarkets(marketWeek),
    marketsAllTime: shapeMarkets(marketAll),
    updatedAt: Date.now(),
  });
}
