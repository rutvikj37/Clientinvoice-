const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseSeqSuffix, cleanDocNo } = require('./documents');

test('parseSeqSuffix reads numeric suffix after prefix', () => {
  const prefix = 'MCH/2026-27/';
  assert.equal(parseSeqSuffix('MCH/2026-27/001', prefix), 1);
  assert.equal(parseSeqSuffix('MCH/2026-27/004', prefix), 4);
  assert.equal(parseSeqSuffix('MCH/2026-27/12', prefix), 12);
  assert.equal(parseSeqSuffix('OTHER/001', prefix), null);
});

test('cleanDocNo trims, allows empty, and rejects overlong values', () => {
  assert.equal(cleanDocNo('  MCH/2026-27/012  ', 'Invoice'), 'MCH/2026-27/012');
  assert.equal(cleanDocNo(''), '');
  assert.throws(() => cleanDocNo('x'.repeat(65), 'Invoice'), /64 characters/);
});
