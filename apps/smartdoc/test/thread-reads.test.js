import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createThreadReads } from '../packages/app/src/main/thread-reads.js';

const folder = () => fs.mkdtempSync(path.join(os.tmpdir(), 'thread-reads-'));

test('what the user has read is kept across restarts', () => {
  const dir = folder();
  fs.writeFileSync(path.join(dir, 'thread-reads.json'), '{}');
  const reads = createThreadReads(dir);
  assert.deepEqual(reads.get(['doc/a']), {});
  reads.set('doc/a', 2);
  reads.set('doc/a', 1); // never back
  reads.flush();
  assert.deepEqual(createThreadReads(dir).get(['doc/a', 'doc/b']), { 'doc/a': 2 });
});

test('made for the first time, the threads already there count as read', () => {
  const dir = folder();
  const reads = createThreadReads(dir);
  assert.deepEqual(reads.get(['doc/a', 'doc/b'], { 'doc/a': 3, 'doc/b': 0 }), { 'doc/a': 3 });
  // Only the first time: a thread met later, never opened, has its replies unread.
  assert.deepEqual(reads.get(['doc/c'], { 'doc/c': 1 }), {});
  reads.flush();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(dir, 'thread-reads.json'), 'utf8')), { 'doc/a': 3 });
});
