import { anchorRects, blockBreaks, pageContent, pageNumbers, pageText } from './anchors.js';
import { openContextMenu } from '@smartdesktop/ui/renderer/context-menu.js';
import { changeParts } from './overlays.js';
import { renderMarkdown } from './markdown.js';
import { kindIcon } from './kind-icons.js';
import { earlierComments, isDone, notCommentedAgain, onVersion } from '../main/comments.js';

// The review, laid out in the margins either side of the pages. Each item (a finding, a note or a
// highlight) is a tab beside the line its text starts on: findings about a whole section
// (structure, design) on the left, everything else on the right, and items about no text at all
// in a "Whole document" deck at the top of page 1 on the left. A tab says only what the card is:
// its kind's icon and name and a short title, or, when the gutters are narrow, the icon alone.
// Tabs never move off their line: one that would overlap the tab above joins it as another card
// in that deck, which shows its top card and how many it holds. Undecided cards come first, then
// notes, then decided ones. Clicking a card opens it in full in the chat's tray (chat-panel.js), where
// it's read and decided in full; the chat lists every card in the document's order (those about all
// of it first).
// Hovering a deck brings its top card's text forward on the page; the page tints every item's
// text otherwise (see overlays.js). Selecting text on the page fades the decks that aren't about
// it. A bar under the pages says where the review stands; what to ask the AI next goes to the chat
// (`onSuggestion`), which replaced the bar's Copy the prompt buttons. While a highlights review
// shows as a list (`view`, see highlights-list.js), there's nothing on the page. While the AI's preview of the next draft
// shows (`preview`), its pages aren't what the review is about, so the review steps aside and the
// bar asks the user to accept or discard it.

const TAB_HEIGHT = 48; // .margin-tab's height: its kind's icon and name, then a short title
const ICON_TAB = 36; // in narrow gutters a tab is its kind's icon only, this size square
const ICON_ONLY_BELOW = 120; // the room beside the pages, with a thread open, below which tabs are icons only
const TEXT_CARD_MIN = 160; // the narrowest a card with its words gets: past it, it goes over the page's edge
const FOLDED_HEIGHT = 32; // a comment needing no further action, alone: one line (.margin-tab.folded)
const GAP = 8; // the least space between decks
const ROW_HEIGHT = 48; // a row of a deck of several, one card listing them (.margin-row): two lines
const LIST_PAD = 0; // that card's padding above and below its rows (none: the first and last rows' colours wrap its corners)
const listHeight = (n) => 2 * LIST_PAD + n * ROW_HEIGHT;
const LIFT = 7; // a tab's top sits this far above its line, so its title lines up with the text
const CARD_WIDTH = 220;
const WIDENED_CARD_WIDTH = 520; // the most a card takes when the user has made the gutters wider
export const MIN_CARD_WIDTH = ICON_TAB;
export const CARD_INSET = 20; // the space kept between a card and the window edge
export const PAGE_SPACE = 10; // the space between a card and the page's edge
const LINKED = 10; // a deck further than this from its card's line draws a line back to it

const FINDING_KINDS = {
  change: { label: 'Wording', color: '#2f6fde', side: 'r' },
  options: { label: 'Content', color: '#7c4ddb', side: 'r' },
  question: { label: 'Question', color: '#08778d', side: 'r' },
  move: { label: 'Structure', color: '#a65a00', side: 'l' },
  design: { label: 'Design', color: '#c2417a', side: 'l' },
  flag: { label: 'Flag', color: '#b23c3c', side: 'r' },
};
// The user's own comment on the text they selected, its chat and a new question: the app's blue,
// as the panel's resize lines are (the user's choice, 2026-12-02: it was teal).
const COMMENT = { label: 'Your comment', color: '#2f6fde', background: 'light-dark(#eaf1fd, #18243a)', tint: 'rgba(47, 111, 222, 0.22)', strong: 'rgba(47, 111, 222, 0.42)' };
// A comment from before the version showing: dashed and muted, with no colour on the page.
const EARLIER = { color: '#8a8f98', background: 'var(--bg)' };
const NOTE = { label: 'Note', color: '#b38a00', kindColor: '#7d5e00', background: 'light-dark(#fffbea, #332d17)', tint: 'rgba(255, 214, 10, 0.32)', strong: 'rgba(255, 214, 10, 0.6)' };
// A highlights review colours each category, in the order the categories first appear.
const CATEGORY_COLOURS = ['#2f6fde', '#7c4ddb', '#1f7a45', '#a65a00', '#08778d', '#c2417a'];
const IMPORTANCE_LABELS = { high: 'Important', medium: 'Worth knowing', low: 'Minor' };
const STATUS_LABELS = { accepted: 'Accepted', rejected: 'Rejected', answered: 'Answered', acknowledged: 'Acknowledged' };


export const isHighlights = (review) => review?.type === 'highlights';

// `layer` covers the pages and their margins and scrolls with them; `pagesEl` holds the .page
// elements; `bar` is the bar under the pages. `onMarks` is given what to draw on the page:
// { items: [{ id, anchors, tint, strong }], focus: [ids], veil } (see overlays.js).
// `onReveal(anchors)` scrolls text into view; `onClearFilter` is called to show every deck again.
// `onNote(note)` gives the chat a line of context for the AI, about what the user looked at or
// decided ({ text, detail, focus, about }: see note in main/agent.js); `onSuggestion(next)` gives
// the chat what to ask the AI next ({ what, label, prompt, waiting }), or null; `onChange()` says the review redrew.
// `onTrack(marks)` gives where the cards are, for the scrollbar: [{ y, color, bright }], `y` in
// layer coordinates, bright while one still needs answering (a finding not decided, a comment the
// AI hasn't answered), faded once it has been or needs nothing.
export function createMarginReview({ layer, pagesEl, bar, actions = null, beside = null, onPreview = () => {}, api, onMarks, onCompare, pagesResized, onReveal, onNote = () => {}, onTrack = () => {}, onSuggestion, onChange, onClearFilter }) {
  let state = { document: null, review: null, earlier: [], tool: 'improve', view: 'document', filter: null, preview: null, comparing: false, commentable: false, aiWaiting: [], aiAtWork: [] };
  let focused = null; // the id of the item open beside the pages: it stands out on the page
  let showArchived = false; // archived findings and comments shown again, faded (cardMenu)
  let iconOnly = false; // the gutters are too narrow for more than the kinds' icons
  let suggestion = null; // what to ask the AI next, for the chat (see renderBar)
  let hover = null; // the hovered deck's key
  const editing = new Set(); // ids of decided findings whose decision is being changed
  const picked = new Map(); // finding id → the option picked, not yet confirmed: { decision, title }
  const changeViews = new Map(); // change finding id → the view picked on its switch (changeView)
  const wording = new Map(); // change finding id → the user's wording being written, not yet saved
  let decks = [];
  let items = []; // everything in the review
  let shown = []; // what's on the page: the review's items and earlier comments
  let order = []; // `shown` in the order to work through it (reviewOrder)

  // --- What the review holds ----------------------------------------------------------------

  function reviewItems(review) {
    if (!review) return [];
    const committed = review.status === 'committed';
    if (isHighlights(review)) {
      const colours = new Map();
      for (const h of review.highlights ?? []) {
        if (!colours.has(h.category)) colours.set(h.category, CATEGORY_COLOURS[colours.size % CATEGORY_COLOURS.length]);
      }
      // Highlights are to read: nothing to decide.
      return (review.highlights ?? []).map((h) => ({
        id: h.id, type: 'highlight', highlight: h, side: 'r', anchors: h.missing ? [] : h.anchors,
        label: h.category, color: colours.get(h.category), title: h.title,
        decidable: false, decided: false,
        status: h.missing ? 'Not in the document' : IMPORTANCE_LABELS[h.importance] ?? 'Highlight',
      }));
    }
    const findings = review.items.filter((item) => showArchived || !item.archived).map((item) => {
      const kind = FINDING_KINDS[item.kind] ?? FINDING_KINDS.flag;
      return {
        id: item.id, type: 'finding', item, side: kind.side, anchors: item.anchors, archived: Boolean(item.archived),
        // With SmartDesktop, a finding answering a comment lives in that comment's chat.
        parent: desktopThere && item.inResponseTo && (review.requests ?? []).some((q) => q.id === item.inResponseTo && q.kind === 'comment' && !q.archived) ? item.inResponseTo : null,
        label: kind.label, color: kind.color, title: item.title,
        decidable: true, decided: item.decision.status !== 'pending', open: item.decision.status === 'pending',
        status: committed ? findingStatus(item) : 'Waiting for the AI',
      };
    });
    const notes = (review.annotations ?? []).map((note) => ({
      id: note.id, type: 'note', note, side: 'r', anchors: note.anchors,
      label: NOTE.label, color: NOTE.color, kindColor: NOTE.kindColor, background: NOTE.background, tint: NOTE.tint, strong: NOTE.strong,
      title: note.note || quoteOf(note.anchors), decidable: false, decided: false, status: 'No decision needed',
    }));
    // A comment belongs to the version it was written on, the draft or one draft preview, and only
    // means anything over its pages. One marked "No further action required" stays, folded to its
    // outcome, the AI's own words.
    const comments = (review.requests ?? []).filter((request) => request.kind === 'comment' && (showArchived || !request.archived) && (state.preview ? !request.onPreview || onVersion(request, review, { preview: true }) : !request.onPreview)).map((request) => {
      const done = isDone(request);
      const responded = request.replies?.length || review.items.some((i) => i.inResponseTo === request.id);
      return {
        id: request.id, type: 'comment', request, side: 'r', anchors: request.anchors, archived: Boolean(request.archived),
        ...COMMENT, title: request.note, decidable: false, decided: done, done, open: !done && !responded,
        status: done ? request.outcome ?? 'No further action required'
          : request.outcome ?? (responded ? 'Your AI responded' : state.preview ? 'For your AI to change' : committed ? 'For the next draft' : 'For your AI'),
      };
    });
    // Highlights, key information to read (the user's choice, 2026-12-08: in the one review, made by
    // what's asked, not a tool of their own), each category its colour; those of the draft's
    // highlights reviews from before (`earlier`) say their goal.
    const colours = new Map();
    for (const h of review.highlights ?? []) {
      if (!colours.has(h.category)) colours.set(h.category, CATEGORY_COLOURS[colours.size % CATEGORY_COLOURS.length]);
    }
    const highlights = (review.highlights ?? []).map((h) => ({
      id: h.id, type: 'highlight', highlight: h, side: 'r', anchors: h.missing ? [] : h.anchors,
      label: h.category, color: colours.get(h.category), title: h.title,
      decidable: false, decided: false,
      status: h.missing ? 'Not in the document' : h.earlier && h.goal ? h.goal : IMPORTANCE_LABELS[h.importance] ?? 'Highlight',
    }));
    return [...findings, ...notes, ...comments, ...highlights];
  }

  // Comments from before the version showing that weren't dealt with, where their text is still in
  // it: dashed cards to see, and to comment again on this version. They count for nothing here.
  function earlierItems() {
    if (state.tool !== 'improve' || isHighlights(state.review)) return [];
    // The chat's own window has no pages to look in: the app's window says where they are.
    if (state.earlierResolved) return state.earlierResolved.map(earlierItem);
    // On a preview, the draft's own comments and those it carried from earlier drafts.
    const earlier = state.preview
      ? [...earlierComments({ review: state.review, preview: true, draftLabel: () => state.preview.comparesWith }), ...notCommentedAgain(state.earlier ?? [], state.review)]
      : state.earlier ?? [];
    return notCommentedAgain(earlier, state.review).flatMap((comment) => {
      const anchors = comment.anchors.map(findAgain);
      return anchors.some((a) => !a) ? [] : [earlierItem({ ...comment, anchors })];
    });
  }

  // With SmartDesktop, comments are chats (the user's choice, 2026-12-03: "earlier comments" may not
  // last), so an earlier version's comment whose text is still here is carried on to this version
  // by itself: a comment of this one, in the same chat, its replies with it, the AI sent nothing.
  // Once it's this version's it stops being an earlier one (notCommentedAgain), so each goes once.
  const carrying = new Set(); // earlier comments' ids being carried on
  function carryEarlier() {
    if (!desktopThere || !state.commentable) return;
    for (const cur of shown) {
      if (cur.type !== 'earlier' || carrying.has(cur.earlier.id)) continue;
      carrying.add(cur.earlier.id);
      const e = cur.earlier;
      api.addRequest({ kind: 'comment', anchors: cur.anchors, note: e.note, from: e.id, thread: e.thread ?? e.id, carried: true, replies: e.replies ?? [] })
        .catch(() => carrying.delete(e.id));
    }
  }

  const earlierItem = (comment) => ({
    id: `earlier-${comment.id}`, type: 'earlier', earlier: comment, side: 'r', anchors: comment.anchors,
    label: desktopThere ? 'Earlier question' : 'Earlier comment', color: EARLIER.color, background: EARLIER.background,
    title: comment.note, decidable: false, decided: false, done: false, status: `From ${comment.from}`,
  });

  // Where an earlier version's quoted text is in the pages drawn so far: on the same page first,
  // then any other (whitespace-insensitive, like the AI's quotes in src/main/anchors.js).
  function findAgain(anchor) {
    const pattern = (anchor.text ?? '').trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+');
    if (!pattern) return null;
    for (const page of [anchor.page, ...pageNumbers().filter((n) => n !== anchor.page).sort((a, b) => a - b)]) {
      const match = new RegExp(pattern).exec(pageText(page));
      if (match) return { page, start: match.index, end: match.index + match[0].length, text: match[0] };
    }
    return null;
  }

  function findingStatus(item) {
    const d = item.decision;
    if (d.status === 'pending') return 'Undecided';
    if (item.kind === 'question' && d.status === 'rejected') return '✓ Skipped';
    if (item.kind === 'options' && d.status === 'accepted') return `✓ ${item.options?.[d.choice]?.label ?? 'Chosen'}`;
    if (item.kind === 'options' && d.status === 'rejected') return '✓ None of these';
    if (item.kind === 'change' && d.status === 'accepted' && d.edited != null && d.edited !== item.proposal?.after) return '✓ Accepted with your edit';
    return `✓ ${STATUS_LABELS[d.status] ?? d.status}`;
  }

  // --- An item open beside the pages ---------------------------------------------------------
  // Clicking a deck opens its top card in a panel floating over the window, the card in full, to read
  // and decide: its kind and title along the top (which it's moved by), what it says (which
  // scrolls), and its comment for the AI and its decision along the bottom, always in view. The chat stays one conversation (the user found
  // cards in it a distraction): opening it opens the chat too, with a line of context there saying
  // what the user is looking at, for the AI with their next message, and so does each decision.
  // Escape, its close button, or its card's tab again closes it.
  const OPENED_WIDTH = 380;
  const reviewed = (item) => order.find((i) => i.item === item) ?? { id: item.id, title: item.title, label: 'Finding' };
  const DECIDED = { accepted: 'Accepted', rejected: 'Rejected', answered: 'Answered', acknowledged: 'Acknowledged' };
  function noteDecision(cur, decision, choice = null) {
    if (!decision?.status) return;
    const verb = choice ? `Chose “${choice}” for` : cur.item?.kind === 'question' && decision.status === 'rejected' ? 'Skipped' : DECIDED[decision.status] ?? 'Decided';
    // The chat's line is one line, so a long option is shortened there, the finding's title after it.
    const text = choice ? `Chose “${clip(choice, 32)}” · “${cur.title}”` : `${verb} “${cur.title}”`;
    const detail = `${verb} the ${cur.label.toLowerCase()} “${cur.title}” (${cur.type ?? 'finding'} ${cur.id})${decision.edited ? `, with my own wording: “${decision.edited}”` : ''}${decision.answer ? `, answering: “${decision.answer}”` : ''}`;
    // Decided in a passage's chat, it's said in that chat, to its AI (the user's choice, 2026-12-03:
    // confirming a choice there is answering the AI, so the AI hears it as a message), which updates
    // the draft preview with it at once (the user expected to see it then, not after every decision).
    const chat = desktopThere && panel && !panel.hidden && panel.classList.contains('chat') && shown.find((i) => i.id === focused);
    if (chat) {
      const said = choice ? `Chose “${choice}”` : decision.answer ? decision.answer : `${verb} “${cur.title}”`;
      sendInThread(chat, said, `${detail}. It's recorded in the review as my decision. Show me now, don't wait for the rest of my decisions: update the draft preview with apply_review, the whole document as it is with every decision I've made so far (anything still undecided left as it is), so I can see it straight away. Then reply briefly in this chat with what changed in the preview, and if it changes what you'd suggest elsewhere in the document, say so.`);
      return;
    }
    onNote({ text, detail });
  }

  function openCard(id) {
    const nestedIn = id && shown.find((i) => i.id === id)?.parent;
    if (nestedIn && shown.some((i) => i.id === nestedIn)) id = nestedIn; // its comment's chat
    const item = id && shown.find((i) => i.id === id);
    focused = item ? id : null;
    render();
    if (!item) return;
    if (item.anchors.length) onReveal(item.anchors);
    onNote({
      text: `Looking at “${item.title}”`,
      detail: `Looking at the ${item.label.toLowerCase()} “${item.title}” (${item.type} ${item.id}) in the review on screen`,
      focus: true,
      about: item.title,
    });
  }

  // The panel floats over the window, free of the page (it doesn't scroll or zoom with it), and the
  // user moves it by its top (the user's choice). It opens beside its card's tab, which hides while
  // it's open, until the user has moved one: then where they put it last (kept for next time).
  const PLACE_KEY = 'opened-card-place';
  // Each comment's and finding's own conversation with the AI (a sub thread, in SmartDesktop; the
  // user's choice, 2026-12-02): what was said, by item key (`<document>/<item>`), and whether its AI
  // is at work. Asked for when an item is first opened, then kept up to date as it goes (onThread).
  // Only with SmartDesktop on this Mac: an AI connected by hand reads the review as before.
  const threads = new Map(); // key → { messages, running }
  const asked = new Set(); // keys asked for already
  let desktopThere = false;
  Promise.resolve(api.desktopInstalled?.()).then((there) => {
    desktopThere = Boolean(there) && Boolean(api.threadSend);
    if (desktopThere && focused) render();
  }).catch(() => {});
  api.onThread?.((thread) => {
    if (!thread?.key) return;
    threads.set(thread.key, { messages: thread.messages ?? [], running: Boolean(thread.running), queued: thread.queued ?? null, step: thread.step ?? null, stepsDone: thread.stepsDone ?? 0 });
    // Its chat, if open, and its card's dots, wherever it is.
    if (!seen.has(thread.key)) loadReads([thread.key]);
    if (shown.some((cur) => threadKey(cur) === thread.key)) render();
  });
  // An item's conversation, by the item or its id. A comment carried on from an earlier version's
  // (or an earlier one not carried on yet) is that comment's conversation still (`thread`).
  const threadKey = (cur) => `${state.document?.id ?? ''}/${typeof cur === 'string' ? cur : cur.request?.thread ?? cur.earlier?.thread ?? cur.id}`;
  // An item drawn as its conversation (with SmartDesktop): its panel is an inline chat, minimised to
  // its card in the margin. An earlier version's comment is one too (the user's choice, 2026-12-03:
  // comments are chats now), carried on to this version by writing in it.
  // A highlight is one too (2026-12-09), on its draft: a change asked for there goes on the preview.
  const chatMode = (cur) => desktopThere && (cur?.type === 'finding' || cur?.type === 'comment' || cur?.type === 'earlier' || cur?.type === 'highlight');
  // How many of each conversation's AI messages the user has seen (its chat open), for its card to
  // say when there's one they haven't.
  // Kept on this Mac across restarts (the user's choice, 2026-12-09; `threadReads`): until a thread's
  // count has come, it isn't called unread.
  const seen = new Map(); // key → count
  const aiCount = (thread) => (thread?.messages ?? []).filter((m) => m.role === 'assistant').length;
  const unread = (cur) => {
    const key = threadKey(cur);
    return seen.has(key) && aiCount(threads.get(key)) > seen.get(key);
  };
  const reading = new Set();
  function loadReads(keys) {
    const wanted = keys.filter((key) => !seen.has(key) && !reading.has(key));
    if (!wanted.length) return;
    for (const key of wanted) reading.add(key);
    const now = Object.fromEntries(wanted.filter((key) => threads.has(key)).map((key) => [key, aiCount(threads.get(key))]));
    Promise.resolve(api.threadReads ? api.threadReads(wanted, now) : now).then((saved) => {
      for (const key of wanted) {
        reading.delete(key);
        if (!seen.has(key)) seen.set(key, saved?.[key] ?? 0);
      }
      render();
    }).catch(() => { for (const key of wanted) reading.delete(key); });
  }
  function markRead(cur) {
    const key = threadKey(cur);
    const count = aiCount(threads.get(key));
    if (seen.get(key) === count) return;
    seen.set(key, count);
    api.threadRead?.(key, count);
  }
  // The conversations of the items on the page, asked for together once (then kept up to date).
  function askForThreads() {
    if (!desktopThere) return;
    const keys = shown.filter(chatMode).map((cur) => threadKey(cur)).filter((key) => !asked.has(key));
    if (!keys.length) return;
    for (const key of keys) asked.add(key);
    api.threadsGet?.(keys).then((found) => {
      let changed = false;
      for (const [key, thread] of Object.entries(found ?? {})) {
        if (threads.has(key)) continue;
        threads.set(key, thread);
        changed = true;
      }
      loadReads(keys);
      if (changed) render();
    }).catch(() => {});
  }
  // The conversation under an opened comment or finding: what was said, the AI at work, and a box to
  // write to it (Return sends, Shift-Return a new line).
  // When something in the review was made: its time if kept, else the one in its id (`item-<base 36
  // milliseconds>-…`), so offers and messages can be put in order.
  const madeAt = (value, id) => {
    const t = value ? Date.parse(value) : NaN;
    if (!Number.isNaN(t)) return t;
    const stamp = /^[a-z]+-([0-9a-z]+)-/.exec(id ?? '')?.[1];
    return stamp ? parseInt(stamp, 36) : 0;
  };
  // An item's conversation (with SmartDesktop) as a timeline: what the user and the AI said, and,
  // for a finding, each suggestion it offered, in the order they came. The AI never changes what's
  // already in it (the user's choice, 2026-12-02): a revised finding is a new offer after what came
  // before, its choices live, the earlier ones kept as they were and marked replaced. Gives the
  // nodes in order, then whether its AI is at work.
  function threadTimeline(cur, opening) {
    const key = threadKey(cur);
    if (!asked.has(key)) {
      asked.add(key);
      api.threadsGet?.([key]).then((found) => {
        if (found?.[key] && !threads.has(key)) {
          threads.set(key, found[key]);
          loadReads([key]);
          if (focused === cur.id) render();
        }
      }).catch(() => {});
    }
    const thread = threads.get(key) ?? { messages: [], running: false };
    // A comment is its conversation's first message: until its thread says otherwise (a comment from
    // before threads, or one just sent), what's shown is the comment and the AI's replies to it.
    let messages = thread.messages;
    const comment = cur.type === 'comment' ? cur.request : cur.type === 'earlier' ? cur.earlier : null;
    if (!messages.length && comment) {
      messages = [{ role: 'user', text: comment.note, at: comment.createdAt }, ...(comment.replies ?? []).filter((r) => r.text).map((r) => ({ role: 'assistant', text: r.text, at: r.at }))];
    }
    const entries = messages.map((message, i) => {
      // The AI's answers are Markdown; what the user wrote is shown as written.
      const node = message.role === 'user'
        ? el('p', `item-thread-message by-user${message.waiting ? ' waiting' : ''}`, message.text)
        : el('div', 'item-thread-message by-ai');
      if (message.role !== 'user') renderMarkdown(node, message.text);
      return { at: message.waiting ? Infinity : madeAt(message.at) || i, node };
    });
    // An offer: what the AI says about it as its message (Markdown), then a card of just the choices
    // headed by its kind.
    const offerNodes = (cur2, item, { replaced = false } = {}) => {
      const nodes = [];
      if (item.body) {
        const said = el('div', `item-thread-message by-ai${replaced ? ' replaced-text' : ''}`);
        renderMarkdown(said, item.body);
        nodes.push(said);
      }
      const card = el('div', `margin-card review-card offer-card${replaced ? ' replaced' : ''}${item.decision?.status !== 'pending' ? ' decided' : ''}`);
      card.style.setProperty('--item-color', cur2.color);
      card.style.setProperty('--item-kind-color', cur2.kindColor ?? cur2.color);
      const head = el('div', 'offer-head');
      head.append(el('span', 'margin-kind', cur2.label));
      const decidedLabel = item.decision?.status && item.decision.status !== 'pending' ? findingStatus(item).replace(/^✓ /, '') : '';
      if (decidedLabel && !replaced) head.append(el('span', 'margin-status', decidedLabel));
      card.append(head);
      findingBody(card, item, { offer: true });
      nodes.push(card);
      return nodes;
    };
    const wrap = (nodes) => {
      if (nodes.length === 1) return nodes[0];
      const group = el('div', 'offer-group');
      group.append(...nodes);
      return group;
    };
    // A finding's offers: what it offered before, each replaced, then what it offers now.
    const offers = (item, now) => {
      for (const version of item.versions ?? []) {
        const old = { ...item, ...version, versions: undefined };
        const curOf = shown.find((i) => i.id === item.id) ?? cur;
        const group = wrap(offerNodes(curOf, old, { replaced: true }));
        const bubble = group.querySelector('.offer-card') ?? group;
        // Only to read now: its decision controls gone, its options there but not to be picked.
        for (const control of bubble.querySelectorAll('.decision, .decision-comment, .change-switch')) control.remove();
        for (const control of bubble.querySelectorAll('input, button, textarea')) control.disabled = true;
        const decided = version.decision?.status && version.decision.status !== 'pending' ? ` You had ${version.decision.status === 'answered' ? 'answered it' : version.decision.status}.` : '';
        bubble.append(el('p', 'finding-replaced', `Replaced by the suggestion below.${decided}`));
        entries.push({ at: madeAt(version.at, item.id), node: group });
      }
      entries.push({ at: madeAt(item.revisedAt, item.id), node: now });
    };
    if (cur.type === 'finding') offers(cur.item, wrap(offerNodes(cur, cur.item)));
    else if (opening) entries.push({ at: -Infinity, node: opening });
    // What was raised from a highlight, on the draft preview with the other cards: a line each, to
    // go there (the user's choice, 2026-12-09).
    if (cur.type === 'highlight') {
      for (const raised of cur.highlight?.raised ?? []) {
        const line = el('div', 'item-thread-raised');
        line.append(el('span', '', `Raised on the draft preview: “${raised.title}”`));
        const go = el('button', 'secondary-button', 'Switch to draft preview');
        go.type = 'button';
        go.addEventListener('click', () => {
          waitingToOpen = raised.id;
          api.openPreview?.();
        });
        line.append(go);
        entries.push({ at: madeAt(null, raised.id), node: line });
      }
    }
    // What the AI offered in answer to a comment is decided here, in its chat, not on a card of its
    // own (the user's choice, 2026-12-02: one place to deal with one passage).
    if (cur.type === 'comment') {
      for (const nested of shown.filter((i) => i.parent === cur.id)) offers(nested.item, wrap(offerNodes(nested, nested.item)));
    }
    entries.sort((x, y) => x.at - y.at);
    return { nodes: entries.map((e) => e.node), running: thread.running, queued: thread.queued ?? null, step: thread.step, stepsDone: thread.stepsDone ?? 0, said: messages.length };
  }
  // Sends a message in an item's chat: `text` as the user sees it, `prompt` what the AI is sent.
  function sendInThread(cur, text, prompt) {
    const key = threadKey(cur);
    const thread = threads.get(key) ?? { messages: [], running: false };
    threads.set(key, { messages: [...thread.messages, { role: 'user', text, waiting: thread.running }], running: true });
    api.threadSend({ key, kind: cur.type === 'comment' ? 'comment' : cur.type === 'highlight' ? 'highlight' : `${cur.label.toLowerCase()} finding`, label: cur.title }, text, prompt).catch(() => {});
    render();
  }

  // The foot of an earlier version's comment's chat: a line saying where it was asked, and the box to
  // write in, which carries it on to the version showing (a comment of this version, the same chat),
  // or, where this version can't be commented on, the line alone.
  function earlierFoot(body, foot, item, said) {
    const where = state.commentable ? `Asked on ${item.earlier.from}. Write here to carry it on to this version.` : `Asked on ${item.earlier.from}.`;
    body.append(el('p', 'item-thread-note', where));
    if (!state.commentable) return;
    foot.append(threadCompose(item, said, async (text) => {
      const key = threadKey(item);
      const thread = threads.get(key) ?? { messages: [], running: false };
      // Shown at once, as any message is; the conversation so far stays above it.
      const before = thread.messages.length ? thread.messages : [{ role: 'user', text: item.earlier.note, at: item.earlier.createdAt }, ...(item.earlier.replies ?? []).filter((r) => r.text).map((r) => ({ role: 'assistant', text: r.text, at: r.at }))];
      threads.set(key, { ...thread, messages: [...before, { role: 'user', text, at: new Date().toISOString(), waiting: thread.running }], running: true });
      render();
      try {
        const added = await api.addRequest({ kind: 'comment', anchors: item.anchors, note: text, from: item.earlier.id, thread: item.earlier.thread ?? item.earlier.id });
        if (added?.id) {
          // The same panel, where it is: the earlier comment's chat becomes this version's comment's.
          placedFor = added.id;
          waitingToOpen = added.id;
          if (shown.some((i) => i.id === added.id)) render();
        }
      } catch {
        threads.set(key, thread);
        render();
      }
    }));
  }

  // The box to write to an item's AI in: grows with what's written (to five lines), Return sends,
  // Shift-Return makes a new line, and its send button. Never shut while the AI works: what's sent
  // then waits and goes in order (SmartDesktop's threadSend).
  function threadCompose(cur, said, onSend = null) {
    const key = threadKey(cur);
    const form = el('div', 'item-thread-compose');
    const input = el('textarea', 'item-thread-input');
    input.rows = 1;
    input.placeholder = said ? 'Reply to your AI…' : cur.whole ? 'Ask about the whole document, such as “Review it”…' : 'Ask your AI about this…';
    input.setAttribute('aria-label', `Ask your AI about “${cur.title}”`);
    const send = el('button', 'item-thread-send');
    send.type = 'button';
    send.title = 'Send';
    send.setAttribute('aria-label', 'Send');
    send.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';
    const fit = () => {
      input.style.height = 'auto';
      input.style.height = `${Math.min(input.scrollHeight, 5 * 18 + 14)}px`;
      send.disabled = !input.value.trim();
    };
    const submit = () => {
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      fit();
      if (onSend) return onSend(text);
      sendInThread(cur, text, cur.type === 'highlight'
        ? `About the highlight “${cur.title}” (${cur.id}) on this draft: ${text}\n(If I'm asking for a change, raise it with add_finding and from_highlight set to ${cur.id}: it goes on the draft preview with the other cards, linked back to this highlight, which stays on the draft as it is. Otherwise just answer.)`
        : `About ${cur.type === 'comment' ? 'my comment' : `the finding “${cur.title}”`} (${cur.id}): ${text}`);
    };
    input.addEventListener('input', fit);
    input.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      submit();
    });
    send.addEventListener('click', submit);
    form.append(input, send);
    requestAnimationFrame(fit);
    return form;
  }


  let panel = null; // the floating panel, made the first time a card is opened
  let placedFor = null; // the item the panel was placed for, so it's placed once per opening
  // Where the user last put it, one place for cards on each side of the pages (the user's choice,
  // 2026-12-08: one place for all opened every card on the side it was last moved to).
  let placedSide = 'l';
  const placeKey = () => `${PLACE_KEY}-${placedSide}`;
  const keepPlace = () => localStorage.setItem(placeKey(), JSON.stringify({ left: panel.offsetLeft, top: panel.offsetTop }));
  const keptPlace = () => {
    try {
      const place = JSON.parse(localStorage.getItem(placeKey()));
      return Number.isFinite(place?.left) && Number.isFinite(place?.top) ? place : null;
    } catch {
      return null;
    }
  };
  // Inside the window, below its top bar, wholly in view where it can be.
  // The panel resized from its edges and corners, as a window is (the user's choice, 2026-12-02);
  // its size kept for every item.
  const SIZE_KEY = 'opened-card-size';
  const MIN_W = 300;
  const MIN_H = 200;
  function keptSize() {
    try {
      const size = JSON.parse(localStorage.getItem(SIZE_KEY));
      return size?.width > 0 && size?.height > 0 ? size : null;
    } catch {
      return null;
    }
  }
  function applySize() {
    const size = keptSize();
    if (!size) return;
    const view = layer.ownerDocument.documentElement;
    panel.style.width = `${Math.min(size.width, view.clientWidth - 16)}px`;
    panel.style.height = `${Math.min(size.height, view.clientHeight - 16)}px`;
    panel.classList.add('sized');
  }
  function addResizers() {
    applySize();
    for (const edge of ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw']) {
      const grip = el('div', `panel-grip panel-grip-${edge}`);
      grip.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        grip.setPointerCapture(event.pointerId);
        const start = { x: event.clientX, y: event.clientY, box: panel.getBoundingClientRect() };
        const view = layer.ownerDocument.documentElement;
        panel.classList.add('resizing', 'sized');
        grip.classList.add('active');
        const move = (m) => {
          const dx = m.clientX - start.x;
          const dy = m.clientY - start.y;
          let { left, top, width, height } = start.box;
          if (edge.includes('e')) width = Math.max(MIN_W, Math.min(view.clientWidth - left - 8, width + dx));
          if (edge.includes('s')) height = Math.max(MIN_H, Math.min(view.clientHeight - top - 8, height + dy));
          if (edge.includes('w')) {
            const w = Math.max(MIN_W, Math.min(start.box.right - 8, width - dx));
            left = start.box.right - w;
            width = w;
          }
          if (edge.includes('n')) {
            const topBar = layer.ownerDocument.querySelector('.top-bar')?.getBoundingClientRect().bottom ?? 0;
            const h = Math.max(MIN_H, Math.min(start.box.bottom - topBar - 8, height - dy));
            top = start.box.bottom - h;
            height = h;
          }
          Object.assign(panel.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, width: `${Math.round(width)}px`, height: `${Math.round(height)}px` });
          makeRoom();
        };
        const end = () => {
          grip.removeEventListener('pointermove', move);
          grip.removeEventListener('lostpointercapture', end);
          panel.classList.remove('resizing');
          grip.classList.remove('active');
          try {
            localStorage.setItem(SIZE_KEY, JSON.stringify({ width: panel.offsetWidth, height: panel.offsetHeight }));
            keepPlace();
          } catch {}
          makeRoom();
        };
        grip.addEventListener('pointermove', move);
        grip.addEventListener('lostpointercapture', end);
      });
      // Double-clicking an edge goes back to the panel's own size.
      grip.addEventListener('dblclick', () => {
        try {
          localStorage.removeItem(SIZE_KEY);
        } catch {}
        panel.style.width = '';
        panel.style.height = '';
        panel.classList.remove('sized');
        makeRoom();
      });
      panel.append(grip);
    }
  }

  // Where an anchor's first line is in the window.
  function textPlace(anchor) {
    const content = anchor && pageContent(anchor.page);
    const r = content && anchorRects(anchor)[0];
    if (!r) return null;
    const box = content.getBoundingClientRect();
    const scale = box.width / content.offsetWidth || 1;
    return { top: box.top + r.y * scale, right: box.right };
  }
  // `whole`: all of it in view, above the bottom bar (as it opens, and as what's in it grows: the user
  // found one opened low down half off the window). Dragged, it can go lower, part of it in view.
  function placePanel(left, top, { whole = false } = {}) {
    const doc = layer.ownerDocument;
    const view = doc.documentElement;
    const topBar = doc.querySelector('.top-bar')?.getBoundingClientRect().bottom ?? 0;
    const bar = doc.getElementById('review-bar');
    const floor = whole && bar && !bar.hidden ? bar.getBoundingClientRect().top : view.clientHeight;
    const w = panel.offsetWidth;
    const h = panel.offsetHeight;
    panel.style.left = `${Math.round(Math.max(8, Math.min(view.clientWidth - w - 8, left)))}px`;
    panel.style.top = `${Math.round(Math.max(topBar + 8, Math.min(floor - (whole ? h : Math.min(h, 120)) - 8, top)))}px`;
  }

  // A question being started (the user's choice, 2026-12-02: a long press opens the same chat as an
  // item's, not a box of its own): what it's about as a line at the top, the box to write in, and
  // once sent it becomes a comment, its conversation opening in its place. Nothing is kept until it's
  // sent; closing it lets it go.
  const ASK_ID = 'ask-new';
  let asking = null; // { anchors, sent, whole, at }
  // `whole`: about the whole document (a long press off the pages), with no text, opened where it
  // was pressed (`at`).
  const askItem = () => asking && { id: ASK_ID, type: 'ask', anchors: asking.selecting ?? asking.anchors, ...COMMENT, label: 'Ask your AI', title: asking.whole ? 'The whole document' : quoteOf(asking.anchors), status: '', whole: asking.whole };
  function askAbout(anchors, { inferred = false, whole = false, at = null } = {}) {
    if (!desktopThere || !api.addRequest || !(whole || anchors?.length)) return false;
    asking = { anchors: whole ? [] : anchors, inferred, whole, at };
    focused = ASK_ID;
    placedFor = null;
    render();
    return true;
  }
  // Text selected on the page while a new question is open is about the question (the user's
  // choice, 2026-12-02: a long press's highlight and a selection over it showed as two, and should
  // be one): as it's dragged it shows as part of the question's highlight (app-shell.js hides the
  // browser's own), and let go it joins the question's text where they overlap or touch, else
  // takes its place. Returns whether the question took it.
  const askOpen = () => Boolean(asking && !asking.sent && !asking.whole && focused === ASK_ID);
  function joined(selected) {
    const was = asking.anchors;
    if (selected.length !== 1 || was.length !== 1 || selected[0].page !== was[0].page) return selected;
    const [a] = was;
    const [b] = selected;
    const text = pageText(a.page);
    const gap = (from, to) => from <= to && /^\s*$/.test(text.slice(from, to));
    if (!(b.start <= a.end && a.start <= b.end) && !gap(a.end, b.start) && !gap(b.end, a.start)) return selected;
    const start = Math.min(a.start, b.start);
    const end = Math.max(a.end, b.end);
    return [{ page: a.page, start, end, text: text.slice(start, end) }];
  }
  function askSelecting(selected) {
    if (!askOpen()) return false;
    asking.selecting = selected.length ? joined(selected) : null;
    sendMarks();
    return true;
  }
  function askSelected(selected) {
    if (!askOpen()) return false;
    asking.selecting = null;
    if (selected.length) {
      asking.anchors = joined(selected);
      asking.quoteScroll = null; // the card opens at the new text
    }
    const typed = panel?.querySelector('.item-thread-input')?.value ?? '';
    render();
    const input = panel?.querySelector('.item-thread-input');
    if (input && typed) input.value = typed;
    return true;
  }
  function askBody(body, foot, item) {
    panel.classList.add('chat');
    // Until it's sent, what it's about is a card of the page's text whose ends can be dragged
    // (quoteCard); a selection across pages keeps the plain line.
    if (asking.whole) body.append(el('p', 'item-thread-note', 'About the whole document. Ask for a review of it all, and each idea your AI has comes as a card of its own, to talk over or choose from.'));
    else body.append((!asking.sent && item.anchors.length === 1 && quoteCard(item.anchors[0])) || referenceCard('Asking about', item.anchors));
    if (asking.sent) {
      body.append(el('p', 'item-thread-message by-user', asking.sent));
      body.append(el('p', 'item-thread-working', 'Sending to your AI…'));
      return;
    }
    if (asking.whole && api.listFocuses) body.append(earlierGoals(body));
    const compose = threadCompose(item, 0, async (text) => {
      asking.sent = text;
      render();
      try {
        const added = await api.addRequest({ kind: 'comment', anchors: asking.anchors, note: text });
        asking = null;
        if (added?.id) {
          // The same panel, where it is: the question becomes its comment's chat in place (it was
          // placed afresh, beside the new card, and the pages slid back with it).
          placedFor = added.id;
          waitingToOpen = added.id;
          if (shown.some((i) => i.id === added.id)) render();
        } else openCard(null);
      } catch {
        asking.sent = null;
        render();
      }
    });
    foot.append(compose);
  }

  // The goals earlier drafts were reviewed for, to ask again (the user's choice, 2026-12-08: the focus
  // menu's "run it again", which Review and draft no longer has): each puts its goal in the box.
  function earlierGoals(body) {
    const wrap = el('div', 'earlier-goals');
    wrap.hidden = true;
    api.listFocuses('improve').then((found) => {
      const earlier = (found?.earlier ?? []).filter((f) => f.goal).slice(0, 4);
      if (!earlier.length || !wrap.isConnected) return;
      wrap.append(el('p', 'earlier-goals-head', 'Asked on earlier drafts'));
      for (const f of earlier) {
        const b = el('button', 'earlier-goal');
        b.type = 'button';
        b.append(el('span', 'earlier-goal-title', f.title ?? f.goal), el('span', 'earlier-goal-from', f.draft));
        b.title = f.goal;
        b.addEventListener('click', () => {
          const input = panel?.querySelector('.item-thread-input');
          if (!input) return;
          input.value = f.goal;
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.focus();
        });
        wrap.append(b);
      }
      wrap.hidden = false;
    }).catch(() => {});
    return wrap;
  }

  // What a question is about, as a card of the page's text with the chosen words strong and the
  // rest faded round them, a handle at each end to drag (the user's choice, 2026-12-02: arrows a
  // sentence at a time guessed sentences wrong on a PDF, running back past titles). The handles snap
  // to whole words, anywhere on the page's text; the page's highlight follows as they're dragged.
  function quoteCard(anchor) {
    const text = pageText(anchor.page);
    if (!text || !(anchor.end > anchor.start)) return null;
    const card = el('div', 'quote-card');
    // A PDF's text has a newline after every line: in the card a line runs on into the next, but
    // one ending a block (a title, a list item, a paragraph: anchors.js's blockBreaks) keeps its break.
    const breaks = blockBreaks(text);
    let { start, end } = anchor;
    const words = (from, to, into) => {
      for (const m of text.slice(from, to).matchAll(/\n|[^\S\n]+|\S+/g)) {
        const at = from + m.index;
        if (m[0] === '\n') into.append(breaks.has(at) ? document.createElement('br') : ' ');
        else if (/\s/.test(m[0])) into.append(m[0]);
        else {
          const w = el('span', 'quote-word', m[0]);
          w.dataset.s = at;
          w.dataset.e = at + m[0].length;
          into.append(w);
        }
      }
    };
    const handle = (edge) => {
      const h = el('span', `quote-handle ${edge}`);
      h.dataset.edge = edge;
      h.title = edge === 'start' ? 'Drag to change where it starts' : 'Drag to change where it ends';
      return h;
    };
    const paint = () => {
      const scroll = card.scrollTop;
      card.replaceChildren();
      words(0, start, card);
      const chosen = el('span', 'quote-chosen');
      words(start, end, chosen);
      // Each handle inside the word it's at, so it wraps with that word (on its own, the start's
      // could stay at the end of the line before).
      const inChosen = chosen.querySelectorAll('.quote-word');
      inChosen[0]?.prepend(handle('start'));
      inChosen[inChosen.length - 1]?.append(handle('end'));
      card.append(chosen);
      words(end, text.length, card);
      card.scrollTop = scroll;
    };
    paint();
    // Opened at what's chosen, a third of the way down; where it's scrolled to is kept as the panel
    // is drawn again.
    card.addEventListener('scroll', () => { if (asking) asking.quoteScroll = card.scrollTop; });
    requestAnimationFrame(() => {
      if (asking?.quoteScroll != null) card.scrollTop = asking.quoteScroll;
      else {
        const chosen = card.querySelector('.quote-chosen');
        if (chosen) card.scrollTop = Math.max(0, chosen.offsetTop - card.clientHeight / 3);
      }
    });

    // Dragging a handle: the word nearest the pointer, its start for the start handle, its end for
    // the end one, never crossing the other end (at least a word stays chosen).
    let dragging = null;
    let point = null;
    let frame = 0;
    const nearestWord = (x, y) => {
      const hit = document.elementFromPoint(x, y)?.closest?.('.quote-word');
      if (hit && card.contains(hit)) return hit;
      let best = null;
      let bestD = Infinity;
      for (const w of card.querySelectorAll('.quote-word')) {
        const r = w.getBoundingClientRect();
        const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
        const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
        const d = dy * 4 + dx; // a line's words before the next line's
        if (d < bestD) { bestD = d; best = w; }
      }
      return best;
    };
    const follow = () => {
      if (!dragging || !point) return;
      const w = nearestWord(point.x, point.y);
      if (!w) return;
      const s = Number(w.dataset.s);
      const e = Number(w.dataset.e);
      let next = null;
      if (dragging === 'start' && s < end && s !== start) next = { start: s, end };
      if (dragging === 'end' && e > start && e !== end) next = { start, end: e };
      if (!next) return;
      ({ start, end } = next);
      paint();
      if (!asking) return;
      asking.anchors = [{ page: anchor.page, start, end, text: text.slice(start, end) }];
      sendMarks();
    };
    // Near the card's top or bottom while dragging, it scrolls, faster the nearer.
    const edgeScroll = () => {
      frame = 0;
      if (!dragging || !point) return;
      const r = card.getBoundingClientRect();
      const by = point.y < r.top + 28 ? -Math.min(14, (r.top + 28 - point.y) / 2) : point.y > r.bottom - 28 ? Math.min(14, (point.y - r.bottom + 28) / 2) : 0;
      if (by) {
        const was = card.scrollTop;
        card.scrollTop += by;
        if (card.scrollTop !== was) follow();
      }
      frame = requestAnimationFrame(edgeScroll);
    };
    card.addEventListener('pointerdown', (event) => {
      const h = event.target.closest?.('.quote-handle');
      if (!h || event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      dragging = h.dataset.edge;
      point = { x: event.clientX, y: event.clientY };
      card.setPointerCapture(event.pointerId);
      card.classList.add('dragging', `dragging-${dragging}`);
      frame ||= requestAnimationFrame(edgeScroll);
    });
    card.addEventListener('pointermove', (event) => {
      if (!dragging) return;
      point = { x: event.clientX, y: event.clientY };
      follow();
    });
    const stop = () => {
      if (!dragging) return;
      card.classList.remove('dragging', `dragging-${dragging}`);
      dragging = null;
      point = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };
    card.addEventListener('pointerup', stop);
    card.addEventListener('pointercancel', stop);
    card.addEventListener('lostpointercapture', stop);
    const wrap = el('div', 'ref-card');
    wrap.append(refHead('Asking about', 'Drag the ends to change it'), card);
    return wrap;
  }

  // A card in a chat says what it's for in a title (the user's choice, 2026-12-02). What a question
  // is about: while it's being written, the page's text with ends to drag (quoteCard); once sent,
  // fixed, only the words asked about, folded to a few lines until clicked.
  function refHead(title, hint) {
    const head = el('div', 'ref-card-head');
    head.append(el('span', 'ref-card-title', title));
    if (hint) head.append(el('span', 'ref-card-hint', hint));
    return head;
  }
  function referenceCard(title, anchors) {
    const wrap = el('div', 'ref-card locked');
    const quote = el('p', 'ref-card-quote', quoteOf(anchors));
    wrap.append(refHead(title), quote);
    requestAnimationFrame(() => {
      if (quote.scrollHeight <= quote.clientHeight + 1) return;
      wrap.classList.add('folds');
      quote.title = 'Show all';
      quote.addEventListener('click', () => {
        const open = wrap.classList.toggle('open');
        quote.title = open ? 'Show less' : 'Show all';
      });
    });
    return wrap;
  }

  function showOpened(geo) {
    if (focused !== ASK_ID && asking) asking = null; // another opened, or closed: the question goes
    const item = focused === ASK_ID ? askItem() : focused && shown.find((i) => i.id === focused);
    // Pages being drawn again (no geometry for a moment): the open card stays as it is, where it is.
    if (item && !geo && panel && !panel.hidden) return;
    if (!item || !geo) {
      if (panel) panel.hidden = true;
      placedFor = null;
      makeRoom();
      return;
    }
    const doc = layer.ownerDocument;
    if (!panel) {
      panel = el('div', 'margin-opened');
      panel.setAttribute('role', 'dialog');
      doc.body.append(panel);
      // Its menu: anywhere but where text is typed or picked.
      panel.addEventListener('contextmenu', (event) => {
        if (event.target.closest('input, textarea') || !getSelection().isCollapsed) return;
        const cur = focused && shown.find((i) => i.id === focused);
        if (!cur) return;
        event.preventDefault();
        cardMenu(cur, event);
      });
      dragPanel();
    }
    // A comment being written in it keeps what's written as it's drawn again.
    // (Only a text box: a button pressed in it, the sentence arrows say, has nothing to keep, and
    // keeping it threw, stopping the page's highlight from following.)
    const typing = panel.contains(doc.activeElement) && doc.activeElement.matches('input, textarea') ? doc.activeElement : null;
    const kept = typing && { className: typing.className, value: typing.value, start: typing.selectionStart, end: typing.selectionEnd };
    panel.style.setProperty('--item-color', item.color);
    panel.style.setProperty('--item-kind-color', item.kindColor ?? item.color);
    panel.setAttribute('aria-label', item.title);
    const head = el('div', 'margin-opened-head');
    head.title = 'Drag to move';
    // An item's conversation is minimised to its card, not closed: the conversation's kept.
    const chat = chatMode(item);
    const close = el('button', 'margin-close', chat ? '–' : '×');
    if (item.type === 'ask') close.title = 'Close';
    close.type = 'button';
    close.title = chat ? 'Minimise' : 'Close';
    close.setAttribute('aria-label', close.title);
    close.addEventListener('click', () => openCard(null));
    const top = el('div', 'margin-opened-top');
    const kindLabel = (item.type === 'comment' || item.type === 'earlier') && chat ? 'Your question' : item.type === 'ask' ? 'New question' : item.label;
    const status = chat && item.type === 'earlier' ? item.status : chat || item.type === 'ask' ? '' : item.status;
    top.append(el('span', 'margin-kind', item.whole ? `${kindLabel} · whole document` : kindLabel), el('span', 'margin-status', status));
    const stepper = deckStepper(item);
    if (stepper) top.append(stepper);
    top.append(close);
    // A chat has no title (the user's choice, 2026-12-02: a question can be long, and it's in the
    // conversation): its kind alone, a question being "Your question".
    if (!(chat || item.type === 'ask')) head.append(top, el('div', 'margin-opened-title', item.title));
    else head.append(top);
    const card = item.type === 'ask' ? el('div') : fullCard(item);
    card.querySelector('.margin-card-head')?.remove(); // its kind is in the panel's own head
    const body = el('div', 'margin-opened-body');
    const foot = el('div', 'margin-opened-foot');
    if (item.type === 'ask') askBody(body, foot, item);
    else if (chat) {
      // An inline chat: a finding is the AI's opening message, what it found with its choices as
      // buttons in it (the user's choice: buttons, with the box below kept for anything else); a
      // comment, the text it's on. Then what was said since, and the box to write in at the foot.
      panel.classList.add('chat');
      card.querySelector('.decision-comment')?.remove();
      if (item.type === 'finding' || item.type === 'highlight') card.classList.add('item-thread-message', 'by-ai', 'finding-message');
      const timeline = threadTimeline(item, item.type === 'finding' || card.childElementCount ? card : null);
      body.append(...timeline.nodes);
      // What its AI is doing, step by step, so it's plain something is happening (the user's
      // choice, 2026-12-03), with how many steps it has taken so far.
      if (timeline.running) {
        const working = el('p', 'item-thread-working');
        working.append(el('span', 'item-thread-step', timeline.step ? `${timeline.step}…` : 'Your AI is starting…'));
        if (timeline.stepsDone) working.append(el('span', 'item-thread-steps', `${timeline.stepsDone} step${timeline.stepsDone === 1 ? '' : 's'} done`));
        body.append(working);
      } else if (timeline.queued) {
        // Waiting its turn behind other threads (see SmartDesktop's line).
        const ahead = timeline.queued;
        body.append(el('p', 'item-thread-working', ahead === 1 ? 'Next in line: your AI answers once the thread it’s on is done.' : `Number ${ahead} in line: your AI answers each thread in turn, with what the ones before changed.`));
      }
      if (item.type === 'earlier') earlierFoot(body, foot, item, timeline.said);
      else foot.append(threadCompose(item, timeline.said));
      markRead(item);
    } else {
      panel.classList.remove('chat');
      body.append(card);
      const comment = card.querySelector('.decision-comment');
      const decision = card.querySelector('.decision-buttons, .decision-card');
      if (comment) foot.append(comment);
      if (decision) foot.append(decision);
    }
    const again = placedFor === item.id;
    const before = again ? panel.querySelector('.margin-opened-body') : null;
    const scrolled = before?.scrollTop ?? 0;
    // Drawn again (a choice picked, a reply come in), a conversation stays where the user was
    // (the user lost their place picking an option), unless they were at its end or something was
    // said since: then it goes to the latest, as it opens there.
    const atEnd = !before || before.scrollTop + before.clientHeight >= before.scrollHeight - 4;
    // Only messages count as something said: deciding adds a line saying so, which isn't news.
    const said = body.querySelectorAll('.item-thread-message:not(.finding-message)').length;
    const grew = said > (panel.saidCount ?? 0);
    panel.saidCount = said;
    panel.replaceChildren(head, body);
    if (foot.childElementCount) panel.append(foot);
    addResizers();
    panel.hidden = false;
    // Opened, or a new message come in: at the top of the latest message, to start reading it (the
    // user's choice, 2026-12-08: it opened at the end, below where the reply starts); at its end
    // already and redrawn with nothing new, it stays at the end.
    const latest = [...body.querySelectorAll('.item-thread-message')].at(-1);
    const toLatest = () => (latest ? Math.max(0, body.scrollTop + latest.getBoundingClientRect().top - body.getBoundingClientRect().top - 8) : body.scrollHeight);
    if (!chat) body.scrollTop = scrolled;
    else if (!again || grew) body.scrollTop = toLatest();
    else body.scrollTop = atEnd ? body.scrollHeight : scrolled;
    const whole = { whole: true };
    if (placedFor !== item.id) {
      placedFor = item.id;
      panel.dragged = false;
      placedSide = (item.deckSide ?? item.side) === 'r' ? 'r' : 'l';
      const place = keptPlace();
      const text = item.type === 'ask' ? textPlace(item.anchors[0]) : null;
      const pressed = item.type === 'ask' && asking?.at;
      if (place) placePanel(place.left, place.top, whole);
      else if (text) placePanel(text.right + 12, text.top, whole);
      else if (pressed) placePanel(pressed.x + 12, pressed.y - 24, whole);
      else {
        // Beside its tab (its row, in a deck's list), over the page, its top level with the tab's.
        const tab = layer.querySelector(`.margin-row[data-id="${CSS.escape(item.id)}"]`)?.getBoundingClientRect() ?? layer.querySelector(`.margin-slot[data-key="${CSS.escape(decks.find((d) => d.order.some((i) => i.id === item.id))?.key ?? '')}"]`)?.getBoundingClientRect();
        const right = (item.deckSide ?? item.side) === 'r';
        const w = panel.offsetWidth;
        // Where its tab is with the pages not slid aside for the card open before (makeRoom): one
        // slid off the window opened against its edge (the user's choice, 2026-12-08: as though
        // it weren't moved).
        const wrapTransform = getComputedStyle(pagesEl.parentElement).transform;
        const slid = wrapTransform === 'none' ? 0 : new DOMMatrixReadOnly(wrapTransform).m41;
        if (tab) placePanel((right ? tab.right - w : tab.left) - slid, tab.top, whole);
        else placePanel((doc.documentElement.clientWidth - w) / 2, 120, whole);
      }
    } else if (!panel.dragged && !panel.classList.contains('moving')) {
      // What's in it grew (its conversation arrived, a reply came): still all in view.
      placePanel(panel.offsetLeft, panel.offsetTop, whole);
    }
    makeRoom();
    // Again once it's laid out and the page has scrolled to its text (opening it brings its text
    // into view, which can redraw the margins), so the pages always make room as it opens.
    if (placedFor === item.id && !panel.roomChecked) {
      panel.roomChecked = true;
      requestAnimationFrame(() => requestAnimationFrame(makeRoom));
      setTimeout(() => {
        panel.roomChecked = false;
        makeRoom();
      }, 350);
    }
    if (kept) {
      const again = panel.querySelector(`.${kept.className.split(' ')[0]}`);
      if (again) {
        again.value = kept.value;
        again.focus();
        again.setSelectionRange(kept.start, kept.end);
      }
    }
  }

  // The other cards of the open card's deck, a step at a time (the user's choice, 2026-12-08): ‹ 2 of 3 ›,
  // the panel staying where it is.
  function deckStepper(item) {
    const deck = decks.find((d) => d.order.some((i) => i.id === item.id));
    const n = deck?.order.length ?? 0;
    if (n < 2) return null;
    const at = deck.order.findIndex((i) => i.id === item.id);
    const wrap = el('span', 'margin-stepper');
    const go = (by, label, glyph) => {
      const b = el('button', 'margin-step', glyph);
      b.type = 'button';
      b.title = label;
      b.setAttribute('aria-label', label);
      b.addEventListener('click', () => {
        const next = deck.order[(at + by + n) % n];
        placedFor = next.id; // where the panel is
        openCard(next.id);
      });
      return b;
    };
    wrap.append(go(-1, 'Previous card here', '‹'), el('span', 'margin-step-at', `${at + 1} of ${n}`), go(1, 'Next card here', '›'));
    return wrap;
  }

  // Dragged by its top (not its buttons), anywhere in the window; where it's left is kept.
  function dragPanel() {
    panel.addEventListener('pointerdown', (event) => {
      const head = event.target.closest('.margin-opened-head');
      if (!head || event.target.closest('button') || event.button !== 0) return;
      event.preventDefault();
      const at = panel.getBoundingClientRect();
      const from = { x: event.clientX - at.left, y: event.clientY - at.top };
      head.setPointerCapture(event.pointerId);
      panel.classList.add('moving');
      // The pages make room as it goes, not only once it's let go.
      const move = (m) => {
        panel.dragged = true; // where the user puts it is theirs till it opens again
        placePanel(m.clientX - from.x, m.clientY - from.y);
        makeRoom();
      };
      const end = () => {
        head.removeEventListener('pointermove', move);
        head.removeEventListener('lostpointercapture', end);
        panel.classList.remove('moving');
        makeRoom();
        try {
          keepPlace();
        } catch {}
      };
      head.addEventListener('pointermove', move);
      head.addEventListener('lostpointercapture', end);
    });
    // The window resized: still wholly in it.
    layer.ownerDocument.defaultView.addEventListener('resize', () => {
      if (!panel.hidden) placePanel(panel.offsetLeft, panel.offsetTop);
      makeRoom();
    });
  }

  // With an item's chat open over the pages, the pages slide to one side so both can be seen (the
  // user's choice, 2026-12-02): only if the chat, where it is (never moved for this), leaves room on
  // one side for the pages whole, at their size (never zoomed); else they stay in the middle. Their
  // cards in the margins go with them. Undone as the chat closes.
  const ROOM_GAP = 8; // px kept clear between the pages and the chat or the window's edge
  let roomShift = 0;
  function makeRoom() {
    const wrap = pagesEl.parentElement;
    const view = pagesEl.closest('.document')?.getBoundingClientRect();
    const pages = [...pagesEl.querySelectorAll('.page')].map((p) => p.getBoundingClientRect());
    let shift = 0;
    if (panel && !panel.hidden && view && pages.length) {
      const chat = panel.getBoundingClientRect();
      // Where the pages are without any slide: what's measured is wherever they are in their glide,
      // so it's what's there now that's taken off (taking off where they're going made them jump
      // back and forth while sliding).
      const now = new DOMMatrixReadOnly(getComputedStyle(wrap).transform === 'none' ? undefined : getComputedStyle(wrap).transform).m41;
      const left = Math.min(...pages.map((r) => r.left)) - now;
      const right = Math.max(...pages.map((r) => r.right)) - now;
      const width = right - left;
      // Once aside, they stay so until the room is clearly gone, so a chat left on the edge of
      // fitting doesn't flip them.
      const need = width - (roomShift ? 12 : 0);
      const sides = [
        { from: view.left + ROOM_GAP, to: chat.left - ROOM_GAP },
        { from: chat.right + ROOM_GAP, to: view.right - ROOM_GAP },
      ].filter((side) => side.to - side.from >= need);
      const overlaps = chat.left < right && chat.right > left;
      if (overlaps && sides.length) {
        // The side with the most room, the pages in its middle.
        const side = sides.sort((a, b) => (b.to - b.from) - (a.to - a.from))[0];
        shift = Math.round((side.from + side.to) / 2 - (left + right) / 2);
      }
    }
    if (shift === roomShift) return;
    roomShift = shift;
    // The glide set before the first move, so the first one slides too, not jumps.
    if (!wrap.classList.contains('making-room')) {
      wrap.classList.add('making-room');
      void wrap.offsetWidth;
    }
    wrap.style.transform = shift ? `translateX(${shift}px)` : '';
    pagesEl.closest('.document')?.classList.toggle('room-made', Boolean(shift));
  }

  layer.ownerDocument.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && focused && panel && !panel.hidden) openCard(null);
  });

  // --- Where everything goes ------------------------------------------------------------------

  // The page geometry the margins hang off: the pages' outer edges (two side by side, or as a book,
  // their spread's) and the first one's top, in layer coordinates.
  function geometry() {
    const pages = pagesEl.querySelectorAll('.page');
    if (!pages.length) return null;
    let left = Infinity;
    let right = -Infinity;
    for (const page of pages) {
      left = Math.min(left, page.offsetLeft);
      right = Math.max(right, page.offsetLeft + page.offsetWidth);
    }
    return { left, right, top: pages[0].offsetTop, width: layer.clientWidth };
  }

  // Pages side by side (see placePages in app-shell.js): an item's card goes in the gutter beside
  // its own page, left or right; one alone keeps its kind's side.
  function pageSide(anchors) {
    const first = [...anchors].sort((a, b) => a.page - b.page || a.start - b.start)[0];
    const pageEl = first && pageContent(first.page)?.parentElement;
    if (pageEl?.classList.contains('at-left')) return 'l';
    if (pageEl?.classList.contains('at-right')) return 'r';
    return null;
  }

  const gutter = (geo) => Math.min(geo.left, geo.width - geo.right) - CARD_INSET - PAGE_SPACE;
  const cardWidth = (geo) => (iconOnly ? ICON_TAB : Math.max(TEXT_CARD_MIN, Math.min(pagesResized() ? WIDENED_CARD_WIDTH : CARD_WIDTH, gutter(geo))));
  // A card's left edge: beside its page, or, where the gutter is narrower than it, over the page's
  // edge, kept inside the window (the user's choice, 2026-12-09: zoomed in, the cards kept their words).
  const cardLeft = (geo, width, right) => {
    const at = right ? geo.right + PAGE_SPACE : geo.left - width - PAGE_SPACE;
    return Math.max(CARD_INSET, Math.min(geo.width - width - CARD_INSET, at));
  };
  // The room beside the pages while a thread is open: between the pages and the window's edge, or
  // the open thread card where it's between them; the narrower side's. Null with none open.
  function roomWithThread(geo) {
    if (!focused || !panel || panel.hidden) return null;
    const view = pagesEl.closest('.document')?.getBoundingClientRect();
    if (!view) return null;
    const at = layer.getBoundingClientRect();
    const chat = panel.getBoundingClientRect();
    const left = at.left + geo.left;
    const right = at.left + geo.right;
    const leftRoom = left - Math.max(view.left, chat.right <= left ? chat.right : view.left);
    const rightRoom = Math.min(view.right, chat.left >= right ? chat.left : view.right) - right;
    return Math.min(leftRoom, rightRoom) - CARD_INSET - PAGE_SPACE;
  }

  // The top of an item's text (its first line), in layer coordinates; null until its page is drawn.
  function lineTop(anchors) {
    const first = [...anchors].sort((a, b) => a.page - b.page || a.start - b.start)[0];
    const content = first && pageContent(first.page);
    const rects = content ? anchorRects(first) : [];
    if (!rects.length) return null;
    const pageEl = content.parentElement;
    const scale = pageEl.offsetWidth / Number(pageEl.dataset.width) || 1;
    return pageEl.offsetTop + Math.min(...rects.map((r) => r.y)) * scale;
  }

  function buildDecks(geo) {
    for (const item of shown) {
      if (item.parent && shown.some((i) => i.id === item.parent)) {
        item.y = null; // in its comment's chat, with no card of its own
        continue;
      }
      if (item.anchors.length) {
        item.y = lineTop(item.anchors);
        item.deckSide = pageSide(item.anchors) ?? item.side;
      } else {
        item.y = geo.top + LIFT;
        item.deckSide = 'l';
        item.whole = true;
      }
    }
    const result = [];
    for (const side of ['l', 'r']) {
      let last = null;
      for (const item of shown.filter((i) => i.deckSide === side && i.y != null).sort((a, b) => a.y - b.y)) {
        if (last && item.y - LIFT < last.top + last.height + GAP) {
          last.ids.push(item.id);
          last.tabHeight = Math.max(last.tabHeight, tabHeight(item));
          last.height = iconOnly ? last.tabHeight : listHeight(last.ids.length);
        } else {
          last = { key: item.id, side, ids: [item.id], top: item.y - LIFT, tabHeight: tabHeight(item), height: tabHeight(item) };
          result.push(last);
        }
      }
    }
    const byId = new Map(shown.map((i) => [i.id, i]));
    // When a card was written: its id carries the time it was made (item-…, request-…, in base 36).
    const writtenAt = (i) => parseInt(String(i.id).split('-')[1] ?? '', 36) || 0;
    for (const deck of result) {
      deck.items = deck.ids.map((id) => byId.get(id));
      // In the order written, first at the top (the user's choice, 2026-12-09: the comment that
      // started a review went to the bottom, under the cards it brought); earlier versions' last.
      deck.order = [...deck.items].sort((a, b) => (a.type === 'earlier') - (b.type === 'earlier') || writtenAt(a) - writtenAt(b) || deck.items.indexOf(a) - deck.items.indexOf(b));
      // While text is selected on the page, a deck about it shows its first card about it.
      const matching = state.filter ? deck.order.findIndex((i) => overlapsFilter(i.anchors)) : -1;
      deck.matches = !state.filter || matching !== -1;
      deck.page = matching !== -1 ? matching : 0;
      // In narrow gutters, where a deck is one icon, the card open in the panel is lifted out of it
      // (the user's choice, 2026-12-08: the deck hid whole while one of its cards was open): the next
      // shows in its place. Wider, a deck lists every card (deckList).
      if (iconOnly && deck.order.length > 1 && deck.order[deck.page].id === focused) deck.page = (deck.page + 1) % deck.order.length;
      deck.cur = deck.order[deck.page];
      deck.whole = deck.items.some((i) => i.whole);
    }
    return result;
  }

  const tabHeight = (item) => (iconOnly ? ICON_TAB : item.done ? FOLDED_HEIGHT : TAB_HEIGHT);

  // The order to work through the cards in: down the document, those about all of it first.
  function reviewOrder() {
    const first = (i) => [...i.anchors].sort((a, b) => a.page - b.page || a.start - b.start)[0];
    return [...shown].sort((a, b) => {
      const fa = first(a);
      const fb = first(b);
      if (!fa || !fb) return (fa ? 1 : 0) - (fb ? 1 : 0) || shown.indexOf(a) - shown.indexOf(b);
      return fa.page - fb.page || fa.start - fb.start || shown.indexOf(a) - shown.indexOf(b);
    });
  }

  const overlapsFilter = (anchors) => anchors.some((a) => state.filter.some((f) => f.page === a.page && a.start < f.end && f.start < a.end));

  // --- Drawing --------------------------------------------------------------------------------

  let waitingToOpen = null; // an item to open once it's shown (openWhenShown)
  function render() {
    queueMicrotask(askForThreads);
    if (waitingToOpen && shown.some((i) => i.id === waitingToOpen) && focused !== waitingToOpen) {
      const id = waitingToOpen;
      waitingToOpen = null;
      focused = id;
    }
    layer.replaceChildren();
    // A draft's cards are on its draft preview (the user's choice, 2026-12-08: they went back and
    // forth between the two), the draft keeping only its highlights; a review from before, with no
    // preview, still shows on its draft.
    // Once written into a later draft, too, its cards stay off the draft it reviewed (2026-12-09: the
    // draft is left alone): the drafts menu and the history keep the record.
    const cardsElsewhere = Boolean(state.review?.preview || state.review?.applications?.length);
    items = reviewItems(state.review).filter((i) => (state.preview ? i.type !== 'highlight' : !cardsElsewhere || i.type === 'highlight'));
    // Earlier comments are on the page but not in the review: nothing counts them.
    shown = [...items, ...earlierItems()];
    carryEarlier();
    const geo = shown.length || asking ? geometry() : null; // (a question can be asked on a page with nothing else on it)
    // Icons only when a thread is open and leaves too little room beside the pages (the user's
    // choice, 2026-12-09: zooming in alone made them icons); otherwise cards keep their words.
    const room = geo ? roomWithThread(geo) : null;
    // (Once icons, they stay so until the room is clearly back, so a card on the edge doesn't flip.)
    iconOnly = room != null && room < ICON_ONLY_BELOW + (iconOnly ? 24 : 0);
    decks = geo ? buildDecks(geo) : [];
    if (hover && !decks.some((d) => d.key === hover)) hover = null;
    order = reviewOrder();
    const width = geo ? cardWidth(geo) : CARD_WIDTH;
    for (const deck of decks) layer.append(...deckElements(deck, geo, width));
    showOpened(geo);
    renderBar();
    showPreviewButton();
    onSuggestion?.(suggestion);
    sendMarks();
    onTrack(trackMarks());
    onChange?.();
  }

  // Where each card's text is, for the scrollbar; none while the pages aren't what scrolls.
  function trackMarks() {
    if (state.comparing || state.view === 'list') return [];
    return shown.filter((i) => i.anchors.length).flatMap((i) => {
      const y = i.y ?? lineTop(i.anchors);
      return y == null ? [] : [{ y, color: i.color, bright: Boolean(i.open) }];
    });
  }

  function deckElements(deck, geo, width) {
    const cur = deck.cur;
    const right = deck.side === 'r';
    const n = deck.order.length;
    const elements = [];

    // A line along the page edge from the deck back to its card's text, once they're apart.
    if (!cur.whole && cur.y != null && cur.id !== focused) {
      const lineAt = cur.y + 2;
      const tabAt = deck.top + 12;
      if (Math.abs(tabAt - lineAt) > LINKED) {
        const link = el('div', 'margin-link');
        Object.assign(link.style, {
          left: `${right ? geo.right : geo.left - 2}px`,
          top: `${Math.min(lineAt, tabAt)}px`,
          height: `${Math.abs(tabAt - lineAt)}px`,
          background: cur.color,
        });
        elements.push(link);
      }
    }

    // The card open in the floating panel is hidden here while it's open (the user's choice), its
    // place kept so the deck doesn't move.
    // A card of several is hidden too while any of them is open (the user's choice, 2026-12-08), the
    // panel's ‹ n of m › going between them.
    const listed = n > 1 && !iconOnly;
    const isOpen = listed ? deck.order.some((i) => i.id === focused) : cur.id === focused;
    const slot = el('div', `margin-slot margin-${right ? 'r' : 'l'}${iconOnly ? ' icon-only' : ''}${n > 1 ? ' multi' : ''}${isOpen ? ' focused opened' : ''}${cur.decided && !listed ? ' decided' : ''}${cur.type === 'earlier' ? ' earlier' : ''}${deck.matches ? '' : ' filtered-out'}${hover === deck.key ? ' hovered' : ''}`);
    slot.dataset.key = deck.key;
    Object.assign(slot.style, { top: `${deck.top}px`, width: `${width}px`, left: `${cardLeft(geo, width, right)}px` });
    slot.style.setProperty('--item-color', cur.color);
    slot.style.setProperty('--item-kind-color', cur.kindColor ?? cur.color);
    slot.style.setProperty('--item-background', cur.background ?? 'var(--bg)');
    slot.append(listed ? deckList(deck) : tab(deck));
    slot.addEventListener('mouseenter', () => setHover(deck.key));
    slot.addEventListener('mouseleave', () => setHover(null));
    elements.push(slot);
    return elements;
  }

  // A deck of several, as one card listing them (the user's choice, 2026-12-08, after a stack that
  // hid all but its front card): a row each, its kind and title, its own colour down the card's
  // side beside it, its dots; a click opens it, the one open marked.
  function deckList(deck) {
    const list = el('div', 'margin-tab margin-list');
    for (const cur of deck.order) {
      const row = el('button', `margin-row${cur.id === focused ? ' open' : ''}${cur.decided ? ' decided' : ''}${cur.archived ? ' archived' : ''}`);
      row.type = 'button';
      row.dataset.id = cur.id;
      row.style.setProperty('--item-color', cur.color);
      row.style.setProperty('--item-kind-color', cur.kindColor ?? cur.color);
      row.append(el('span', 'margin-kind', cur.whole ? `${cur.label} · whole` : cur.label), el('span', 'margin-title', cur.title));
      const pill = statePill(cur);
      if (pill) row.append(pill);
      const dot = threadDot(cur, { pills: true });
      if (dot) row.append(dot);
      row.setAttribute('aria-label', `${cur.label}: ${cur.title}`);
      row.addEventListener('click', () => openCard(focused === cur.id ? null : cur.id));
      row.addEventListener('mouseenter', () => setHoverItem(cur.id));
      row.addEventListener('mouseleave', () => setHoverItem(null));
      row.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        event.stopPropagation();
        cardMenu(cur, event);
      });
      list.append(row);
    }
    return list;
  }
  // The row pointed at in a deck's list: its text stands out on the page, not the deck's first.
  let hoverItem = null;
  function setHoverItem(id) {
    if (hoverItem === id) return;
    hoverItem = id;
    sendMarks();
  }

  // A deck: its top card's kind and a short title below, with how many cards the deck holds if
  // more than one; in narrow gutters its kind's icon alone, with that number at its corner. Clicking
  // it opens the top card beside it, over the page (see showOpened), and clicking it again closes it. A comment needing no further action, on its own, folds to one line: its outcome,
  // then the comment.
  // How many of the review's findings and comments are archived.
  const archivedCount = () => [...(state.review?.items ?? []), ...(state.review?.requests ?? []).filter((q) => q.kind === 'comment')].filter((i) => i.archived).length;
  // The right-click menu of a card in the margin or the item open beside the pages (the user's
  // choice, 2026-12-02): Archive clears it from beside the pages, kept with its conversation and
  // decision; Show Archived brings what's archived back into view, faded, to be unarchived.
  async function cardMenu(cur, event) {
    const canArchive = (cur?.type === 'finding' || cur?.type === 'comment') && api.archiveItem;
    const count = archivedCount();
    const items = [
      ...(canArchive ? [cur.archived ? { id: 'unarchive', label: 'Unarchive' } : { id: 'archive', label: 'Archive' }] : []),
      ...(count || showArchived ? [...(canArchive ? [{ separator: true }] : []), { id: 'toggle', label: showArchived ? 'Hide Archived' : `Show Archived (${count})` }] : []),
    ];
    if (!items.length) return;
    const chosen = await openContextMenu({ x: event.clientX, y: event.clientY, items });
    if (chosen === 'archive' || chosen === 'unarchive') {
      if (chosen === 'archive' && focused === cur.id) openCard(null);
      await api.archiveItem(cur.id, chosen === 'archive').catch(() => {});
      onNote({ text: `${chosen === 'archive' ? 'Archived' : 'Unarchived'} “${cur.title}”` });
    } else if (chosen === 'toggle') {
      showArchived = !showArchived;
      render();
    }
  }
  // Right-clicking the margins' empty space offers Show or Hide Archived too, as with everything
  // archived no card is left to right-click.
  pagesEl?.addEventListener('contextmenu', (event) => {
    if (event.target.closest?.('.page-content, .margin-tab, input, textarea')) return;
    if (!archivedCount() && !showArchived) return;
    event.preventDefault();
    cardMenu(null, event);
  });

  const tab = (deck) => itemTab(deck.cur, deck.order.length);
  // Its conversation (with SmartDesktop): a dot while its AI works, one when it has something to
  // decide, one when it has said something the user hasn't seen; else null.
  // Where a card stands, as a pill on its first line (the user's choice, 2026-12-08, in place of a ✓
  // and a dot over its text): its place in the line of threads waiting for the AI, or at work, each
  // with a spinner at its end; else Completed once decided.
  const ORDINAL = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
  function statePill(cur) {
    const thread = chatMode(cur) ? threads.get(threadKey(cur)) : null;
    const pill = (words, kind, spin) => {
      const span = el('span', `margin-state ${kind}`, words);
      if (spin) span.append(el('span', 'margin-spinner'));
      return span;
    };
    if (thread?.running) return pill('Working', 'busy', true);
    if (thread?.queued) return pill(`${ORDINAL(thread.queued)} in queue`, 'queued', true);
    // Its AI said something the user hasn't opened it to read (the user's choice, 2026-12-09: a pill,
    // not a dot).
    if (thread && unread(cur)) return pill('Unread', 'unread', false);
    if (cur.decided) return pill('Completed', 'done', false);
    return null;
  }
  // `pills`: the card shows statePill, so the dot says only what that doesn't (replied, to decide).
  function threadDot(cur, { pills = false } = {}) {
    if (!chatMode(cur)) return null;
    const thread = threads.get(threadKey(cur));
    const deciding = shown.some((i) => i.parent === cur.id && !i.decided);
    // With pills (working, in queue, unread), the only dot left is something to decide.
    if (pills && (thread?.running || thread?.queued || !deciding)) return null;
    // At work: a spinner; waiting its turn (SmartDesktop's line, one thread at a time): its place
    // in the line in a ring going round (the user's choice, 2026-12-08: a breathing dot said neither).
    if (thread?.running) return Object.assign(el('span', 'margin-thread-dot working'), { ariaLabel: 'Your AI is working on this' });
    if (thread?.queued) return Object.assign(el('span', 'margin-thread-dot queued', String(thread.queued)), { ariaLabel: `Waiting its turn: number ${thread.queued}` });
    if (deciding) return Object.assign(el('span', 'margin-thread-dot decide'), { title: 'Your AI has something for you to decide' });
    if (unread(cur)) return Object.assign(el('span', 'margin-thread-dot unread'), { title: 'Your AI has replied' });
    return null;
  }
  // One card's tab, `count` the cards in its deck (shown on the front one).
  function itemTab(cur, count) {
    const deck = { order: { length: count } };
    const folded = !iconOnly && cur.done && deck.order.length === 1;
    const button = el('button', folded ? 'margin-tab folded' : iconOnly ? 'margin-tab icon' : 'margin-tab');
    button.type = 'button';
    const icon = el('span', 'margin-icon');
    icon.innerHTML = kindIcon(cur);
    if (iconOnly) {
      button.append(icon);
      if (deck.order.length > 1) button.append(el('span', 'margin-count', String(deck.order.length)));
      button.title = `${cur.label}: ${cur.title}`;
    } else if (folded) {
      // No tooltip over a card's text (the user's choice, 2026-12-08): it repeated what the card says.
      button.append(el('span', 'margin-outcome', cur.status), el('span', 'margin-title', cur.title));
    } else {
      const head = el('span', 'margin-tab-head');
      head.append(el('span', 'margin-kind', cur.whole ? `${cur.label} · whole document` : cur.label));
      const pill = statePill(cur);
      if (pill) head.append(pill);
      if (deck.order.length > 1) head.append(el('span', 'margin-stack', String(deck.order.length)));
      button.append(head, el('span', 'margin-title', cur.title));
    }
    // Its conversation (with SmartDesktop): a dot while its AI works, another when it has said
    // something the user hasn't seen.
    const dot = threadDot(cur, { pills: !iconOnly && !folded });
    if (dot) button.append(dot);
    button.setAttribute('aria-label', `${cur.label}: ${cur.title}`);
    button.addEventListener('click', () => openCard(focused === cur.id ? null : cur.id));
    button.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      cardMenu(cur, event);
    });
    if (cur.archived) button.classList.add('archived');
    button.style.setProperty('--item-color', cur.color);
    button.style.setProperty('--item-kind-color', cur.kindColor ?? cur.color);
    button.style.setProperty('--item-background', cur.background ?? 'var(--bg)');
    return button;
  }

  // The card in full, for the chat's tray: everything to read and decide.
  function fullCard(cur) {
    const card = el('div', `margin-card review-card${cur.decided ? ' decided' : ''}${cur.type === 'earlier' ? ' earlier' : ''}`);
    card.style.setProperty('--item-color', cur.color);
    card.style.setProperty('--item-kind-color', cur.kindColor ?? cur.color);
    card.style.setProperty('--item-background', cur.background ?? 'var(--bg)');
    const head = el('div', 'margin-card-head');
    head.append(el('span', 'margin-kind', cur.whole ? `${cur.label} · whole document` : cur.label), el('span', 'margin-status', cur.status));
    card.append(head);
    if (cur.type === 'finding') findingBody(card, cur.item);
    else if (cur.type === 'note') noteBody(card, cur.note);
    else if (cur.type === 'comment') commentBody(card, cur);
    else if (cur.type === 'earlier') earlierBody(card, cur);
    else highlightBody(card, cur.highlight);
    // Clicking the card (not its controls) brings its text into view.
    card.addEventListener('click', (e) => {
      if (!e.target.closest('button, textarea, input, label, .decision-card')) onReveal(cur.anchors);
    });
    return card;
  }

  // A change raised from a highlight on the draft: a line saying so, back to it there (the
  // user's choice, 2026-12-09).
  function fromHighlightLine(item) {
    const from = item.fromHighlight;
    if (!from) return null;
    const line = el('button', 'finding-from-highlight', `From the highlight “${from.title}” on ${from.draft}`);
    line.type = 'button';
    line.addEventListener('click', (event) => {
      event.stopPropagation();
      if (shown.some((i) => i.id === from.id)) return openCard(from.id);
      waitingToOpen = from.id;
      if (state.preview) api.closePreview();
    });
    return line;
  }

  function findingBody(card, item, { offer = false } = {}) {
    const review = state.review;
    const back = fromHighlightLine(item);
    if (back) card.append(back);
    // As an offer in a chat, the card holds only what's to decide: what the AI says about it is its
    // message above (threadTimeline), and what it answers is the chat it's in.
    if (offer) {
      if (item.anchors.length && item.kind !== 'change' && !item.inResponseTo) card.append(el('blockquote', 'finding-quote', quoteOf(item.anchors)));
      if (onThePage(item)) card.append(changeSwitch(item));
      else if (item.kind === 'change' && item.proposal) {
        const diff = el('div', 'diff');
        if (item.proposal.before) diff.append(el('del', null, item.proposal.before));
        diff.append(el('ins', null, item.decision.edited ?? item.proposal.after ?? ''));
        card.append(diff);
      }
      if ((item.kind === 'move' || item.kind === 'design') && item.proposal?.description) card.append(el('p', 'finding-proposal', item.proposal.description));
      if (item.kind === 'question' && item.question) card.append(el('p', 'finding-question', item.question));
      // Decided as soon as it's offered (the user's choice, 2026-12-02), not once the AI has
      // finished the whole review.
      card.append(decisionControls(item));
      return;
    }
    if (item.inResponseTo) {
      const request = review.requests.find((r) => r.id === item.inResponseTo);
      if (request) card.append(el('p', 'finding-reply', request.kind === 'comment' ? `In response to your comment: “${request.note}”` : `In response to your ${request.kind} request`));
    }
    if (item.body) card.append(el('p', 'finding-body', item.body));
    if (item.anchors.length && item.kind !== 'change') card.append(el('blockquote', 'finding-quote', quoteOf(item.anchors)));
    if (onThePage(item)) card.append(changeSwitch(item));
    else if (item.kind === 'change' && item.proposal) {
      // A change with no text of its own on the page (the whole document, say) shows it here.
      const diff = el('div', 'diff');
      if (item.proposal.before) diff.append(el('del', null, item.proposal.before));
      diff.append(el('ins', null, item.decision.edited ?? item.proposal.after ?? ''));
      card.append(diff);
    }
    if ((item.kind === 'move' || item.kind === 'design') && item.proposal?.description) card.append(el('p', 'finding-proposal', item.proposal.description));
    if (item.kind === 'question' && item.question) card.append(el('p', 'finding-question', item.question));
    if (review.status === 'committed') card.append(decisionControls(item));
    else if (item.kind === 'options') card.append(optionList(item, false));
  }

  // The comment, editable while it can still change what happens; once its review has become a
  // draft it's only there to read.
  function commentBody(card, cur) {
    const { request } = cur;
    // With SmartDesktop, a comment is a conversation with the AI about the text (its sub thread): the
    // text it's on, then the conversation (threadTimeline), in place of the comment and its replies.
    if (desktopThere) {
      if (request.anchors.length) card.append(referenceCard('Asked about', request.anchors));
      return;
    }
    if (state.commentable) {
      const input = el('textarea', 'comment-edit');
      input.rows = 3;
      input.value = request.note;
      input.setAttribute('aria-label', 'Your comment');
      input.addEventListener('change', () => {
        const note = input.value.trim();
        if (note) api.updateRequest(request.id, { note });
        else input.value = request.note;
      });
      card.append(input);
    } else {
      card.append(el('p', 'finding-body', request.note));
    }
    if (request.anchors.length) card.append(el('blockquote', 'finding-quote', quoteOf(request.anchors)));
    // The AI's replies, each with how it dealt with the comment, in its own words.
    for (const reply of request.replies ?? []) {
      const line = el('p', 'comment-ai-reply');
      if (reply.outcome) line.append(el('span', 'comment-outcome', reply.outcome));
      if (reply.text) line.append(document.createTextNode(reply.text));
      card.append(line);
    }
    if (!request.replies?.length) card.append(el('p', 'finding-reply', cur.status));
    else if (cur.done) card.append(el('p', 'finding-reply', 'No further action required'));
    // Whether anything more is needed: the AI says when it replies, and the user can say too.
    const actions = el('div', 'comment-actions');
    const flag = el('button', 'secondary-button', cur.done ? 'Open again' : 'No further action required');
    flag.type = 'button';
    flag.addEventListener('click', () => api.setNoFurtherAction(request.id, !cur.done));
    // Comments are never removed: they're the record of what was asked on each version.
    actions.append(flag);
    card.append(actions);
  }

  // A comment from an earlier version, not dealt with there, whose text is still here, with what the
  // AI said about it. Commenting again makes it this version's, anchored where its text is now.
  function earlierBody(card, cur) {
    // With SmartDesktop it's a chat: the text it's on, then its conversation (threadTimeline).
    if (desktopThere) {
      card.append(referenceCard('Asked about', cur.anchors));
      return;
    }
    card.append(el('p', 'finding-body', cur.title));
    card.append(el('blockquote', 'finding-quote', quoteOf(cur.anchors)));
    for (const reply of cur.earlier.replies ?? []) {
      const line = el('p', 'comment-ai-reply');
      if (reply.outcome) line.append(el('span', 'comment-outcome', reply.outcome));
      if (reply.text) line.append(document.createTextNode(reply.text));
      card.append(line);
    }
    card.append(el('p', 'finding-reply', `Written on ${cur.earlier.from} and not dealt with there. It isn’t on this version.`));
    if (!state.commentable) return;
    const actions = el('div', 'comment-actions');
    const again = el('button', 'secondary-button', 'Comment again');
    again.type = 'button';
    again.addEventListener('click', () => api.addRequest({ kind: 'comment', anchors: cur.anchors, note: cur.earlier.note, from: cur.earlier.id }));
    actions.append(again);
    card.append(actions);
  }

  function noteBody(card, note) {
    if (note.note && note.anchors.length) card.append(el('blockquote', 'finding-quote', quoteOf(note.anchors)));
  }

  // A highlight: how important it is, why it matters and the text it quotes.
  function highlightBody(card, h) {
    card.append(el('p', 'finding-reply', h.missing ? 'Not in the document' : IMPORTANCE_LABELS[h.importance] ?? 'Highlight'));
    if (h.note) card.append(el('p', 'finding-body', h.note));
    if (h.anchors.length) card.append(el('blockquote', 'finding-quote', quoteOf(h.anchors)));
  }

  // The controls stay in place once a finding is decided (the options, the text boxes and the
  // comment); only the buttons give way to a card showing the decision, and clicking that card
  // brings them back to change it. Options are picked, then confirmed.
  function decisionControls(item) {
    const box = el('div', 'decision');
    const decided = item.decision.status !== 'pending';
    // Making a decision ends any change to it; a comment alone doesn't.
    const decide = (decision) => {
      editing.delete(item.id);
      noteDecision(reviewed(item), decision);
      return api.decide(item.id, decision);
    };
    const buttons = (...defs) => {
      if (decided && !editing.has(item.id)) return decisionCard(item);
      const row = el('div', 'decision-buttons');
      if (editing.has(item.id)) {
        const cancel = el('button', 'secondary-button decision-cancel', 'Cancel');
        cancel.type = 'button';
        cancel.addEventListener('click', () => {
          editing.delete(item.id);
          picked.delete(item.id);
          render();
        });
        row.append(cancel);
      }
      for (const [label, decision, primary] of defs) {
        const b = el('button', primary ? 'primary-button' : 'secondary-button', label);
        b.type = 'button';
        b.addEventListener('click', () => decide(decision));
        row.append(b);
      }
      return row;
    };

    if (item.kind === 'change') {
      const row = buttons(['Reject', { status: 'rejected' }], ['Accept', { status: 'accepted' }, true]);
      if (row.classList.contains('decision-buttons')) {
        // Editing happens in the suggestion itself: its green box becomes a text box, looking the
        // same, and leaving it accepts the change as edited.
        const editButton = el('button', 'secondary-button', 'Edit');
        editButton.type = 'button';
        editButton.addEventListener('click', () => {
          const card = box.closest('.margin-card');
          // In the card's diff, its green box becoming the text box; for a change shown on the page,
          // a text box under the switch, the page following what's written.
          const ins = card?.querySelector('.diff ins');
          const switcher = card?.querySelector('.change-switch');
          if (!ins && !switcher) return;
          const edit = el('textarea', 'diff-edit');
          edit.value = item.decision.edited ?? item.proposal?.after ?? '';
          edit.rows = 3;
          edit.setAttribute('aria-label', 'Your wording');
          edit.addEventListener('change', () => {
            wording.delete(item.id);
            decide({ status: 'accepted', edited: edit.value });
          });
          if (ins) ins.replaceWith(edit);
          else {
            edit.addEventListener('input', () => {
              wording.set(item.id, edit.value);
              if (changeView(item) === 'before') changeViews.set(item.id, 'changes');
              syncSwitch(switcher, item);
            });
            switcher.parentElement.after(edit);
          }
          edit.focus();
          edit.setSelectionRange(edit.value.length, edit.value.length);
          editButton.disabled = true;
        });
        const cancel = row.querySelector('.decision-cancel');
        if (cancel) cancel.after(editButton);
        else row.prepend(editButton);
      }
      box.append(row);
    } else if (item.kind === 'options') {
      // Picking an option only picks it; Confirm decides (the user's choice: a choice made by a
      // click alone was too easy to make by mistake).
      const locked = decided && !editing.has(item.id);
      box.append(optionList(item, !locked));
      const row = buttons();
      if (!locked) {
        const pick = picked.get(item.id);
        const confirm = el('button', 'primary-button', 'Confirm');
        confirm.type = 'button';
        confirm.disabled = !pick;
        confirm.title = pick ? `Choose “${pick.title}”` : 'Pick one of these first';
        confirm.addEventListener('click', () => {
          picked.delete(item.id);
          editing.delete(item.id);
          noteDecision(reviewed(item), pick.decision, pick.title);
          api.decide(item.id, pick.decision);
        });
        row.append(confirm);
      }
      box.append(row);
    } else if (item.kind === 'question') {
      const answer = el('textarea', 'decision-answer');
      answer.rows = 2;
      answer.placeholder = 'Your answer';
      answer.value = item.decision.answer ?? '';
      const row = buttons(['Skip', { status: 'rejected' }]);
      if (row.classList.contains('decision-buttons')) {
        const save = el('button', 'primary-button', 'Answer');
        save.type = 'button';
        save.addEventListener('click', () => answer.value.trim() && decide({ status: 'answered', answer: answer.value.trim() }));
        row.append(save);
      } else {
        // Once answered, changing the text updates the answer.
        answer.addEventListener('change', () => answer.value.trim() && api.decide(item.id, { status: 'answered', answer: answer.value.trim() }));
      }
      box.append(answer, row);
    } else if (item.kind === 'flag') {
      box.append(buttons(['Acknowledge', { status: 'acknowledged' }, true]));
    } else {
      box.append(buttons(['Reject', { status: 'rejected' }], ['Accept', { status: 'accepted' }, true]));
    }

    const comment = el('textarea', 'decision-comment');
    comment.rows = 1;
    comment.placeholder = 'Comment for the AI (optional)';
    comment.value = item.decision.comment ?? '';
    comment.addEventListener('change', () => api.decide(item.id, { comment: comment.value }));
    // The comment goes above the buttons (or the decision card standing in for them), so it's
    // written before deciding; options have no buttons, so it follows them.
    const choice = box.querySelector(':scope > .decision-buttons, :scope > .decision-card');
    if (choice) choice.before(comment);
    else box.append(comment);
    return box;
  }

  // A suggested change whose text is on the page shows there, at that text, and its card has the
  // switch (the user's choice: no diff in the card, and only the passage compared, never the whole
  // document): Before, Changes, After. It starts on Changes, After once accepted and Before once
  // rejected, until the user picks one (kept per finding while the app is open).
  function onThePage(item) {
    return item.kind === 'change' && Boolean(item.proposal) && item.anchors.some((a) => a.end > a.start);
  }
  function changeView(item) {
    const status = item.decision.status;
    return changeViews.get(item.id) ?? (status === 'accepted' ? 'after' : status === 'rejected' ? 'before' : 'changes');
  }
  const CHANGE_VIEWS = [['before', 'Before'], ['changes', 'Changes'], ['after', 'After']];
  function changeSwitch(item) {
    const row = el('div', 'segmented change-switch');
    row.setAttribute('role', 'radiogroup');
    row.setAttribute('aria-label', 'Show on the page');
    for (const [view, label] of CHANGE_VIEWS) {
      const b = el('button', null, label);
      b.type = 'button';
      b.dataset.view = view;
      b.setAttribute('role', 'radio');
      b.addEventListener('click', () => {
        changeViews.set(item.id, view);
        syncSwitch(row, item);
      });
      row.append(b);
    }
    const text = el('p', 'change-text');
    row.changeText = text;
    syncSwitch(row, item);
    const block = el('div', 'change-block');
    block.append(row, text);
    return block;
  }
  // The switch's view and the wording it shows, in the card (the user's choice, 2026-12-02: the
  // change is read in the chat, not drawn over the page): Before the passage as it is, what goes
  // struck through in red; Changes the new wording with what goes struck through and what's added
  // in green; After the new wording as it would read.
  function syncSwitch(row, item) {
    for (const b of row.querySelectorAll('button')) b.setAttribute('aria-checked', String(b.dataset.view === changeView(item)));
    if (row.changeText) row.changeText.replaceChildren(...changeWords(item, changeView(item)));
  }
  function changeWords(item, view) {
    const before = item.proposal?.before ?? quoteOf(item.anchors);
    const after = wording.get(item.id) ?? item.decision.edited ?? item.proposal?.after ?? '';
    const parts = changeParts(before, after);
    const nodes = [];
    const plain = (t) => t && nodes.push(document.createTextNode(t));
    const mark = (tag, className, t) => t && nodes.push(el(tag, className, t));
    if (view === 'before') {
      let cursor = 0;
      for (const part of parts) {
        if (!part.removed) continue;
        plain(before.slice(cursor, part.removed.start));
        mark('del', 'change-removed', before.slice(part.removed.start, part.removed.end));
        cursor = part.removed.end;
      }
      plain(before.slice(cursor));
      return nodes;
    }
    let cursor = 0;
    for (const part of parts) {
      const at = part.added?.start ?? part.at;
      plain(after.slice(cursor, at));
      cursor = at;
      if (view === 'changes' && part.removed) {
        const gone = before.slice(part.removed.start, part.removed.end);
        mark('del', 'change-removed', part.added || !/^\s|^$/.test(after.slice(at, at + 1)) ? `${gone} ` : gone);
      }
      if (part.added) {
        mark('ins', view === 'changes' ? 'change-added' : 'change-after', after.slice(part.added.start, part.added.end));
        cursor = part.added.end;
      }
    }
    plain(after.slice(cursor));
    return nodes;
  }

  // Stands in for the buttons once decided: the decision made, and a hint that it can be changed.
  function decisionCard(item) {
    const d = item.decision;
    const card = el('button', `decision-card decision-card-${d.status}`);
    card.type = 'button';
    card.title = 'Change this decision';
    card.append(el('span', 'decision-card-title', findingStatus(item).replace(/^✓ /, '')), el('span', 'decision-card-hint', 'Change'));
    card.addEventListener('click', () => {
      editing.add(item.id);
      render();
    });
    return card;
  }

  // When the user can choose, the AI's options end with "None of these", which rejects them all.
  // The options, as radio buttons: picking one only picks it (see decisionControls' Confirm).
  function optionList(item, selectable) {
    const list = el('div', 'option-list');
    const pick = picked.get(item.id);
    const addOption = (title, description, checked, decision) => {
      const label = el('label', 'option');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = `option-${item.id}`;
      radio.checked = pick ? pick.title === title : checked;
      radio.disabled = !selectable;
      radio.addEventListener('change', () => {
        picked.set(item.id, { decision, title });
        render();
      });
      const text = el('span', 'option-text');
      text.append(el('strong', null, title));
      if (description) text.append(el('span', null, description));
      label.append(radio, text);
      list.append(label);
    };
    // Once chosen (and not being changed), only what was chosen shows (the user's choice, 2026-12-02).
    const chosenOnly = !selectable && item.decision.status !== 'pending';
    item.options?.forEach((option, i) => {
      if (!chosenOnly || (item.decision.status === 'accepted' && item.decision.choice === i)) addOption(option.label, option.text, item.decision.choice === i, { status: 'accepted', choice: i });
    });
    if (selectable || item.decision.status === 'rejected') addOption('None of these', null, item.decision.status === 'rejected', { status: 'rejected', choice: null });
    return list;
  }

  // --- The bar under the pages ----------------------------------------------------------------

  // One line: a short sentence on the left on where the review stands or what needs doing, and on
  // the right what to do about it. The sentence gives way (an ellipsis) only when the window is too
  // narrow for it; the actions never do.
  // The bottom bar is the actions bar (as SmartSpec's): what's being worked on (the review and its
  // focus, or the draft preview) over a sentence on where it stands, on the left, and what to do
  // about it on the right; with nothing being worked on, the sentence alone.
  function renderBar() {
    renderBarBody();
    // No Ask your AI menu and no prompts to copy (the user's choice, 2026-12-09): only an AI
    // connected by hand that's waiting on the user (Claude Code's `smartdoc wait`, say), with or
    // without SmartDesktop, gets a button to tell it to go ahead. SmartDesktop's chat AI never waits.
    if (state.document && !state.filter) {
      for (const action of aiActions().filter((a) => a.what && !a.prompt)) addGoButton(action);
    }
    if (state.document && !state.filter) showAtWork();
    // The buttons go to the toolbar, on the drafts' row, right-aligned (`actions`, the user's
    // choice, 2026-12-08); the bar keeps what it says.
    const end = bar.querySelector('.review-bar-end');
    // (Those marked to go beside the drafts menu go there, left-aligned after it.)
    const all = end ? [...end.children] : [];
    const besideIt = all.filter((b) => b.dataset.group === 'beside');
    if (beside) beside.replaceChildren(...groupButtons(besideIt));
    if (actions && end) actions.replaceChildren(...groupButtons(beside ? all.filter((b) => !besideIt.includes(b)) : all));
  }

  // The toolbar's buttons in groups of what goes together (the user's choice, 2026-12-08): asking
  // the AI; how the view shows (Compare, Back to the review, Show all); deciding (Discard, Accept).
  // Each styled as the toolbar's own (the draft picker's), the one to press, Accept, in the accent.
  function groupButtons(buttons) {
    const groups = new Map();
    for (const button of buttons) {
      const key = button.dataset.group ?? 'other';
      if (!groups.has(key)) groups.set(key, el('div', 'toolbar-group'));
      button.className = `tool-button toolbar-action${button.classList.contains('primary-button') ? ' toolbar-primary' : ''}`;
      groups.get(key).append(button);
    }
    return ['beside', 'ai', 'view', 'other', 'decide'].filter((key) => groups.has(key)).map((key) => groups.get(key));
  }

  // An AI working on what's showing (here, or in a tab of its own, or with none: see aiAtWork in
  // main.js): the bar says so, and what it's doing now, before where things stand (the user's
  // choice: to follow its progress).
  function showAtWork() {
    const working = state.aiAtWork?.[0];
    if (!working) return;
    const text = bar.querySelector('.review-bar-text');
    if (!text) return;
    const step = working.step ? `: ${working.step.charAt(0).toLowerCase()}${working.step.slice(1)}` : '';
    const now = `${working.who} is working on this now${step}.`;
    const before = text.textContent;
    // The thread cards' spinner before it (the user's choice, 2026-12-09: it was a dot breathing).
    text.replaceChildren(el('span', 'margin-spinner at-work-spinner'), before ? `${now} ${before}` : now);
    text.title = text.textContent;
    bar.classList.add('ai-at-work');
    // At the bar's right, a countdown to the next check of whether it's still at work (it goes then
    // unless the AI has called again; see aiAtWork in main.js).
    const until = Math.min(...state.aiAtWork.map((w) => w.until ?? 0));
    if (!until) return;
    const check = el('span', 'review-bar-check');
    const tick = () => {
      const left = Math.ceil((until - Date.now()) / 1000);
      check.textContent = left > 0 ? `Checking again in ${left}s` : 'Checking…';
    };
    tick();
    clearInterval(showAtWork.timer);
    showAtWork.timer = setInterval(() => (check.isConnected ? tick() : clearInterval(showAtWork.timer)), 1000);
    bar.querySelector('.review-bar-end')?.before(check);
  }

  // What the user can ask the AI to do next, here (the user's choice: a menu in the bar, as well as
  // the chat's shortcut): each { label, prompt } sent to the AI working on this (or the chat's), or
  // { what } to tell an AI waiting in another app to go ahead, or the chat opened.
  // A draft with only highlights from its highlights reviews from before has a review made up to
  // show them (`stub`, workspace.js's shown()): to the bar and the AI's menu, no review yet.
  const realReview = () => (state.review?.stub ? null : state.review);
  function aiActions() {
    const review = realReview();
    const doc = documentName();
    const actions = [];
    const comments = items.filter((i) => i.type === 'comment' && !i.done).length;
    const working = Boolean(state.aiAtWork?.length);
    const go = (what, label, prompt) => (aiIsWaiting(what) ? { what, label: what === 'preview' ? 'Send my comments to the waiting AI' : 'Send my decisions to the waiting AI' } : { label, prompt });
    // (The review's cards are on its preview: its decisions are sent from there too.)
    const decisions = () => {
      if (!review || review.status === 'open' || isHighlights(review) || review.direct) return;
      const pending = review.items.some((i) => i.decision.status === 'pending' && !i.archived);
      const decided = review.items.filter((i) => i.decision.status !== 'pending').length;
      const written = review.preview && !review.preview.unchanged && !review.preview.outdated;
      if ((decided || review.changes?.length) && !pending && !written) actions.push(go('decisions', review.preview && !review.preview.unchanged ? 'Write the draft preview again from my decisions' : 'Write the next draft from my decisions', defaultPrompt()));
    };
    if (state.preview) {
      if (comments) actions.push(go('preview', 'Update the preview from my comments', `I’ve commented on the draft preview of ${doc}. Update it to do what my comments ask.`));
      decisions();
      return actions;
    }
    if (!review) {
      actions.push(state.tool === 'highlights'
        ? { label: 'Find the key information', prompt: `Find the key information in ${doc} for me. Ask me what I’m looking for first.` }
        : { label: 'Review this draft', prompt: `Review ${doc} and suggest improvements.` });
      return actions;
    }
    const isOpen = review.status === 'open';
    if (isOpen && review.items?.length + (review.highlights?.length ?? 0) && !working) {
      actions.push({ label: 'Finish the review', prompt: `Finish your ${isHighlights(review) ? 'highlights review' : 'review'} of ${doc} in SmartDoc: respond to any comments of mine you haven’t, then commit it.` });
    }
    if (comments) actions.push({ label: 'Answer my comments', prompt: `I’ve added comments in SmartDoc to ${doc}. Respond to each one.` });
    decisions();
    return actions;
  }

  function addGoButton(action) {
    const end = bar.querySelector('.review-bar-end');
    if (!end || !api.sendToAi) return;
    const button = el('button', 'primary-button', action.label);
    button.dataset.group = 'ai';
    button.type = 'button';
    button.addEventListener('click', () => api.sendToAi(action.what));
    end.prepend(button);
  }



  function renderBarBody() {
    const review = realReview();
    suggestion = null;
    bar.classList.remove('ai-at-work');
    bar.replaceChildren();
    const card = el('div', 'review-bar-card');
    const heading = el('div', 'review-bar-title');
    heading.hidden = true;
    const text = el('p', 'review-bar-text');
    card.append(heading, text);
    const end = el('div', 'review-bar-end');
    bar.append(card, end);
    const say = (sentence) => {
      text.textContent = sentence;
      text.title = sentence;
    };
    const title = (words) => {
      heading.textContent = words;
      heading.title = words;
      heading.hidden = !words;
    };
    if (state.preview) {
      title(`Draft ${state.preview.number} preview`);
      return renderPreviewBar(say, end);
    }
    // The draft, its cards on its preview (see the items in render): the bar says where they are.
    if (review?.applications?.length && !review.preview && !state.filter && !isHighlights(review)) {
      say('This draft’s review was written into the next draft: the drafts menu shows how it was decided.');
      return;
    }
    if (review?.preview && !state.filter) {
      say('This draft’s cards are on its draft preview, where you decide on them.');
      const open = el('button', 'secondary-button', 'Switch to draft preview'); // (the user's words, 2026-12-09)
      open.type = 'button';
      open.dataset.group = 'beside'; // beside the drafts menu (the user's choice, 2026-12-09)
      open.addEventListener('click', () => api.openPreview());
      end.append(open);
      return;
    }
    if (review && !state.filter) {
      const focus = review.title ?? review.goal ?? null;
      title(isHighlights(review) ? `Key information${focus ? `: ${focus}` : ''}` : `${review.direct ? 'Next draft' : 'Review'}${focus ? `: ${focus}` : ''}`);
    }
    const comments = items.filter((i) => i.type === 'comment' && !i.done).length;
    const yourComments = comments === 1 ? 'your comment' : `your ${comments} comments`;
    // A review only the user's comments have started: nothing has happened until the AI is told.
    const waitingForAi = review?.status === 'open' && !isHighlights(review) && review.history?.[0]?.who === 'user' && !review.items.length;
    if (waitingForAi && comments && !state.filter) {
      say(`Send ${yourComments} to your AI to review.`);
      appendPrompt(end, `I’ve added comments in SmartDoc to ${documentName()}. Review the document and respond to each one.`, 'Answer my comments');
      return;
    }
    if (!review || (waitingForAi && !state.filter)) {
      // Highlights' prompts are in the focus menu at the top; Review and draft has none (the user's
      // choice, 2026-12-08): a long press asks, on the text or, off the pages, about all of it.
      say(state.tool === 'highlights'
        ? 'Choose a focus at the top, or ask your AI in the chat, to start a review.'
        : desktopThere ? 'Long-press the text to ask your AI about it, or beside the pages to ask about the whole document.' : 'Ask your AI in the chat to review this draft.');
      if (state.document && !state.filter) {
        suggestion = state.tool === 'highlights'
          ? { what: 'start', label: 'Find the key information', prompt: `Find the key information in ${documentName()} for me. Ask me what I’m looking for first.` }
          : { what: 'start', label: 'Review this draft', prompt: `Review ${documentName()} and suggest improvements.` };
      }
      return;
    }
    const decidable = items.filter((i) => i.decidable);
    const decided = decidable.filter((i) => i.decided).length;
    const committed = review.status === 'committed';
    const findings = (n) => (n === 1 ? '1 finding' : `${n} findings`);
    const highlights = (n) => (n === 1 ? '1 highlight' : `${n} highlights`);
    if (state.filter) {
      const count = items.filter((i) => overlapsFilter(i.anchors)).length;
      say(count ? `${count === 1 ? '1 card is' : `${count} cards are`} about the text you selected.` : 'Nothing in the review is about the text you selected.');
      const all = el('button', 'secondary-button', 'Show all');
      all.dataset.group = 'view';
      all.type = 'button';
      all.addEventListener('click', onClearFilter);
      end.append(all);
      return;
    }
    if (!committed) {
      if (isHighlights(review)) say(items.length ? `Your AI has picked out ${highlights(items.length)} so far.` : 'Your AI is picking out the key information.');
      else say(items.length ? `Your AI has raised ${findings(items.length)} so far.` : 'Your AI is reviewing this draft.');
    } else if (isHighlights(review)) {
      say(items.length ? `Your AI picked out ${highlights(items.length)}.` : 'Your AI found nothing to highlight.');
    } else if (review.direct && !decidable.length) {
      // Written straight from what the user asked, without a review (write_draft): its preview is
      // all there is to look at.
      if (review.preview) {
        say('Your AI wrote the next draft from what you asked, without a review.');
      } else if (review.applications?.length) say('Your AI wrote the next draft from what you asked, without a review, and you accepted it.');
      else say('You discarded the draft your AI wrote. Ask it in the chat to write another, or to review this draft.');
      return;
    } else if (!decidable.length && comments) {
      say(nextStep('decisions', {
        sent: 'Your AI is writing the next draft from your comments.',
        waiting: `Your AI is waiting for ${yourComments}.`,
        send: `Send ${yourComments} to your AI for the next draft.`,
      }));
      appendPrompt(end);
      return;
    } else if (!decidable.length) {
      say('Your AI found nothing to change.');
    } else if (decided === decidable.length && review.preview && !review.preview.outdated) {
      // Everything decided and the AI has written it up: just the preview to look at.
      say('Your AI has written a draft preview from your decisions.');
      return;
    } else if (decided === decidable.length && !review.applications?.length) {
      // Everything decided: nothing left to step through, just the prompt to send.
      say(review.preview
        ? nextStep('decisions', {
          sent: 'Your AI is writing its draft preview again.',
          waiting: 'Your AI is waiting for the decisions you’ve changed.',
          send: 'You’ve changed your decisions since your AI wrote its draft preview.',
        })
        : nextStep('decisions', {
          sent: 'Your AI is writing the next draft from your decisions.',
          waiting: `Your AI is waiting for your decisions on ${findings(decided)}.`,
          send: `You’ve decided all ${findings(decided)}. Send them to your AI.`,
        }));
      appendPrompt(end);
      return;
    } else {
      say(decided === decidable.length ? `You’ve decided all ${findings(decided)}.` : `You’ve decided ${decided} of ${findings(decidable.length)}.`);
    }
  }

  // The draft preview is opened from the drafts card, its first row while the AI has one (the user's
  // choice, 2026-12-08: it was a button in this bar).
  let previewWaiting = null;
  function showPreviewButton() {
    const waiting = Boolean(state.document && (state.preview || state.review?.preview));
    if (waiting === previewWaiting) return;
    previewWaiting = waiting;
    onPreview(waiting);
  }

  // The AI's preview of the next draft is showing: it's the user's to accept or discard. The
  // sentence is the one thing most worth knowing before answering.
  function renderPreviewBar(say, end) {
    const { number, setsAside, comparesWith } = state.preview;
    // (The review's cards are all here now, findings too: only comments count as comments.)
    const comments = items.filter((i) => i.type === 'comment' && !i.done).length;
    // Still the draft as it was, nothing written into it yet (see ensurePreview in workspace.js).
    const unchanged = Boolean(state.review?.preview?.unchanged);
    const yourComments = comments === 1 ? 'your comment' : `your ${comments} comments`;
    const undecided = (state.review?.items ?? []).filter((i) => i.decision.status === 'pending' && !i.archived).length;
    const decidedCount = (state.review?.items ?? []).filter((i) => i.decision.status !== 'pending' && !i.archived).length;
    const allDecided = !undecided && Boolean(decidedCount) && state.review?.status !== 'open' && !state.review?.direct;
    if (comments) {
      say(nextStep('preview', {
        sent: 'Your AI is changing its draft preview from your comments.',
        waiting: `Your AI is waiting for ${yourComments} on its draft preview.`,
        send: `Send ${yourComments} on the draft preview to your AI.`,
      }));
    } else if (undecided) say(`You haven’t decided on ${undecided === 1 ? '1 finding' : `${undecided} findings`} in this review.`);
    else if (allDecided && (unchanged || state.review?.preview?.outdated)) {
      // Every card decided: what the AI's to write from them (the user's choice, 2026-12-09: on the
      // preview, where the cards are, the step to send them was missing).
      say(nextStep('decisions', {
        sent: 'Your AI is writing this preview from your decisions.',
        waiting: `Your AI is waiting for your decisions on ${decidedCount === 1 ? '1 finding' : `${decidedCount} findings`}.`,
        send: unchanged ? `You’ve decided all ${decidedCount === 1 ? '1 finding' : `${decidedCount} findings`}. Send them to your AI to write this preview.` : 'You’ve changed your decisions since your AI wrote this preview. Send them to your AI.',
      }));
      appendPrompt(end);
    } else if (unchanged) say('Nothing has been written into this preview yet: your AI writes it from your decisions on its cards.');
    else if (state.review?.preview?.outdated) say('You’ve changed your decisions since your AI wrote this preview.');
    else if (setsAside) say(`Accepting this preview sets aside the ${setsAside === 1 ? 'draft' : `${setsAside} drafts`} after this one.`);
    else if (state.review?.direct) say(`Your AI wrote this from what you asked, without a review. Accept it to make it Draft ${number}, or discard it.`);
    else say(`This is your AI’s draft preview of Draft ${number}.`);
    if (comments) appendPrompt(end, `I’ve commented on the draft preview of ${documentName()}. Update it to do what my comments ask.`, 'Update the preview from my comments');
    for (const [label, className, action, group] of [
      [state.comparing ? 'Hide the comparison' : `Compare with ${comparesWith}`, 'secondary-button', onCompare, 'view'],
      // No Back to the review (the user's choice, 2026-12-08): the drafts menu goes back to any draft.
      ['Discard', 'secondary-button', api.discardPreview, 'decide'],
      // Nothing to accept while it's the draft unchanged.
      ...(unchanged ? [] : [[`Accept as Draft ${number}`, comments ? 'secondary-button' : 'primary-button', api.acceptPreview, 'decide']]),
    ]) {
      const button = el('button', className, label);
      button.type = 'button';
      button.dataset.group = group;
      button.addEventListener('click', () => action());
      end.append(button);
    }
  }

  const aiIsWaiting = (what) => state.aiWaiting.some((w) => w.what === what && w.reviewId === state.review?.id);
  const sentToAi = (what) => (what === 'preview' ? state.review?.previewCommentsSentAt : state.review?.decisionsSentAt);
  // The bar's sentence for the next step, by whether the AI has been told, is waiting to be, or
  // needs the prompt.
  function nextStep(what, { sent, waiting, send }) {
    if (sentToAi(what)) return sent;
    return aiIsWaiting(what) ? waiting : send;
  }

  // What to ask the AI next goes to the chat, which offers it (and, to an AI waiting with
  // `smartdoc wait` elsewhere, a way to tell it to go ahead): the bar only says what's happening.
  function appendPrompt(_parent, prompt, label) {
    const what = prompt ? 'preview' : 'decisions';
    suggestion = { what, label: label ?? 'Write the next draft', prompt: prompt ?? defaultPrompt(), waiting: aiIsWaiting(what), sent: Boolean(sentToAi(what)) };
  }

  const documentName = () => (state.document ? `“${state.document.name}” (document ${state.document.id})` : 'my document');
  const defaultPrompt = () => `I’ve made my decisions in SmartDoc. Apply the review and write the next draft of ${documentName()}.`;

  // Hovering only restyles the decks and the page, so the deck under the pointer stays put.
  function setHover(key) {
    if (hover === key) return;
    hover = key;
    for (const slot of layer.querySelectorAll('.margin-slot')) slot.classList.toggle('hovered', slot.dataset.key === key);
    sendMarks();
  }

  function sendMarks() {
    // The item open in the chat's tray stands out on the page; otherwise the deck hovered.
    const reviewed = focused === ASK_ID ? askItem() : focused ? shown.find((i) => i.id === focused) : null;
    const hovered = reviewed ? null : (hoverItem && shown.find((i) => i.id === hoverItem)) || decks.find((d) => d.key === hover)?.cur;
    const focus = reviewed ? [reviewed.id] : hovered ? [hovered.id] : [];
    onMarks({
      // A comment needing no further action keeps its card but not its colour on the page.
      items: [...shown, ...(asking ? [askItem()] : [])].filter((i) => i.anchors.length && !i.done && i.type !== 'earlier' && !(i.parent && shown.some((p) => p.id === i.parent))).map((i) => ({ id: i.id, anchors: i.anchors, tint: i.tint ?? tint(i.color, 0.14), strong: i.strong ?? tint(i.color, 0.3) })),
      focus,
      // No veil over the rest of the page (the user's choice, 2026-12-02: they didn't want the document
      // faded while an item is open or pointed at); its text stays marked as every item's is.
      veil: false,
      // No change drawn over the page (the user's choice, 2026-12-02): it's read in its card.
      change: null,
    });
  }

  render();
  return {
    update(next) {
      state = { ...state, ...next };
      render();
    },
    // Redraws in place, e.g. once a page is drawn or the window is resized.
    layout: render,
    // Where a card in the right margin goes, in the layer's coordinates.
    cardPlace() {
      const geo = geometry();
      return geo && { left: geo.right + PAGE_SPACE, width: cardWidth(geo) };
    },
    // Opens an item beside the pages (from the highlights list, say).
    openItem(id) {
      if (shown.some((i) => i.id === id)) openCard(id);
    },
    // Opens an item as soon as it's on the page (a comment just made, once the review has it).
    // A long press's question, in the item's chat panel (false if it can't be: no SmartDesktop).
    ask: askAbout,
    // Whether a long press opens a chat (SmartDesktop there to answer it).
    chatting: () => desktopThere && Boolean(api.addRequest),
    askSelecting,
    askSelected,
    // Opens an item's chat or card wherever it is: one about the draft's text, while its preview
    // shows, back on the draft, once it's shown there (a row chosen in the accept question).
    openChat(id) {
      if (shown.some((i) => i.id === id)) return openCard(id);
      waitingToOpen = id;
      if (state.preview) api.closePreview();
    },
    openWhenShown(id) {
      if (shown.some((i) => i.id === id)) openCard(id);
      else waitingToOpen = id;
    },
    // Everything in the review, in the order to work through it, for the chat's list.
    items: () => order,
    // When the review was finished, so the chat's list sits at that point in the conversation.
    finishedAt: () => state.review?.committedAt ?? null,
    // What the chat's own window needs to show the same review: the state, with the earlier
    // comments found in the pages (it has none to look in).
    snapshot: () => ({ ...state, filter: null, earlierResolved: shown.filter((i) => i.type === 'earlier').map((i) => ({ ...i.earlier, anchors: i.anchors })) }),
    // Whether an item's decision is being changed (its buttons back after Change), which redraws it.
    editing: (id) => editing.has(id),
    // An item's card in full, for the chat's tray: what it is, and its decision.
    cardFor(id) {
      const item = order.find((i) => i.id === id);
      return item ? fullCard(item) : null;
    },
    // The item open in the chat's tray stands out on the page, its text brought into view; null for none.
    focus(id) {
      if (focused === id) return;
      focused = id;
      for (const slot of layer.querySelectorAll('.margin-slot')) slot.classList.toggle('focused', decks.find((d) => d.key === slot.dataset.key)?.cur.id === id);
      sendMarks();
      const item = id && shown.find((i) => i.id === id);
      if (item?.anchors.length) onReveal(item.anchors);
    },
    // On opening a document or draft: every deck back on its first card.
    reset() {
      focused = null;
      hover = null;
      editing.clear();
      picked.clear();
      wording.clear();
      render();
    },
  };
}

// Text cut to `max` characters at a word, with an ellipsis, if it's longer.
const clip = (text, max) => (text.length <= max ? text : `${text.slice(0, max).replace(/\s+\S*$/, '')}…`);
const quoteOf = (anchors) => anchors.map((a) => a.text.replace(/\s+/g, ' ')).join(' … ');

// A see-through version of a #rrggbb colour.
function tint(hex, alpha) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
