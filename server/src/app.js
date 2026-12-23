import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { config, features } from './config.js';
import { requireUser } from './lib/auth.js';
import { errorHandler, notFound } from './lib/errors.js';
import { authRouter } from './routes/auth.js';
import { workspacesRouter } from './routes/workspaces.js';
import { foldersRouter } from './routes/folders.js';
import { documentsRouter } from './routes/documents.js';
import { listShared } from './routes/shares.js';
import { imagesRouter } from './routes/images.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', config.trustProxy.split(',').map((entry) => entry.trim()));
  app.use(helmet());
  app.use(express.json({ limit: '200kb' }));
  app.use(cookieParser());

  app.get('/api/health', (req, res) => res.json({ ok: true, features }));
  app.use('/api/auth', authRouter);
  app.use('/api/workspaces', requireUser, workspacesRouter);
  app.use('/api/folders', requireUser, foldersRouter);
  app.use('/api/documents', requireUser, documentsRouter);
  app.get('/api/shared', requireUser, listShared);
  app.use('/api/images', requireUser, imagesRouter);

  app.use(() => {
    throw notFound('Endpoint');
  });
  app.use(errorHandler);
  return app;
}
