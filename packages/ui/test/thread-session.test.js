import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callerSession } from '../main/thread-session.js';

test('a sub thread calls as its chat’s session, the thread kept apart', () => {
  assert.deepEqual(callerSession('openp41ge-c1~c2'), { session: 'openp41ge-c1', thread: 'c2' });
  assert.deepEqual(callerSession('openp41ge-c1'), { session: 'openp41ge-c1', thread: null });
  assert.deepEqual(callerSession(undefined), { session: undefined, thread: null });
});
