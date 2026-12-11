import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { createStore } from '../packages/app/src/main/store.js';

const temp = mkdtempSync(path.join(os.tmpdir(), 'smartspec-store-'));
after(() => rmSync(temp, { recursive: true, force: true }));
let n = 0;
const newStore = () => createStore(path.join(temp, `store-${n++}`));
const proposal = (extra = {}) => ({ name: 'M2M auth', summary: 'Tokens between services.', note: 'First version', ...extra });
const doc = (id, markdown = '# Hello', extra = {}) => ({ id, kind: 'document', title: id, markdown, ...extra });

// A schema with one accepted draft.
async function accepted(store, extra) {
  const { schema } = await store.propose(proposal(extra));
  const { draft } = await store.accept(schema);
  return { schema, draft };
}

describe('proposing and accepting', () => {
  test('a proposal is not a draft until the user accepts it', async () => {
    const store = newStore();
    const { schema, proposal: id } = await store.propose(proposal({ items: [doc('notes')] }));
    await assert.rejects(store.getSchema(schema), /no accepted draft/);
    const [row] = await store.list();
    assert.equal(row.drafts, 0);
    assert.equal(row.proposal.id, id);
    assert.equal(row.name, 'M2M auth');
    assert.equal((await store.getItem(schema, 'notes', { proposal: true })).markdown, '# Hello');
    assert.equal(await store.proposalOutcome(id), null);

    const { draft } = await store.accept(schema);
    const shown = await store.getSchema(schema);
    assert.equal(shown.draftId, draft);
    assert.equal(shown.number, 1);
    assert.equal(shown.proposal, null);
    assert.equal(shown.status, 'design-only');
    assert.equal(await store.getProposal(schema), null);
    assert.deepEqual({ ...(await store.proposalOutcome(id)), at: null }, { proposal: id, schema, outcome: 'accepted', draft, at: null });
  });

  test('says each version\'s status as it\'s told to work it out', async () => {
    const store = newStore();
    const { schema } = await store.propose(proposal({ items: [doc('notes')] }));
    assert.equal((await store.list())[0].status, 'design-only');
    const asked = [];
    store.setStatusOf((id, version) => { asked.push(version); return version === 'proposal' ? 'implemented' : 'failing'; });
    assert.equal((await store.list())[0].status, 'implemented');
    assert.equal((await store.getProposal(schema)).status, 'implemented');
    const { draft } = await store.accept(schema);
    assert.equal((await store.list())[0].status, 'failing');
    assert.equal((await store.getSchema(schema)).status, 'failing');
    assert.ok(asked.includes(draft));
  });

  test('rolls up what needs attention in what a schematic embeds, at any depth', async () => {
    const store = newStore();
    const auth = await accepted(store, { name: 'Auth' });
    const billing = await accepted(store, { name: 'Billing', uses: [{ id: 'auth', schemaId: auth.schema }] });
    const shop = await accepted(store, { name: 'Shop', uses: [{ id: 'billing', schemaId: billing.schema }, { id: 'own', schemaId: auth.schema, implementation: { source: { kind: 'running', url: 'http://localhost:1' } } }] });
    const statuses = { [auth.schema]: 'failing', [billing.schema]: 'out-of-date', [shop.schema]: 'passing' };
    store.setStatusOf((id) => statuses[id]);
    const rows = Object.fromEntries((await store.list()).map((row) => [row.name, row]));
    // Worst first; Auth through Billing; the use with code of its own isn't run, so says nothing.
    assert.deepEqual(rows.Shop.within.map(({ name, status, via }) => ({ name, status, via })), [
      { name: 'Auth', status: 'failing', via: ['Billing'] },
      { name: 'Billing', status: 'out-of-date', via: [] },
    ]);
    assert.deepEqual(rows.Billing.within.map((one) => one.name), ['Auth']);
    assert.deepEqual(rows.Auth.within, []);
    const shown = await store.getSchema(shop.schema);
    assert.equal(shown.within.length, 2);
    assert.deepEqual(shown.uses.find((use) => use.id === 'billing').within.map((one) => one.status), ['failing']);
    statuses[auth.schema] = 'passing';
    assert.deepEqual((await store.getSchema(shop.schema)).within.map((one) => one.name), ['Billing']);
  });

  test('a use says what it relies on from what it embeds, checked, and how that stands', async () => {
    const store = newStore();
    const token = { id: 'token', schema: { type: 'object' } };
    const auth = await accepted(store, { name: 'Auth', parameters: [{ name: 'client' }], contract: { shapes: [token] } });
    const needs = { clauses: [{ id: 'gives-token', title: 'Gives Shop a token', checks: [{ id: 'ok', kind: 'http', request: { method: 'POST', path: '/token', body: { client: '{client}' } }, expect: { status: 200, shape: 'token' } }] }] };
    const use = { id: 'auth', schemaId: auth.schema, with: { client: 'shop' }, expects: needs };
    // Checked as a contract is, able to use the use's parameters and the embedded schematic's shapes.
    await assert.rejects(store.propose(proposal({ name: 'Shop', uses: [{ ...use, with: {} }] })), /Use auth's expects: Check gives-token\/ok uses \{client\}/);
    await assert.rejects(store.propose(proposal({ name: 'Shop', uses: [{ ...use, expects: { ...needs, shapes: [token] } }] })), /id of one of the embedded schematic's shapes/);
    const shop = await accepted(store, { name: 'Shop', uses: [use] });
    assert.deepEqual((await store.dependentsOf(auth.schema)).map((one) => [one.ownerId, one.ownerName, one.use.id]), [[shop.schema, 'Shop', 'auth']]);
    assert.deepEqual(await store.dependentsOf(shop.schema), []);
    // How it stands is the test runs' (here, made up): the use's status is the worse of the two.
    const asked = [];
    store.setStatusOf(() => 'passing');
    store.setExpectationsOf((id, version, record, owner, one) => {
      asked.push([id, owner, one.id]);
      return { status: 'failing', total: 1, failed: 1, unchecked: 0, notRun: 0 };
    });
    const shown = await store.getSchema(shop.schema);
    const described = shown.uses[0];
    assert.deepEqual(described.expects, needs);
    assert.equal(described.expectations.status, 'failing');
    assert.equal(described.status, 'failing');
    assert.deepEqual(asked[0], [auth.schema, shop.schema, 'auth']);
    assert.deepEqual(shown.within.map(({ name, status, expectations, own }) => ({ name, status, expectations, own })), [{ name: 'Auth', status: 'failing', expectations: 'failing', own: undefined }]);
    // A new draft of Auth that changes a shape Shop's checks name says so.
    const made = await store.propose({ ...proposal({ name: 'Auth', parameters: [{ name: 'client' }] }), schemaId: auth.schema, contract: { shapes: [{ ...token, schema: { type: 'string' } }] } });
    assert.deepEqual(made.usedBy[0].breaks, [{ part: 'token', change: 'changed' }]);
  });

  test('a change sends only what changes, and earlier drafts stay', async () => {
    const store = newStore();
    const { schema, draft: first } = await accepted(store, { contract: 'Promise', items: [doc('a'), doc('b')] });
    await store.propose({ schemaId: schema, summary: 'Changed.', items: [doc('b', '# New')], note: 'Changed it' });
    assert.equal((await store.getSchema(schema)).summary, 'Tokens between services.');
    assert.equal((await store.getSchema(schema)).proposal.note, 'Changed it');
    const waiting = await store.getProposal(schema);
    assert.equal(waiting.basedOn, first);
    assert.deepEqual(waiting.changes.items, { b: 'changed' });
    const { draft: second } = await store.accept(schema);
    const shown = await store.getSchema(schema);
    assert.equal(shown.summary, 'Changed.');
    assert.equal(shown.contract, 'Promise');
    assert.equal(shown.name, 'M2M auth');
    assert.deepEqual(shown.items.map((i) => i.id), ['a', 'b']);
    assert.deepEqual(shown.line, [first, second]);
    assert.equal((await store.getItem(schema, 'b')).markdown, '# New');
    assert.equal((await store.getItem(schema, 'b', { draftId: first })).markdown, '# Hello');
  });

  test('a new proposal builds on the one waiting, and says so to anyone waiting on it', async () => {
    const store = newStore();
    const { schema } = await accepted(store);
    const first = await store.propose({ schemaId: schema, items: [doc('a')], note: 'One' });
    const second = await store.propose({ schemaId: schema, items: [doc('b')], note: 'Two' });
    assert.equal(second.replaced, first.proposal);
    assert.equal((await store.proposalOutcome(first.proposal)).outcome, 'replaced');
    assert.deepEqual((await store.getProposal(schema)).items.map((i) => i.id), ['a', 'b']);
  });

  test('items can be added, replaced in place, removed and put in order', async () => {
    const store = newStore();
    const { schema } = await accepted(store, { items: [doc('a'), doc('b'), doc('c')] });
    await store.propose({ schemaId: schema, items: [doc('b', '# Two'), doc('d')], removeItems: ['a'], note: 'n' });
    let waiting = await store.getProposal(schema);
    assert.deepEqual(waiting.items.map((i) => i.id), ['b', 'c', 'd']);
    assert.deepEqual(waiting.changes.items, { b: 'changed', d: 'added' });
    assert.deepEqual(waiting.changes.removed.map((i) => i.id), ['a']);
    await store.propose({ schemaId: schema, itemOrder: ['d', 'b'], note: 'n' });
    waiting = await store.getProposal(schema);
    assert.deepEqual(waiting.items.map((i) => i.id), ['d', 'b', 'c']);
  });

  test('refuses what can\'t be, leaving nothing behind', async () => {
    const store = newStore();
    const { schema } = await accepted(store, { items: [doc('a')] });
    await assert.rejects(store.propose({ schemaId: schema, removeItems: ['nope'], note: 'n' }), /no item nope to remove/);
    await assert.rejects(store.propose({ schemaId: schema, itemOrder: ['nope'], note: 'n' }), /no item nope to put/);
    await assert.rejects(store.propose({ schemaId: schema, items: [doc('contract')], note: 'n' }), /is the schematic's contract/);
    await assert.rejects(store.propose({ schemaId: schema, items: [doc('x'), doc('x')], note: 'n' }), /Two items/);
    await assert.rejects(store.propose({ name: 'No summary', note: 'n' }), /name and a summary/);
    assert.equal(await store.getProposal(schema), null);
    assert.equal((await store.list()).length, 1);
  });

  test('discarding keeps the schema, unless it has no drafts', async () => {
    const store = newStore();
    const { schema } = await accepted(store);
    const { proposal: changed } = await store.propose({ schemaId: schema, summary: 'No.', note: 'n' });
    assert.equal((await store.discard(schema)).removed, false);
    assert.equal((await store.getSchema(schema)).summary, 'Tokens between services.');
    assert.equal((await store.proposalOutcome(changed)).outcome, 'discarded');

    const fresh = await store.propose(proposal({ name: 'New' }));
    assert.equal((await store.discard(fresh.schema)).removed, true);
    assert.equal((await store.list()).length, 1);
    assert.equal((await store.proposalOutcome(fresh.proposal)).outcome, 'discarded');
  });

  test('accepting twice fails, and only one draft is made', async () => {
    const store = newStore();
    const { schema } = await store.propose(proposal());
    const results = await Promise.allSettled([store.accept(schema), store.accept(schema)]);
    assert.deepEqual(results.map((r) => r.status).sort(), ['fulfilled', 'rejected']);
    assert.equal((await store.getSchema(schema)).total, 1);
  });

  test('lists a schema\'s drafts, newest first', async () => {
    const store = newStore();
    const { schema, draft: first } = await accepted(store);
    assert.deepEqual((await store.listDrafts(schema)).map((d) => [d.id, d.number, d.latest]), [[first, 1, true]]);
    await store.propose({ schemaId: schema, note: 'Second' });
    assert.equal((await store.listDrafts(schema)).length, 1); // a proposal isn't a draft
    const { draft: second } = await store.accept(schema);
    const drafts = await store.listDrafts(schema);
    assert.deepEqual(drafts.map((d) => [d.id, d.number, d.latest]), [[second, 2, true], [first, 1, false]]);
    assert.equal(drafts[0].note, 'Second');
  });

  test('an id can\'t reach outside the data folder', async () => {
    const store = newStore();
    await assert.rejects(store.getSchema('../../etc'), /No schema/);
    await assert.rejects(store.proposalOutcome('../x'), /No proposal/);
    await assert.rejects(store.proposalOutcome('nope'), /no proposal nope/);
  });
});

describe('reading only what\'s needed', () => {
  test('get_schematic lists items and links without their content', async () => {
    const store = newStore();
    const { schema } = await accepted(store, { items: [doc('a', 'See [b](b#top).', { description: 'The first' }), doc('b', '# Top')] });
    const shown = await store.getSchema(schema);
    assert.deepEqual(shown.items[0], { id: 'a', kind: 'document', title: 'a', description: 'The first' });
    assert.equal(shown.items[0].markdown, undefined);
    assert.deepEqual(shown.links, [{ from: 'a', to: 'b#top', label: 'b' }]);
  });

  test('says in words what connects each pair, from the draft or the proposal', async () => {
    const store = newStore();
    const { schema } = await accepted(store, { items: [doc('a', 'See [b](b#top).'), doc('b', '# Top')] });
    assert.deepEqual(await store.getConnections(schema), { '["a","b"]': { count: 1, ways: [{ id: 'a', from: 'a', to: 'b', links: [{ from: null, to: 'Top', label: 'b' }] }] } });
    await store.propose({ schemaId: schema, items: [doc('a', 'No links now.')] });
    assert.deepEqual(await store.getConnections(schema, { proposal: true }), {});
    assert.equal(Object.keys(await store.getConnections(schema)).length, 1);
  });

  test('an item comes with its links out and in', async () => {
    const store = newStore();
    const { schema } = await accepted(store, { items: [doc('a', 'See [b](b#top).'), doc('b', '# Top')] });
    const b = await store.getItem(schema, 'b');
    assert.equal(b.markdown, '# Top');
    assert.deepEqual(b.linkedFrom, [{ from: 'a', to: 'b#top', label: 'b' }]);
    assert.deepEqual(b.linksOut, []);
    assert.deepEqual((await store.getItem(schema, 'a')).linksOut, [{ from: 'a', to: 'b#top', label: 'b' }]);
    await assert.rejects(store.getItem(schema, 'nope'), /no item nope/);
  });
});

describe('focuses', () => {
  test('a proposal keeps the goal it was for, named or cut short, and a draft keeps it', async () => {
    const store = newStore();
    const { schema } = await store.propose(proposal({ goal: 'x'.repeat(60) }));
    const waiting = await store.getProposal(schema);
    assert.equal(waiting.focus.goal, 'x'.repeat(60));
    assert.equal(waiting.focus.title.length, 48);
    await store.accept(schema);
    assert.equal((await store.getSchema(schema)).focus.goal, 'x'.repeat(60));
    await store.propose({ schemaId: schema, goal: 'Named', goalTitle: 'A name', note: 'n' });
    assert.deepEqual((await store.getProposal(schema)).focus, { goal: 'Named', title: 'A name' });
  });

  test('a focus belongs to its draft, and survives only a revision of its proposal', async () => {
    const store = newStore();
    const { schema } = await store.propose(proposal({ goal: 'First' }));
    await store.propose({ schemaId: schema, summary: 'Revised.', note: 'n' });
    assert.equal((await store.getProposal(schema)).focus.goal, 'First');
    await store.accept(schema);
    await store.propose({ schemaId: schema, summary: 'Next.', note: 'n' });
    assert.equal((await store.getProposal(schema)).focus, null);
    await store.accept(schema);
    assert.equal((await store.getSchema(schema)).focus, null);
  });

  test('lists a draft\'s focus and earlier ones to run again, newest first and each once', async () => {
    const store = newStore();
    const one = await accepted(store, { goal: 'Alpha' });
    await store.propose({ schemaId: one.schema, goal: 'Beta', note: 'n' });
    const { draft: second } = await store.accept(one.schema);
    await store.propose({ schemaId: one.schema, goal: 'Alpha', note: 'n' });
    const { draft: third } = await store.accept(one.schema);
    let focuses = await store.listFocuses(one.schema, { draftId: third });
    assert.equal(focuses.current.goal, 'Alpha');
    assert.deepEqual(focuses.earlier.map((f) => [f.goal, f.draft]), [['Beta', 'Draft 2']]);
    focuses = await store.listFocuses(one.schema, { draftId: second });
    assert.equal(focuses.current.goal, 'Beta');
    assert.deepEqual(focuses.earlier.map((f) => f.goal), ['Alpha']);
    await store.propose({ schemaId: one.schema, goal: 'Gamma', note: 'n' });
    focuses = await store.listFocuses(one.schema, { proposal: true });
    assert.equal(focuses.current.goal, 'Gamma');
    assert.deepEqual(focuses.earlier.map((f) => f.goal), ['Alpha', 'Beta']);
  });
});

describe('links across a schema', () => {
  test('a link that goes nowhere refuses the proposal', async () => {
    const store = newStore();
    await assert.rejects(store.propose(proposal({ items: [doc('a', '[x](nope)')] })), /goes to nope/);
    assert.deepEqual(await store.list(), []);
  });

  test('removing an item others link to is refused', async () => {
    const store = newStore();
    const { schema } = await accepted(store, { items: [doc('a', '[x](b)'), doc('b')] });
    await assert.rejects(store.propose({ schemaId: schema, removeItems: ['b'], note: 'n' }), /goes to b/);
    assert.doesNotThrow(() => store.propose({ schemaId: schema, removeItems: ['a', 'b'], note: 'n' }));
  });

  test('links reach an embedded schema and its contract, but not inside it', async () => {
    const store = newStore();
    const auth = await accepted(store, { items: [doc('inner')] });
    const uses = [{ id: 'auth', schemaId: auth.schema }];
    await assert.doesNotReject(store.propose(proposal({ uses, items: [doc('a', '[x](auth) [y](auth#contract)')] })));
    await assert.rejects(store.propose(proposal({ uses, items: [doc('a', '[x](auth#inner)')] })), /only its contract can be seen/);
  });

  test('an item and a use can\'t share an id', async () => {
    const store = newStore();
    const auth = await accepted(store);
    await assert.rejects(store.propose(proposal({ uses: [{ id: 'auth', schemaId: auth.schema }], items: [doc('auth')] })), /both called auth/);
  });
});

describe('embedding', () => {
  test('a use follows the latest draft, collapsed', async () => {
    const store = newStore();
    const auth = await accepted(store, { contract: 'Gives tokens.', items: [doc('secret')], parameters: [{ name: 'issuer' }] });
    const billing = await accepted(store, { name: 'Billing', uses: [{ id: 'ledger-auth', schemaId: auth.schema, with: { issuer: 'auth0' } }] });

    let [use] = (await store.getSchema(billing.schema)).uses;
    assert.equal(use.draftId, auth.draft);
    assert.equal(use.pinned, false);
    assert.equal(use.latest, true);
    assert.equal(use.name, 'M2M auth');
    assert.equal(use.contract, 'Gives tokens.');
    assert.deepEqual(use.with, { issuer: 'auth0' });
    assert.equal(use.items, undefined);
    assert.equal(use.newerDraftId, null);

    await store.propose({ schemaId: auth.schema, summary: 'Newer.', note: 'n' });
    const { draft: newer } = await store.accept(auth.schema);
    [use] = (await store.getSchema(billing.schema)).uses;
    assert.equal(use.draftId, newer);
    assert.equal(use.number, 2);
    assert.equal(use.summary, 'Newer.');
    assert.equal(use.newerDraftId, null);
  });

  test('a pinned use stays on its draft, and says when a newer one exists', async () => {
    const store = newStore();
    const auth = await accepted(store);
    const billing = await accepted(store, { name: 'Billing', uses: [{ id: 'auth', schemaId: auth.schema, draftId: auth.draft }] });
    await store.propose({ schemaId: auth.schema, summary: 'Newer.', note: 'n' });
    const { draft: newer } = await store.accept(auth.schema);
    const [use] = (await store.getSchema(billing.schema)).uses;
    assert.equal(use.draftId, auth.draft);
    assert.equal(use.pinned, true);
    assert.equal(use.summary, 'Tokens between services.');
    assert.equal(use.newerDraftId, newer);
  });

  test('an earlier draft shows what it embedded then', async () => {
    const store = newStore();
    const auth = await accepted(store);
    const billing = await accepted(store, { name: 'Billing', uses: [{ id: 'auth', schemaId: auth.schema }] });
    await store.propose({ schemaId: auth.schema, summary: 'Newer.', note: 'n' });
    await store.accept(auth.schema);
    await store.propose({ schemaId: billing.schema, summary: 'Billing, again.', note: 'n' });
    await store.accept(billing.schema);

    const [then] = (await store.getSchema(billing.schema, { draftId: billing.draft })).uses;
    assert.equal(then.draftId, auth.draft);
    assert.equal(then.latest, false);
    assert.equal(then.summary, 'Tokens between services.');
    const [now] = (await store.getSchema(billing.schema)).uses;
    assert.equal(now.summary, 'Newer.');
  });

  test('a use from before uses followed the latest follows it, and its earlier drafts keep what they named', async () => {
    const root = path.join(temp, `store-${n++}`);
    const store = createStore(root);
    const auth = await accepted(store);
    const billing = await accepted(store, { name: 'Billing', uses: [{ id: 'auth', schemaId: auth.schema }] });
    await store.propose({ schemaId: billing.schema, summary: 'Billing, again.', note: 'n' });
    const { draft: second } = await store.accept(billing.schema);
    // As every use was kept then: pinned, by draftId.
    for (const draftId of [billing.draft, second]) {
      const file = path.join(root, 'schemas', billing.schema, 'drafts', `${draftId}.json`);
      const record = JSON.parse(readFileSync(file, 'utf8'));
      record.uses = record.uses.map(({ pin, ...use }) => ({ ...use, draftId: auth.draft }));
      writeFileSync(file, JSON.stringify(record));
    }
    await store.propose({ schemaId: auth.schema, summary: 'Newer.', note: 'n' });
    await store.accept(auth.schema);
    assert.equal((await store.getSchema(billing.schema)).uses[0].summary, 'Newer.');
    assert.equal((await store.getSchema(billing.schema, { draftId: billing.draft })).uses[0].draftId, auth.draft);
  });

  test('a change to an embedded schematic says what embeds it, and what it would leave undeclared', async () => {
    const store = newStore();
    const auth = await accepted(store, { parameters: [{ name: 'issuer' }] });
    const billing = await accepted(store, { name: 'Billing', uses: [{ id: 'auth', schemaId: auth.schema, with: { issuer: 'auth0' } }] });
    await accepted(store, { name: 'Pinned', uses: [{ id: 'auth', schemaId: auth.schema, draftId: auth.draft, with: { issuer: 'x' } }] });

    const made = await store.propose({ schemaId: auth.schema, parameters: [], note: 'n' });
    assert.deepEqual(made.usedBy, [{ id: billing.schema, name: 'Billing', uses: ['auth'], undeclared: ['issuer'] }]);
    assert.deepEqual((await store.getProposal(auth.schema)).usedBy, made.usedBy);
    await store.accept(auth.schema);
    const [use] = (await store.getSchema(billing.schema)).uses;
    assert.deepEqual(use.undeclared, ['issuer']);
  });

  test('accepting refuses a loop made by another schematic accepted since', async () => {
    const store = newStore();
    const a = await accepted(store, { name: 'A' });
    const b = await accepted(store, { name: 'B' });
    await store.propose({ schemaId: a.schema, uses: [{ id: 'b', schemaId: b.schema }], note: 'n' });
    await store.propose({ schemaId: b.schema, uses: [{ id: 'a', schemaId: a.schema }], note: 'n' });
    await store.accept(a.schema);
    await assert.rejects(store.accept(b.schema), /can't embed itself/);
  });

  test('levels open only as far as asked', async () => {
    const store = newStore();
    const keys = await accepted(store, { name: 'Keys', items: [doc('k')] });
    const auth = await accepted(store, { items: [doc('z')], uses: [{ id: 'keys', schemaId: keys.schema }] });
    const billing = await accepted(store, { name: 'Billing', uses: [{ id: 'auth', schemaId: auth.schema }] });

    const one = (await store.getSchema(billing.schema, { depth: 1 })).uses[0];
    assert.deepEqual(one.items.map((i) => i.id), ['z']);
    assert.equal(one.uses[0].name, 'Keys');
    assert.equal(one.uses[0].items, undefined);
    assert.deepEqual((await store.getSchema(billing.schema, { depth: 2 })).uses[0].uses[0].items.map((i) => i.id), ['k']);
  });

  test('a schema can\'t embed itself, directly or through another', async () => {
    const store = newStore();
    const auth = await accepted(store);
    const billing = await accepted(store, { name: 'Billing', uses: [{ id: 'auth', schemaId: auth.schema }] });
    await assert.rejects(store.propose({ schemaId: auth.schema, uses: [{ id: 'self', schemaId: auth.schema }], note: 'n' }), /can't embed itself/);
    await assert.rejects(store.propose({ schemaId: auth.schema, uses: [{ id: 'billing', schemaId: billing.schema }], note: 'n' }), /can't embed itself/);
  });

  test('one standard can be used many times', async () => {
    const store = newStore();
    const auth = await accepted(store);
    const billing = await accepted(store, { name: 'Billing', uses: [{ id: 'a', schemaId: auth.schema }, { id: 'b', schemaId: auth.schema }] });
    assert.equal((await store.getSchema(billing.schema)).uses.length, 2);
  });

  test('refuses what a use can\'t do', async () => {
    const store = newStore();
    const auth = await accepted(store, { parameters: [{ name: 'issuer' }] });
    const draftless = await store.propose(proposal({ name: 'Unaccepted' }));
    const uses = (use) => store.propose(proposal({ uses: [{ schemaId: auth.schema, id: 'a', ...use }] }));
    await assert.rejects(uses({ with: { secret: 'x' } }), /no parameter "secret"/);
    await assert.rejects(uses({ draftId: 'nope' }), /no draft nope/);
    await assert.rejects(uses({ schemaId: 'missing' }), /No schematic missing/);
    await assert.rejects(uses({ schemaId: draftless.schema }), /no accepted draft/);
    await assert.rejects(uses({ id: 'not ok' }), /can't be a use's id/);
    await assert.rejects(store.propose(proposal({ uses: [{ id: 'a', schemaId: auth.schema }, { id: 'a', schemaId: auth.schema }] })), /Two uses/);
    assert.equal((await store.list()).length, 2); // nothing new came of those
  });
});

describe('comments', () => {
  const rules = doc('rules', '# Rules\n\nPrices are fixed.\n\n## Pricing\n\nIn pence.');

  test('a comment on a table\'s cells, in any shape, keeps them in the table\'s order and says what they hold', async () => {
    const store = newStore();
    const table = { id: 'api', kind: 'table', title: 'Endpoints', columns: [{ id: 'method', label: 'Method' }, { id: 'path', label: 'Path' }], rows: [{ id: 'create', cells: { method: 'POST', path: '`/orders`' } }, { id: 'read', cells: { method: 'GET', path: '/orders/:id' } }] };
    const { schema } = await accepted(store, { items: [table] });
    // An L: the path column and the last row's method, given out of order and one twice.
    await store.addComment(schema, { target: { item: 'api', cells: [{ row: 'read', column: 'method' }, { row: 'read', column: 'path' }, { row: 'create', column: 'path' }, { row: 'read', column: 'path' }] }, text: 'These?' });
    const [listed] = await store.listComments(schema);
    assert.deepEqual(listed.target.cells, [{ row: 'create', column: 'path' }, { row: 'read', column: 'method' }, { row: 'read', column: 'path' }]);
    assert.equal(listed.target.part, 'create');
    assert.equal(listed.target.cellsText, '/orders / GET · /orders/:id');
    await assert.rejects(store.addComment(schema, { target: { item: 'api', cells: [{ row: 'gone', column: 'path' }] }, text: 'Hm' }), /no such cells/);
    await assert.rejects(store.addComment(schema, { target: { item: 'api', cells: [] }, text: 'Hm' }), /no such cells/);
  });

  test('a comment on the proposal follows it as the AI revises it, and goes into the draft it becomes', async () => {
    const store = newStore();
    const { schema } = await accepted(store, { items: [rules] });
    await store.propose({ schemaId: schema, summary: 'Changed.', note: 'Tighter' });
    const comment = await store.addComment(schema, { proposal: true, target: { item: 'rules', part: 'pricing', quote: 'In pence.' }, text: 'Say which currency.' });
    assert.equal((await store.getProposal(schema)).comments, 1);
    const [listed] = await store.listComments(schema, { proposal: true });
    assert.deepEqual(listed.target, { item: 'rules', part: 'pricing', quote: 'In pence.', title: 'rules', partName: 'Pricing' });
    assert.equal((await store.listComments(schema)).length, 0, 'not on the draft');

    await store.replyToComment(schema, comment.id, { text: 'Now says GBP.', author: 'Claude Code' });
    await store.propose({ schemaId: schema, summary: 'Changed again.', note: 'Revised' });
    const [kept] = await store.listComments(schema, { proposal: true });
    assert.equal(kept.replies[0].text, 'Now says GBP.');
    assert.equal(kept.replies[0].author, 'Claude Code');

    const { draft } = await store.accept(schema);
    assert.equal((await store.listComments(schema, { draftId: draft })).length, 1);
    assert.equal((await store.getSchema(schema)).comments, 1);
  });

  test('discarding the proposal keeps its comments with it, apart from those on drafts', async () => {
    const store = newStore();
    const { schema, draft } = await accepted(store, { items: [rules] });
    await store.addComment(schema, { draftId: draft, target: { item: 'rules' }, text: 'On the draft.' });
    await store.propose({ schemaId: schema, summary: 'Changed.', note: 'Tighter' });
    await store.addComment(schema, { proposal: true, target: { item: 'contract' }, text: 'On the proposal.' });
    await store.discard(schema);
    const left = await store.listComments(schema);
    assert.deepEqual(left.map((one) => one.text), ['On the draft.']);
  });

  test('a comment needs words and something to be on, and is kept: there is no deleting one', async () => {
    const store = newStore();
    const { schema, draft } = await accepted(store, { items: [rules] });
    await assert.rejects(store.addComment(schema, { target: { item: 'rules' }, text: '  ' }), /something said/);
    await assert.rejects(store.addComment(schema, { target: { item: 'nowhere' }, text: 'Hm' }), /no nowhere/);
    await assert.rejects(store.addComment(schema, { proposal: true, target: { item: 'rules' }, text: 'Hm' }), /no proposal/);
    const comment = await store.addComment(schema, { target: { item: 'rules' }, text: 'Hm' });
    assert.equal(comment.on, draft);
    assert.equal(store.deleteComment, undefined);
    await assert.rejects(store.replyToComment(schema, 'nowhere', { text: 'Late' }), /no comment/);
  });

  test('a comment can be on the whole schematic, or a point in an item, as well as on a part, words or a card', async () => {
    const store = newStore();
    const { schema, draft } = await accepted(store, { items: [rules] });
    const whole = await store.addComment(schema, { target: { schematic: true, at: { x: 0.25, y: 2 } }, text: 'Is this the whole of checkout?' });
    assert.deepEqual(whole.target, { schematic: true, at: { x: 0.25, y: 1 } });
    const point = await store.addComment(schema, { target: { item: 'rules', point: { x: 0.5, y: 0.1 } }, text: 'Something is missing here.' });
    assert.deepEqual(point.target, { item: 'rules', point: { x: 0.5, y: 0.1 } });
    const card = await store.addComment(schema, { target: { item: 'rules', card: true, part: 'pricing' }, text: 'Call it Pricing rules.' });
    assert.deepEqual(card.target, { item: 'rules', card: true });
    const listed = await store.listComments(schema);
    assert.equal(listed.find((one) => one.id === whole.id).target.title, 'M2M auth');
    assert.equal(listed.find((one) => one.id === point.id).target.title, 'rules');
    // On the next draft, unanswered ones on the schematic as a whole, or a point in an item still
    // there, are earlier comments.
    await store.propose({ schemaId: schema, summary: 'Changed.', note: 'Tighter' });
    const earlier = await store.listEarlierComments(schema, { proposal: true });
    assert.deepEqual(earlier.map((one) => one.id).sort(), [whole.id, point.id, card.id].sort());
    assert.ok(earlier.every((one) => one.earlier.draftId === draft));
  });

  test('the AI says how it dealt with a comment in its own words, and suggests closing it with why; only the user closes it', async () => {
    const store = newStore();
    const { schema, draft } = await accepted(store, { items: [rules] });
    const read = await store.addComment(schema, { target: { item: 'rules' }, text: 'FYI, prices change in April.' });
    const fix = await store.addComment(schema, { target: { item: 'rules' }, text: 'Say which currency.' });
    assert.equal((await store.getSchema(schema)).comments, 2);

    // An outcome alone is a reply: some comments only need reading.
    const noted = await store.replyToComment(schema, read.id, { outcome: 'Noted', suggestClosing: 'Only needed reading.', author: 'Claude' });
    assert.deepEqual([noted.outcome, noted.closingSuggested], ['Noted', 'Only needed reading.']);
    await store.replyToComment(schema, fix.id, { text: 'Now says GBP.', outcome: 'Actioned' });
    const [first, second] = await store.listComments(schema);
    assert.equal(first.outcome, 'Noted');
    assert.equal(first.noFurtherAction, undefined, 'the AI never closes it');
    assert.equal(first.closingSuggested.reason, 'Only needed reading.');
    assert.deepEqual(first.replies[0], { ...first.replies[0], author: 'Claude', outcome: 'Noted', suggestedClosing: 'Only needed reading.' });
    assert.equal(first.replies[0].text, undefined);
    assert.equal(second.outcome, 'Actioned');
    assert.equal(second.closingSuggested, undefined);
    assert.equal((await store.getSchema(schema)).comments, 2, 'open until the user closes them');
    // The user closes it, the AI's reason kept with it; or opens it again.
    await store.setNoFurtherAction(schema, read.id, true);
    assert.deepEqual((await store.listComments(schema))[0].noFurtherAction.suggested, 'Only needed reading.');
    await store.setNoFurtherAction(schema, fix.id, true);
    assert.equal((await store.listComments(schema))[1].noFurtherAction.by, 'user');
    assert.equal((await store.getSchema(schema, { draftId: draft })).comments, 0);
    await store.setNoFurtherAction(schema, read.id, false);
    assert.equal((await store.listComments(schema))[0].noFurtherAction, null);
    assert.equal((await store.getSchema(schema)).comments, 1);
  });

  test('a reply needs words or an outcome, and an outcome is a word or two', async () => {
    const store = newStore();
    const { schema } = await accepted(store, { items: [rules] });
    const comment = await store.addComment(schema, { target: { item: 'rules' }, text: 'Hm' });
    await assert.rejects(store.replyToComment(schema, comment.id, { text: ' ', outcome: ' ' }), /something said, or an outcome/);
    await assert.rejects(store.replyToComment(schema, comment.id, { outcome: 'x'.repeat(41) }), /40 characters/);
    await assert.rejects(store.setNoFurtherAction(schema, 'nope', true), /no comment nope/);
  });

  test('a flag on a proposal\'s comment goes with it into the draft', async () => {
    const store = newStore();
    const { schema } = await accepted(store, { items: [rules] });
    await store.propose({ schemaId: schema, summary: 'Changed.', note: 'Tighter' });
    const comment = await store.addComment(schema, { proposal: true, target: { item: 'rules' }, text: 'Looks right.' });
    await store.replyToComment(schema, comment.id, { outcome: 'Noted', suggestClosing: 'Nothing to change.' });
    await store.setNoFurtherAction(schema, comment.id, true);
    assert.equal((await store.getProposal(schema)).comments, 0);
    const { draft } = await store.accept(schema);
    const [kept] = await store.listComments(schema, { draftId: draft });
    assert.deepEqual([kept.outcome, kept.noFurtherAction.by, kept.noFurtherAction.suggested], ['Noted', 'user', 'Nothing to change.']);
  });

  test('a comment whose part has gone says so', async () => {
    const store = newStore();
    const { schema } = await accepted(store, { items: [rules] });
    await store.propose({ schemaId: schema, note: 'Rename', items: [doc('rules', '# Rules\n\n## Prices\n\nIn pence.')] });
    await store.addComment(schema, { proposal: true, target: { item: 'rules', part: 'pricing' }, text: 'Old heading' });
    const [one] = await store.listComments(schema, { proposal: true });
    assert.equal(one.target.partMissing, true);
  });
});

describe('earlier comments', () => {
  const rules = doc('rules', '# Rules\n\nPrices are **fixed** for a [year](contract).\n\n## Pricing\n\nIn pence.');

  // A draft with comments on it, then a proposal changing it.
  async function commented(store, items = [rules]) {
    const { schema, draft } = await accepted(store, { items: [rules] });
    const say = (target, text) => store.addComment(schema, { draftId: draft, target, text });
    const comments = {
      quote: await say({ item: 'rules', quote: 'Prices are fixed for a year' }, 'Which year?'),
      part: await say({ item: 'rules', part: 'pricing' }, 'Name the currency.'),
      card: await say({ item: 'rules', card: true }, 'Show the price.'),
      answered: await say({ item: 'rules' }, 'Answered one.'),
      done: await say({ item: 'rules' }, 'Done with.'),
    };
    await store.replyToComment(schema, comments.answered.id, { text: 'Did it.' });
    await store.setNoFurtherAction(schema, comments.done.id, true);
    await store.propose({ schemaId: schema, note: 'Next', items });
    return { schema, draft, comments };
  }

  test('the proposal shows the unanswered comments on its draft that are still about something there, counting none', async () => {
    const store = newStore();
    const { schema, draft } = await commented(store);
    const earlier = await store.listEarlierComments(schema, { proposal: true });
    assert.deepEqual(earlier.map((one) => one.text), ['Which year?', 'Name the currency.', 'Show the price.']);
    assert.deepEqual(earlier[0].earlier, { draftId: draft, draft: 1 });
    assert.equal((await store.getProposal(schema)).comments, 0);
    assert.equal((await store.listComments(schema, { proposal: true })).length, 0);
    assert.equal((await store.listEarlierComments(schema, { draftId: draft })).length, 0, 'the first draft came from none');
  });

  test('one whose words, part or item has gone is not shown', async () => {
    const store = newStore();
    const { schema } = await commented(store, [doc('rules', '# Rules\n\nPrices change.\n\n## Prices\n\nIn pence.')]);
    assert.deepEqual((await store.listEarlierComments(schema, { proposal: true })).map((one) => one.text), ['Show the price.']);
    const gone = newStore();
    const { schema: other } = await commented(gone, []);
    await gone.propose({ schemaId: other, note: 'Without', removeItems: ['rules'] });
    assert.deepEqual(await gone.listEarlierComments(other, { proposal: true }), []);
  });

  test('commenting again puts it on what is showing, and the earlier one goes', async () => {
    const store = newStore();
    const { schema, comments } = await commented(store);
    const again = await store.addComment(schema, { proposal: true, target: { item: 'rules', part: 'pricing' }, text: 'Name the currency.', from: comments.part.id });
    assert.equal(again.from, comments.part.id);
    assert.equal((await store.getProposal(schema)).comments, 1);
    assert.deepEqual((await store.listEarlierComments(schema, { proposal: true })).map((one) => one.text), ['Which year?', 'Show the price.']);
  });

  test('a draft shows those on the draft before it, and no further back', async () => {
    const store = newStore();
    const { schema } = await commented(store);
    const { draft: second } = await store.accept(schema);
    assert.equal((await store.listEarlierComments(schema, { draftId: second })).length, 3);
    assert.equal((await store.listComments(schema, { draftId: second })).length, 0);
    await store.propose({ schemaId: schema, note: 'Again' });
    const { draft: third } = await store.accept(schema);
    assert.equal((await store.listEarlierComments(schema, { draftId: third })).length, 0);
  });
});

describe('cards', () => {
  test('an item can say what its card shows, listed with it', async () => {
    const store = newStore();
    const { schema } = await accepted(store, { items: [doc('rules', '# Rules', { card: [' Prices in pence ', '', 'Tax at checkout'] })] });
    const [rules] = (await store.getSchema(schema)).items;
    assert.deepEqual(rules.card, ['Prices in pence', 'Tax at checkout']);
    await assert.rejects(store.propose({ schemaId: schema, note: 'n', items: [doc('rules', '# Rules', { card: ['1', '2', '3', '4', '5'] })] }), /fits 4/);
  });

  test('a comment can be on an item\'s card', async () => {
    const store = newStore();
    const { schema } = await accepted(store, { items: [doc('rules')] });
    await store.addComment(schema, { target: { item: 'rules', card: true, part: 'ignored' }, text: 'Show the currency here.' });
    const [one] = await store.listComments(schema);
    assert.deepEqual(one.target, { item: 'rules', card: true, title: 'rules' });
  });
});

describe('domains (groups in the store)', () => {
  test('schemas start ungrouped, and move between groups without counting as a change', async () => {
    const store = newStore();
    const { schema } = await accepted(store);
    const before = (await store.list())[0];
    assert.equal(before.group, null);
    const auth = await store.createGroup('  Auth  ');
    assert.equal(auth.name, 'Auth');
    await store.moveSchema(schema, auth.id);
    const after = (await store.list())[0];
    assert.equal(after.group, auth.id);
    assert.equal(after.updatedAt, before.updatedAt);
    const listed = await store.listGroups();
    assert.deepEqual(listed.groups.map(({ id, name, schemas }) => ({ id, name, schemas })), [{ id: auth.id, name: 'Auth', schemas: 1 }]);
    assert.equal(listed.ungrouped, 0);
    assert.ok(listed.groups[0].createdAt);
    await store.moveSchema(schema, null);
    assert.equal((await store.list())[0].group, null);
  });

  test('names are checked, and a deleted group leaves its schemas ungrouped', async () => {
    const store = newStore();
    const { schema } = await accepted(store);
    await assert.rejects(store.createGroup(' '), /needs a name/);
    await assert.rejects(store.createGroup('ungrouped'), /can't take that name/);
    await assert.rejects(store.createGroup('No Domain'), /can't take that name/);
    const team = await store.createGroup('Payments team');
    await assert.rejects(store.createGroup('payments TEAM'), /already a domain/);
    await store.renameGroup(team.id, 'Payments');
    await store.moveSchema(schema, team.id);
    await store.deleteGroup(team.id);
    assert.equal((await store.list())[0].group, null);
    assert.deepEqual(await store.listGroups(), { groups: [], ungrouped: 1 });
    await assert.rejects(store.moveSchema(schema, team.id), /no domain/);
  });

  test('a domain can go with its schemas: they and their proposals go, and what embeds them is named', async () => {
    const store = newStore();
    const team = await store.createGroup('Auth');
    const keys = await accepted(store, { name: 'Keys', groupId: team.id });
    const login = await store.propose(proposal({ name: 'Login', groupId: team.id }));
    const billing = await accepted(store, { name: 'Billing', uses: [{ id: 'keys', schemaId: keys.schema }] });
    const outside = await accepted(store, { name: 'Other' });
    assert.deepEqual(await store.embeddersOf([keys.schema, login.schema]), [{ id: billing.schema, name: 'Billing', embeds: [keys.schema] }]);
    const proposalId = login.proposal;
    await store.deleteSchema(keys.schema);
    await store.deleteSchema(login.schema);
    await store.deleteGroup(team.id);
    assert.deepEqual((await store.list()).map((one) => one.name).sort(), ['Billing', 'Other']);
    assert.equal((await store.proposalOutcome(proposalId))?.outcome, 'discarded');
    // What embedded one shows it as no longer there.
    const shown = await store.getSchema(billing.schema);
    assert.equal(shown.uses[0].missing, true);
    await assert.rejects(store.deleteSchema(keys.schema));
    assert.ok(outside.schema);
  });

  test('a new schema can be proposed straight into a group', async () => {
    const store = newStore();
    const group = await store.createGroup('Auth');
    const { schema } = await store.propose(proposal({ groupId: group.id }));
    assert.equal((await store.list()).find((one) => one.id === schema).group, group.id);
    await assert.rejects(store.propose(proposal({ groupId: 'nope' })), /no domain nope/);
  });

  test("domains are organised in folders, which nest, and a deleted folder's contents move up", async () => {
    const store = newStore();
    const department = await store.createFolder('  Platform  ');
    assert.equal(department.name, 'Platform');
    const team = await store.createFolder('Identity team', department.id);
    assert.equal(team.path, 'Platform / Identity team');
    const auth = await store.createGroup('Auth', team.id);
    assert.equal(auth.path, 'Platform / Identity team');
    let [listed] = (await store.listGroups()).groups;
    assert.equal(listed.folder, team.id);
    assert.equal(listed.path, 'Platform / Identity team');
    assert.deepEqual((await store.listFolders()).map(({ name, path: at, folders, domains }) => ({ name, at, folders, domains })), [
      { name: 'Platform', at: 'Platform', folders: 1, domains: 0 },
      { name: 'Identity team', at: 'Platform / Identity team', folders: 0, domains: 1 },
    ]);
    await assert.rejects(store.moveFolder(department.id, team.id), /inside itself/);
    await assert.rejects(store.createGroup('Billing', 'nope'), /no folder nope/);
    assert.equal((await store.listGroups()).groups.length, 1);
    await store.deleteFolder(team.id);
    [listed] = (await store.listGroups()).groups;
    assert.equal(listed.folder, department.id);
    await store.moveGroup(auth.id, null);
    [listed] = (await store.listGroups()).groups;
    assert.equal(listed.folder, null);
    await store.moveGroup(auth.id, department.id);
    await store.deleteGroup(auth.id);
    assert.deepEqual((await store.folders()).placement, {});
    await assert.rejects(store.moveGroup('nope', null), /no domain nope/);
  });
});

describe('why each item changes', () => {
  test('the AI gives a reason for each item it changes, kept as it proposes again, and left out of the draft', async () => {
    const store = newStore();
    const { schema } = await accepted(store, { items: [doc('a'), doc('b'), doc('c')] });
    await store.propose({ schemaId: schema, items: [doc('a', '# Changed')], removeItems: ['b'], note: 'Tidied', reasons: { a: 'Clearer heading.', b: 'Said again in a.' } });
    let shown = await store.getProposal(schema);
    assert.deepEqual(shown.reasons, { a: 'Clearer heading.', b: 'Said again in a.' });
    // Proposing again keeps them, a new one replacing the old.
    await store.propose({ schemaId: schema, items: [doc('d')], note: 'And d', reasons: { d: 'New detail.', a: 'Shorter heading.' } });
    shown = await store.getProposal(schema);
    assert.deepEqual(shown.reasons, { a: 'Shorter heading.', b: 'Said again in a.', d: 'New detail.' });
    // Only for what changes: a reason for an item put back as it was isn't shown.
    await store.propose({ schemaId: schema, items: [doc('a')], note: 'Back', reasons: {} });
    shown = await store.getProposal(schema);
    assert.equal(shown.reasons.a, undefined);
    // About an item there is, or was, or the contract.
    await assert.rejects(store.propose({ schemaId: schema, note: 'Odd', reasons: { nope: 'Why?' } }), /no item nope/);
    const { draft } = await store.accept(schema);
    const record = await store.getSchema(schema, { draftId: draft });
    assert.equal(record.reasons, undefined);
  });

  test('the implementation has a reason too, shown only while it changes', async () => {
    const store = newStore();
    const { schema } = await accepted(store, { items: [doc('a')] });
    const implementation = { source: { kind: 'running', url: 'http://localhost:1' } };
    await store.propose({ schemaId: schema, implementation, note: 'Its code', reasons: { '@implementation': 'It runs on staging now.' } });
    assert.equal((await store.getProposal(schema)).reasons['@implementation'], 'It runs on staging now.');
    await assert.rejects(store.propose({ schemaId: schema, note: 'Odd', reasons: { implementation: 'Why?' } }), /keyed @implementation/);
    await store.accept(schema);
    await store.propose({ schemaId: schema, items: [doc('a', '# Changed')], note: 'Words', reasons: { '@implementation': 'Unchanged, though.' } });
    assert.equal((await store.getProposal(schema)).reasons['@implementation'], undefined);
  });
});

describe('the decision log', () => {
  test('logs who proposed what and what the user accepted, with why', async () => {
    const store = newStore();
    const { schema: id } = await store.propose({ ...proposal({ items: [doc('a'), doc('b')] }), by: 'Claude Code' });
    const { draft: first } = await store.accept(id);
    await store.propose({ schemaId: id, items: [doc('a', '# Changed'), doc('c')], removeItems: ['b'], note: 'Tidied', goal: 'Simpler', reasons: { a: 'Clearer.', c: 'Was missing.' }, by: 'Claude Code' });
    await store.addComment(id, { proposal: true, target: { item: 'a' }, text: 'Hm' });
    const { draft } = await store.accept(id, { warning: '1 of its 2 checks fail against main.' });
    const { entries, total } = await store.decisions(id);
    assert.equal(total, 4);
    assert.deepEqual(entries.map((entry) => entry.type), ['accepted', 'proposed', 'accepted', 'proposed']);
    const [accept] = entries;
    assert.equal(accept.draft, draft);
    assert.equal(accept.number, 2);
    assert.equal(accept.proposedBy, 'Claude Code');
    assert.equal(accept.goal, 'Simpler');
    assert.deepEqual(accept.changes, { added: [{ id: 'c', title: 'c' }], changed: [{ id: 'a', title: 'a' }], removed: [{ id: 'b', title: 'b' }] });
    assert.deepEqual(accept.reasons, { a: 'Clearer.', c: 'Was missing.' });
    // Approving each change was taken out (2026-12-10): nothing of it is logged.
    assert.equal(accept.approved, undefined);
    assert.equal(accept.unanswered, 1);
    assert.equal(accept.warning, '1 of its 2 checks fail against main.');
    assert.equal(entries.at(-1).changes.first, true);
    assert.equal(entries.at(-2).draft, first);
    // Not kept with the draft.
    assert.equal((await store.getSchema(id)).by, undefined);
  });

  test('a discarded proposal is kept whole, with its comments, and logged', async () => {
    const store = newStore();
    const { schema: id } = await accepted(store, { items: [doc('a')] });
    const { proposal: proposalId } = await store.propose({ schemaId: id, items: [doc('a', '# No')], note: 'Try', by: 'Claude Code' });
    await store.addComment(id, { proposal: true, target: { item: 'a' }, text: 'Not this.' });
    await store.discard(id);
    const [entry] = (await store.decisions(id)).entries;
    assert.equal(entry.type, 'discarded');
    assert.equal(entry.proposedBy, 'Claude Code');
    assert.equal(entry.comments, 1);
    const kept = await store.discardedProposal(id, proposalId);
    assert.equal(kept.proposal.items[0].markdown, '# No');
    assert.deepEqual(kept.comments.map((one) => one.text), ['Not this.']);
    // Not counted on the drafts, nor the next proposal.
    assert.equal((await store.getSchema(id)).comments, 0);
  });

  test('pinning a use is logged, and a schematic following another\'s latest logs each new draft of it it moves to', async () => {
    const store = newStore();
    const auth = await accepted(store, { name: 'Auth' });
    const shop = await accepted(store, { name: 'Shop', uses: [{ id: 'auth', schemaId: auth.schema }] });
    await store.propose({ schemaId: auth.schema, summary: 'Tokens, rotated.', note: 'Rotation' });
    const { draft } = await store.accept(auth.schema);
    const [follows] = (await store.decisions(shop.schema)).entries;
    assert.equal(follows.type, 'follows');
    assert.equal(follows.schematic, auth.schema);
    assert.equal(follows.name, 'Auth');
    assert.deepEqual(follows.uses, ['auth']);
    assert.deepEqual(follows.from, { draft: auth.draft, number: 1 });
    assert.deepEqual(follows.to, { draft, number: 2 });
    const [accept] = (await store.decisions(auth.schema)).entries;
    assert.deepEqual(accept.followers.map((one) => one.name), ['Shop']);

    await store.propose({ schemaId: shop.schema, uses: [{ id: 'auth', schemaId: auth.schema, draftId: auth.draft }], note: 'Pin' });
    await store.accept(shop.schema);
    const [pinned] = (await store.decisions(shop.schema)).entries;
    assert.deepEqual(pinned.changes.uses, [{ use: 'auth', schematic: auth.schema, change: 'pinned', pin: auth.draft, name: 'Auth', pinNumber: 1 }]);
  });
});
