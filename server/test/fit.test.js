import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateFitLocal } from '../src/services/fit.js';
import { isNonPostingUrl } from '../src/services/normalize.js';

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
  const r = evaluateFitLocal({ title: 'Senior Backend Engineer', techStack: 'Node.js, MongoDB, Redis, Kafka, GraphQL' }, texts);
  assert.equal(r.matchedResume, 'SDE');
  assert.match(r.fitReasoning, /gaps:/);
});

test('off-stack, non-engineering and headline titles are rejected', () => {
  for (const title of ['Java Developer', 'Senior .NET Developer', 'Ruby on Rails Engineer', 'Senior C++ Engineer', 'Rust Developer',
    'Data Enrichment Specialist', 'IT Administrator', 'Test Manager - Microsoft Dynamics 365 (ERP)', 'AI-First Projects',
    'From Solving an Everyday Challenge to Building Scalable AI Systems.']) {
    assert.equal(evaluateFitLocal({ title }, texts).matchedResume, null, title);
  }
  const javaShop = evaluateFitLocal({ title: 'Senior Software Engineer', jobDescriptionRaw: 'Java 17, Spring Boot, Hibernate, Kafka' }, texts);
  assert.equal(javaShop.matchedResume, null);
  const nodeShop = evaluateFitLocal({ title: 'Senior Software Engineer', jobDescriptionRaw: 'Node.js, TypeScript, AWS; Java is a plus' }, texts);
  assert.equal(nodeShop.matchedResume, 'SDE');
});

test('little overlap with the resumes is rejected', () => {
  const r = evaluateFitLocal({ title: 'Senior Software Engineer', techStack: 'Go, gRPC, Cassandra, Terraform, Snowflake, dbt' }, texts);
  assert.equal(r.matchedResume, null);
});

test('links to LinkedIn Learning, courses and services pages are not postings', () => {
  assert.equal(isNonPostingUrl('https://www.linkedin.com/learning/topics/devops?trk=x'), true);
  assert.equal(isNonPostingUrl('https://www.alfateemacademy.com/course/php-programming/'), true);
  assert.equal(isNonPostingUrl('https://hamzawebdeveloper.com/courses/'), true);
  assert.equal(isNonPostingUrl('https://www.cortechsols.com/services/data-pipeline-engineering'), true);
  assert.equal(isNonPostingUrl('https://byte8.biz/careers'), false);
  assert.equal(isNonPostingUrl('https://updl.org/jobs/mep-design-engineer/'), false);
});
