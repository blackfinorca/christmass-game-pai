-- Deep Tier schema. Run with: npm run migrate
-- Safe to run more than once.

create table if not exists runs (
  id            text primary key,
  token         text        not null,
  name_key      text        not null,
  display_name  text        not null,
  market_id     text        not null,
  week          integer     not null,
  mode          text        not null check (mode in ('scored', 'practice')),
  status        text        not null check (status in ('active', 'finished', 'abandoned')),
  score         integer     not null default 0,
  depth         numeric     not null default 0,
  cursor        integer     not null default 0,
  issued_at     bigint      not null,
  created_at    bigint      not null,
  finished_at   bigint,
  answers       jsonb       not null default '[]'::jsonb
);

-- One scored attempt per name per week.
create unique index if not exists runs_one_scored_per_week
  on runs (name_key, week)
  where mode = 'scored' and status <> 'abandoned';

create index if not exists runs_week_score  on runs (week, score desc) where mode = 'scored' and status = 'finished';
create index if not exists runs_market      on runs (market_id)        where mode = 'scored' and status = 'finished';
create index if not exists runs_name_key    on runs (name_key);
