import assert from 'node:assert/strict';
import { test } from 'node:test';
import { callerSession } from '../main/thread-session.js';

test('a sub thread calls as its chat’s session, the thread kept apart', () => {
  assert.deepEqual(callerSession('smartdesktop-c1~c2'), { session: 'smartdesktop-c1', thread: 'c2' });
  assert.deepEqual(callerSession('smartdesktop-c1'), { session: 'smartdesktop-c1', thread: null });
  assert.deepEqual(callerSession(undefined), { session: undefined, thread: null });
});
