import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jobSource } from '../src/services/jobSource.js';

test('job source comes from the posting link and how the job was added', () => {
  assert.equal(jobSource({ jobUrl: 'https://www.linkedin.com/jobs/view/123', ingestedVia: 'Ingested from Lahore_Matching_Jobs.html' }).label, 'LinkedIn');
  assert.equal(jobSource({ jobUrl: 'https://www.linkedin.com/jobs/view/123', ingestedVia: 'Ingested from Lahore_Matching_Jobs.html' }).methodLabel, 'Imported from Lahore_Matching_Jobs.html');
  assert.equal(jobSource({ jobUrl: 'https://emumba.pinpointhq.com/postings/1', ingestedVia: 'Ingested from scraper (pinpoint)' }).label, 'Pinpoint');
  assert.equal(jobSource({ jobUrl: 'https://careers.acme.com/jobs/7', website: 'https://www.acme.com', ingestedVia: 'Ingested from scraper (html)' }).label, 'Company careers page');
  assert.equal(jobSource({ jobUrl: 'https://careers.acme.com/jobs/7', website: 'https://www.acme.com', ingestedVia: 'Ingested from scraper (html)' }).methodLabel, 'Career sync');
  assert.equal(jobSource({ jobUrl: 'https://jobs.other.io/x', website: 'https://acme.com' }).label, 'other.io');
  assert.equal(jobSource({ jobUrl: null, ingestedVia: 'Ingested from manual entry' }).label, 'Added by you');
});

test('aggregator links are named and flagged; a dead site only matters without a working link', async () => {
  const { jobHealth } = await import('../src/services/jobSource.js');
  const heave = { jobUrl: 'https://www.jobz.pk/front-end-developer-jobs/', website: 'https://heavestack.com', careersUrl: 'https://www.jobz.pk/front-end-developer-jobs/', websiteStatus: 'Down (DNS: not found)' };
  assert.equal(jobSource(heave).label, 'Jobz.pk');
  assert.equal(jobSource(heave).kind, 'aggregator');
  assert.deepEqual(jobHealth(heave).issues.map((i) => i.code), ['aggregator', 'site-down']);
  assert.equal(jobHealth({ jobUrl: 'https://www.linkedin.com/jobs/view/42', website: 'https://dead.com', websiteStatus: 'Down (no response)' }).ok, true);
  assert.deepEqual(jobHealth({ jobUrl: 'https://www.linkedin.com/jobs/search/?keywords=node' }).issues.map((i) => i.code), ['listing']);
  assert.equal(jobHealth({ jobUrl: 'https://acme.com/careers/7', website: 'https://acme.com', websiteStatus: 'Verified' }).ok, true);
});
