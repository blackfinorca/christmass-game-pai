#!/usr/bin/env node
/**
 * Applies every migration in /migrations in filename order.
 * Requires DATABASE_URL. Run with: npm run migrate
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { neon } from '@neondatabase/serverless';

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

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is not set. Add it to .env.local, or run `vercel env pull .env.local`.');
  process.exit(1);
}

const sql = neon(process.env.DATABASE_URL);
const dir = join(root, 'migrations');

for (const name of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
  const text = readFileSync(join(dir, name), 'utf8');
  process.stdout.write(`Applying ${name} ... `);
  // Statements are separated on semicolons at end of line. Keep migrations simple.
  for (const stmt of text.split(/;\s*\n/).map((s) => s.trim()).filter((s) => s && !/^--/.test(s.replace(/\n/g, '')))) {
    await sql.query(stmt);
  }
  console.log('ok');
}

console.log('Migrations complete.');
