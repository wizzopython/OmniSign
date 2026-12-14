import { defineConfig, loadEnv, type Connect, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createWorkspaceHandler } from './server/workspace.ts';
import { createUploadHandler } from './api/s3-presign.ts';
import type { Environment } from './server/service.ts';

function localApi(env: Environment): Plugin {
  const workspace = createWorkspaceHandler(env);
  const upload = createUploadHandler(env);
  const middleware: Connect.NextHandleFunction = (req, res, next) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const handler = url.pathname === '/api/omnisign' ? workspace : url.pathname === '/api/s3-presign' ? upload : null;
    if (!handler) return next();

    async function handle() {
      const chunks: Buffer[] = [];
      let length = 0;
      if (req.method === 'POST') {
        for await (const chunk of req) {
          length += chunk.length;
          if (length > 3_000_000) {
            res.writeHead(413, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ error: 'This change is too large to save at once.' }));
            return;
          }
          chunks.push(chunk);
        }
      }
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(', ') : value);
      }
      const result = await handler(new Request(url, {
        method: req.method,
        headers,
        body: req.method === 'POST' ? new Uint8Array(Buffer.concat(chunks)) : undefined,
      }));
      res.writeHead(result.status, Object.fromEntries(result.headers));
      res.end(Buffer.from(await result.arrayBuffer()));
    }

    void handle().catch(next);
  };
  return {
    name: 'omnisign-local-api',
    configureServer(server) { server.middlewares.use(middleware); },
    configurePreviewServer(server) { server.middlewares.use(middleware); },
  };
}

export default defineConfig(({ mode, command }) => {
  const env = { ...loadEnv(mode, process.cwd(), ''), ...process.env };
  const demo = command === 'serve' && (env.VITE_OMNISIGN_DEMO === 'true' ||
    (env.VITE_OMNISIGN_DEMO !== 'false' && !env.OMNISIGN_ADMIN_EMAIL));
  return {
    plugins: [react(), localApi(env)],
    define: { 'import.meta.env.VITE_OMNISIGN_DEMO': JSON.stringify(String(demo)) },
  };
});
