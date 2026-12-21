import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emailLocal, lintEmail } from '../src/studio/email.js';

const resume = {
  name: 'JANE DOE', headlines: ['SOFTWARE ENGINEER'], contact: [],
  sections: [
    { title: 'SUMMARY', type: 'paragraph', paragraphs: ['Engineer with 8+ years of experience.'] },
    { title: 'EXPERIENCE', type: 'experience', entries: [{ org: 'Acme, Islamabad', dates: '2020 – Present', role: 'Engineer', blocks: [{ type: 'bullets', items: ['Built Node.js services on AWS Lambda serving 1M users, improving uptime by 30%.'] }] }] },
  ],
};

test('local email follows the tone rules', () => {
  const { subject, body } = emailLocal(resume, { title: 'Backend Engineer', companyName: 'Initech', techStack: 'Node.js, AWS' }, 'Jane Doe');
  assert.equal(subject, 'Application for Backend Engineer - Jane Doe');
  assert.deepEqual(lintEmail(body), []);
  assert.match(body, /Backend Engineer role at Initech\. I have 8\+ years/);
  assert.match(body, /attached/);
});

test('lintEmail flags buzzwords and length', () => {
  const p = lintEmail(`Hi team,\n\nI am thrilled to leverage ${'word '.repeat(120)}\n\nThanks,\nX`);
  assert.ok(p.some((x) => x.includes('banned')));
  assert.ok(p.some((x) => x.includes('words')));
});

test('shortCompany drops legal suffixes', async () => {
  const { shortCompany } = await import('../src/studio/text.js');
  assert.equal(shortCompany('Emumba Private Limited'), 'Emumba');
  assert.equal(shortCompany('Texinity Technologies (SMC - PVT) Ltd'), 'Texinity Technologies');
  assert.equal(shortCompany('AlphaBOLD Pakistan Pvt Ltd - Islamabad'), 'AlphaBOLD Pakistan');
});

test('shortRole keeps only the role for subjects', async () => {
  const { shortRole } = await import('../src/studio/text.js');
  assert.equal(shortRole('Senior Software Engineer, Test Product Engineering Bengaluru Securiti AI', 'Securiti / Veeam Office'), 'Senior Software Engineer');
  assert.equal(shortRole('Sr. Python Developer (Remote) - Lahore', 'X'), 'Sr. Python Developer');
  assert.equal(shortRole('Full Stack Developer at Emumba', 'Emumba Pvt Ltd'), 'Full Stack Developer');
  assert.equal(shortRole('Backend Engineer', 'Initech'), 'Backend Engineer');
});

const mixed = {
  name: 'MUHAMMAD AZAM', headlines: ['SOFTWARE ENGINEER'], contact: [],
  sections: [
    { title: 'SUMMARY', type: 'paragraph', paragraphs: ['Engineer with 10+ years of experience in Python, Node.js, PHP, Docker, Agile and testing.'] },
    { title: 'EXPERIENCE', type: 'experience', entries: [
      { org: 'Mobinspire, Islamabad', dates: '2016 – 2019', role: 'Lead', blocks: [{ type: 'bullets', items: [
        'Migrated a PHP monolith to a scalable Node.js-based microservices architecture on AWS and transitioned from MySQL to MongoDB, cutting costs by 40%.',
      ] }] },
      { org: 'AladdinB2B, Dubai', dates: '2022 – Present', role: 'Engineer', blocks: [{ type: 'bullets', items: [
        'Built Python FastAPI services and REST APIs for supplier search.',
      ] }] },
    ] },
  ],
};

test('email leads with the stack in the job title, not a competing one', async () => {
  const job = { title: 'Senior Software Engineer - Python', companyName: 'Convo', jobDescriptionRaw: `${'We build voice products. '.repeat(6)}\nRequirements:\n- Python, microservices and REST APIs\n- Docker, Agile, testing\n- Experience with AWS` };
  const { body } = emailLocal(mixed, job, 'Muhammad Azam');
  assert.match(body, /mostly with Python/);
  assert.match(body, /At AladdinB2B, I built Python FastAPI services/);
  assert.doesNotMatch(body, /PHP|Node\.js/);
  assert.deepEqual(lintEmail(body), []);
});

test('with no description the title decides the stack', async () => {
  const { rankJobSkills } = await import('../src/studio/jdFocus.js');
  const ranked = rankJobSkills({ title: 'Python Developer' }).map((x) => x.skill);
  assert.equal(ranked[0], 'Python');
  assert.ok(ranked.includes('Django'));
  const { body } = emailLocal(mixed, { title: 'Python Developer', companyName: 'Initech' }, 'Muhammad Azam');
  assert.match(body, /mostly with Python/);
  assert.doesNotMatch(body, /PHP|Node\.js|I saw in your posting/);
});

test('a PHP role still gets the PHP project', async () => {
  const { body } = emailLocal(mixed, { title: 'Senior PHP Developer', companyName: 'Initech' }, 'Muhammad Azam');
  assert.match(body, /mostly with PHP/);
  assert.match(body, /Mobinspire/);
});
