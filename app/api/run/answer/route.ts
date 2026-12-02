import { fail, json } from '@/lib/api';
import { depthForScore, marketName, questionsForWeek, revealAnswer, tierAtDepth, toPublic } from '@/lib/content';
import { getStore } from '@/lib/db';
import type { StoredAnswer } from '@/lib/db/types';
import { matchAnswer } from '@/lib/fuzzy';
import { LIMITS, clientKey, rateLimit } from '@/lib/ratelimit';
import {
  DEEP_TIME_LIMIT_SEC,
  MC_BASE_POINTS,
  MC_TIME_LIMIT_SEC,
  RARITY_POINTS,
  speedBonus,
} from '@/lib/scoring';
import type { Rarity } from '@/lib/types';

export const dynamic = 'force-dynamic';

/** Allowance for the round trip so a slow phone is not punished on the speed bonus. */
const NETWORK_GRACE_SEC = 0.35;

export async function POST(req: Request) {
  const limit = rateLimit(clientKey(req, 'answer'), LIMITS.answer);
  if (!limit.ok) return fail('Slow down a moment.', 429, { retryAfterSec: limit.retryAfterSec });

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return fail('Malformed request body.');
  }

  const runId = typeof body.runId === 'string' ? body.runId : '';
  const token = typeof body.token === 'string' ? body.token : '';
  if (!runId || !token) return fail('Missing run credentials.', 401);

  const store = await getStore();
  const run = await store.getRun(runId);
  if (!run) return fail('Round not found.', 404);
  if (run.token !== token) return fail('Round credentials do not match.', 403);
  if (run.status !== 'active') return fail('This round is already finished.', 409);

  const questions = questionsForWeek(run.week);
  const q = questions[run.cursor];
  if (!q) return fail('No question at that position.', 409);

  const now = Date.now();
  const timeLimit = q.type === 'mc' ? MC_TIME_LIMIT_SEC : DEEP_TIME_LIMIT_SEC;
  // Time is measured on the server from when the question was issued. The client
  // cannot shorten it; the grace only ever helps, and it is capped at the limit.
  const elapsedSec = Math.min(
    Math.max((now - run.issuedAt) / 1000 - NETWORK_GRACE_SEC, 0),
    timeLimit,
  );
  const timedOut = (now - run.issuedAt) / 1000 > timeLimit + 2;

  let correct = false;
  let basePoints = 0;
  let bonus = 0;
  let rarity: Rarity | null = null;
  let matchedAnswer: string | null = null;
  let given = '';

  if (q.type === 'mc') {
    const choice = Number(body.answer);
    given = Number.isInteger(choice) && choice >= 0 && choice < q.options.length ? q.options[choice] : '';
    correct = !timedOut && Number.isInteger(choice) && choice === q.answerIndex;
    if (correct) {
      basePoints = MC_BASE_POINTS;
      bonus = speedBonus(elapsedSec);
    }
  } else {
    const raw = typeof body.answer === 'string' ? body.answer.slice(0, 120) : '';
    given = raw.trim();
    const match = timedOut || !given ? null : matchAnswer(given, q.acceptedAnswers);
    if (match) {
      correct = true;
      rarity = match.rarity;
      matchedAnswer = match.answer;
      basePoints = RARITY_POINTS[match.rarity];
    }
  }

  const points = basePoints + bonus;

  const stored: StoredAnswer = {
    questionId: q.id,
    given,
    correct,
    points,
    rarity,
    elapsedSec: Math.round(elapsedSec * 100) / 100,
  };

  run.answers.push(stored);
  run.score += points;
  run.depth = depthForScore(run.score);
  run.cursor += 1;
  run.issuedAt = now;

  const done = run.cursor >= questions.length;
  if (done) {
    run.status = 'finished';
    run.finishedAt = now;
  }

  await store.saveRun(run);

  const next = done ? null : toPublic(questions[run.cursor]);

  let summary = null;
  if (done) {
    const ranking =
      run.mode === 'scored'
        ? await store.rankForScore(run.week, run.score)
        : { rank: 0, total: 0 };
    summary = {
      runId: run.id,
      name: run.displayName,
      marketId: run.marketId,
      marketName: marketName(run.marketId),
      week: run.week,
      mode: run.mode,
      score: run.score,
      depth: run.depth,
      tier: tierAtDepth(run.depth).name,
      rank: run.mode === 'scored' ? ranking.rank : null,
      playerCount: ranking.total,
      breakdown: run.answers.map((a) => ({ points: a.points, rarity: a.rarity, correct: a.correct })),
    };
  }

  return json({
    correct,
    points,
    basePoints,
    speedBonus: bonus,
    rarity,
    matchedAnswer,
    correctAnswer: revealAnswer(q),
    explanation: q.explanation,
    source: q.source,
    totalScore: run.score,
    targetDepth: run.depth,
    questionIndex: run.cursor,
    elapsedSec: stored.elapsedSec,
    done,
    next,
    summary,
  });
}
