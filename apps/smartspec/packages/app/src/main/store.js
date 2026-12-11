import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { appendFile, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import * as folders from './folders.js';
import { brokenParts, checkContract, contractPartName, contractParts, contractText, shapeIds, shapesNamed } from './contract.js';
import { checkImplementation } from './implementation.js';
import { CONTRACT, IMPLEMENTATION, cellsOf, cellsText, checkItem, checkLinks, connectionDetails, itemChanges, linkGraph, parseLink, partName, partsOf } from './items.js';

// Schemas live in the app's data folder, one folder each:
//
//   schemas/<schema id>/
//     schema.json              its line of drafts, oldest first, and when it last changed
//     drafts/<draft id>.json   one accepted version; never changed once written
//     proposal.json            the change the AI proposes, waiting for the user; not yet a draft
//     comments.json            the user's comments, and the AI's replies (see below)
//     decisions.jsonl          the decision log: one line for each decision on it (see below)
//     discarded/<proposal id>.json   a proposal the user discarded, as it was
//   proposals/<proposal id>.json   what became of each proposal, for `smartspec wait`
//   groups.json                    the domains schemas belong to (see below)
//   folders.json                   the folders domains are organised in (see folders.js)
//
// A draft holds a name, a summary and a contract, which are what show when it's collapsed inside
// another schema; its items (see items.js); the parameters a use of it can set; and the schemas it
// embeds, each pinned to one of their drafts; and its focus, if the AI was given one: the goal the
// user set it, which belongs to that draft and isn't carried to the next. Every change is an
// AI's, and waits as a proposal until the user accepts it.
//
// Schemas belong to domains: a set of schemas owned by one team or one department, such as "Auth".
// Everything a person or an AI sees says domain; here and on disk it's a group, so saved data didn't
// have to move. A schema is in one group, named in its schema.json, or in none ("No domain"), which
// always exists. Groups are organised in folders, which nest; neither changes anything about a
// schema's design.
//
// A comment is the user's, on one thing in a draft or the proposal: the whole schematic, an item, a
// part of it, a point in it, words they selected in it, quoted, or its card (its title, description
// and card lines). The AI reads them and replies. A comment on the proposal stays with it
// as the AI revises it, goes with it into the draft it becomes, and goes when it's discarded.
// When the AI replies it can say how it dealt with the comment in its own words (outcome: "Actioned",
// "Noted"…), and that nothing more is needed (noFurtherAction: { by, at }), which the user can also
// set or clear. Only comments without that flag count as open.
//
// A comment applies only to what it was written on. The next draft, or a proposal, shows the ones on
// the draft it came from that nobody answered, where what they're on is still there, as earlier
// comments: the user can comment again with the same words (a new comment, `from` the old one), and
// they count for nothing on what's showing.
//
// The decision log is kept for auditing (the user's choice): what was proposed and by whom, what they
// accepted (why each change was made, comments left unanswered and what the confirmation warned of;
// entries from before 2026-12-10 also say which changes the user approved, a step since taken out)
// or discarded (kept whole, with its comments), and, on each schematic that follows another's latest
// draft, when it moved to a new one of it. Only ever added to, never in a draft, and never seen by
// what embeds the schematic.

const USE_ID = /^[a-z0-9][\w-]*$/i;
const FILE_ID = /^[\w-]+$/;
const now = () => new Date().toISOString();
const newId = () => randomUUID().slice(0, 8);
const OUTCOME_MAX = 40; // a comment's outcome, in the AI's words: a word or two

// A schematic's status until it's worked out from its test runs (see setStatusOf).
const STATUS = 'design-only';
// The statuses that need attention, worst first (see withinOf).
const ATTENTION = ['failing', 'cant-run', 'out-of-date'];

// A focus's name: its title, else its goal cut short.
const focusTitle = (goal, title) => title?.trim() || (goal.trim().length > 48 ? `${goal.trim().slice(0, 47).trimEnd()}…` : goal.trim());

// The words of something, as they read: every piece of text in it, Markdown links reduced to their
// words, Markdown's marks taken out and spacing squashed, so words selected in the app can be looked for in it.
const plainWords = (text) => String(text).replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/[*_`#>|~]/g, '').replace(/\s+/g, ' ').trim();
function plainText(thing) {
  const pieces = [];
  const walk = (value) => {
    if (typeof value === 'string') pieces.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  };
  walk(thing);
  return pieces.map(plainWords).join(' ');
}

export function createStore(root, { events = new EventEmitter() } = {}) {
  let statusOf = () => STATUS; // a version's status (see setStatusOf and test-runs.js)
  // How what a use relies on (its `expects`) stands against the code of the draft it shows (see
  // setExpectationsOf and test-runs.js): { status, total, failed, unchecked, notRun }, or null.
  let expectationsOf = () => null;
  const schemaDir = (id) => {
    if (!FILE_ID.test(id)) throw new Error(`No schematic ${id}.`);
    return path.join(root, 'schemas', id);
  };
  const draftFile = (schemaId, draftId) => {
    if (!FILE_ID.test(draftId)) throw new Error(`No draft ${draftId}.`);
    return path.join(schemaDir(schemaId), 'drafts', `${draftId}.json`);
  };
  const proposalFile = (schemaId) => path.join(schemaDir(schemaId), 'proposal.json');
  const commentsFile = (schemaId) => path.join(schemaDir(schemaId), 'comments.json');
  const outcomeFile = (id) => {
    if (!FILE_ID.test(id)) throw new Error(`No proposal ${id}.`);
    return path.join(root, 'proposals', `${id}.json`);
  };

  // Written beside the file then moved over it, so a crash never leaves half a file.
  async function writeJson(file, value) {
    await mkdir(path.dirname(file), { recursive: true });
    const temporary = `${file}.${newId()}.tmp`;
    await writeFile(temporary, JSON.stringify(value, null, 2));
    await rename(temporary, file);
  }
  async function readJson(file) {
    try {
      return JSON.parse(await readFile(file, 'utf8'));
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  const readSchema = (id) => readJson(path.join(schemaDir(id), 'schema.json'));
  const groupsFile = path.join(root, 'groups.json');
  const readGroups = async () => (await readJson(groupsFile))?.groups ?? [];
  const writeGroups = (groups) => writeJson(groupsFile, { groups });
  const groupName = (name) => {
    const named = String(name ?? '').trim().replace(/\s+/g, ' ');
    if (!named) throw new Error('A domain needs a name.');
    if (named.length > 80) throw new Error('A domain\'s name can be up to 80 characters.');
    if (/^(no domain|ungrouped)$/i.test(named)) throw new Error('No domain is where schematics in no domain are, so a domain can\'t take that name.');
    return named;
  };
  // The folders groups are organised in, written whole each time (see folders.js).
  const foldersFile = path.join(root, 'folders.json');
  const readFolderState = async () => folders.readFolders(await readJson(foldersFile));
  const changeFolders = async (next) => {
    await writeJson(foldersFile, next);
    events.emit('changed', null);
    return next;
  };
  const folderPath = (state, folderId) => folders.pathOf(state, folderId).map((f) => f.name).join(' / ') || null;
  const requireGroup = async (id) => {
    const group = (await readGroups()).find((one) => one.id === id);
    if (!group) throw new Error(`There's no domain ${id}. list_domains shows the ones there are.`);
    return group;
  };
  const readDraft = (schemaId, draftId) => readJson(draftFile(schemaId, draftId));
  const readProposal = (schemaId) => readJson(proposalFile(schemaId));
  const readComments = async (schemaId) => (await readJson(commentsFile(schemaId)))?.comments ?? [];
  const writeComments = (schemaId, comments) => writeJson(commentsFile(schemaId), { comments });
  // What a comment is on: the proposal, or a draft by its id.
  const ON_PROPOSAL = 'proposal';
  const commentsOn = async (schemaId, on) => (await readComments(schemaId)).filter((comment) => comment.on === on);
  // The comments something still needs doing about: those without "No further action required".
  const openCount = async (schemaId, on) => (await commentsOn(schemaId, on)).filter((comment) => !comment.noFurtherAction && !comment.deletion).length;
  // A comment is waiting for the AI until it has answered it, unless it needs nothing more (or the
  // user deleted its thread).
  const forTheAi = (comment) => !comment.noFurtherAction && !comment.replies?.length && !comment.deletion;
  // A thread is its first comment and any said again from it (`thread`), by the first one's id.
  const threadOf = (comment) => comment.thread ?? comment.id;
  // A thread the user deleted (see requestThreadDeletion) is kept, for the record, but counts for
  // nothing; it shows while the AI undoes it, and while it's redone once restored, then not.
  const shownComment = (comment) => !comment.deletion || comment.deletion.state === 'pending' || Boolean(comment.restoring);
  // A deletion or restoring the AI hasn't finished: the proposal can't be accepted meanwhile (the
  // user's choice, 2026-12-10).
  const threadBusy = (comment) => comment.deletion?.state === 'pending' || Boolean(comment.restoring);
  // Where the user's comments on a proposal stand: how many the AI hasn't answered, and whether the
  // user has sent it them (see sendComments) and some of those are still unanswered.
  async function commentsWaiting(schemaId, proposal) {
    const open = (await commentsOn(schemaId, ON_PROPOSAL)).filter(forTheAi);
    const sent = proposal.commentsSent?.comments ?? [];
    return { waiting: open.length, sent: open.filter((comment) => sent.includes(comment.id)).length };
  }
  const writeSchema = (schema) => writeJson(path.join(schemaDir(schema.id), 'schema.json'), { ...schema, updatedAt: now() });

  async function requireSchema(id) {
    const schema = await readSchema(id);
    if (!schema) throw new Error(`No schematic ${id}. list_schematics shows the ones there are.`);
    return schema;
  }

  // One change at a time, so two windows or AIs can't both act on the same proposal.
  let tail = Promise.resolve();
  const serial = (change) => {
    const result = tail.then(change);
    tail = result.catch(() => {});
    return result;
  };

  const brief = (proposal) => proposal && { id: proposal.id, note: proposal.note, createdAt: proposal.createdAt, ...(proposal.fromComments?.length && { fromComments: proposal.fromComments }) };
  const itemBrief = ({ id, kind, title, description, mediaType, card }) => ({ id, kind, title, ...(description && { description }), ...(mediaType && { mediaType }), ...(card && { card }) });

  // What a schema shows for a record (a draft or a proposal): its items listed but not their
  // content, the links between them, and each use collapsed, or with `depth` levels opened.
  // `earlier` is for a draft that's no longer its schema's latest (see draftOfUse).
  async function describe(record, depth, earlier = false, owner = null) {
    return {
      name: record.name,
      summary: record.summary,
      contract: record.contract,
      // Private, as its items are: what embeds it never sees it.
      implementation: record.implementation ?? null,
      parameters: record.parameters,
      note: record.note,
      focus: record.focus ?? null,
      createdAt: record.createdAt,
      status: STATUS,
      items: record.items.map(itemBrief),
      links: linkGraph(record),
      uses: await Promise.all(record.uses.map((use) => describeUse(use, depth, earlier, owner))),
    };
  }

  // The draft a use shows. A use follows the latest draft of what it embeds unless it's pinned to
  // one (`pin`; the user's choice: reuse is the point of embedding, so most uses want the latest).
  // An earlier draft shows what it embedded when it was accepted (`draftId`, kept on accepting; a
  // use from before uses followed the latest was pinned by it, so shows the same).
  async function draftOfUse(use, schema, earlier) {
    if (use.pin) return schema.line.includes(use.pin) ? use.pin : null;
    if (earlier && schema.line.includes(use.draftId)) return use.draftId;
    return schema.line.at(-1) ?? null;
  }

  // Whether a draft is no longer its schema's latest.
  const isEarlier = (schema, draft) => schema.line.at(-1) !== draft.id;

  // A use's status: the embedded schematic's own, for the draft it shows (a use with code of its own
  // isn't run yet), or what it relies on (`expectations`) if that's worse.
  const worse = (a, b) => (ATTENTION.includes(b) && (!ATTENTION.includes(a) || ATTENTION.indexOf(b) < ATTENTION.indexOf(a)) ? b : a);
  function useStanding(use, draftId, draft, owner) {
    const own = use.implementation ? 'implemented' : statusOf(use.schemaId, draftId, draft);
    const expectations = use.expects && owner ? expectationsOf(use.schemaId, draftId, draft, owner, use) : null;
    return { status: worse(own, expectations?.status), own, expectations };
  }

  async function describeUse(use, depth, earlier = false, owner = null) {
    const schema = await readSchema(use.schemaId);
    const draftId = schema && await draftOfUse(use, schema, earlier);
    const draft = draftId && await readDraft(use.schemaId, draftId);
    if (!draft) return { id: use.id, schemaId: use.schemaId, ...(use.pin && { draftId: use.pin, pinned: true }), with: use.with, missing: true };
    const latest = schema.line.at(-1);
    const declared = new Set(draft.parameters.map((parameter) => parameter.name));
    const undeclared = Object.keys(use.with ?? {}).filter((key) => !declared.has(key));
    const collapsed = {
      id: use.id,
      schemaId: use.schemaId,
      draftId,
      number: schema.line.indexOf(draftId) + 1,
      // Following the latest draft, or pinned to this one.
      pinned: Boolean(use.pin),
      latest: draftId === latest,
      with: use.with,
      // Values for parameters the draft no longer declares (one that followed its latest draft).
      ...(undeclared.length && { undeclared }),
      name: draft.name,
      summary: draft.summary,
      contract: draft.contract,
      // The code this schematic chose to test the use against, or none (then the embedded
      // schematic's own, if it has one: `implemented` says whether it does).
      implementation: use.implementation ?? null,
      implemented: Boolean(draft.implementation),
      // A use with code of its own isn't run yet; else the embedded schematic's, for the draft shown;
      // or, if it's worse, how what this schematic relies on from it stands (`expectations`).
      ...(({ status, expectations }) => ({ status, ...(use.expects && { expects: use.expects, expectations }) }))(useStanding(use, draftId, draft, owner)),
      newerDraftId: use.pin && latest !== draftId ? latest : null,
      within: await withinOf(draft, earlier || isEarlier(schema, draft), new Map(), new Set(), use.schemaId),
    };
    if (depth <= 0) return collapsed;
    const { parameters, items, links, uses } = await describe(draft, depth - 1, earlier || isEarlier(schema, draft), use.schemaId);
    return { ...collapsed, parameters, items, links, uses };
  }

  // The schematics a record embeds, at any depth, whose status needs attention (failing, cant-run,
  // out-of-date), worst first: [{ schemaId, draftId, name, status, via }], `via` naming the
  // schematics between (empty for one embedded directly). Each is the draft its use shows, and a
  // use with code of its own isn't run yet, so says nothing; what `owner` (the record's schematic)
  // relies on from one counts too, `expectations` saying how that stands. Status rolls up so a fault
  // deep down shows at the top (the user's choice). `cache` keeps what's worked out during one call.
  async function withinOf(record, earlier = false, cache = new Map(), stack = new Set(), owner = null) {
    const found = new Map();
    for (const use of record.uses ?? []) {
      const schema = await readSchema(use.schemaId);
      const draftId = schema && await draftOfUse(use, schema, earlier);
      const key = `${use.schemaId}/${draftId}`;
      if (!draftId || stack.has(key)) continue;
      const draft = await readDraft(use.schemaId, draftId);
      if (!draft) continue;
      const { status, own, expectations } = useStanding(use, draftId, draft, owner);
      const relied = ATTENTION.includes(expectations?.status) && expectations.status === status ? { expectations: expectations.status, ...(ATTENTION.includes(own) && { own }) } : {};
      if (ATTENTION.includes(status)) found.set(key, { schemaId: use.schemaId, draftId, name: draft.name, status, via: [], ...relied });
      if (!cache.has(key)) {
        stack.add(key);
        cache.set(key, await withinOf(draft, earlier || isEarlier(schema, draft), cache, stack, use.schemaId));
        stack.delete(key);
      }
      for (const deeper of cache.get(key)) {
        const at = `${deeper.schemaId}/${deeper.draftId}`;
        if (!found.has(at)) found.set(at, { ...deeper, via: [draft.name, ...deeper.via] });
      }
    }
    return [...found.values()].sort((a, b) => ATTENTION.indexOf(a.status) - ATTENTION.indexOf(b.status));
  }

  // Whether a record embeds a schema, at any depth, as its uses are now.
  async function embeds(record, schemaId, seen = new Set()) {
    for (const use of record.uses) {
      if (use.schemaId === schemaId) return true;
      if (seen.has(use.schemaId)) continue;
      seen.add(use.schemaId);
      const schema = await readSchema(use.schemaId);
      const draftId = schema && await draftOfUse(use, schema, false);
      const draft = draftId && await readDraft(use.schemaId, draftId);
      if (draft && await embeds(draft, schemaId, seen)) return true;
    }
    return false;
  }

  // Each use, checked: following its schema's latest draft, or pinned to the draft it names. Its
  // values are checked against the draft it shows now.
  async function pinUses(uses) {
    const seen = new Set();
    const checked = [];
    for (const use of uses) {
      if (!USE_ID.test(use.id)) throw new Error(`"${use.id}" can't be a use's id: use letters, numbers, - and _.`);
      if (seen.has(use.id)) throw new Error(`Two uses are called ${use.id}.`);
      seen.add(use.id);
      const target = await requireSchema(use.schemaId);
      const draftId = use.draftId ?? target.line.at(-1);
      if (!draftId) throw new Error(`Schematic ${use.schemaId} has no accepted draft yet, so it can't be embedded. The user has to accept its proposal first.`);
      if (!target.line.includes(draftId)) throw new Error(`Schematic ${use.schemaId} has no draft ${draftId}.`);
      const draft = await readDraft(use.schemaId, draftId);
      const declared = new Set(draft.parameters.map((parameter) => parameter.name));
      for (const key of Object.keys(use.with ?? {})) {
        if (!declared.has(key)) throw new Error(`${draft.name} has no parameter "${key}". A use can only set the parameters its schematic declares: ${[...declared].join(', ') || 'it has none'}.`);
      }
      checkImplementation(use.implementation, `Use ${use.id}'s implementation`);
      // What this schematic relies on from it: checks in its contract's format, run against its code
      // (see expectationsJob in contract.js), able to name its shapes and use this use's parameters.
      if (use.expects !== undefined && use.expects !== null) {
        if (typeof use.expects !== 'object' || Array.isArray(use.expects)) throw new Error(`Use ${use.id}'s expects should be a tree, as a contract is: clauses with checks, and setup, shapes and child nodes if it needs them.`);
        try {
          checkContract(use.expects, { shapes: shapeIds(draft.contract), known: Object.keys(use.with ?? {}) });
        } catch (error) {
          throw new Error(`Use ${use.id}'s expects: ${error.message.replace(/^The contract/, 'Its root')}`);
        }
      }
      checked.push({ id: use.id, schemaId: use.schemaId, ...(use.draftId && { pin: use.draftId }), with: use.with ?? {}, ...(use.implementation && { implementation: use.implementation }), ...(use.expects && { expects: use.expects }) });
    }
    return checked;
  }

  // The schemas whose latest draft or proposal embeds `schemaId` following its latest draft, so a
  // new draft of it (`record`) changes them too: [{ id, name, uses: [use ids], undeclared: [names],
  // breaks: [{ part, change }] }]. `undeclared`, the parameters they set that it doesn't declare;
  // `breaks`, the contract's clauses and shapes they link to that it removes or whose promise it
  // changes, from the contract `before` (the latest draft's).
  async function followersOf(schemaId, record, before = null) {
    const declared = new Set(record.parameters.map((parameter) => parameter.name));
    const out = [];
    const names = await readdir(path.join(root, 'schemas')).catch(() => []);
    for (const id of names) {
      if (id === schemaId) continue;
      const schema = await readSchema(id);
      if (!schema) continue;
      const records = [await latestRecord(schema), await readProposal(id)].filter(Boolean);
      const following = records.flatMap((one) => one.uses.filter((use) => use.schemaId === schemaId && !use.pin));
      if (!following.length) continue;
      const undeclared = [...new Set(following.flatMap((use) => Object.keys(use.with ?? {}).filter((key) => !declared.has(key))))];
      const useIds = new Set(following.map((use) => use.id));
      const linked = records.flatMap((one) => linkGraph(one).map(({ to }) => parseLink(to)).filter(({ target, part }) => useIds.has(target) && part && part !== CONTRACT).map(({ part }) => part));
      // The shapes what they rely on from it names (see expectationsJob in contract.js).
      for (const use of following) if (use.expects) linked.push(...shapesNamed(use.expects));
      const breaks = before ? brokenParts(before, record.contract, linked) : [];
      out.push({ id, name: records.at(-1).name, uses: [...useIds], ...(undeclared.length && { undeclared }), ...(breaks.length && { breaks }) });
    }
    return out;
  }

  // Who relies on a schematic: each use of it with `expects` in another's latest draft and its
  // proposal (the same use the same in both counted once), as test-runs.js runs them against its
  // code. [{ ownerId, ownerName, version: a draft id or 'proposal', use }].
  async function dependentsOf(schemaId) {
    const out = [];
    const names = await readdir(path.join(root, 'schemas')).catch(() => []);
    for (const id of names) {
      if (id === schemaId) continue;
      const schema = await readSchema(id);
      if (!schema) continue;
      const latest = await latestRecord(schema);
      const proposal = await readProposal(id);
      const seen = new Set();
      for (const [record, version] of [[latest, schema.line.at(-1)], [proposal, 'proposal']]) {
        for (const use of record?.uses ?? []) {
          if (use.schemaId !== schemaId || !use.expects) continue;
          const same = JSON.stringify([use.id, use.pin ?? null, use.with ?? {}, use.expects]);
          if (seen.has(same)) continue;
          seen.add(same);
          out.push({ ownerId: id, ownerName: record.name, version, use });
        }
      }
    }
    return out;
  }

  // Who relies on a version of a schematic (a draft's id, or 'proposal'): those of its dependents
  // (see dependentsOf) whose use shows that version, each once (an owner's accepted draft rather
  // than its proposal), for its Relied on by card: [{ ownerId, ownerName, version, use }].
  async function dependentsShowing(schemaId, version, latestId) {
    const chosen = new Map();
    for (const one of await dependentsOf(schemaId)) {
      const follows = one.use.pin ? one.use.pin === version : version === 'proposal' || version === latestId;
      if (!follows) continue;
      const key = `${one.ownerId}/${one.use.id}`;
      if (!chosen.has(key) || chosen.get(key).version === 'proposal') chosen.set(key, one);
    }
    return [...chosen.values()];
  }

  // Each use's public names (its contract's clauses and shapes), from the draft it shows, by its id.
  async function partsOfUses(uses) {
    const parts = new Map();
    for (const use of uses) {
      const schema = await readSchema(use.schemaId);
      const draftId = schema && await draftOfUse(use, schema, false);
      const draft = draftId && await readDraft(use.schemaId, draftId);
      parts.set(use.id, draft ? contractParts(draft.contract) : []);
    }
    return parts;
  }

  // A complete record: `base` with `change` applied, and checked. What a change leaves out stays as
  // it was. `items` are added, or replace the item with that id in its place; `removeItems` go; and
  // `itemOrder` puts the items it names first.
  async function buildRecord(base, { name, summary, contract, implementation, parameters, uses, items = [], removeItems = [], itemOrder, note }) {
    const record = {
      name: name?.trim() || base?.name,
      summary: summary?.trim() || base?.summary,
      contract: contract ?? base?.contract ?? '',
      parameters: parameters ?? base?.parameters ?? [],
      uses: uses ? await pinUses(uses) : base?.uses ?? [],
      items: base?.items ?? [],
      note,
    };
    if (!record.name || !record.summary) throw new Error('A schematic needs a name and a summary.');
    const names = record.parameters.map((parameter) => parameter.name);
    if (new Set(names).size !== names.length) throw new Error('Two parameters have the same name.');

    for (const id of removeItems) {
      if (!record.items.some((item) => item.id === id)) throw new Error(`There's no item ${id} to remove.`);
    }
    const next = record.items.filter((item) => !removeItems.includes(item.id));
    for (const item of items) {
      if (!USE_ID.test(item.id ?? '')) throw new Error(`"${item.id}" can't be an item's id: use letters, numbers, - and _.`);
      if (item.id === CONTRACT) throw new Error(`"${CONTRACT}" is the schematic's contract, so it can't be an item's id.`);
      if (items.filter((other) => other.id === item.id).length > 1) throw new Error(`Two items have the id ${item.id}.`);
      checkItem(item);
      const at = next.findIndex((other) => other.id === item.id);
      if (at === -1) next.push(item);
      else next[at] = item;
    }
    if (itemOrder) {
      for (const id of itemOrder) if (!next.some((item) => item.id === id)) throw new Error(`There's no item ${id} to put in order.`);
      const rank = (item) => (itemOrder.includes(item.id) ? itemOrder.indexOf(item.id) : itemOrder.length);
      next.sort((a, b) => rank(a) - rank(b));
    }
    record.items = next;
    // Where its code comes from and how to run it (see implementation.js): what's given, null for
    // none, or as it was.
    const implemented = implementation === undefined ? base?.implementation : implementation;
    checkImplementation(implemented);
    if (implemented) record.implementation = implemented;
    for (const use of record.uses) {
      if (record.items.some((item) => item.id === use.id)) throw new Error(`An item and an embedded schematic are both called ${use.id}. Give each its own id.`);
    }
    checkLinks(record, { useParts: await partsOfUses(record.uses) });
    return record;
  }

  const recordOutcome = (proposal, outcome, schemaId, draftId = null) => writeJson(outcomeFile(proposal.id), {
    proposal: proposal.id, schema: schemaId, outcome, ...(draftId && { draft: draftId }), at: now(),
  });

  // --- The decision log (see the top) ---
  const logFile = (schemaId) => path.join(schemaDir(schemaId), 'decisions.jsonl');
  const discardedFile = (schemaId, proposalId) => {
    if (!FILE_ID.test(proposalId)) throw new Error(`No proposal ${proposalId}.`);
    return path.join(schemaDir(schemaId), 'discarded', `${proposalId}.json`);
  };
  async function logDecision(schemaId, entry) {
    await mkdir(schemaDir(schemaId), { recursive: true });
    await appendFile(logFile(schemaId), `${JSON.stringify({ at: now(), ...entry })}\n`);
  }
  async function readLog(schemaId) {
    const text = await readFile(logFile(schemaId), 'utf8').catch((error) => (error.code === 'ENOENT' ? '' : Promise.reject(error)));
    return text.split('\n').filter(Boolean).flatMap((line) => {
      try {
        return [JSON.parse(line)];
      } catch {
        return []; // a line cut short by a crash
      }
    });
  }
  // What a change to a use is: added, removed, embedding another schematic, pinned to a draft,
  // pinned to another, unpinned (following the latest again), or its parameters, what it relies on
  // or its implementation changed.
  function useChanges(before, after) {
    const was = new Map(before.map((use) => [use.id, use]));
    const out = [];
    const terms = (use) => JSON.stringify([use.with ?? {}, use.expects ?? null, use.implementation ?? null]);
    for (const use of after) {
      const old = was.get(use.id);
      const one = { use: use.id, schematic: use.schemaId };
      if (!old) out.push({ ...one, change: 'added', ...(use.pin && { pin: use.pin }) });
      else if (old.schemaId !== use.schemaId) out.push({ ...one, change: 'replaced', wasSchematic: old.schemaId, ...(use.pin && { pin: use.pin }) });
      else if ((old.pin ?? null) !== (use.pin ?? null)) out.push({ ...one, change: !use.pin ? 'unpinned' : old.pin ? 'repinned' : 'pinned', ...(use.pin && { pin: use.pin }), ...(old.pin && { was: old.pin }) });
      else if (terms(old) !== terms(use)) out.push({ ...one, change: 'changed' });
    }
    for (const old of before) if (!after.some((use) => use.id === old.id)) out.push({ use: old.id, schematic: old.schemaId, change: 'removed' });
    return out;
  }
  // What a proposal changes from what it's based on, in brief: items by id and title, whether the
  // contract and the implementation change, and its uses.
  function changeSummary(before, after) {
    const changes = itemChanges(before, after);
    const titled = (how) => Object.entries(changes.items).filter(([, one]) => one === how).map(([id]) => ({ id, title: after.items.find((item) => item.id === id)?.title ?? id }));
    const uses = useChanges(before?.uses ?? [], after.uses ?? []);
    const differs = (key) => before && JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null);
    return {
      ...(!before && { first: true }),
      ...(differs('name') && { renamed: { from: before.name, to: after.name } }),
      ...(differs('summary') && { summary: true }),
      ...(differs('parameters') && { parameters: true }),
      ...(titled('added').length && { added: titled('added') }),
      ...(titled('changed').length && { changed: titled('changed') }),
      ...(changes.removed.length && { removed: changes.removed.map(({ id, title }) => ({ id, title })) }),
      ...(changes.contract && { contract: true }),
      ...(changes.implementation && { implementation: true }),
      ...(uses.length && { uses }),
    };
  }
  // Each change a proposal makes: an item's id, `contract` or `@implementation`.
  const changeKeys = (changes) => [...Object.keys(changes.items), ...changes.removed.map((one) => one.id), ...(changes.contract ? [CONTRACT] : []), ...(changes.implementation ? [IMPLEMENTATION] : [])];
  const finished = (schemaId, proposalId) => {
    events.emit('changed', schemaId);
    if (proposalId) events.emit('proposal', proposalId);
  };

  // What a new comment is on, checked against `record`: the whole schematic (`schematic`, with where
  // it was put on the overview, `at`, as fractions of it), or an item: its card (`card`, its title,
  // description and card lines), a part of it (`part`), words in it (`quote`, with the part they're
  // in), cells of a table (`cells`, any of them, kept in the table's order, the first's row as its
  // part), a point in its content (`point`, as fractions of it), or all of it.
  function commentTarget(record, target) {
    const fraction = (value) => Math.min(1, Math.max(0, Number(value) || 0));
    const at = (value) => value && typeof value === 'object' && { x: fraction(value.x), y: fraction(value.y) };
    if (target?.schematic) return { schematic: true, ...(at(target.at) && { at: at(target.at) }) };
    const item = String(target?.item ?? '');
    if (item !== CONTRACT && !record.items.some((one) => one.id === item) && !record.uses.some((use) => use.id === item)) throw new Error(`There's no ${item} to comment on.`);
    if (target.card) return { item, card: true };
    if (target.cells) {
      const table = record.items.find((one) => one.id === item && one.kind === 'table');
      const cells = table && cellsOf(table, target.cells);
      if (!cells) throw new Error(`There are no such cells in ${item} to comment on.`);
      return { item, part: cells[0].row, cells };
    }
    if (target.point && !target.part && !target.quote) return { item, point: at(target.point) };
    return { item, ...(target.part && { part: String(target.part) }), ...(target.quote?.trim() && { quote: target.quote.trim().slice(0, 500) }) };
  }

  // A comment's target in words, from the record it's on: what the item is called, and the part,
  // or that it's no longer there.
  function describeTarget(record, target) {
    if (target.schematic) return { ...target, title: record.name };
    if (target.item === CONTRACT) {
      const found = !target.part || contractParts(record.contract).includes(target.part);
      return { ...target, title: 'Contract', ...(target.part && found && { partName: contractPartName(record.contract, target.part) }), ...(!found && { partMissing: true }) };
    }
    const use = record.uses.find((one) => one.id === target.item);
    if (use) return { ...target, title: use.id };
    const item = record.items.find((one) => one.id === target.item);
    if (!item) return { ...target, missing: true };
    if (target.cells) {
      const text = item.kind === 'table' ? cellsText(item, target.cells) : null;
      return { ...target, title: item.title, ...(text !== null ? { cellsText: text } : { partMissing: true }) };
    }
    const found = !target.part || partsOf(item).includes(target.part);
    return { ...target, title: item.title, ...(target.part && found && { partName: partName(item, target.part) }), ...(!found && { partMissing: true }) };
  }

  // Whether what a comment is on is still in `record`: the item, its part, and the words it quotes.
  function stillThere(record, target) {
    if (target.schematic) return true;
    const described = describeTarget(record, target);
    if (described.missing || described.partMissing) return false;
    if (!target.quote || target.card) return true;
    const thing = target.item === CONTRACT ? { contract: contractText(record.contract), parameters: record.parameters }
      : record.items.find((one) => one.id === target.item) ?? record.uses.find((one) => one.id === target.item);
    return plainText(thing).includes(plainWords(target.quote));
  }

  async function latestRecord(schema) {
    const latest = schema.line.at(-1);
    return latest ? readDraft(schema.id, latest) : null;
  }

  return {
    events,

    // Where statuses come from (main.js: the test runs, made after the store).
    setStatusOf(fn) {
      statusOf = fn;
    },
    setExpectationsOf(fn) {
      expectationsOf = fn;
    },
    dependentsOf,
    // The draft a use shows now (its pin, else the latest), for running what it relies on.
    async draftOfUse(use) {
      const schema = await readSchema(use.schemaId);
      return schema ? draftOfUse(use, schema, false) : null;
    },

    async list() {
      const cache = new Map();
      const names = await readdir(path.join(root, 'schemas')).catch((error) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      });
      const groups = new Set((await readGroups()).map((group) => group.id));
      const rows = await Promise.all(names.filter((name) => FILE_ID.test(name)).map(async (id) => {
        const schema = await readSchema(id);
        if (!schema) return null;
        const proposal = await readProposal(id);
        const latest = schema.line.at(-1);
        const record = latest ? await readDraft(id, latest) : proposal;
        return {
          id,
          name: record.name,
          summary: record.summary,
          drafts: schema.line.length,
          latestDraftId: latest ?? null,
          proposal: brief(proposal),
          status: statusOf(id, latest ?? 'proposal', record),
          within: await withinOf(record, false, cache, new Set(), id),
          group: groups.has(schema.group) ? schema.group : null,
          updatedAt: schema.updatedAt,
        };
      }));
      return rows.filter(Boolean).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    },

    // The groups, by name, each with when it was made, how many schemas are in it and the folder it's
    // in (null for the top level, with its path); and the count of schemas in none.
    async listGroups() {
      const groups = await readGroups();
      const names = await readdir(path.join(root, 'schemas')).catch(() => []);
      const counts = new Map();
      for (const name of names.filter((one) => FILE_ID.test(one))) {
        const schema = await readSchema(name);
        if (!schema) continue;
        const group = groups.some((one) => one.id === schema.group) ? schema.group : null;
        counts.set(group, (counts.get(group) ?? 0) + 1);
      }
      const state = await readFolderState();
      return {
        groups: groups.map(({ id, name, createdAt }) => {
          const folder = state.placement[id] ?? null;
          return { id, name, createdAt, schemas: counts.get(id) ?? 0, folder, path: folderPath(state, folder) };
        }).sort((a, b) => a.name.localeCompare(b.name)),
        ungrouped: counts.get(null) ?? 0,
      };
    },

    // A new group, at the top level or in a folder.
    createGroup(name, folderId = null) {
      return serial(async () => {
        const named = groupName(name);
        const groups = await readGroups();
        if (groups.some((group) => group.name.toLowerCase() === named.toLowerCase())) throw new Error(`There's already a domain called ${named}.`);
        const state = await readFolderState();
        const group = { id: newId(), name: named, createdAt: now() };
        const placed = folderId ? folders.moveDomain(state, group.id, folderId) : null; // checks the folder first
        await writeGroups([...groups, group]);
        if (placed) await writeJson(foldersFile, placed);
        events.emit('changed', null);
        return { id: group.id, name: group.name, folder: folderId ?? null, path: folderPath(state, folderId) };
      });
    },

    renameGroup(id, name) {
      return serial(async () => {
        const named = groupName(name);
        const groups = await readGroups();
        const group = groups.find((one) => one.id === id);
        if (!group) throw new Error(`There's no domain ${id}. list_domains shows the ones there are.`);
        if (groups.some((one) => one.id !== id && one.name.toLowerCase() === named.toLowerCase())) throw new Error(`There's already a domain called ${named}.`);
        group.name = named;
        await writeGroups(groups);
        events.emit('changed', null);
        return { id, name: named };
      });
    },

    // A group goes; its schemas go to none, and nothing else changes.
    deleteGroup(id) {
      return serial(async () => {
        const groups = await readGroups();
        if (!groups.some((one) => one.id === id)) throw new Error(`There's no domain ${id}. list_domains shows the ones there are.`);
        await writeGroups(groups.filter((one) => one.id !== id));
        const state = await readFolderState();
        if (id in state.placement) await writeJson(foldersFile, folders.removeDomain(state, id));
        events.emit('changed', null);
        return { deleted: id };
      });
    },

    // A schema goes, with its drafts, proposal and comments (the user deleting its domain with it): an
    // AI waiting on its proposal hears it was discarded. Where another embeds it, it shows as no longer
    // available (see describeUse).
    deleteSchema(schemaId) {
      return serial(async () => {
        await requireSchema(schemaId);
        const proposal = await readProposal(schemaId);
        await rm(schemaDir(schemaId), { recursive: true, force: true });
        if (proposal) await recordOutcome(proposal, 'discarded', schemaId);
        finished(schemaId, proposal?.id);
        return { deleted: schemaId };
      });
    },

    // The schemas not in `ids` whose latest draft or proposal embeds one of them: [{ id, name, embeds }].
    async embeddersOf(ids) {
      const inside = new Set(ids);
      const out = [];
      for (const row of await this.list()) {
        if (inside.has(row.id)) continue;
        const schema = await readSchema(row.id);
        const latest = schema?.line.at(-1);
        const records = [latest && (await readDraft(row.id, latest)), await readProposal(row.id)].filter(Boolean);
        const embeds = [...new Set(records.flatMap((record) => (record.uses ?? []).map((use) => use.schemaId)).filter((id) => inside.has(id)))];
        if (embeds.length) out.push({ id: row.id, name: row.name, embeds });
      }
      return out;
    },

    // Puts a schema in a group, or in none (null). Only the list changes, so it isn't a change to the
    // schema, and doesn't make it the most recently changed.
    moveSchema(schemaId, groupId) {
      return serial(async () => {
        const schema = await requireSchema(schemaId);
        if (groupId && !(await readGroups()).some((one) => one.id === groupId)) throw new Error(`There's no domain ${groupId}. list_domains shows the ones there are.`);
        const { group, ...rest } = schema;
        await writeJson(path.join(schemaDir(schemaId), 'schema.json'), groupId ? { ...rest, group: groupId } : rest);
        events.emit('changed', schemaId);
        return { schema: schemaId, group: groupId ?? null };
      });
    },

    // --- Folders, organising the groups (see folders.js) ---

    folders: () => readFolderState(),

    // Every folder, for the AI: its path and how much is directly in it.
    async listFolders() {
      const state = await readFolderState();
      return state.folders.map((f) => ({
        id: f.id,
        name: f.name,
        path: folderPath(state, f.id),
        folders: state.folders.filter((one) => one.parentId === f.id).length,
        domains: Object.values(state.placement).filter((folderId) => folderId === f.id).length,
      }));
    },

    createFolder(name, parentId = null) {
      return serial(async () => {
        const state = await readFolderState();
        const id = `folder-${newId()}`;
        const next = await changeFolders(folders.createFolder(state, { id, name, parentId: parentId ?? null }));
        return { id, name: next.folders.find((f) => f.id === id).name, path: folderPath(next, id) };
      });
    },

    renameFolder(id, name) {
      return serial(async () => {
        const next = await changeFolders(folders.renameFolder(await readFolderState(), id, name));
        return { id, name: next.folders.find((f) => f.id === id).name };
      });
    },

    // What was in it moves up a level.
    deleteFolder(id) {
      return serial(async () => {
        await changeFolders(folders.deleteFolder(await readFolderState(), id));
        return { deleted: id };
      });
    },

    moveFolder(id, parentId) {
      return serial(async () => {
        const next = await changeFolders(folders.moveFolder(await readFolderState(), id, parentId ?? null));
        return { id, folder: parentId ?? null, path: folderPath(next, id) };
      });
    },

    // Puts a group in a folder, or at the top level (null).
    moveGroup(groupId, folderId) {
      return serial(async () => {
        const group = await requireGroup(groupId);
        const next = await changeFolders(folders.moveDomain(await readFolderState(), groupId, folderId ?? null));
        return { id: groupId, name: group.name, folder: folderId ?? null, path: folderPath(next, folderId ?? null) };
      });
    },

    // A schema's drafts, newest first, for browsing them.
    async listDrafts(id) {
      const schema = await requireSchema(id);
      const drafts = await Promise.all(schema.line.map(async (draftId, index) => {
        const { note, createdAt } = await readDraft(id, draftId);
        return { id: draftId, number: index + 1, note, createdAt, latest: index === schema.line.length - 1 };
      }));
      return drafts.reverse();
    },

    // A schematic's decision log, newest first (see the top): each pinned draft named by its number
    // too, and the schematics named as they are now.
    async decisions(schemaId, { limit = null } = {}) {
      await requireSchema(schemaId);
      const entries = (await readLog(schemaId)).reverse();
      const shown = limit ? entries.slice(0, limit) : entries;
      const schemas = new Map();
      const schemaOf = async (id) => {
        if (!schemas.has(id)) schemas.set(id, await readSchema(id).catch(() => null));
        return schemas.get(id);
      };
      const nameOf = async (id) => {
        const schema = await schemaOf(id);
        return schema?.line.length ? (await latestRecord(schema))?.name ?? null : null;
      };
      const numberOf = async (id, draftId) => {
        const index = (await schemaOf(id))?.line.indexOf(draftId) ?? -1;
        return index < 0 ? null : index + 1;
      };
      for (const entry of shown) {
        for (const use of entry.changes?.uses ?? []) {
          use.name = await nameOf(use.schematic);
          if (use.pin) use.pinNumber = await numberOf(use.schematic, use.pin);
          if (use.was) use.wasNumber = await numberOf(use.schematic, use.was);
        }
        if (entry.type === 'follows') entry.name = (await nameOf(entry.schematic)) ?? entry.name;
      }
      return { entries: shown, total: entries.length };
    },

    // A proposal the user discarded, as it was, with the comments on it.
    async discardedProposal(schemaId, proposalId) {
      await requireSchema(schemaId);
      const proposal = await readJson(discardedFile(schemaId, proposalId));
      if (!proposal) throw new Error(`Schematic ${schemaId} has no discarded proposal ${proposalId}. get_decision_log lists them.`);
      return { proposal, comments: await commentsOn(schemaId, `discarded:${proposalId}`) };
    },

    // The focuses to show for a draft of a schema (or the proposal): its own, and the goals of the
    // drafts before it, newest first and each once, to run again.
    async listFocuses(id, { draftId, proposal = false } = {}) {
      const schema = await requireSchema(id);
      const end = proposal ? schema.line.length : schema.line.indexOf(draftId ?? schema.line.at(-1)) + 1;
      const own = proposal ? (await readProposal(id))?.focus : end ? (await readDraft(id, schema.line[end - 1])).focus : null;
      const seen = new Set(own ? [own.goal] : []);
      const earlier = [];
      for (let i = (proposal ? end : end - 1) - 1; i >= 0; i--) {
        const { focus } = await readDraft(id, schema.line[i]);
        if (!focus || seen.has(focus.goal)) continue;
        seen.add(focus.goal);
        earlier.push({ ...focus, draft: `Draft ${i + 1}` });
      }
      return { current: own ?? null, earlier };
    },

    // A schema's draft (its latest unless told which): its items listed, its links, its uses
    // collapsed or `depth` levels open, its place in the line, and any proposal waiting on it.
    async getSchema(id, { draftId, depth = 0 } = {}) {
      const schema = await requireSchema(id);
      const proposal = await readProposal(id);
      const which = draftId ?? schema.line.at(-1);
      if (!which) throw new Error(`Schematic ${id} has no accepted draft yet: its first is still waiting for the user to accept it.`);
      if (!schema.line.includes(which)) throw new Error(`Schematic ${id} has no draft ${which}.`);
      const record = await readDraft(id, which);
      return {
        id,
        draftId: which,
        number: schema.line.indexOf(which) + 1,
        total: schema.line.length,
        line: schema.line,
        ...(await describe(record, depth, isEarlier(schema, record), id)),
        status: statusOf(id, which, record),
        within: await withinOf(record, isEarlier(schema, record), new Map(), new Set(), id),
        dependents: await dependentsShowing(id, which, schema.line.at(-1)),
        comments: await openCount(id, which),
        // Threads the user deleted or restored that the AI is still undoing or redoing (accepting waits).
        threadsBusy: (await readComments(id)).filter((comment) => threadBusy(comment) && threadOf(comment) === comment.id).map((comment) => ({ thread: comment.id, text: comment.text.slice(0, 120), restoring: Boolean(comment.restoring) })),
        proposal: brief(proposal),
      };
    },

    // The change waiting for the user on a schema, in the same shape, with what it changes from the
    // latest draft; null if there's none.
    async getProposal(id, { depth = 0 } = {}) {
      const schema = await requireSchema(id);
      const proposal = await readProposal(id);
      if (!proposal) return null;
      const changes = itemChanges(await latestRecord(schema), proposal);
      return {
        id,
        proposalId: proposal.id,
        basedOn: proposal.basedOn,
        total: schema.line.length,
        line: schema.line,
        ...(await describe(proposal, depth, false, id)),
        status: statusOf(id, 'proposal', proposal),
        within: await withinOf(proposal, false, new Map(), new Set(), id),
        dependents: await dependentsShowing(id, 'proposal', schema.line.at(-1)),
        comments: await openCount(id, ON_PROPOSAL),
        // Threads the user deleted or restored that the AI is still undoing or redoing (accepting waits).
        threadsBusy: (await readComments(id)).filter((comment) => threadBusy(comment) && threadOf(comment) === comment.id).map((comment) => ({ thread: comment.id, text: comment.text.slice(0, 120), restoring: Boolean(comment.restoring) })),
        forTheAi: await commentsWaiting(id, proposal),
        changes,
        // Why each item changes, as the AI said: only for what does change.
        reasons: Object.fromEntries(Object.entries(proposal.reasons ?? {}).filter(([itemId]) => (itemId === CONTRACT ? changes.contract || !schema.line.length : itemId === IMPLEMENTATION ? changes.implementation : changes.items[itemId] || changes.removed.some((one) => one.id === itemId)))),
        // The comments (threads) whose changes it makes (propose_schematic's from_comments).
        fromComments: proposal.fromComments ?? [],
        // The schematics that embed this one following its latest draft, which accepting changes too.
        usedBy: schema.line.length ? await followersOf(id, proposal, (await latestRecord(schema))?.contract) : [],
      };
    },

    // One item's content, from a draft (its latest unless told which) or the waiting proposal, with
    // the links out of it and into it.
    async getItem(schemaId, itemId, { draftId, proposal = false } = {}) {
      const schema = await requireSchema(schemaId);
      const record = proposal ? await readProposal(schemaId) : await readDraft(schemaId, draftId ?? schema.line.at(-1) ?? 'none');
      if (!record) throw new Error(proposal ? `Schematic ${schemaId} has no proposal waiting.` : `Schematic ${schemaId} has no such draft.`);
      const item = record.items.find((each) => each.id === itemId);
      if (!item) throw new Error(`Schematic ${schemaId} has no item ${itemId}. get_schematic lists its items.`);
      const links = linkGraph(record);
      return {
        ...item,
        linksOut: links.filter(({ from }) => parseLink(from).target === itemId),
        linkedFrom: links.filter(({ to }) => parseLink(to).target === itemId),
      };
    },

    // What's behind each connected pair in a draft or the waiting proposal, in words (see
    // connectionDetails). It needs the items' content, which the app's list hasn't otherwise loaded.
    async getConnections(schemaId, { draftId, proposal = false } = {}) {
      const schema = await requireSchema(schemaId);
      const record = proposal ? await readProposal(schemaId) : await readDraft(schemaId, draftId ?? schema.line.at(-1) ?? 'none');
      if (!record) throw new Error(proposal ? `Schematic ${schemaId} has no proposal waiting.` : `Schematic ${schemaId} has no such draft.`);
      const uses = await Promise.all(record.uses.map((use) => describeUse(use, 0, !proposal && isEarlier(schema, record))));
      return connectionDetails({ items: record.items, uses, links: linkGraph(record) });
    },

    // Proposes a new schema, or a change to one (`schemaId`), for the user to accept or discard. A
    // change builds on the proposal already waiting, which it replaces, or else the latest draft.
    propose({ schemaId, note, goal, goalTitle, groupId, by, ...change }) {
      return serial(async () => {
        const existing = schemaId ? await requireSchema(schemaId) : null;
        if (groupId && !(await readGroups()).some((group) => group.id === groupId)) throw new Error(`There's no domain ${groupId}. list_domains shows the ones there are.`);
        const replaced = existing ? await readProposal(schemaId) : null;
        const { reasons: given, fromComments: answering, ...changes } = change;
        const base = replaced ?? (existing && await latestRecord(existing));
        const record = await buildRecord(base, { ...changes, note });
        // Why each item changes, for the user reviewing it: those given before carry over, those
        // given now replace them. Each is about an item there is, or was, the contract, or the
        // implementation (`@implementation`).
        const known = new Set([CONTRACT, IMPLEMENTATION, ...record.items.map((item) => item.id), ...(base?.items ?? []).map((item) => item.id)]);
        for (const id of Object.keys(given ?? {})) if (!known.has(id)) throw new Error(`There's no item ${id} for a reason to be about${id === 'implementation' ? `: the implementation's reason is keyed ${IMPLEMENTATION}` : ''}.`);
        const reasons = { ...(replaced?.reasons ?? {}), ...(given ?? {}) };
        if (Object.keys(reasons).length) record.reasons = reasons;
        // The comments (threads) whose changes it makes, so each links to the other: the thread on
        // the draft to the draft preview, and the preview's change back to its thread. Those named
        // before carry over.
        if (answering?.length) {
          const known = existing ? await readComments(existing.id) : [];
          for (const commentId of answering) if (!known.some((one) => one.id === commentId)) throw new Error(`There's no comment ${commentId} on this schematic for from_comments: get_comments lists them.`);
        }
        const fromComments = [...new Set([...(replaced?.fromComments ?? []), ...(answering ?? [])])];
        if (fromComments.length) record.fromComments = fromComments;
        const focus = goal?.trim() ? { goal: goal.trim(), title: focusTitle(goal, goalTitle) } : replaced?.focus;
        if (focus) record.focus = focus;
        if (existing && await embeds(record, existing.id)) throw new Error(`${record.name} can't embed itself, directly or through another schematic.`);

        const id = existing?.id ?? `${Date.now().toString(36)}-${newId()}`;
        if (!existing) await writeSchema({ id, createdAt: now(), line: [], ...(groupId && { group: groupId }) });
        if (replaced) await recordOutcome(replaced, 'replaced', id);
        // Which thread asked for this revision, and what it changed from the one before, for undoing
        // a thread the user deletes (see threadContext): the comments named for the first time, else
        // (a thread revising its own change again) those named now.
        const revised = changeKeys(itemChanges(base, record));
        const named = (answering ?? []).filter((one) => !(replaced?.fromComments ?? []).includes(one));
        const askedBy = named.length ? named : (answering ?? []);
        const proposal = { ...record, id: newId(), createdAt: now(), basedOn: existing?.line.at(-1) ?? null, ...(by && { by }) };
        await writeJson(proposalFile(id), proposal);
        const { by: _by, ...proposed } = proposal;
        await logDecision(id, {
          type: 'proposed', proposal: proposal.id, ...(by && { by }), ...(replaced && { revises: replaced.id }),
          ...(askedBy.length && { fromComments: askedBy }), ...(revised.length && { revised }),
          ...(note && { note }), ...(focus && { goal: focus.goal }),
          changes: changeSummary(existing && await latestRecord(existing), proposed),
        });
        if (existing) await writeSchema(existing);
        finished(id, replaced?.id);
        // What embeds it following its latest draft changes with it once accepted: said, so the AI
        // knows, above all where a parameter a use sets would no longer be declared.
        const usedBy = existing ? await followersOf(id, record, (await latestRecord(existing))?.contract) : [];
        return { schema: id, proposal: proposal.id, ...(replaced && { replaced: replaced.id }), ...(usedBy.length && { usedBy }) };
      });
    },

    // The user accepts the proposal: it becomes the schema's next draft. `warning` is what the
    // confirmation warned of that they accepted anyway (failing checks, what it breaks), for the log.
    accept(schemaId, { warning = null } = {}) {
      return serial(async () => {
        const schema = await requireSchema(schemaId);
        const proposal = await readProposal(schemaId);
        if (!proposal) throw new Error('There is no proposed change to accept.');
        if ((await readComments(schemaId)).some(threadBusy)) throw new Error('Your AI is still undoing a thread you deleted (or redoing one you restored): accept once it has finished.');
        const { id: proposalId, basedOn, commentsSent, reasons, approved: _approved, by, fromComments, ...record } = proposal; // (why each item changed, who proposed it and the threads it answers are for the review and the log; `approved`, from before approving was taken out, isn't kept)
        // Uses follow the latest drafts, so another schematic accepted since it was proposed may have
        // come to embed this one.
        if (await embeds(record, schemaId)) throw new Error(`${record.name} can't embed itself, directly or through another schematic: a schematic it embeds has come to embed it since this was proposed.`);
        // Each use following the latest keeps the draft it shows as it's accepted, for when this is
        // an earlier draft (see draftOfUse).
        record.uses = await Promise.all(record.uses.map(async ({ draftId: _, ...use }) => {
          const shown = !use.pin && (await readSchema(use.schemaId))?.line.at(-1);
          return shown ? { ...use, draftId: shown } : use;
        }));
        // For the log, before anything moves: what it changes, and what follows it.
        const before = await latestRecord(schema);
        const changes = itemChanges(before, record);
        const keys = changeKeys(changes);
        const unanswered = (await commentsOn(schemaId, ON_PROPOSAL)).filter(forTheAi).length;
        const followers = schema.line.length ? await followersOf(schemaId, record, before?.contract) : [];
        const draftId = newId();
        await writeJson(draftFile(schemaId, draftId), { ...record, id: draftId, parentId: schema.line.at(-1) ?? null, createdAt: now() });
        await writeSchema({ ...schema, line: [...schema.line, draftId] });
        await rm(proposalFile(schemaId), { force: true });
        const comments = await readComments(schemaId);
        if (comments.some((comment) => comment.on === ON_PROPOSAL)) await writeComments(schemaId, comments.map((comment) => (comment.on === ON_PROPOSAL ? { ...comment, on: draftId } : comment)));
        await recordOutcome(proposal, 'accepted', schemaId, draftId);
        const kept = Object.fromEntries(Object.entries(reasons ?? {}).filter(([key]) => keys.includes(key) || (key === CONTRACT && !before)));
        await logDecision(schemaId, {
          type: 'accepted', by: 'user', proposal: proposalId, draft: draftId, number: schema.line.length + 1,
          ...(by && { proposedBy: by }), ...(record.note && { note: record.note }), ...(record.focus && { goal: record.focus.goal }),
          changes: changeSummary(before, record),
          ...(Object.keys(kept).length && { reasons: kept }),
          ...(unanswered && { unanswered }),
          ...(warning && { warning: String(warning) }),
          ...(followers.length && { followers: followers.map(({ id, name, uses, undeclared, breaks }) => ({ id, name, uses, ...(undeclared && { undeclared }), ...(breaks && { breaks }) })) }),
        });
        // Each schematic following its latest draft now shows the new one: logged on that one too,
        // as it's a change to what it embeds that it didn't propose.
        for (const follower of followers) {
          await logDecision(follower.id, {
            type: 'follows', by: 'user', schematic: schemaId, name: record.name, uses: follower.uses,
            ...(schema.line.length && { from: { draft: schema.line.at(-1), number: schema.line.length } }),
            to: { draft: draftId, number: schema.line.length + 1 },
            ...(follower.undeclared && { undeclared: follower.undeclared }), ...(follower.breaks && { breaks: follower.breaks }),
          }).catch(() => {}); // one gone meanwhile
        }
        finished(schemaId, proposalId);
        return { schema: schemaId, draft: draftId };
      });
    },

    // The user asks the AI to deal with their comments on the proposal before they accept it: the
    // AI's wait ends saying so (see proposalOutcome), and it answers them, revising the proposal if
    // it needs to. The comments sent are those it hasn't answered yet.
    sendComments(schemaId) {
      return serial(async () => {
        await requireSchema(schemaId);
        const proposal = await readProposal(schemaId);
        if (!proposal) throw new Error('There is no proposed change to comment on.');
        const open = (await commentsOn(schemaId, ON_PROPOSAL)).filter(forTheAi);
        if (!open.length) throw new Error('There are no comments waiting for the AI.');
        await writeJson(proposalFile(schemaId), { ...proposal, commentsSent: { at: now(), comments: open.map((comment) => comment.id) } });
        finished(schemaId, proposal.id);
        return { schema: schemaId, proposal: proposal.id, comments: open.length };
      });
    },

    // The user discards the proposal. A new schema with no drafts goes with it.
    discard(schemaId) {
      return serial(async () => {
        const schema = await requireSchema(schemaId);
        const proposal = await readProposal(schemaId);
        if (!proposal) throw new Error('There is no proposed change to discard.');
        if (schema.line.length) {
          // Kept whole, with its comments (on it still, so they count for nothing), for the log.
          const { by, ...proposed } = proposal;
          await writeJson(discardedFile(schemaId, proposal.id), proposal);
          await rm(proposalFile(schemaId), { force: true });
          const comments = await readComments(schemaId);
          const on = comments.filter((comment) => comment.on === ON_PROPOSAL);
          if (on.length) await writeComments(schemaId, comments.map((comment) => (comment.on === ON_PROPOSAL ? { ...comment, on: `discarded:${proposal.id}` } : comment)));
          await logDecision(schemaId, {
            type: 'discarded', by: 'user', proposal: proposal.id, ...(by && { proposedBy: by }),
            ...(proposal.note && { note: proposal.note }), ...(proposal.focus && { goal: proposal.focus.goal }),
            changes: changeSummary(await latestRecord(schema), proposed),
            ...(proposal.reasons && { reasons: proposal.reasons }),
            ...(on.length && { comments: on.length }),
          });
          await writeSchema(schema);
        } else {
          await rm(schemaDir(schemaId), { recursive: true, force: true });
        }
        await recordOutcome(proposal, 'discarded', schemaId);
        finished(schemaId, proposal.id);
        return { schema: schemaId, removed: !schema.line.length };
      });
    },

    // The comments on a draft (its latest unless told which) or the proposal, oldest first, each
    // saying what it's on: the item and its title, the part and what it's called, and any words quoted.
    async listComments(schemaId, { draftId, proposal = false } = {}) {
      const schema = await requireSchema(schemaId);
      const on = proposal ? ON_PROPOSAL : draftId ?? schema.line.at(-1);
      const record = proposal ? await readProposal(schemaId) : on && await readDraft(schemaId, on);
      if (!record) throw new Error(proposal ? `Schematic ${schemaId} has no proposal waiting.` : `Schematic ${schemaId} has no such draft.`);
      return (await commentsOn(schemaId, on)).filter(shownComment).map((comment) => ({ ...comment, target: describeTarget(record, comment.target) }));
    },

    // The unanswered comments on the draft that a draft, or the proposal, came from, where what each
    // is on is still there, oldest first: for the user to see, and comment again if they want to.
    // Each says which draft it's from. One the user has commented again is left out.
    async listEarlierComments(schemaId, { draftId, proposal = false } = {}) {
      const schema = await requireSchema(schemaId);
      const on = proposal ? ON_PROPOSAL : draftId ?? schema.line.at(-1);
      const record = proposal ? await readProposal(schemaId) : on && schema.line.includes(on) && await readDraft(schemaId, on);
      if (!record) return [];
      const earlier = proposal ? record.basedOn : schema.line[schema.line.indexOf(on) - 1];
      if (!earlier) return [];
      const comments = await readComments(schemaId);
      const again = new Set(comments.filter((comment) => comment.on === on && comment.from).map((comment) => comment.from));
      const draft = schema.line.indexOf(earlier) + 1;
      return comments
        .filter((comment) => comment.on === earlier && !comment.noFurtherAction && !comment.replies?.length && !comment.deletion && !again.has(comment.id) && stillThere(record, comment.target))
        .map((comment) => ({ ...comment, target: describeTarget(record, comment.target), earlier: { draftId: earlier, draft } }));
    },

    // The user comments on something in a draft or the proposal: `from`, an earlier comment they're
    // saying again here (see listEarlierComments).
    addComment(schemaId, { draftId, proposal = false, target, text, from }) {
      return serial(async () => {
        const schema = await requireSchema(schemaId);
        const on = proposal ? ON_PROPOSAL : draftId ?? schema.line.at(-1);
        const record = proposal ? await readProposal(schemaId) : on && schema.line.includes(on) && await readDraft(schemaId, on);
        if (!record) throw new Error(proposal ? 'There is no proposal to comment on.' : `Schematic ${schemaId} has no such draft.`);
        const said = String(text ?? '').trim();
        if (!said) throw new Error('A comment needs something said.');
        const comment = {
          id: newId(),
          on,
          target: commentTarget(record, target),
          text: said,
          ...(typeof from === 'string' && from && { from }),
          // Said again from an earlier one, it's the same conversation (its thread, in SmartDesktop).
          ...(typeof from === 'string' && from && { thread: (await readComments(schemaId)).find((one) => one.id === from)?.thread ?? from }),
          createdAt: now(),
          replies: [],
        };
        await writeComments(schemaId, [...await readComments(schemaId), comment]);
        events.emit('changed', schemaId);
        return comment;
      });
    },

    // The AI answers a comment. `author` is who it is, as the user would know it. It says something,
    // or how it dealt with the comment in a word or two (`outcome`, its own words), or both. It never
    // closes a thread: only the user does (the user's choice, 2026-12-10). It can suggest it, with
    // why (`suggestClosing`), kept on its reply for the record and on the thread's first comment as
    // the suggestion standing (`closingSuggested`), which the user takes up with the tick or not.
    replyToComment(schemaId, commentId, { text, outcome, suggestClosing, author = 'AI' }) {
      return serial(async () => {
        const comments = await readComments(schemaId);
        const comment = comments.find((one) => one.id === commentId);
        if (!comment) throw new Error(`There's no comment ${commentId} on schematic ${schemaId}. get_comments lists them.`);
        if (comment.deletion?.state === 'done' && !comment.restoring) throw new Error(`The user deleted the thread of comment ${commentId}: it needs no answer.`);
        const said = String(text ?? '').trim();
        const how = String(outcome ?? '').trim().replace(/\s+/g, ' ');
        const why = String(suggestClosing ?? '').trim();
        if (!said && !how && !why) throw new Error('A reply needs something said, or an outcome.');
        if (how.length > OUTCOME_MAX) throw new Error(`An outcome is a word or two: ${OUTCOME_MAX} characters at most.`);
        const reply = { id: newId(), author, ...(said && { text: said }), ...(how && { outcome: how }), ...(why && { suggestedClosing: why }), createdAt: now() };
        comment.replies = [...(comment.replies ?? []), reply];
        if (how) comment.outcome = how;
        const root = comments.find((one) => one.id === (comment.thread ?? comment.id)) ?? comment;
        if (why && !root.noFurtherAction) root.closingSuggested = { reason: why, at: reply.createdAt, reply: reply.id };
        await writeComments(schemaId, comments);
        events.emit('changed', schemaId);
        return { comment: commentId, reply: reply.id, ...(comment.outcome && { outcome: comment.outcome }), closingSuggested: root.closingSuggested?.reason ?? null };
      });
    },

    // The user closes a thread (No further action, its tick), or opens it again. Closed on its AI's
    // suggestion, it keeps why the AI suggested it (`suggested`), for the record.
    setNoFurtherAction(schemaId, commentId, flag) {
      return serial(async () => {
        const comments = await readComments(schemaId);
        const comment = comments.find((one) => one.id === commentId);
        if (!comment) throw new Error(`There's no comment ${commentId}.`);
        comment.noFurtherAction = flag ? { by: 'user', at: now(), ...(comment.closingSuggested && { suggested: comment.closingSuggested.reason }) } : null;
        if (flag) delete comment.closingSuggested;
        await writeComments(schemaId, comments);
        events.emit('changed', schemaId);
        return { comment: commentId, noFurtherAction: Boolean(comment.noFurtherAction) };
      });
    },

    // --- Deleting a thread ---
    // The user deletes a thread when they've changed their mind about it and what it changed (the
    // user's choice, 2026-12-10): every comment in it is marked, never removed (comments are an audit
    // trail), and counts for nothing from then on. The AI undoes what it changed (SmartDesktop's chat
    // for the tab, delegating to the threads, or an AI connected by hand, which sees it in
    // get_comments) and says when it's done (finishThread); meanwhile the proposal can't be accepted.
    // A deleted thread can be restored: its changes are redone the same way.
    requestThreadDeletion(schemaId, threadId) {
      return serial(async () => {
        await requireSchema(schemaId);
        const comments = await readComments(schemaId);
        const these = comments.filter((comment) => threadOf(comment) === threadId);
        if (!these.length) throw new Error(`There's no thread ${threadId} on schematic ${schemaId}.`);
        if (these.some((comment) => comment.deletion)) throw new Error('That thread is deleted already.');
        const at = now();
        for (const comment of these) comment.deletion = { requestedAt: at, state: 'pending' };
        await writeComments(schemaId, comments);
        await logDecision(schemaId, { type: 'thread-deleting', by: 'user', thread: threadId, text: these[0].text.slice(0, 200) });
        events.emit('changed', schemaId);
        return { thread: threadId };
      });
    },
    requestThreadRestore(schemaId, threadId) {
      return serial(async () => {
        await requireSchema(schemaId);
        const comments = await readComments(schemaId);
        const these = comments.filter((comment) => threadOf(comment) === threadId);
        if (!these.length) throw new Error(`There's no thread ${threadId} on schematic ${schemaId}.`);
        if (these.some((comment) => comment.deletion?.state !== 'done')) throw new Error('That thread isn\'t deleted.');
        if (these.some((comment) => comment.restoring)) throw new Error('That thread is being restored already.');
        const at = now();
        for (const comment of these) comment.restoring = { requestedAt: at };
        await writeComments(schemaId, comments);
        await logDecision(schemaId, { type: 'thread-restoring', by: 'user', thread: threadId, text: these[0].text.slice(0, 200) });
        events.emit('changed', schemaId);
        return { thread: threadId };
      });
    },
    // The AI says it has undone a deleted thread's changes, or redone a restored one's: `summary`, a
    // line or two on what, kept with the thread and in the log.
    finishThread(schemaId, commentId, { summary }) {
      return serial(async () => {
        const comments = await readComments(schemaId);
        const comment = comments.find((one) => one.id === commentId);
        if (!comment) throw new Error(`There's no comment ${commentId} on schematic ${schemaId}.`);
        const threadId = threadOf(comment);
        const these = comments.filter((one) => threadOf(one) === threadId);
        const said = String(summary ?? '').trim().slice(0, 1000);
        if (!said) throw new Error('Say what you undid (or redid), in a line or two.');
        const at = now();
        let type;
        if (these.some((one) => one.restoring)) {
          for (const one of these) {
            one.past = [...(one.past ?? []), { ...one.deletion, restoredAt: at, restored: said }];
            delete one.deletion;
            delete one.restoring;
          }
          type = 'thread-restored';
        } else if (these.some((one) => one.deletion?.state === 'pending')) {
          for (const one of these) one.deletion = { ...one.deletion, state: 'done', doneAt: at, undone: said };
          type = 'thread-deleted';
        } else {
          throw new Error(`Nothing is waiting on the thread of comment ${commentId}: the user hasn't deleted or restored it.`);
        }
        await writeComments(schemaId, comments);
        await logDecision(schemaId, { type, by: 'ai', thread: threadId, text: these[0].text.slice(0, 200), summary: said });
        events.emit('changed', schemaId);
        return { thread: threadId, done: type === 'thread-restored' ? 'restored' : 'deleted' };
      });
    },
    // The threads the user deleted, newest first, for the list of them (Restore there).
    async deletedThreads(schemaId) {
      const comments = await readComments(schemaId);
      const roots = comments.filter((comment) => comment.deletion && threadOf(comment) === comment.id);
      return roots.map((comment) => ({
        thread: comment.id, text: comment.text, on: comment.on, target: comment.target,
        deletion: comment.deletion, restoring: comment.restoring ?? null,
      })).sort((a, b) => String(b.deletion.requestedAt).localeCompare(String(a.deletion.requestedAt)));
    },
    // What the AI needs to undo (or redo) a thread: what was said in it, what it changed in which
    // draft preview (from the log: each revision names the comments it answers and what it changed),
    // whether that's still waiting or was accepted into a draft, and the later changes by other
    // threads (or by none) to the same things, with whether they're still waiting for the user.
    async threadContext(schemaId, threadId) {
      const schema = await requireSchema(schemaId);
      const comments = await readComments(schemaId);
      const these = comments.filter((comment) => threadOf(comment) === threadId);
      if (!these.length) throw new Error(`There's no thread ${threadId} on schematic ${schemaId}.`);
      const ids = new Set(these.map((comment) => comment.id));
      const rootOf = new Map(comments.map((comment) => [comment.id, threadOf(comment)]));
      const textOf = new Map(comments.map((comment) => [comment.id, comment.text]));
      const log = await readLog(schemaId);
      const proposal = await readProposal(schemaId);
      // The revisions leading to the proposal waiting, if there is one.
      const revises = new Map(log.filter((entry) => entry.type === 'proposed').map((entry) => [entry.proposal, entry.revises ?? null]));
      const waitingNow = new Set();
      for (let at = proposal?.id ?? null; at && !waitingNow.has(at); at = revises.get(at)) waitingNow.add(at);
      const holding = new Set(); // proposals with the thread's changes in them
      const changes = [];
      const after = [];
      const accepted = [];
      const record = proposal ?? (schema.line.length ? await latestRecord(schema) : null);
      const named = (keys) => keys.map((key) => ({ id: key, title: record?.items.find((item) => item.id === key)?.title ?? (key === CONTRACT ? 'The contract' : key === IMPLEMENTATION ? 'The implementation' : key) }));
      const touched = new Set();
      for (const entry of log) {
        if (entry.type === 'proposed') {
          if (entry.revises && holding.has(entry.revises)) holding.add(entry.proposal);
          if ((entry.fromComments ?? []).some((id) => ids.has(id))) {
            holding.add(entry.proposal);
            for (const key of entry.revised ?? []) touched.add(key);
            changes.push({ at: entry.at, changed: named(entry.revised ?? []), waiting: waitingNow.has(entry.proposal) });
            continue;
          }
          const overlap = (entry.revised ?? []).filter((key) => touched.has(key));
          if (!overlap.length) continue;
          const threads = [...new Set((entry.fromComments ?? []).map((id) => rootOf.get(id)).filter((id) => id && id !== threadId))];
          after.push({
            at: entry.at, changed: named(overlap), waiting: waitingNow.has(entry.proposal),
            threads: threads.map((id) => ({ key: `${schemaId}/${id}`, comment: id, said: (textOf.get(id) ?? '').slice(0, 200) })),
            ...(!threads.length && { by: entry.by ?? 'an AI, not in a thread' }),
          });
        } else if (entry.type === 'accepted' && holding.has(entry.proposal)) {
          accepted.push(entry.number);
        }
      }
      return {
        schematic: schemaId,
        thread: { key: `${schemaId}/${threadId}`, comment: threadId, comments: these.map(({ id, on, text, replies, outcome }) => ({ id, on, text, replies: (replies ?? []).map(({ text: reply, outcome: how }) => ({ text: reply, outcome: how })), outcome })) },
        changes,
        ...(accepted.length && { acceptedIntoDrafts: accepted }),
        after,
        proposalWaiting: Boolean(proposal),
      };
    },

    // What became of a proposal: accepted, discarded or replaced, or comments the user has sent the AI
    // and it hasn't answered; null while it's waiting; throws if there's no such proposal.
    async proposalOutcome(id) {
      const outcome = await readJson(outcomeFile(id));
      if (outcome) return outcome;
      const names = await readdir(path.join(root, 'schemas')).catch(() => []);
      for (const name of names) {
        if (!FILE_ID.test(name)) continue;
        const proposal = await readProposal(name);
        if (proposal?.id !== id) continue;
        // Still waiting, unless the user has sent the AI comments it hasn't answered yet.
        const { sent } = await commentsWaiting(name, proposal);
        if (!sent) return null;
        return {
          proposal: id,
          schema: name,
          outcome: 'comments',
          comments: sent,
          at: proposal.commentsSent.at,
          next: 'The user wants their comments dealt with before they accept. Read them with get_comments (proposal: true), answer each with reply_to_comment, and propose_schematic again if they need changes. Then wait again.',
        };
      }
      throw new Error(`There's no proposal ${id}.`);
    },
  };
}
