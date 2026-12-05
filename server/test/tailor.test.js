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
