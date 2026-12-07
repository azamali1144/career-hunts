import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchFor } from '../src/services/match.js';

const texts = {
  SDE: 'Senior engineer. Node.js, NestJS, Express, React, MongoDB, AWS Lambda, Docker, TypeScript.',
  AI: 'AI engineer. Python, LangChain, LangGraph, RAG, OpenAI, AWS, Docker.',
};

test('match percentage is the share of the job skills on the matched resume', () => {
  const m = matchFor({ title: 'Senior Node.js Developer', techStack: 'Node.js, React, MongoDB, Kubernetes', matchedResume: 'SDE' }, texts);
  assert.equal(m.resume, 'SDE');
  assert.ok(m.total >= 4);
  assert.ok(m.matched.length >= 3);
  assert.ok(m.missing.some((s) => /kubernetes/i.test(s)));
  assert.equal(m.percent, Math.round((m.matched.length / m.total) * 100));
});

test('a Both job uses the better resume, and a job without skills has no percentage', () => {
  const both = matchFor({ title: 'AI Engineer', techStack: 'Python, LangGraph, RAG', matchedResume: 'Both' }, texts);
  assert.equal(both.resume, 'AI');
  assert.equal(both.percent, 100);
  assert.equal(matchFor({ title: 'Senior Engineer', techStack: '', matchedResume: 'SDE' }, texts).percent, null);
});

const longDesc = (s) => `${s} `.repeat(3) + 'We are a growing product team building software for customers across the region and value ownership.';

test('with a description, the resume that matches the description wins over the title and the stored pick', async () => {
  const { bestByDescription } = await import('../src/services/match.js');
  const { evaluateFitLocal } = await import('../src/services/fit.js');
  // Title says AI, but the description is all backend work.
  const job = { title: 'AI Engineer', matchedResume: 'AI', jobDescriptionRaw: longDesc('You will build Node.js and NestJS APIs with Express, MongoDB, React and TypeScript on AWS Lambda.') };
  const m = matchFor(job, texts);
  assert.equal(m.resume, 'SDE');
  assert.equal(m.basis, 'description');
  assert.equal(bestByDescription(job, texts).kind, 'SDE');
  assert.equal(evaluateFitLocal(job, texts).matchedResume, 'SDE');
});

test('without a description the title decides, and a tie goes to the title', () => {
  const noDesc = matchFor({ title: 'AI Engineer', techStack: 'Docker, AWS', matchedResume: 'AI', jobDescriptionRaw: 'short' }, texts);
  assert.equal(noDesc.resume, 'AI');
  assert.equal(noDesc.basis, 'title');
  const tie = matchFor({ title: 'Senior Backend Engineer', jobDescriptionRaw: longDesc('Docker and AWS experience.') }, texts);
  assert.equal(tie.resume, 'SDE');
});
