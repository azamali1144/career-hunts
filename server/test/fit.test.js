import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFitLocal } from '../src/services/fit.js';

const texts = {
  AI: 'LangGraph CrewAI RAG LLM Python Flask Node.js NestJS AWS GCP Docker Kubernetes PostgreSQL MongoDB NLP',
  SDE: 'Node.js NestJS Express React Vue MongoDB Elasticsearch AWS Lambda Docker Kubernetes PostgreSQL TypeScript',
};

test('AI role goes to AI resume', () => {
  const r = evaluateFitLocal({ title: 'Senior AI Engineer', techStack: 'LLMs, RAG, LangGraph, Python' }, texts);
  assert.equal(r.matchedResume, 'AI');
  assert.equal(r.fitScore, 'Strong');
});

test('backend role goes to SDE resume', () => {
  const r = evaluateFitLocal({ title: 'Senior Backend Engineer', techStack: 'Node.js, NestJS, MongoDB, AWS' }, texts);
  assert.equal(r.matchedResume, 'SDE');
});

test('junior, QA and sales roles are rejected', () => {
  assert.equal(evaluateFitLocal({ title: 'Junior Front-end Developer' }, texts).matchedResume, null);
  assert.equal(evaluateFitLocal({ title: 'SQA Engineer' }, texts).matchedResume, null);
  assert.equal(evaluateFitLocal({ title: 'International Sales Executive' }, texts).matchedResume, null);
});

test('gaps are reported, not invented', () => {
  const r = evaluateFitLocal({ title: 'Senior .NET Developer', techStack: 'C#, ASP.NET, SQL Server, Azure' }, texts);
  assert.match(r.fitReasoning, /gaps:/);
});
