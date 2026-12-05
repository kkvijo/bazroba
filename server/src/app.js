import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { config } from './config.js';
import { authRouter, loadUser } from './auth.js';
import { errorHandler } from './http.js';
import { mcpRouter } from './mcp.js';
import { admin, api } from './routes.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));
  app.use(loadUser);

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/mcp', mcpRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/admin', admin);
  app.use('/api', api);
  app.use('/api', (_req, res) => res.status(404).json({ error: 'not found' }));

  // Serve the built frontend (npm run build) from the same origin.
  if (fs.existsSync(path.join(config.webDist, 'index.html'))) {
    app.use(express.static(config.webDist, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => res.sendFile(path.join(config.webDist, 'index.html')));
  }

  app.use(errorHandler);
  return app;
}
