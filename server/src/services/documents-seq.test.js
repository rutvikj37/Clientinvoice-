const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseSeqSuffix } = require('./documents');

test('parseSeqSuffix reads numeric suffix after prefix', () => {
  const prefix = 'MCH/2026-27/';
  assert.equal(parseSeqSuffix('MCH/2026-27/001', prefix), 1);
  assert.equal(parseSeqSuffix('MCH/2026-27/004', prefix), 4);
  assert.equal(parseSeqSuffix('MCH/2026-27/12', prefix), 12);
  assert.equal(parseSeqSuffix('OTHER/001', prefix), null);
});