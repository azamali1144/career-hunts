import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tailorLocal, atsScore, resumeToText } from '../src/studio/tailor.js';

const base = {
  name: 'JANE DOE',
  headlines: ['SOFTWARE ENGINEER'],
  contact: ['jane@example.com'],
  sections: [
    { title: 'SUMMARY', type: 'paragraph', paragraphs: ['Engineer with 8+ years of experience. Built React apps. Built Node.js APIs on AWS.'] },
    { title: 'SKILLS', type: 'skills', groups: [{ label: 'Frontend', items: ['React.js', 'Vue.js'] }, { label: 'Backend', items: ['Express.js', 'Node.js'] }] },
    { title: 'EXPERIENCE', type: 'experience', entries: [{ org: 'Acme', dates: '2020 – Present', role: 'Engineer', blocks: [{ type: 'bullets', items: ['Built a Vue.js dashboard.', 'Built Node.js services on AWS Lambda serving 1M users.'] }] }] },
  ],
};
const job = { title: 'Senior Backend Engineer', companyName: 'Initech', techStack: 'NodeJS, AWS, Kubernetes' };

test('ATS score rises only through skills the resume already has', () => {
  const before = atsScore(resumeToText(base), job);
  const { resume } = tailorLocal(base, job);
  const after = atsScore(resumeToText(resume), job);
  assert.ok(after.score > before.score);
  assert.deepEqual(after.missing, ['Kubernetes']);
  assert.ok(!resumeToText(resume).includes('Kubernetes'));
});

test('bullets are reordered, never reworded', () => {
  const { resume } = tailorLocal(base, job);
  const items = resume.sections[2].entries[0].blocks[0].items;
  assert.equal(items[0], 'Built Node.js services on AWS Lambda serving 1M users.');
  assert.deepEqual([...items].sort(), [...base.sections[2].entries[0].blocks[0].items].sort());
});

test('summary leads with the target role and only resume skills', () => {
  const { resume } = tailorLocal(base, job);
  assert.match(resume.sections[0].paragraphs[0], /^Targeting the Senior Backend Engineer role at Initech, with hands-on experience in NodeJS and AWS\. Engineer with 8\+ years/);
});

test('accepted keywords go on the key skills line and lift the score; rejected ones stay out', async () => {
  const { tailorResume } = await import('../src/studio/tailor.js');
  const jobK = { ...job, techStack: 'NodeJS, AWS, Kubernetes, Terraform' };
  const r = await tailorResume(base, jobK, { accepted: ['kubernetes', 'Docker'], rejected: ['Terraform', 'Kubernetes'] });
  const text = resumeToText(r.resume);
  assert.ok(text.includes('Kubernetes'));
  assert.ok(!text.includes('Terraform'));
  assert.deepEqual(r.ats.keywords.added, ['Kubernetes']);
  assert.deepEqual(r.ats.keywords.rejected, ['Terraform']);
  assert.deepEqual(r.ats.keywords.missing, []);
  assert.ok(r.ats.after.score > r.ats.before.score);
  const bullets = r.resume.sections.find((s) => s.type === 'experience').entries[0].blocks[0].items;
  assert.ok(bullets.every((b) => !b.includes('Kubernetes')), 'experience bullets are never changed');
  const all = await tailorResume(base, jobK, { accepted: ['Kubernetes', 'Terraform'] });
  assert.equal(all.ats.after.score, 100);
});

test('cleanDecisions keeps only missing JD keywords, in the JD spelling', async () => {
  const { cleanDecisions } = await import('../src/studio/tailor.js');
  const before = { missing: ['Kubernetes', 'Terraform'] };
  assert.deepEqual(cleanDecisions(before, { accepted: ['KUBERNETES', 'React'], rejected: ['kubernetes', 'terraform'] }), { accepted: ['Kubernetes'], rejected: ['Terraform'] });
});

test('the local cover letter names accepted keywords', async () => {
  const { coverLetterLocal } = await import('../src/studio/coverLetter.js');
  const { text } = coverLetterLocal(base, { ...job, companyName: 'Initech' }, 'Jane Doe', {}, ['Kubernetes']);
  assert.match(text, /I also work with Kubernetes/);
  assert.doesNotMatch(coverLetterLocal(base, job, 'Jane Doe', {}).text, /Kubernetes/);
});

test('the local cover letter is short and precise', async () => {
  const { coverLetterLocal, shortBullet } = await import('../src/studio/coverLetter.js');
  const { text } = coverLetterLocal(base, { ...job, companyName: 'Initech' }, 'Jane Doe', {});
  const words = (text.match(/\S+/g) || []).length;
  assert.ok(words <= 240, `letter has ${words} words`);
  assert.match(text, /^Dear Hiring Manager,/);
  assert.match(text, /Initech/);
  assert.match(text, /Sincerely,\nJane Doe\nEnclosure$/);
  assert.doesNotMatch(text, /\b(19|20)\d{2}\b.*\b(January|February|March|April|May|June|July|August|September|October|November|December)\b/);
  const long = 'Designed and implemented a scalable microservices architecture for a high-volume streaming platform, improving throughput by 40% across all regions, and reducing infrastructure cost by 25% while keeping latency under 100ms for millions of users every day.';
  const b = shortBullet(long);
  assert.ok((b.match(/\S+/g) || []).length <= 28 && b.endsWith('.'));
});
