// Database tests. They run only when TEST_DATABASE_URL points at a disposable PostgreSQL database
// (every table in it is dropped): TEST_DATABASE_URL=postgres://... npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.TEST_DATABASE_URL;
const skip = !url && 'set TEST_DATABASE_URL to run database tests';
let m;

before(async () => {
  if (!url) return;
  process.env.DATABASE_URL = url;
  const client = await import('../src/db/client.js');
  await client.pool.query('DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await client.migrate();
  m = {
    ...client,
    ...(await import('../src/db/schema.js')),
    ...(await import('../src/services/jobs.js')),
    ...(await import('../src/services/cleanup.js')),
    ...(await import('../src/services/applications.js')),
    ...(await import('../src/services/dedupe.js')),
  };
  await m.q(`INSERT INTO companies (name, name_key, website, careers_url) VALUES
    ('Acme Labs (Pvt) Ltd', 'acme labs', 'https://acme.example/', 'https://acme.example/careers'),
    ('Acme Labs', 'acme labs', 'https://acme.example/', null),
    ('Other Co', 'other', 'https://other.example/', 'https://other.example/jobs')`);
});

after(async () => { if (m) await m.closeDb(); });

const company = async (id) => (await m.q('SELECT id, name, name_key AS "nameKey", website, careers_url AS "careersUrl" FROM companies WHERE id = $1', [id]))[0];
const count = async () => (await m.q1('SELECT COUNT(*)::int n FROM jobs')).n;

test('same role is stored once, whatever the title spelling or company row', { skip }, async () => {
  const acme = await company(1);
  const a = await m.upsertJob({ company: acme, companyId: 1, title: 'Sr. Node.js Developer', jobUrl: 'https://acme.example/careers' });
  assert.equal(a.created, true);
  for (const title of ['Senior NodeJS Developer', 'Node.js Developer (Senior)', 'Senior Node.js Developer - Islamabad']) {
    const r = await m.upsertJob({ company: acme, companyId: 1, title, jobUrl: 'https://acme.example/careers' });
    assert.equal(r.created, false, title);
  }
  // The duplicate company row ("Acme Labs" with the same website) does not get a second copy.
  const dupRow = await m.upsertJob({ company: await company(2), companyId: 2, title: 'Senior Node JS Developer' });
  assert.equal(dupRow.created, false);
  // A different role at another company is new.
  assert.equal((await m.upsertJob({ company: await company(3), companyId: 3, title: 'Senior Node.js Developer' })).created, true);
  assert.equal(await count(), 2);
});

test('the same posting URL is one job even if the title changed', { skip }, async () => {
  const other = await company(3);
  await m.upsertJob({ company: other, companyId: 3, title: 'Backend Engineer', jobUrl: 'https://other.example/jobs/42?utm_source=x' });
  const r = await m.upsertJob({ company: other, companyId: 3, title: 'Backend Engineer (Node)', jobUrl: 'http://www.other.example/jobs/42/' });
  assert.equal(r.created, false);
});

test('deleted and applied roles are never ingested again', { skip }, async () => {
  const acme = await company(1);
  const { job } = await m.upsertJob({ company: acme, companyId: 1, title: 'Python Developer' });
  await m.deleteJob(job.id);
  const again = await m.upsertJob({ company: acme, companyId: 1, title: 'Python Developer' });
  assert.ok(again.blocked);
  assert.equal(again.blocked.reason, 'deleted');

  const applied = await m.upsertJob({ company: acme, companyId: 1, title: 'AI Engineer', jobUrl: 'https://acme.example/careers/ai-engineer' });
  await m.updateApplication(applied.job.id, { status: 'Applied' });
  // Even if the listing is removed and re-posted under the duplicate company row.
  await m.q('DELETE FROM jobs WHERE id = $1', [applied.job.id]);
  const repost = await m.upsertJob({ company: await company(2), companyId: 2, title: 'AI Engineer' });
  assert.equal(repost.blocked?.reason, 'applied');
});

test('re-check removes duplicates already in the database and keeps the one you acted on', { skip }, async () => {
  // Simulate old duplicate rows (e.g. imported from SQLite) by inserting directly.
  await m.q(`INSERT INTO jobs (company_id, title, normalized_title, title_key) VALUES (3, 'Senior Sofware Engineer', 'x', 'engineer senior sofware'),
    (3, 'Senior Software Engineer', 'y', 'engineer senior software')`);
  const ids = (await m.q(`SELECT id FROM jobs WHERE company_id = 3 AND title LIKE 'Senior So%' ORDER BY id`)).map((r) => r.id);
  await m.updateApplication(ids[1], { status: 'Applied' });
  const dry = await m.recheckJobs({ dryRun: true });
  assert.ok(dry.toRemove.some((x) => x.id === ids[0] && /Duplicate/.test(x.reason)));
  await m.recheckJobs();
  const left = (await m.q(`SELECT id FROM jobs WHERE company_id = 3 AND title LIKE 'Senior So%'`)).map((r) => r.id);
  assert.deepEqual(left, [ids[1]]);
});
