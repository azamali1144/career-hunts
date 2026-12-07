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
