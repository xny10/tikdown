import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from './config.js';
import jobsRouter from './routes/jobs.routes.js';
import filesRouter from './routes/files.routes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export function createServer() {
  const app = express();

  // Middleware
  app.use(cors());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // Trust proxy for Railway
  app.set('trust proxy', 1);

  // Static files
  app.use(express.static(path.join(__dirname, '..', 'public')));

  // API routes
  app.use('/api', jobsRouter);
  app.use('/api', filesRouter);

  // Health check also at root for Railway
  app.get('/health', (req, res) => {
    res.json({
      ok: true,
      service: config.appName,
      uptime: process.uptime(),
      timestamp: Date.now(),
    });
  });

  // SPA fallback - serve index.html for all non-API routes
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api')) {
      return res.status(404).json({ error: 'Not found' });
    }
    res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
  });

  // Error handler
  app.use((err, req, res, next) => {
    console.error('❌ Unhandled error:', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}
