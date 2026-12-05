import { Router } from 'express';
import { eq } from 'drizzle-orm';
import { db, one, nowIso } from '../db/client.js';
import { companies } from '../db/schema.js';
import { queryCompanies } from '../services/queries.js';
import { normalizeUrl, isEmail, normalizeCompanyName } from '../services/normalize.js';
import { runScrape, publicState } from '../scraper/run.js';
import { toInt, httpError } from './util.js';
import { cleanPlace } from '../services/locations.js';

export const companiesRouter = Router();

companiesRouter.get('/', async (req, res) => res.json(await queryCompanies(req.query)));

companiesRouter.get('/stats', async (req, res) => {
  const { country, city, area } = req.query;
  const all = await queryCompanies({ country, city, area });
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
  for (const k of ['country', 'city', 'area']) if (b[k] !== undefined) out[k] = cleanPlace(b[k]);
  if (b.emailVerified !== undefined) out.emailVerified = Boolean(b.emailVerified);
  return out;
};

companiesRouter.post('/', async (req, res) => {
  const data = pick(req.body || {});
  if (!data.name) throw httpError(400, 'name is required');
  if (await one(db.select().from(companies).where(eq(companies.name, data.name)))) throw httpError(409, 'A company with that name exists');
  const row = await one(db.insert(companies).values({ ...data, nameKey: normalizeCompanyName(data.name), source: 'manual', relevance: 'IT' }).returning());
  res.status(201).json(row);
});

companiesRouter.patch('/:id', async (req, res) => {
  const id = toInt(req.params.id);
  const data = pick(req.body || {});
  if (data.name) data.nameKey = normalizeCompanyName(data.name);
  const row = await one(db.update(companies).set({ ...data, updatedAt: nowIso() }).where(eq(companies.id, id)).returning());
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
