import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerMcp } from '../packages/app/src/main/desktop-mcp.js';

const tools = [{ name: 'echo', description: 'Says it back', inputSchema: { type: 'object' }, run: (args, caller) => ({ args, caller }) }];

test('initialize, list and call SmartDesktop’s own tools', async () => {
  const init = await answerMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, { tools });
  assert.equal(init.result.serverInfo.name, 'smartdesktop');
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal(await answerMcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, { tools }), null);
  const list = await answerMcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { tools });
  assert.deepEqual(list.result.tools.map((t) => t.name), ['echo']);
  const called = await answerMcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'echo', arguments: { a: 1 } } }, { tools, caller: { chat: 'c1' } });
  assert.deepEqual(JSON.parse(called.result.content[0].text), { args: { a: 1 }, caller: { chat: 'c1' } });
});

test('a tool that fails says why, as a tool error', async () => {
  const failing = [{ name: 'boom', inputSchema: { type: 'object' }, run: () => { throw new Error('No such app'); } }];
  const answer = await answerMcp({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'boom' } }, { tools: failing });
  assert.equal(answer.result.isError, true);
  assert.equal(answer.result.content[0].text, 'No such app');
  const missing = await answerMcp({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'nope' } }, { tools: failing });
  assert.equal(missing.error.code, -32602);
});
