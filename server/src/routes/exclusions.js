import { Router } from 'express';
import { addExclusions, listExclusions, removeExclusion, clearExclusions } from '../services/exclusions.js';
import { toInt, httpError } from './util.js';

/** Company exclusion list: companies (and their jobs) you never want to see. */
export const exclusionsRouter = Router();

exclusionsRouter.get('/', async (_req, res) => res.json(await listExclusions()));

/** Body: { text: "one company or website per line" } and/or { companyIds: [..] }. */
exclusionsRouter.post('/', async (req, res) => {
  const { text, companyIds } = req.body || {};
  if (!String(text || '').trim() && !(Array.isArray(companyIds) && companyIds.length)) throw httpError(400, 'Type at least one company name or website');
  const r = await addExclusions({ text, companyIds: Array.isArray(companyIds) ? companyIds : [] });
  res.status(r.added ? 201 : 200).json(r);
});

exclusionsRouter.delete('/', async (_req, res) => res.json({ removed: await clearExclusions() }));

exclusionsRouter.delete('/:id', async (req, res) => {
  if (!(await removeExclusion(toInt(req.params.id)))) throw httpError(404, 'Not on the list');
  res.json({ removed: 1 });
});
