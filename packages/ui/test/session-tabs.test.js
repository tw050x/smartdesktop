import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chatIdOf, freeFor, holderId, sameChat, tabToReturnTo } from '../main/session-tabs.js';

const chat = { id: 'smartdesktop-c1' };
const thread = { id: 'smartdesktop-c1~t1' };
const otherChat = { id: 'smartdesktop-c2' };
const code = { id: 'claude-code-1' };
const alive = (session) => !session.gone;

test('a chat and its sub threads are one chat’s; other AIs are their own', () => {
  assert.equal(chatIdOf(thread), 'c1');
  assert.equal(chatIdOf(code), null);
  assert.ok(sameChat(chat, thread));
  assert.ok(!sameChat(chat, otherChat));
  assert.ok(!sameChat(code, { id: 'claude-code-2' }));
  assert.ok(sameChat(code, code));
  assert.equal(holderId(thread), 'smartdesktop-c1');
  assert.equal(holderId(code), 'claude-code-1');
});

test('a tab is free with nobody in it, its own chat there, or an AI that has gone', () => {
  assert.ok(freeFor({ session: null }, chat, alive));
  assert.ok(freeFor({ session: thread }, chat, alive));
  assert.ok(!freeFor({ session: otherChat }, chat, alive));
  assert.ok(freeFor({ session: { ...otherChat, gone: true } }, chat, alive));
});

test('a session goes back to the tab it left on something, never to one of another’s or on something else', () => {
  const tab = (name, more) => ({ name, shows: 'a', home: false, session: null, chat: null, heldBy: null, ...more });
  const find = (tabs, session) => tabToReturnTo(tabs, session, (t) => t.shows === 'a', alive)?.name ?? null;
  assert.equal(find([tab('one', { chat: { id: 'c1' } })], chat), 'one');
  assert.equal(find([tab('one', { heldBy: 'claude-code-1' })], code), 'one');
  assert.equal(find([tab('one', { heldBy: 'smartdesktop-c1' })], thread), 'one'); // not yet said to be the chat's
  assert.equal(find([tab('one', { heldBy: 'smartdesktop-c1', chat: { id: 'c2' } })], chat), null); // another chat's since
  assert.equal(find([tab('one')], chat), null); // the user's own
  assert.equal(find([tab('one', { chat: { id: 'c1' }, shows: 'b' })], chat), null);
  assert.equal(find([tab('one', { heldBy: 'claude-code-1', session: otherChat })], code), null);
  assert.equal(find([tab('one', { heldBy: 'claude-code-1' }), tab('two', { heldBy: 'claude-code-1' })], code), 'two');
});
