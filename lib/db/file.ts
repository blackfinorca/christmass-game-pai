/**
 * File-backed store. Used automatically when DATABASE_URL is not set, so the
 * prototype runs and plays on the first click with no database at all.
 *
 * Writes to .data/deep-tier.json next to the project. If the filesystem is
 * read-only (Vercel outside /tmp) it degrades to in-memory and says so.
 */

import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { IndividualRow, MarketAggregate, Run, Store } from './types';

const DATA_DIR = path.join(process.cwd(), '.data');
const DATA_FILE = path.join(DATA_DIR, 'deep-tier.json');

interface Snapshot {
  runs: Record<string, Run>;
}

// Survives hot reloads in dev, where module state is otherwise discarded.
const globalRef = globalThis as unknown as { __deepTierStore?: Snapshot; __deepTierRo?: boolean };

export class FileStore implements Store {
  private snapshot: Snapshot = globalRef.__deepTierStore ?? { runs: {} };
  private readOnly = globalRef.__deepTierRo ?? false;
  private loaded = false;
  private writeChain: Promise<void> = Promise.resolve();

  async init(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    globalRef.__deepTierStore = this.snapshot;
    try {
      const raw = await fs.readFile(DATA_FILE, 'utf8');
      const parsed = JSON.parse(raw) as Snapshot;
      if (parsed && typeof parsed === 'object' && parsed.runs) {
        Object.assign(this.snapshot.runs, parsed.runs);
      }
    } catch {
      // No file yet, or unreadable. Start empty.
    }
  }

  private persist(): void {
    if (this.readOnly) return;
    this.writeChain = this.writeChain
      .then(async () => {
        await fs.mkdir(DATA_DIR, { recursive: true });
        await fs.writeFile(DATA_FILE, JSON.stringify(this.snapshot, null, 2), 'utf8');
      })
      .catch(() => {
        this.readOnly = true;
        globalRef.__deepTierRo = true;
      });
  }

  async createRun(run: Run): Promise<void> {
    this.snapshot.runs[run.id] = run;
    this.persist();
  }

  async getRun(id: string): Promise<Run | null> {
    return this.snapshot.runs[id] ?? null;
  }

  async saveRun(run: Run): Promise<void> {
    this.snapshot.runs[run.id] = run;
    this.persist();
  }

  async hasScoredRun(nameKey: string, week: number): Promise<boolean> {
    return (await this.findScoredRun(nameKey, week)) !== null;
  }

  async findScoredRun(nameKey: string, week: number): Promise<Run | null> {
    return (
      Object.values(this.snapshot.runs).find(
        (r) =>
          r.nameKey === nameKey && r.week === week && r.mode === 'scored' && r.status !== 'abandoned',
      ) ?? null
    );
  }

  private finishedScored(week?: number): Run[] {
    return Object.values(this.snapshot.runs).filter(
      (r) => r.mode === 'scored' && r.status === 'finished' && (week === undefined || r.week === week),
    );
  }

  /** Keep only each player's best run, by name key. */
  private bestPerPlayer(runs: Run[]): Run[] {
    const best = new Map<string, Run>();
    for (const r of runs) {
      const prev = best.get(r.nameKey);
      if (!prev || r.score > prev.score || (r.score === prev.score && r.createdAt < prev.createdAt)) {
        best.set(r.nameKey, r);
      }
    }
    return [...best.values()];
  }

  async weeklyIndividuals(week: number, limit: number): Promise<IndividualRow[]> {
    return this.bestPerPlayer(this.finishedScored(week))
      .sort((a, b) => b.score - a.score || a.finishedAt! - b.finishedAt!)
      .slice(0, limit)
      .map((r) => ({ displayName: r.displayName, marketId: r.marketId, score: r.score, week: r.week }));
  }

  async allTimeIndividuals(limit: number): Promise<IndividualRow[]> {
    return this.bestPerPlayer(this.finishedScored())
      .sort((a, b) => b.score - a.score || a.finishedAt! - b.finishedAt!)
      .slice(0, limit)
      .map((r) => ({ displayName: r.displayName, marketId: r.marketId, score: r.score, week: r.week }));
  }

  async marketAggregates(week: number | null): Promise<MarketAggregate[]> {
    const runs = this.bestPerPlayer(this.finishedScored(week ?? undefined));
    const byMarket = new Map<string, MarketAggregate>();
    for (const r of runs) {
      const agg = byMarket.get(r.marketId) ?? { marketId: r.marketId, players: 0, totalScore: 0 };
      agg.players += 1;
      agg.totalScore += r.score;
      byMarket.set(r.marketId, agg);
    }
    return [...byMarket.values()];
  }

  async rankForScore(week: number, score: number): Promise<{ rank: number; total: number }> {
    const runs = this.bestPerPlayer(this.finishedScored(week));
    const better = runs.filter((r) => r.score > score).length;
    return { rank: better + 1, total: runs.length };
  }

  describe(): string {
    return this.readOnly
      ? 'in-memory (filesystem is read-only; set DATABASE_URL for persistence)'
      : `file (${DATA_FILE})`;
  }
}
