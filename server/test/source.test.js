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
