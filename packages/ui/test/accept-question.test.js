import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acceptLabel, acceptQuestion, notYetQuestion } from '../main/confirm/accept.js';

test('the accept question is named as the button is, and says what the preview becomes', () => {
  assert.equal(acceptLabel(4), 'Accept as Draft 4');
  const plain = acceptQuestion({ draft: 4, name: 'CV', within: '“Acme job”' });
  assert.equal(plain.title, 'Accept as Draft 4?');
  assert.equal(plain.message, 'It becomes draft 4 of “CV”, in “Acme job”.');
  assert.deepEqual(plain.buttons.map((b) => [b.label, b.kind ?? null]), [['Cancel', null], ['Accept', 'primary']]);
  // The app's own lines go either side of it; a warning makes it Accept Anyway.
  const warned = acceptQuestion({ draft: 2, name: 'Orders', before: '1 check fails.', also: '“Shop” changes with it.', warned: true });
  assert.equal(warned.message, '1 check fails. It becomes draft 2 of “Orders”. “Shop” changes with it.');
  assert.equal(warned.buttons.at(-1).label, 'Accept Anyway');
});

test('its buttons are always the same: the app\'s offer apart on the left, Cancel, then Accept in the accent (Accept Anyway with anything open)', () => {
  const open = { message: 'You have 2 threads still open.', points: ['One', 'Two'] };
  const offered = acceptQuestion({ draft: 3, name: 'CV', open, offer: { label: 'Send to AI', choice: 'send' } });
  assert.equal(offered.after, 'It becomes draft 3 of “CV”.');
  assert.deepEqual(offered.buttons.map((b) => [b.label, b.kind ?? null, Boolean(b.apart)]), [['Send to AI', null, true], ['Cancel', null, false], ['Accept Anyway', 'primary', false]]);
  const none = acceptQuestion({ draft: 3, name: 'CV', open });
  assert.deepEqual(none.buttons.map((b) => [b.label, b.kind ?? null]), [['Cancel', null], ['Accept Anyway', 'primary']]);
});

test('while a deleted thread is being undone, it says not yet', () => {
  const q = notYetQuestion([{ text: 'Why  fixed users', restoring: false }]);
  assert.equal(q.title, 'Not yet: your AI is still at work on a thread you deleted');
  assert.deepEqual(q.points, ['Undoing “Why fixed users”']);
});
