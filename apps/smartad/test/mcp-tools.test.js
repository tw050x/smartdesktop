import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { buildServer } from '../packages/app/src/main/mcp-tools.js';
import { describeStep } from '@smartdesktop/ui/main/steps/smartad.js';

// A client on the app's MCP server, its tools run against `ads` (as main.js's adsFor).
async function connect(ads) {
  const calls = [];
  const server = buildServer((name, args, run) => {
    calls.push(name);
    return run(ads);
  }, { version: '0.0.0' });
  const client = new Client({ name: 'test', version: '0.0.0' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await server.connect(serverSide);
  await client.connect(clientSide);
  return { client, calls };
}
const result = (reply) => JSON.parse(reply.content[0].text);

test('the server lists SmartAd\'s tools, folders\' among them', async () => {
  const { client } = await connect({});
  const names = (await client.listTools()).tools.map((tool) => tool.name).sort();
  assert.deepEqual(names, ['create_folder', 'get_ad', 'get_proposal', 'list_ads', 'list_folders', 'move_ad', 'propose_ad', 'rename_ad', 'rename_folder', 'set_icon', 'use_window', 'view_frames']);
  assert.match(client.getInstructions(), /organised in folders/);
  await client.close();
});

test('a new ad\'s folder reaches the app with its proposal', async () => {
  let seen = null;
  const { client } = await connect({ propose: (proposal) => { seen = proposal; return { ad: 'a-1' }; } });
  await client.callTool({ name: 'propose_ad', arguments: { name: 'Spring sale', content: {}, note: 'A first go.', folder_id: 'f-1' } });
  assert.equal(seen.folderId, 'f-1');
  assert.equal(seen.name, 'Spring sale');
  assert.equal('folder_id' in seen, false);
  await client.close();
});

test('moving an ad to the top level passes null', async () => {
  let seen = null;
  const { client } = await connect({ moveAd: (...args) => { seen = args; return { ad_id: args[0], folder: null }; } });
  const moved = await client.callTool({ name: 'move_ad', arguments: { ad_id: 'a-1', folder_id: null } });
  assert.deepEqual(seen, ['a-1', null]);
  assert.deepEqual(result(moved), { ad_id: 'a-1', folder: null });
  await client.close();
});

test('each folder step the chat shows is said in SmartAd\'s words', () => {
  assert.equal(describeStep('mcp__smartad__list_folders'), 'Looking through the folders');
  assert.equal(describeStep('create_folder', { name: 'Clients' }), 'Making the folder “Clients”');
  assert.equal(describeStep('move_ad', { folder_id: 'f-1' }), 'Moving an ad into a folder');
  assert.equal(describeStep('move_ad', { folder_id: null }), 'Moving an ad to the top level');
});
