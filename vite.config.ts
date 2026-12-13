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
  on(event: 'data' | 'end', listener: (chunk?: unknown) => void): void;
}

function practice(): Plugin {
  return {
    name: 'open-tree-practice',
    apply: (_config, env) => env.command === 'serve' && env.mode !== 'test',
    configureServer(server) {
      server.middlewares.use('/__practice', (req, res) => {
        let body = '';
        const incoming = req as unknown as Incoming;
        incoming.on('data', (chunk) => (body += String(chunk)));
        incoming.on('end', async () => {
          res.setHeader('Content-Type', 'application/json');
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

export default defineConfig({
  plugins: [react(), practice()],
  base: './',
  // The theme tests read the stylesheets, which Vitest leaves empty unless asked.
  test: { environment: 'node', css: true },
});
