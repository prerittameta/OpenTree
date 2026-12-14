import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import type { Plugin } from 'vite';

/**
 * Under `npm run dev` only: answers /__practice from a database inside the dev
 * server that holds the made-up test tree and the real access rules, so the app
 * can be tried at /?practice without a hosted project. See src/dev/practiceServer.ts.
 */
/** The part of Node's request this needs. The project carries no Node types. */
interface Incoming {
  method?: string;
  headers: Record<string, string | undefined>;
  on(event: 'data' | 'end', listener: (chunk?: unknown) => void): void;
}

function practice(): Plugin {
  return {
    name: 'open-tree-practice',
    apply: (_config, env) => env.command === 'serve' && env.mode !== 'test',
    configureServer(server) {
      server.middlewares.use('/__practice', (req, res) => {
        res.setHeader('Content-Type', 'application/json');
        const incoming = req as unknown as Incoming;
        // Only the app's own page may ask: a request another site made the browser send is turned away.
        const from = incoming.headers['sec-fetch-site'];
        if (incoming.method !== 'POST' || !String(incoming.headers['content-type']).startsWith('application/json') || (from !== undefined && from !== 'same-origin')) {
          res.statusCode = 403;
          res.end(JSON.stringify({ ok: false, code: '', message: 'Not from this app.' }));
          return;
        }
        let body = '';
        incoming.on('data', (chunk) => {
          if (body.length < 1_000_000) body += String(chunk);
        });
        incoming.on('end', async () => {
          try {
            const { handle } = await server.ssrLoadModule('/src/dev/practiceServer.ts');
            res.end(JSON.stringify(await handle(JSON.parse(body))));
          } catch (error) {
            res.statusCode = 500;
            res.end(JSON.stringify({ ok: false, code: '', message: String(error) }));
          }
        });
      });
    },
  };
}

/** The project the built app talks to. src/lib/supabase.ts reads the same variable, with the same default. */
const SUPABASE_URL = 'https://msvyqbyhxywtepamntus.supabase.co';

/**
 * In the built app only: tells the browser what the page may load and run. Scripts
 * and styles come from the app's own files, pictures are the app's own or stored
 * whole in the tree (and, once, the person's own Google photo, to be stored that way), and the only server it talks to is the project. So even text
 * that slipped past the app could not run as script or send the session elsewhere.
 * The dev server is left alone: it needs inline scripts to reload the page as files change.
 */
function contentRules(): Plugin {
  let project = SUPABASE_URL;
  return {
    name: 'open-tree-content-rules',
    apply: 'build',
    configResolved(config) {
      project = new URL(config.env.VITE_SUPABASE_URL ?? SUPABASE_URL).origin;
    },
    async transformIndexHtml(html) {
      // The one inline script, which sets the theme before the first paint, is allowed by its fingerprint.
      const hashes: string[] = [];
      for (const [, script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(script));
        hashes.push(`'sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}'`);
      }
      const rules = [
        `default-src 'self'`,
        `script-src 'self' ${hashes.join(' ')}`,
        `style-src 'self'`,
        // Google's picture servers: the person's own Google photo, fetched once to be kept in the tree as a small stored picture.
        `img-src 'self' data: https://lh3.googleusercontent.com https://lh4.googleusercontent.com https://lh5.googleusercontent.com https://lh6.googleusercontent.com`,
        `font-src 'self'`,
        `connect-src ${project}`,
        `object-src 'none'`,
        `base-uri 'self'`,
        `form-action 'self'`,
      ].join('; ');
      return { html, tags: [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: rules }, injectTo: 'head-prepend' }] };
    },
  };
}

export default defineConfig({
  plugins: [react(), practice(), contentRules()],
  // Absolute, so that a page at /tree/<id> finds its scripts and styles at /assets/…, not at /tree/assets/….
  base: '/',
  // The theme tests read the stylesheets, which Vitest leaves empty unless asked. The database tests
  // read as every person in the tree, which can pass Vitest's 5 seconds on a busy machine.
  test: { environment: 'node', css: true, testTimeout: 30_000 },
});
