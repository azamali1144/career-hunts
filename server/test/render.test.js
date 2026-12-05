import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emphasisRuns, resumeStyle } from '../src/studio/render.js';

test('emphasisRuns bolds whole-word phrases, longest first', () => {
  const runs = emphasisRuns('Built with Node.js and Nest.js, Node.js again; Nodejs not', ['Node.js', 'Nest.js, Node.js']);
  const em = runs.filter((r) => r.em).map((r) => r.t);
  assert.deepEqual(em, ['Node.js', 'Nest.js, Node.js']);
  assert.equal(runs.map((r) => r.t).join(''), 'Built with Node.js and Nest.js, Node.js again; Nodejs not');
});

test('resumeStyle follows the base resume font', () => {
  assert.equal(resumeStyle({ layout: { font: 'Inter', align: 'left' } }), 'modern');
  assert.equal(resumeStyle({ layout: { font: 'DejaVuSerif', align: 'center' } }), 'classic');
  assert.equal(resumeStyle({ layout: { align: 'center' } }), 'classic');
});
