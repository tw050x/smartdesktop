import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { createStore } from '../packages/app/src/main/store.js';

// Deleting a thread (the user's choice, 2026-12-10): kept for the record, counting for nothing, its
// changes undone by the AI, which says when it's done; no accepting meanwhile.
const temp = mkdtempSync(path.join(os.tmpdir(), 'smartspec-threads-'));
after(() => rmSync(temp, { recursive: true, force: true }));

const doc = (id, title, markdown) => ({ id, kind: 'document', title, markdown });

async function setUp(name) {
  const store = createStore(path.join(temp, name));
  const { schema } = await store.propose({ name: 'Auth', summary: 'Tokens.', note: 'First', items: [doc('rules', 'Rules', '# Rules'), doc('users', 'Users', '# Users')] });
  await store.accept(schema);
  return { store, schema };
}

test('the context says what a thread changed, and the later changes to the same things by other threads', async () => {
  const { store, schema } = await setUp('context');
  const first = await store.addComment(schema, { target: { item: 'rules' }, text: 'Add expiry.' });
  const second = await store.addComment(schema, { target: { item: 'users' }, text: 'Say who signs in.' });
  await store.propose({ schemaId: schema, note: 'Expiry', items: [doc('rules', 'Rules', '# Rules\nTokens expire.')], fromComments: [first.id] });
  await store.propose({ schemaId: schema, note: 'Users', items: [doc('users', 'Users', '# Users\nTwo.')], fromComments: [first.id, second.id] });
  await store.propose({ schemaId: schema, note: 'Rules again', items: [doc('rules', 'Rules', '# Rules\nTokens expire in an hour.')], fromComments: [second.id] });

  const context = await store.threadContext(schema, first.id);
  assert.equal(context.thread.key, `${schema}/${first.id}`);
  assert.deepEqual(context.changes.map((change) => [change.changed.map((item) => item.id), change.waiting]), [[['rules'], true]]);
  // The second thread's first revision changed only users; its next changed rules, which the first had.
  assert.equal(context.after.length, 1);
  assert.deepEqual(context.after[0].changed.map((item) => item.id), ['rules']);
  assert.deepEqual(context.after[0].threads.map((one) => one.comment), [second.id]);
  assert.equal(context.after[0].waiting, true);
});

test('a deleted thread counts for nothing, blocks accepting until the AI finishes, then is hidden and can be restored', async () => {
  const { store, schema } = await setUp('delete');
  const comment = await store.addComment(schema, { target: { item: 'rules' }, text: 'Add expiry.' });
  await store.propose({ schemaId: schema, note: 'Expiry', items: [doc('rules', 'Rules', '# Rules\nTokens expire.')], fromComments: [comment.id] });

  await store.requestThreadDeletion(schema, comment.id);
  await assert.rejects(store.requestThreadDeletion(schema, comment.id), /deleted already/);
  // Shown while it's undone, counting for nothing.
  assert.equal((await store.listComments(schema)).length, 1);
  assert.equal((await store.getSchema(schema)).comments, 0);
  assert.equal((await store.getProposal(schema)).threadsBusy.length, 1);
  await assert.rejects(store.accept(schema), /still undoing/);

  await store.finishThread(schema, comment.id, { summary: 'Took the expiry out of Rules.' });
  assert.equal((await store.listComments(schema)).length, 0);
  assert.equal((await store.getProposal(schema)).threadsBusy.length, 0);
  await assert.rejects(store.replyToComment(schema, comment.id, { text: 'Hello' }), /deleted the thread/);
  const [deleted] = await store.deletedThreads(schema);
  assert.equal(deleted.thread, comment.id);
  assert.equal(deleted.deletion.undone, 'Took the expiry out of Rules.');

  await store.requestThreadRestore(schema, comment.id);
  assert.equal((await store.listComments(schema)).length, 1);
  await assert.rejects(store.accept(schema), /still undoing/);
  await store.finishThread(schema, comment.id, { summary: 'Put the expiry back.' });
  const [back] = await store.listComments(schema);
  assert.equal(back.deletion, undefined);
  assert.equal(back.past.length, 1);
  assert.deepEqual((await store.decisions(schema)).entries.slice(0, 4).map((entry) => entry.type), ['thread-restored', 'thread-restoring', 'thread-deleted', 'thread-deleting']);
  await store.accept(schema);
});
