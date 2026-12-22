// Outreach email attachments. Database test: runs only with TEST_DATABASE_URL (every table is dropped).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

const url = process.env.TEST_DATABASE_URL;
const skip = !url && 'set TEST_DATABASE_URL to run database tests';
let m;
let jobId;

const base = {
  name: 'JANE DOE',
  headlines: ['SENIOR SOFTWARE ENGINEER'],
  contact: ['Islamabad, Pakistan | +92 300 0000000 | jane@example.com'],
  layout: { font: 'DejaVuSerif', align: 'center' },
  sections: [
    { title: 'SUMMARY', type: 'paragraph', paragraphs: ['Engineer with 8+ years of experience building Node.js and Go services on AWS.'] },
    { title: 'SKILLS', type: 'skills', groups: [{ label: 'Backend', items: ['Node.js', 'Go', 'PostgreSQL'] }] },
    { title: 'EXPERIENCE', type: 'experience', entries: [{ org: 'Acme', dates: '2020 – Present', role: 'Senior Engineer', blocks: [{ type: 'bullets', items: ['Built Go services on AWS serving 1M users.'] }] }] },
  ],
};

before(async () => {
  if (!url) return;
  // A database of its own (next to TEST_DATABASE_URL's), since test files run in parallel.
  const own = new URL(url);
  own.pathname = `${own.pathname}_attachments`;
  const admin = new pg.Client({ connectionString: url });
  await admin.connect();
  const name = own.pathname.slice(1);
  if (!(await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [name])).rowCount) await admin.query(`CREATE DATABASE "${name}"`);
  await admin.end();
  process.env.DATABASE_URL = own.toString();
  delete process.env.ANTHROPIC_API_KEY;
  const client = await import('../src/db/client.js');
  await client.pool.query('DROP SCHEMA IF EXISTS drizzle CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await client.migrate();
  m = { ...client, ...(await import('../src/studio/service.js')), ...(await import('../src/services/resumes.js')), ...(await import('../src/studio/render.js')) };
  await m.saveResume('SDE', await m.renderResumePdf(base), 'sde.pdf');
  const [c] = await m.q(`INSERT INTO companies (name, name_key, website, primary_email) VALUES ('Initech', 'initech', 'https://initech.example/', 'jobs@initech.example') RETURNING id`);
  const [j] = await m.q(`INSERT INTO jobs (company_id, title, title_key, normalized_title, job_url, matched_resume, tech_stack) VALUES ($1, 'Senior Go Engineer', 'senior go engineer', 'senior go engineer', 'https://initech.example/careers/go', 'SDE', 'Go, AWS') RETURNING id`, [c.id]);
  jobId = j.id;
});

after(async () => { if (m) await m.closeDb(); });

test('without a tailored resume the matching base resume is attached, and a cover letter is written', { skip }, async () => {
  const first = await m.emailAttachments(jobId);
  assert.equal(first[0].source, 'base');
  assert.equal(first[0].resumeKind, 'SDE');
  assert.equal(first[0].filename, 'Resume.pdf');
  assert.equal(first[1].source, 'missing');

  const files = await m.emailAttachments(jobId, { generate: true });
  assert.equal(files[0].source, 'base');
  assert.equal(files[1].source, 'generated');
  assert.equal(files[1].filename, 'Cover letter.pdf');
  for (const f of files) assert.equal(f.content.subarray(0, 4).toString(), '%PDF');

  const again = await m.emailAttachments(jobId, { generate: true });
  assert.equal(again[1].source, 'saved');
  assert.ok(!('content' in m.describeAttachments(again)[0]));
});

test('a tailored resume replaces the base resume', { skip }, async () => {
  await m.tailorForJob(jobId, { kind: 'SDE' });
  const files = await m.emailAttachments(jobId);
  assert.equal(files[0].source, 'tailored');
  assert.equal(files[0].content.subarray(0, 4).toString(), '%PDF');
});

test('your own files replace the resume and cover letter until removed', { skip }, async () => {
  const pdf = await m.renderResumePdf(base);
  const docx = await m.renderResumeDocx(base);
  await m.saveOwnAttachment(jobId, 'resume', 'My CV.pdf', pdf);
  await m.saveOwnAttachment(jobId, 'cover_letter', 'My letter.docx', docx);
  const files = await m.emailAttachments(jobId, { generate: true });
  assert.deepEqual(files.map((f) => [f.source, f.filename, f.label]), [['own', 'Resume.pdf', 'My CV.pdf'], ['own', 'Cover letter.docx', 'My letter.docx']]);
  assert.ok(files[0].content.equals(pdf));
  assert.ok(files[1].content.equals(docx));
  assert.match(files[1].mimeType, /wordprocessingml/);

  // Tailoring again must not push the uploaded resume out.
  await m.tailorForJob(jobId, { kind: 'SDE' });
  assert.equal((await m.emailAttachments(jobId))[0].source, 'own');

  await m.removeOwnAttachment(jobId, 'resume');
  await m.removeOwnAttachment(jobId, 'cover_letter');
  assert.deepEqual((await m.emailAttachments(jobId)).map((f) => f.source), ['tailored', 'saved']);
});

test('only real PDF and Word files are accepted as own attachments', { skip }, async () => {
  await assert.rejects(m.saveOwnAttachment(jobId, 'resume', 'cv.pdf', Buffer.from('not a pdf')), /Only PDF or Word/);
  await assert.rejects(m.saveOwnAttachment(jobId, 'resume', 'archive.zip', Buffer.from('PK\x03\x04zip', 'latin1')), /Only PDF or Word/);
  await assert.rejects(m.saveOwnAttachment(jobId, 'photo', 'cv.pdf', Buffer.from('%PDF-1.7')), /Unknown attachment/);
});
