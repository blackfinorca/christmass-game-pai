/**
 * Neon Postgres store. Used whenever DATABASE_URL is set.
 * Schema lives in migrations/001_init.sql.
 */

import { neon } from '@neondatabase/serverless';
import type { IndividualRow, MarketAggregate, Run, Store } from './types';

type Row = Record<string, unknown>;

function toRun(r: Row): Run {
  return {
    id: String(r.id),
    token: String(r.token),
    nameKey: String(r.name_key),
    displayName: String(r.display_name),
    marketId: String(r.market_id),
    week: Number(r.week),
    mode: r.mode as Run['mode'],
    status: r.status as Run['status'],
    score: Number(r.score),
    depth: Number(r.depth),
    cursor: Number(r.cursor),
    issuedAt: Number(r.issued_at),
    createdAt: Number(r.created_at),
    finishedAt: r.finished_at === null || r.finished_at === undefined ? null : Number(r.finished_at),
    answers: (r.answers ?? []) as Run['answers'],
  };
}

export class NeonStore implements Store {
  private sql = neon(process.env.DATABASE_URL!);

  async init(): Promise<void> {
    // Migration is a deploy step (npm run migrate), not a request-time concern.
  }

  async createRun(run: Run): Promise<void> {
    await this.sql`
      insert into runs (id, token, name_key, display_name, market_id, week, mode, status,
                        score, depth, cursor, issued_at, created_at, finished_at, answers)
      values (${run.id}, ${run.token}, ${run.nameKey}, ${run.displayName}, ${run.marketId},
              ${run.week}, ${run.mode}, ${run.status}, ${run.score}, ${run.depth}, ${run.cursor},
              ${run.issuedAt}, ${run.createdAt}, ${run.finishedAt}, ${JSON.stringify(run.answers)}::jsonb)
    `;
  }

  async getRun(id: string): Promise<Run | null> {
    const rows = (await this.sql`select * from runs where id = ${id}`) as Row[];
    return rows.length ? toRun(rows[0]) : null;
  }

  async saveRun(run: Run): Promise<void> {
    await this.sql`
      update runs set status = ${run.status}, score = ${run.score}, depth = ${run.depth},
                      cursor = ${run.cursor}, issued_at = ${run.issuedAt},
                      finished_at = ${run.finishedAt}, answers = ${JSON.stringify(run.answers)}::jsonb
      where id = ${run.id}
    `;
  }

  async hasScoredRun(nameKey: string, week: number): Promise<boolean> {
    return (await this.findScoredRun(nameKey, week)) !== null;
  }

  async findScoredRun(nameKey: string, week: number): Promise<Run | null> {
    const rows = (await this.sql`
      select * from runs
      where name_key = ${nameKey} and week = ${week} and mode = 'scored' and status <> 'abandoned'
      limit 1
    `) as Row[];
    return rows.length ? toRun(rows[0]) : null;
  }

  async weeklyIndividuals(week: number, limit: number): Promise<IndividualRow[]> {
    const rows = (await this.sql`
      select distinct on (name_key) display_name, market_id, score, week, finished_at
      from runs
      where mode = 'scored' and status = 'finished' and week = ${week}
      order by name_key, score desc, finished_at asc
    `) as Row[];
    return rows
      .map((r) => ({
        displayName: String(r.display_name),
        marketId: String(r.market_id),
        score: Number(r.score),
        week: Number(r.week),
        finishedAt: Number(r.finished_at ?? 0),
      }))
      .sort((a, b) => b.score - a.score || a.finishedAt - b.finishedAt)
      .slice(0, limit)
      .map(({ displayName, marketId, score, week: w }) => ({ displayName, marketId, score, week: w }));
  }

  async allTimeIndividuals(limit: number): Promise<IndividualRow[]> {
    const rows = (await this.sql`
      select distinct on (name_key) display_name, market_id, score, week, finished_at
      from runs
      where mode = 'scored' and status = 'finished'
      order by name_key, score desc, finished_at asc
    `) as Row[];
    return rows
      .map((r) => ({
        displayName: String(r.display_name),
        marketId: String(r.market_id),
        score: Number(r.score),
        week: Number(r.week),
        finishedAt: Number(r.finished_at ?? 0),
      }))
      .sort((a, b) => b.score - a.score || a.finishedAt - b.finishedAt)
      .slice(0, limit)
      .map(({ displayName, marketId, score, week }) => ({ displayName, marketId, score, week }));
  }

  async marketAggregates(week: number | null): Promise<MarketAggregate[]> {
    const rows = (await this.sql`
      with best as (
        select distinct on (name_key) name_key, market_id, score
        from runs
        where mode = 'scored' and status = 'finished'
          and (${week}::int is null or week = ${week}::int)
        order by name_key, score desc
      )
      select market_id, count(*)::int as players, sum(score)::int as total_score
      from best group by market_id
    `) as Row[];
    return rows.map((r) => ({
      marketId: String(r.market_id),
      players: Number(r.players),
      totalScore: Number(r.total_score),
    }));
  }

  async rankForScore(week: number, score: number): Promise<{ rank: number; total: number }> {
    const rows = (await this.sql`
      with best as (
        select distinct on (name_key) name_key, score
        from runs
        where mode = 'scored' and status = 'finished' and week = ${week}
        order by name_key, score desc
      )
      select count(*) filter (where score > ${score})::int as better, count(*)::int as total from best
    `) as Row[];
    const r = rows[0] ?? {};
    return { rank: Number(r.better ?? 0) + 1, total: Number(r.total ?? 0) };
  }

  describe(): string {
    return 'neon postgres';
  }
}
