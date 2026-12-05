import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { db, nowIso } from '../db/client.js';
import { companies } from '../db/schema.js';
import { queryCompanies } from '../services/queries.js';
import { normalizeUrl, isEmail } from '../services/normalize.js';
import { runScrape, publicState } from '../scraper/run.js';
import { toInt, httpError } from './util.js';

export const companiesRouter = Router();

companiesRouter.get('/', (req, res) => res.json(queryCompanies(req.query)));

companiesRouter.get('/stats', (_req, res) => {
  const all = queryCompanies({});
  const by = (k) => all.filter((c) => c.scrapeStatus === k).length;
  res.json({ total: all.length, withCareers: all.filter((c) => c.careersUrl).length, active: by('active'), noRoles: by('no_roles'), error: by('error'), unchecked: all.filter((c) => !c.scrapeStatus).length });
});

const pick = (b) => {
  const out = {};
  if (b.name !== undefined) out.name = String(b.name).trim();
  for (const k of ['website', 'careersUrl']) {
    if (b[k] !== undefined) {
      const u = b[k] ? normalizeUrl(b[k]) : null;
      if (b[k] && !u) throw httpError(400, `${k} must be an http(s) URL`);
      out[k] = u;
    }
  }
  for (const k of ['primaryEmail', 'hrEmail']) {
    if (b[k] !== undefined) {
      if (b[k] && !isEmail(b[k])) throw httpError(400, `${k} is not a valid email`);
      out[k] = b[k] || null;
    }
  }
  for (const k of ['category', 'address', 'phone', 'statusNote']) if (b[k] !== undefined) out[k] = b[k] || null;
  if (b.emailVerified !== undefined) out.emailVerified = Boolean(b.emailVerified);
  return out;
};

companiesRouter.post('/', (req, res) => {
  const data = pick(req.body || {});
  if (!data.name) throw httpError(400, 'name is required');
  if (db.select().from(companies).where(eq(companies.name, data.name)).get()) throw httpError(409, 'A company with that name exists');
  const row = db.insert(companies).values({ ...data, source: 'manual', relevance: 'IT' }).returning().get();
  res.status(201).json(row);
});

companiesRouter.patch('/:id', (req, res) => {
  const id = toInt(req.params.id);
  const data = pick(req.body || {});
  const row = db.update(companies).set({ ...data, updatedAt: nowIso() }).where(eq(companies.id, id)).returning().get();
  if (!row) throw httpError(404, 'Company not found');
  res.json(row);
});

/** Sync just this company's careers page now. */
companiesRouter.post('/:id/scrape', (req, res) => {
  if (publicState().running) throw httpError(409, 'A sync is already running');
  const id = toInt(req.params.id);
  runScrape({ trigger: 'manual', companyIds: [id] }).catch((e) => console.error(e));
  res.status(202).json({ started: true });
});
