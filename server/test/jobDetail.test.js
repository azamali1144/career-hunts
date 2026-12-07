import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linkedinId, parseLinkedin, workdayApiUrl, sectionForTitle, descriptionFromHtml, titleScore, sourceOf, detailLinks } from '../src/services/jobDetail.js';

const para = (n) => Array.from({ length: n }, (_, i) => `<li>Build and run Node.js and Python services on AWS, item ${i}.</li>`).join('');

test('linkedinId reads view URLs, slugs and currentJobId', () => {
  assert.equal(linkedinId('https://www.linkedin.com/jobs/view/4487728923'), '4487728923');
  assert.equal(linkedinId('https://pk.linkedin.com/jobs/view/senior-python-developer-at-acme-4487728923?trk=x'), '4487728923');
  assert.equal(linkedinId('https://www.linkedin.com/jobs/search/?currentJobId=4401234567'), '4401234567');
});

test('parseLinkedin takes the description markup and criteria', () => {
  const html = `<div class="decorated-job-posting__details"><div class="show-more-less-html__markup"><p>About the role</p><ul>${para(6)}</ul></div>
  <ul><li class="description__job-criteria-item"><h3 class="description__job-criteria-subheader">Seniority level</h3><span class="description__job-criteria-text">Mid-Senior level</span></li></ul></div>`;
  const t = parseLinkedin(html);
  assert.match(t, /About the role/);
  assert.match(t, /Seniority level: Mid-Senior level/);
});

test('workdayApiUrl maps a job page to the CXS API', () => {
  assert.equal(workdayApiUrl('https://curemd.wd1.myworkdayjobs.com/en-US/CureMD/job/Lahore/Principal-AI-Engineer_JR102208'),
    'https://curemd.wd1.myworkdayjobs.com/wday/cxs/curemd/CureMD/job/Lahore/Principal-AI-Engineer_JR102208');
});

test('sectionForTitle isolates one role on a page that lists several', () => {
  const html = `<html><body><nav>Home Careers</nav><h1>Careers</h1>
    <h3>Senior Python Developer</h3><p>We need a senior Python developer.</p><ul>${para(5)}</ul>
    <h3>Graphic Designer</h3><p>Design things in Figma all day long for clients.</p><ul><li>Adobe</li></ul>
    <footer>contact</footer></body></html>`;
  const t = sectionForTitle(html, 'Sr. Python Developer');
  assert.match(t, /senior Python developer/);
  assert.doesNotMatch(t, /Figma/);
});

test('sectionForTitle reads an accordion card', () => {
  const html = `<div class="jobs"><div class="card"><button>MERN Stack Developer</button><div class="panel"><p>Role details</p><ul>${para(5)}</ul></div></div>
    <div class="card"><button>Sales Executive</button><div class="panel"><p>Sell</p></div></div></div>`;
  assert.match(sectionForTitle(html, 'MERN Stack Developer'), /Role details/);
});

test('descriptionFromHtml: JSON-LD first, main content only on a job page, never a whole listing page', () => {
  const ld = `<script type="application/ld+json">{"@type":"JobPosting","title":"AI Engineer","description":"<ul>${para(5)}</ul>"}</script>`;
  assert.equal(descriptionFromHtml(ld, 'https://x.com/careers', 'AI Engineer').how, 'json-ld');
  const page = `<main><h2>Overview</h2><p>${'Lots of detail about the job. '.repeat(20)}</p></main>`;
  assert.equal(descriptionFromHtml(page, 'https://x.com/jobs/senior-full-stack-ai-engineer/', 'Senior Full Stack AI Engineer').how, 'page');
  assert.equal(descriptionFromHtml(page, 'https://x.com/careers', 'Senior Full Stack AI Engineer'), null);
});

test('detailLinks finds the job detail link on a listing page', () => {
  const html = `<a href="/careers">Careers</a><div class="job"><h3>Lead Full Stack Developer</h3><a href="/job-detail/lead-full-stack-developer">Apply</a></div><a href="/job-detail/hr-officer">HR Officer</a>`;
  assert.deepEqual(detailLinks(html, 'https://x.com/careers', 'Lead Full Stack Developer'), ['https://x.com/job-detail/lead-full-stack-developer']);
});

test('titleScore and sourceOf', () => {
  assert.ok(titleScore('Senior Software Engineer (Node.js)', 'Senior Software Engineer - Node.js') >= 0.9);
  assert.ok(titleScore('Senior Software Engineer', 'Graphic Designer') < 0.3);
  assert.equal(sourceOf('https://pk.indeed.com/viewjob?jk=1'), 'indeed');
  assert.equal(sourceOf('https://apply.workable.com/j/8A72D35C1B'), 'workable');
  assert.equal(sourceOf('https://acme.com/careers'), 'site');
});
