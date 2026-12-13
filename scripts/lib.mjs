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

/**
 * Runs SQL as the database's owner, through the Supabase command-line tool and
 * the connection address in SUPABASE_DB_URL: the "Session pooler" address from
 * the project's Connect dialog, with the password filled in.
 */
export function runAsOwner(sql, { quiet = false } = {}) {
  const url = need('SUPABASE_DB_URL', 'the database connection address, with its password');
  const dir = mkdtempSync(join(tmpdir(), 'open-tree-'));
  const file = join(dir, 'run.sql');
  try {
    writeFileSync(file, sql);
    const out = spawnSync('npx', ['--yes', 'supabase@3.6.0', 'db', 'query', `--remote=${url}`, '--file', file, '--yes'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    // The tool can repeat the address it was given. Print what it says with the address taken out.
    const said = `${out.stdout ?? ''}${out.stderr ?? ''}`.split(url).join('[the database address]').trim();
    if (out.status !== 0) {
      console.error(said || `The Supabase tool stopped with code ${out.status}.`);
      process.exit(1);
    }
    if (!quiet && said) console.log(said);
    return said;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
