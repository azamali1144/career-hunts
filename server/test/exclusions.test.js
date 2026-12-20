// Company exclusion list. Pure parsing tests always run; database tests need TEST_DATABASE_URL
// (a disposable PostgreSQL database: every table in it is dropped).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
// The service opens a pool lazily, so point it at the test database before it loads.
if (url) process.env.DATABASE_URL = url;
const { parseEntry, parseEntries, ruleForCompany } = await import('../src/services/exclusions.js');

test('a typed line is a website or a company name', () => {
  assert.deepEqual(parseEntry('https://www.Securiti.ai/careers'), { label: 'securiti.ai', nameKey: null, domain: 'securiti.ai' });
  assert.deepEqual(parseEntry('10pearls.com'), { label: '10pearls.com', nameKey: null, domain: '10pearls.com' });
  assert.deepEqual(parseEntry('  Systems   Limited '), { label: 'Systems Limited', nameKey: 'systems', domain: null });
  assert.equal(parseEntry('   '), null);
  assert.equal(parseEntries('Securiti\n\n10pearls.com; Arbisoft').length, 3);
});

test('a company row gives its name and its own domain, never a shared host', () => {
  assert.deepEqual(ruleForCompany({ name: 'Securiti / Veeam Office', website: 'https://securiti.ai/' }), { label: 'Securiti / Veeam Office', nameKey: 'securiti veeam office', domain: 'securiti.ai' });
  assert.equal(ruleForCompany({ name: 'Tiny Co', website: 'https://www.linkedin.com/company/tiny' }).domain, null);
});

const skip = !url && 'set TEST_DATABASE_URL to run database tests';
let m;

before(async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const client = await import('../src/db/client.js');
  await client.pool.query('DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await client.migrate();
  m = { ...client, ...(await import('../src/services/exclusions.js')), ...(await import('../src/services/queries.js')), ...(await import('../src/services/locations.js')) };
  await m.q(`INSERT INTO companies (name, name_key, website, careers_url, country, city, area) VALUES
    ('Securiti AI', 'securiti ai', 'https://securiti.ai/', null, 'Pakistan', 'Islamabad', 'Gulberg'),
    ('Securiti / Veeam Office', 'securiti veeam office', 'https://www.securiti.ai/', null, 'Pakistan', 'Islamabad', 'Gulberg'),
    ('10Pearls Islamabad', '10pearls islamabad', 'https://jobs.10pearls.com/', null, 'Pakistan', 'Islamabad', 'Gulberg'),
    ('Pearl Soft', 'pearl soft', 'https://pearlsoft.example/', null, 'Pakistan', 'Islamabad', 'Gulberg')`);
  for (const [cid, title] of [[1, 'ML Engineer'], [2, 'Platform Engineer'], [3, 'AI Architect'], [4, 'Node.js Developer']]) {
    await m.q(`INSERT INTO jobs (company_id, title, title_key, normalized_title, matched_resume, fit_score) VALUES ($1, $2, $3, $3, 'AI', 'Good')`, [cid, title, title.toLowerCase()]);
  }
});

after(async () => { if (m) await m.closeDb(); });

const feed = async () => (await m.queryJobs({})).map((j) => j.company).sort();

test('excluded companies and their jobs leave the feed, counts and places, and come back when removed', { skip }, async () => {
  assert.equal((await feed()).length, 4);
  const r = await m.addExclusions({ text: 'Securiti\n10pearls.com' });
  assert.equal(r.added, 2);
  assert.deepEqual(await feed(), ['Pearl Soft']);
  assert.equal((await m.kpis({})).total, 1);
  assert.equal((await m.locationTree()).jobs, 1);
  assert.deepEqual((await m.queryCompanies({ excluded: 'only' })).map((c) => c.name).sort(), ['10Pearls Islamabad', 'Securiti / Veeam Office', 'Securiti AI']);
  assert.equal((await m.addExclusions({ text: 'securiti' })).duplicates, 1);

  const list = await m.listExclusions();
  const sec = list.find((x) => x.label === 'Securiti');
  assert.equal(sec.companies, 2);
  assert.equal(sec.jobs, 2);

  for (const x of list) await m.removeExclusion(x.id);
  assert.equal((await feed()).length, 4);
});

test('hiding a company row covers its other listings on the same website', { skip }, async () => {
  await m.addExclusions({ companyIds: [2] });
  assert.deepEqual(await feed(), ['10Pearls Islamabad', 'Pearl Soft']);
  assert.deepEqual(await m.excludedCompanyIds(), [1, 2]);
  await m.clearExclusions();
});
