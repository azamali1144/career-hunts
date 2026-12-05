import { Router } from 'express';
import { config } from '../config.js';
import { scheduleInfo } from '../scraper/scheduler.js';
import { listResumes } from '../services/resumes.js';
import { smtpEnabled } from '../services/mailer.js';
import { aiEnabled } from '../services/ai.js';
import { getProfile, saveProfile } from '../services/profile.js';

export const settingsRouter = Router();

settingsRouter.get('/', (_req, res) => res.json({
  schedule: scheduleInfo(),
  ai: { enabled: aiEnabled(), model: config.ai.model },
  smtp: { enabled: smtpEnabled(), from: smtpEnabled() ? config.smtp.from : null },
  resumes: listResumes(),
  headless: config.scrape.headless,
  concurrency: config.scrape.concurrency,
  profile: getProfile(),
}));

settingsRouter.put('/profile', (req, res) => res.json(saveProfile(req.body || {})));
