import path from 'node:path';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { handler } from './backend/index';
import {
  verifyFirebaseIdToken,
  type AppDeployUser,
  type RouteContext,
  type SdkResponse,
} from '@appdeploy/sdk';

const PORT = 3000;
const HOST = '0.0.0.0';

function isSdkResponse(val: unknown): val is SdkResponse {
  return Boolean(
    val &&
      typeof val === 'object' &&
      (val as SdkResponse).__appdeployResponse === true
  );
}

async function resolveRequestUser(
  req: express.Request,
  routePath: string
): Promise<AppDeployUser | undefined> {
  // Desktop routes authenticate via device bearer tokens or licence/pairing codes,
  // not Firebase user ID tokens.
  if (routePath.startsWith('/api/desktop/')) {
    return undefined;
  }
  const authHeader = req.headers.authorization;
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      return (await verifyFirebaseIdToken(token)) ?? undefined;
    }
  }
  return undefined;
}

async function start() {
  const app = express();
  app.use(express.json({ limit: '10mb' }));

  // Mount every route exported by backend/index.ts
  for (const [routeKey, stack] of Object.entries(handler)) {
    const spaceIdx = routeKey.indexOf(' ');
    if (spaceIdx === -1) continue;
    const method = routeKey.slice(0, spaceIdx).toLowerCase() as
      | 'get'
      | 'post'
      | 'put'
      | 'patch'
      | 'delete';
    const routePath = routeKey.slice(spaceIdx + 1).trim();

    if (typeof app[method] !== 'function') continue;

    app[method](routePath, async (req, res) => {
      const user = await resolveRequestUser(req, routePath);
      const ctx: RouteContext = {
        body: req.body,
        params: req.params as Record<string, string>,
        query: req.query as Record<string, unknown>,
        user,
        event: {
          headers: req.headers,
          requestContext: {
            http: { sourceIp: req.ip || '127.0.0.1' },
          },
        },
      };

      try {
        for (const fn of stack) {
          const result = await fn(ctx);
          if (isSdkResponse(result)) {
            return res.status(result.status).json(result.body);
          }
        }
        return res.status(204).end();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Internal server error';
        return res.status(500).json({ error: message });
      }
    });
  }

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, host: HOST, port: PORT },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`Hardware Retail Management System running at http://${HOST}:${PORT}`);
  });
}

start();
