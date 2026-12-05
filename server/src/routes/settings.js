import { Router } from 'express';
import { config } from '../config.js';
import { scheduleInfo } from '../scraper/scheduler.js';
import { listResumes } from '../services/resumes.js';
import { smtpEnabled } from '../services/mailer.js';
import { aiEnabled } from '../services/ai.js';
import { getProfile, saveProfile } from '../services/profile.js';

export const settingsRouter = Router();

settingsRouter.get('/', async (_req, res) => res.json({
  schedule: await scheduleInfo(),
  ai: { enabled: aiEnabled(), model: config.ai.model },
  smtp: { enabled: smtpEnabled(), from: smtpEnabled() ? config.smtp.from : null },
  resumes: await listResumes(),
  headless: config.scrape.headless,
  concurrency: config.scrape.concurrency,
  profile: await getProfile(),
}));

settingsRouter.put('/profile', async (req, res) => res.json(await saveProfile(req.body || {})));
