/**
 * Shared by the scripts that the project owner runs against the hosted project.
 * They read every secret from the environment and never print or store one.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const projectUrl = process.env.SUPABASE_URL ?? 'https://msvyqbyhxywtepamntus.supabase.co';
export const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_YocuG2GcGrsJJUVpJ9LEnA_Xy3fhNP6';

/** Stops with a plain message when a variable the script needs is not set. Never prints a value. */
export function need(name, what) {
  const value = process.env[name];
  if (!value) {
    console.error(`${name} is not set. It is ${what}.`);
    process.exit(2);
  }
  return value;
}

/** Loads modules from src/ the way the app and the tests do, so the scripts use the same code. */
export async function loadSource(...paths) {
  const vite = await createServer({ root, configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, ws: false } });
  try {
    return await Promise.all(paths.map((path) => vite.ssrLoadModule(path)));
  } finally {
    await vite.close();
  }
}

/** Takes the database address and its password, in every form they may be repeated in, out of text that is about to be printed. */
function withoutSecrets(text, url) {
  const hidden = [url];
  try {
    const { password } = new URL(url);
    if (password) hidden.push(password, decodeURIComponent(password));
  } catch {
    // Not an address the tool will accept either; it will say so.
  }
  if (process.env.SUPABASE_SECRET_KEY) hidden.push(process.env.SUPABASE_SECRET_KEY);
  return hidden.reduce((out, secret) => out.split(secret).join('[not shown]'), text);
}

/** Thrown when the database or the tool turned the SQL down. The message is safe to print. */
export class OwnerRunFailed extends Error {}

/**
 * Runs SQL as the database's owner, through the Supabase command-line tool and
 * the connection address in SUPABASE_DB_URL: the "Session pooler" address from
 * the project's Connect dialog, with the password filled in.
 *
 * The tool takes the address on its command line, as it does when the migrations
 * are applied (docs/database.md), so for as long as it runs the address can be
 * seen by other accounts on the same computer. Run this on a computer that is yours.
 * Nothing else is handed to the tool: it does not get the other variables.
 *
 * `statement` is ONE SQL statement. The tool sends a file to the database as a
 * single prepared statement, and the database refuses two commands in one. To run
 * several, pass a list: each is sent on its own, in order, and the first that
 * fails stops the rest. For several changes that must happen together, write
 * them as one `do $$ ... $$` block, as the seed does.
 */
export function runAsOwner(statement, { quiet = false } = {}) {
  const url = need('SUPABASE_DB_URL', 'the database connection address, with its password');
  const statements = Array.isArray(statement) ? statement : [statement];
  const dir = mkdtempSync(join(tmpdir(), 'open-tree-'));
  const file = join(dir, 'run.sql');
  const { SUPABASE_DB_URL: _url, SUPABASE_SECRET_KEY: _key, OPEN_TREE_EMAIL: _email, ...env } = process.env;
  try {
    const said = [];
    for (const sql of statements) {
      writeFileSync(file, sql, { mode: 0o600 });
      const out = spawnSync('npx', ['--yes', 'supabase@3.6.0', 'db', 'query', `--remote=${url}`, '--file', file, '--yes'], {
        cwd: root,
        env,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      const text = withoutSecrets(`${out.stdout ?? ''}${out.stderr ?? ''}`, url).trim();
      if (out.status !== 0) throw new OwnerRunFailed(text || `The Supabase tool stopped with code ${out.status}.`);
      if (!quiet && text) console.log(text);
      said.push(text);
    }
    return said.join('\n');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** For the scripts that do nothing but run SQL: prints why it failed and stops, with nothing left behind. */
export function runOrStop(sql, options) {
  try {
    return runAsOwner(sql, options);
  } catch (error) {
    console.error(error instanceof OwnerRunFailed ? error.message : `Could not run the Supabase tool: ${error.message}`);
    process.exit(1);
  }
}
