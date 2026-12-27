import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOwnedTabs } from '../packages/app/src/main/owned-tabs.js';

test('a chat owns several tabs in an app, each tab one chat’s', () => {
  const owned = createOwnedTabs();
  owned.own('c1', 'smartdoc', 'a');
  owned.own('c1', 'smartdoc', 'b');
  assert.equal(owned.ownerOf('smartdoc', 'a'), 'c1'); // still its own once it has another
  assert.equal(owned.ownerOf('smartdoc', 'b'), 'c1');
  assert.equal(owned.ownerOf('smartspec', 'a'), null);
  owned.own('c2', 'smartdoc', 'a');
  assert.deepEqual(owned.of('c1', 'smartdoc'), ['b']);
  assert.deepEqual(owned.inApp('smartdoc'), [['b', 'c1'], ['a', 'c2']]);
});

test('it works in the tab asked for, else the one the user was last in, else the latest used', () => {
  const owned = createOwnedTabs();
  for (const id of ['a', 'b', 'c']) owned.own('c1', 'smartdoc', id);
  assert.equal(owned.current('c1', 'smartdoc'), 'c');
  owned.used('smartdoc', 'b');
  assert.equal(owned.current('c1', 'smartdoc'), 'b');
  assert.equal(owned.current('c1', 'smartdoc', { front: 'a' }), 'a');
  assert.equal(owned.current('c1', 'smartdoc', { front: 'a', wanted: 'c' }), 'c');
  assert.equal(owned.current('c1', 'smartdoc', { wanted: 'another’s' }), 'b');
  assert.equal(owned.current('c1', 'smartdoc', { open: (id) => id !== 'b' }), 'c');
  owned.drop('smartdoc', 'b');
  assert.equal(owned.current('c1', 'smartdoc'), 'c');
  owned.dropApp('smartdoc');
  assert.equal(owned.current('c1', 'smartdoc'), null);
});
