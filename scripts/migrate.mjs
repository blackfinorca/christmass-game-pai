#!/usr/bin/env node
/**
 * Applies every migration in /migrations in filename order.
 * Requires DATABASE_URL. Run with: npm run migrate
 *
 * Uses the pg-compatible `Client` rather than the `neon()` tagged-template
 * helper. The template helper is for parameterised application queries and has
 * no method that takes a plain SQL string, which is exactly what a migration
 * is. `Client` speaks WebSocket; Node 18+ has one built in, so there is no
 * extra dependency.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, neonConfig } from '@neondatabase/serverless';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

// Pick up .env.local / .env if present, without adding a dependency.
for (const file of ['.env.local', '.env']) {
  try {
    for (const line of readFileSync(join(root, file), 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  } catch {}
}

// Either will do. Local development deliberately comments out DATABASE_URL so
// `npm run dev` uses the file store instead of the live leaderboard, and
// migrations must still be able to reach the database when it does.
if (!process.env.DATABASE_URL && !process.env.DATABASE_URL_UNPOOLED) {
  console.error(
    'Neither DATABASE_URL nor DATABASE_URL_UNPOOLED is set. Add one to .env.local, ' +
      'or run `vercel env pull .env.local`.',
  );
  process.exit(1);
}

if (typeof WebSocket === 'undefined') {
  console.error('No global WebSocket. Node 18 or newer is required to run migrations.');
  process.exit(1);
}
neonConfig.webSocketConstructor = WebSocket;

// Prefer the unpooled connection for DDL: migrations are one session doing
// schema changes, and a pooler adds nothing but a way for that to go wrong.
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
const client = new Client({ connectionString: url });
await client.connect();

const dir = join(root, 'migrations');

try {
  for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const text = readFileSync(join(dir, name), 'utf8');
    process.stdout.write(`Applying ${name} ... `);
    // Statements are separated on semicolons at end of line. Keep migrations simple.
    //
    // Whether a chunk is worth running is decided on its code with the `--`
    // lines stripped, but the chunk is sent whole, comments included. Testing
    // the raw chunk instead drops every statement that has a comment above it,
    // which here is the create table — after which every index fails with
    // "relation runs does not exist".
    const statements = text
      .split(/;\s*\n/)
      .map((chunk) => chunk.trim())
      .filter((chunk) => {
        const code = chunk
          .split('\n')
          .filter((line) => !line.trim().startsWith('--'))
          .join('\n')
          .trim();
        return code.length > 0;
      });
    for (const stmt of statements) {
      await client.query(stmt);
    }
    console.log(`ok (${statements.length} statements)`);
  }
  console.log('Migrations complete.');
} finally {
  await client.end();
}
