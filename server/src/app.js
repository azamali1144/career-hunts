import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import { config } from './config.js';
import { scrapeRouter } from './routes/scrape.js';
import { studioRouter } from './routes/studio.js';
import { resumesRouter } from './routes/resumes.js';
import { smtpEnabled } from './services/mailer.js';
import { jobsRouter } from './routes/jobs.js';
import { companiesRouter } from './routes/companies.js';
import { settingsRouter } from './routes/settings.js';
import { exclusionsRouter } from './routes/exclusions.js';
import { locationTree } from './services/locations.js';

function timingSafeEqual(a, b) {
  const x = crypto.createHash('sha256').update(a).digest();
  const y = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(x, y);
}

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  // Optional password for deployments that are reachable from the internet (HTTP Basic auth).
  if (config.appPassword) {
    app.use((req, res, next) => {
      const [scheme, token] = (req.headers.authorization || '').split(' ');
      const pass = scheme === 'Basic' && token ? Buffer.from(token, 'base64').toString().split(':').slice(1).join(':') : null;
      if (pass && timingSafeEqual(pass, config.appPassword)) return next();
      res.set('WWW-Authenticate', 'Basic realm="career-hunts"').status(401).send('Authentication required');
    });
  }
  app.use(express.json({ limit: '2mb' }));

  app.get('/api/health', (_req, res) => res.json({ ok: true, ai: Boolean(config.ai.apiKey), smtp: smtpEnabled() }));
  app.use('/api/scrape', scrapeRouter);
  app.use('/api/studio', studioRouter);
  app.use('/api/resumes', resumesRouter);
  app.use('/api/jobs', jobsRouter);
  app.use('/api/companies', companiesRouter);
  app.get('/api/locations', async (_req, res) => res.json(await locationTree()));
  app.use('/api/settings', settingsRouter);
  app.use('/api/exclusions', exclusionsRouter);

  // Production: serve the built SPA.
  if (fs.existsSync(config.webDist)) {
    app.use(express.static(config.webDist, { index: false, maxAge: '1h' }));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(config.webDist, 'index.html')));
  }

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found' }));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: err.message || 'Server error' });
  });
  return app;
}
