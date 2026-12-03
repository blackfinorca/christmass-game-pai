import type { Rarity } from '../types';

export interface StoredAnswer {
  questionId: string;
  given: string;
  correct: boolean;
  points: number;
  rarity: Rarity | null;
  elapsedSec: number;
}

export interface Run {
  id: string;
  token: string;
  nameKey: string;
  displayName: string;
  marketId: string;
  week: number;
  mode: 'scored' | 'practice';
  status: 'active' | 'finished' | 'abandoned';
  score: number;
  depth: number;
  cursor: number;
  issuedAt: number;
  createdAt: number;
  finishedAt: number | null;
  answers: StoredAnswer[];
}

export interface IndividualRow {
  displayName: string;
  marketId: string;
  score: number;
  week: number;
}

export interface MarketAggregate {
  marketId: string;
  players: number;
  totalScore: number;
}

export interface Store {
  init(): Promise<void>;
  createRun(run: Run): Promise<void>;
  getRun(id: string): Promise<Run | null>;
  saveRun(run: Run): Promise<void>;
  /** True if this name already has a finished or active scored run this week. */
  hasScoredRun(nameKey: string, week: number): Promise<boolean>;
  /** That run itself, so a freshly created one can be resumed rather than refused. */
  findScoredRun(nameKey: string, week: number): Promise<Run | null>;
  /** Best finished scored run per player for a week, descending. */
  weeklyIndividuals(week: number, limit: number): Promise<IndividualRow[]>;
  /** Best single finished scored run per player across all weeks, descending. */
  allTimeIndividuals(limit: number): Promise<IndividualRow[]>;
  /** Per-MU aggregate over finished scored runs. `week` null means all time. */
  marketAggregates(week: number | null): Promise<MarketAggregate[]>;
  /** 1-based rank of `score` among finished scored runs for the week. */
  rankForScore(week: number, score: number): Promise<{ rank: number; total: number }>;
  describe(): string;
}
