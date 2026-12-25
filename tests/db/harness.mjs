import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const migDir = process.env.MIG_DIR || join(here, '..', '..', 'supabase', 'migrations');   // MIG_DIR lets mutation tests point at a deliberately broken copy

export async function createDb() {
  const db = new PGlite();
  await db.exec(readFileSync(join(here, 'bootstrap.sql'), 'utf8'));
  for (const f of readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) {
    try { await db.exec(readFileSync(join(migDir, f), 'utf8')); } catch (e) { throw new Error(`Migration ${f} failed: ${e.message}`); }
  }
  return db;
}
/** Run SQL as a Supabase-style role: who = null (anon), a user uuid (authenticated), or 'service' (service_role). */
export async function run(db, who, sql, params = []) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claim.role', $1, false)", [who === 'service' ? 'service_role' : who ? 'authenticated' : 'anon']);
  if (who === 'service') await db.exec('set role service_role');
  else {
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [who || '']);
    await db.exec(`set role ${who ? 'authenticated' : 'anon'}`);
  }
  try { const r = await db.query(sql, params); return { rows: r.rows, error: null }; }
  catch (e) { return { rows: [], error: e }; }
  finally { await db.exec('reset role'); }
}
export async function newUser(db, name) {
  const { rows } = await db.query("insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id", [`${name}@example.test`, JSON.stringify({ display_name: name })]);
  return rows[0].id;
}
