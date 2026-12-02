export type Rarity = 'common' | 'uncommon' | 'rare' | 'gem';
export type Category = 'technology' | 'industry' | 'accenture offering';
export type Difficulty = 'easy' | 'medium' | 'hard';

export interface AcceptedAnswer {
  answer: string;
  rarity: Rarity;
  aliases?: string[];
}

export interface McQuestion {
  week: number;
  id: string;
  type: 'mc';
  category: Category;
  difficulty: Difficulty;
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string;
  source: string;
}

export interface DeepQuestion {
  week: number;
  id: string;
  type: 'deep';
  category: Category;
  difficulty: Difficulty;
  question: string;
  prompt?: string;
  acceptedAnswers: AcceptedAnswer[];
  explanation: string;
  source: string;
}

export type Question = McQuestion | DeepQuestion;

export interface QuestionBank {
  version: number;
  seasonStartSgt: string;
  weekTitles: Record<string, string>;
  questions: Question[];
}

/** The shape that actually reaches the browser. No answers, ever. */
export type PublicQuestion =
  | {
      id: string;
      type: 'mc';
      category: Category;
      difficulty: Difficulty;
      question: string;
      options: string[];
      timeLimitSec: number;
    }
  | {
      id: string;
      type: 'deep';
      category: Category;
      difficulty: Difficulty;
      question: string;
      prompt?: string;
      timeLimitSec: number;
      rarityCounts: Record<Rarity, number>;
    };

export interface Market {
  id: string;
  name: string;
  region: string;
  active: boolean;
}

export interface Tier {
  depth: number;
  name: string;
  label: string;
}

export interface AnswerResult {
  correct: boolean;
  points: number;
  basePoints: number;
  speedBonus: number;
  rarity: Rarity | null;
  matchedAnswer: string | null;
  correctAnswer: string;
  explanation: string;
  source: string;
  totalScore: number;
  targetDepth: number;
  questionIndex: number;
  done: boolean;
}

export interface RunSummary {
  runId: string;
  name: string;
  marketId: string;
  week: number;
  mode: 'scored' | 'practice';
  score: number;
  depth: number;
  tier: string;
  rank: number | null;
  playerCount: number;
  breakdown: { points: number; rarity: Rarity | null; correct: boolean }[];
}

export interface LeaderboardRow {
  name: string;
  marketId: string;
  marketName: string;
  score: number;
  depth: number;
  rank: number;
}

export interface MarketRow {
  marketId: string;
  marketName: string;
  players: number;
  averageScore: number;
  totalScore: number;
  rank: number;
}
