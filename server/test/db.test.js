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

test('company import adds new places once and skips companies already listed', { skip }, async () => {
  const { parseCsv, mapCompanyRows } = await import('../src/db/importers.js');
  const { importCompanies } = await import('../src/services/companyImport.js');
  const { locationTree } = await import('../src/services/locations.js');
  const csv = [
    'Business Name,Category,Address,Website',
    '"Acme Labs, Islamabad",Software company,"Plot 1, F-7 Markaz, Islamabad",https://www.acme.example/about',
    'Blue Soft,Software company,"Jinnah Avenue, Blue Area, Islamabad",https://bluesoft.example',
    'Blue Soft Pvt Ltd,Software company,"Jinnah Avenue, Blue Area, Islamabad",https://bluesoft.example/',
    'Sector Apps,IT services,"Street 4, I-8/4, Islamabad",https://sectorapps.example',
    'Marble House,Marble supplier,"G-9 Markaz, Islamabad",',
    'Other Co,Software company,,https://other.example',
  ].join('\n');
  const [header, ...data] = parseCsv(csv);
  const rows = mapCompanyRows(header, data);
  const preview = await importCompanies(rows, { city: 'Islamabad', dryRun: true });
  assert.equal(preview.added, 3);
  assert.equal(preview.alreadyListed, 3); // Acme (website), Blue Soft twice in the file, Other Co
  assert.equal(await (await m.q1('SELECT COUNT(*)::int n FROM companies')).n, 3, 'dry run writes nothing');

  const done = await importCompanies(rows, { city: 'Islamabad' });
  assert.equal(done.added, 3);
  const added = await m.q('SELECT name, country, city, area, relevance FROM companies WHERE id > 3 ORDER BY name');
  assert.deepEqual(added.map((c) => [c.name, c.city, c.area, c.relevance]), [
    ['Blue Soft', 'Islamabad', 'Blue Area', 'IT'],
    ['Marble House', 'Islamabad', 'G-9', 'Non-IT'],
    ['Sector Apps', 'Islamabad', 'I-8', 'IT'],
  ]);
  const again = await importCompanies(rows, { city: 'Islamabad' });
  assert.equal(again.added, 0, 'a second import adds nothing');

  const tree = await locationTree();
  const isb = tree.countries.find((c) => c.country === 'Pakistan').cities.find((c) => c.city === 'Islamabad');
  assert.deepEqual(isb.areas.map((a) => a.area).sort(), ['Blue Area', 'G-9', 'I-8']);
});

test('city sheets: metro towns, generic names, LinkedIn links and place spelling', { skip }, async () => {
  const { mapCompanyRows } = await import('../src/db/importers.js');
  const { importCompanies, normalizeRelevance } = await import('../src/services/companyImport.js');
  assert.equal(normalizeRelevance('Non-IT (check)'), 'Non-IT');
  assert.equal(normalizeRelevance('Freelancer / unclear (check)'), 'Unclear');
  assert.equal(normalizeRelevance('IT'), 'IT');
  const header = ['Business Name', 'Area', 'Area Source', 'City', 'Region', 'Country', 'Category', 'Address', 'Phone', 'Website', 'Website Status', 'Careers Page', 'HR Email', 'Email', 'Email Check', 'Relevance'];
  const data = [
    ['Taxila Soft', 'Taxila', 'address', 'Taxila', 'Punjab', 'Pakistan', 'Software company', 'GT Road, Taxila', '0300 1111111', 'https://taxilasoft.example', 'Verified', 'None found on site', null, 'hi@taxilasoft.example', 'Shown on company site', 'IT'],
    ['Software House', 'Saddar', 'address', 'Rawalpindi', 'Punjab', 'Pakistan', 'Software company', 'Bank Road, Saddar', '0300 2222222', null, 'No website on Maps', null, null, null, null, 'IT'],
    ['Software House', 'Saddar', 'address', 'Rawalpindi', 'Punjab', 'Pakistan', 'Software company', 'Kashmir Road, Saddar', '0300 3333333', null, 'No website on Maps', null, null, null, null, 'IT'],
    ['Pindi Links', 'saddar', 'address', 'Rawalpindi', 'Punjab', 'Pakistan', 'Software company', 'Mall Road', null, 'https://pindilinks.example', 'Verified', 'https://www.linkedin.com/company/pindilinks/jobs/', null, null, null, 'Non-IT (check)'],
    ['Somewhere Co', 'Rawalpindi (exact area unknown)', 'map pin', 'Rawalpindi', 'Punjab', 'Pakistan', 'IT services', '', null, 'https://somewhere.example', 'Verified', 'https://somewhere.example/careers', null, null, null, 'IT'],
  ];
  const rows = mapCompanyRows(header, data);
  assert.equal(rows[0].emailVerified, true);
  const s = await importCompanies(rows, {});
  assert.equal(s.added, 5, 'two different "Software House" shops are both kept');
  assert.equal(s.onLinkedIn, 1);
  const got = await m.q(`SELECT name, city, area, relevance, careers_checked_at IS NOT NULL AS checked FROM companies WHERE city = 'Rawalpindi' ORDER BY id`);
  assert.deepEqual(got.map((c) => [c.city, c.area]), [['Rawalpindi', 'Taxila'], ['Rawalpindi', 'Saddar'], ['Rawalpindi', 'Saddar'], ['Rawalpindi', 'Saddar'], ['Rawalpindi', null]]);
  assert.equal(got[3].relevance, 'Non-IT');
  assert.equal(got[0].checked, true, 'researched without a careers page: no immediate website hunt');
  assert.equal(got[4].checked, false);
  assert.equal((await importCompanies(rows, {})).added, 0, 're-import adds nothing');
});

test('your own labels: set-aside jobs leave the feed, labels are not "applied"', { skip }, async () => {
  const { queryJobs, kpis } = await import('../src/services/queries.js');
  const other = await company(3);
  const mk = async (title) => (await m.upsertJob({ company: other, companyId: 3, title, jobUrl: `https://other.example/jobs/${encodeURIComponent(title)}` })).job.id;
  const [held, ignored, sent] = [await mk('Python Developer'), await mk('AI Engineer'), await mk('Backend Engineer')];
  await m.updateApplication(held, { status: 'Hold' });
  await m.updateApplication(ignored, { status: 'Unable to apply' });
  await m.updateApplication(sent, { status: 'Applied' });
  const app = async (id) => m.q1('SELECT status, applied_at FROM applications WHERE job_id = $1', [id]);
  assert.equal((await app(held)).applied_at, null, 'a label is not an application');
  assert.ok((await app(sent)).applied_at);

  const ids = async (query) => (await queryJobs({ companyId: undefined, ...query })).filter((r) => r.companyId === 3).map((r) => r.id);
  assert.ok(!(await ids({})).includes(ignored), 'Ignore is hidden from the feed');
  assert.ok((await ids({})).includes(held));
  assert.deepEqual(await ids({ status: 'Unable to apply' }), [ignored], 'but shows when you filter for it');
  assert.ok((await ids({ setAside: 'show' })).includes(ignored));
  const applied = await ids({ applied: 'true' });
  assert.ok(applied.includes(sent) && !applied.includes(held) && !applied.includes(ignored));

  const k = await kpis({});
  assert.equal(k.setAside, 1);
  assert.equal(k.myLabels, 1);
  const all = await m.q1(`SELECT COUNT(*)::int n FROM jobs WHERE is_active`);
  assert.equal(k.total, all.n - 1, 'set-aside jobs are left out of the total');
});
