import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseAddresses, outreachRecipients } from '../src/studio/service.js';

test('parseAddresses splits on commas, semicolons and spaces and de-duplicates', () => {
  assert.deepEqual(parseAddresses('A@x.com, b@y.com; a@x.com  c@z.io'), ['a@x.com', 'b@y.com', 'c@z.io']);
  assert.deepEqual(parseAddresses(null), []);
  assert.deepEqual(parseAddresses(['HR@x.com', ' ']), ['hr@x.com']);
});

test('outreachRecipients keeps each address in one list, To before CC before BCC', () => {
  const r = outreachRecipients({ to: 'a@x.com, b@x.com', cc: 'b@x.com, c@x.com', bcc: 'a@x.com; d@x.com' });
  assert.deepEqual(r, { to: ['a@x.com', 'b@x.com'], cc: ['c@x.com'], bcc: ['d@x.com'] });
});

test('outreachRecipients rejects something that is not an address', () => {
  assert.throws(() => outreachRecipients({ to: 'a@x.com', cc: 'not-an-email' }), /Not an email address: not-an-email/);
});
