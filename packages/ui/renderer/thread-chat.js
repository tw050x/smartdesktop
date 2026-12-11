// A thread's chat, the family's (taken from SmartDoc's cards, 2026-12-09, for SmartSpec's comments
// to be threads too): each card or comment is a conversation with the AI, a sub thread of the tab's
// chat in SmartDesktop. Its parts: what was said (`threadMessages`: the user's as written, the AI's
// as Markdown), what its AI is doing now or its place in line (`threadWorking`), and the box to
// write in (`threadCompose`: grows with what's written, Return sends, Shift-Return a new line; never
// shut while the AI works, as what's sent then waits its turn; shut only while the thread is closed,
// its tick pressed, until it's opened again: the user's choice, 2026-12-10). Each app gives its own
// Markdown.

import { shareStyle } from './shared-styles.js';

const CSS = `
.item-thread { display: flex; flex-direction: column; gap: 8px; }
.item-thread-message { margin: 0; padding: 6px 10px; border-radius: 10px; font-size: 12.5px; line-height: 1.45; white-space: pre-wrap; overflow-wrap: anywhere; }
.item-thread-message.by-user { align-self: flex-end; max-width: 85%; background: var(--accent); color: #fff; }
.item-thread-message.by-ai { align-self: stretch; padding: 0; background: none; color: var(--text); font-size: 13px; line-height: 1.5; }
.item-thread-message.waiting { opacity: 0.55; }
.item-thread-message.markdown { white-space: normal; }
.item-thread-message.markdown > :first-child { margin-top: 0; }
.item-thread-message.markdown > :last-child { margin-bottom: 0; }
.item-thread-message.markdown :is(p, ul, ol, pre, blockquote, table) { margin: 0 0 8px; }
.item-thread-message.markdown :is(ul, ol) { padding-left: 20px; }
.item-thread-message.markdown code { padding: 1px 4px; border-radius: 4px; background: var(--subtle-bg); font: 12px ui-monospace, SFMono-Regular, Menlo, monospace; }
.item-thread-message.markdown pre { padding: 8px 10px; border-radius: 8px; background: var(--subtle-bg); overflow-x: auto; }
.item-thread-message.markdown pre code { padding: 0; background: none; }
.item-thread-message.markdown a { color: var(--accent); }
.item-thread-note { margin: 0; color: var(--muted); font-size: 12px; }
.item-thread-working { display: flex; align-items: baseline; gap: 6px; margin: 0; color: var(--muted); font-size: 12px; }
.item-thread-working::before { content: ""; flex: none; align-self: center; display: inline-block; width: 7px; height: 7px; border-radius: 50%; background: var(--accent); animation: item-thread-breathe 1.6s ease-in-out infinite; }
@keyframes item-thread-breathe { 50% { opacity: 0.3; } }
@media (prefers-reduced-motion: reduce) { .item-thread-working::before { animation: none; } }
.item-thread-step { min-width: 0; overflow: hidden; color: var(--text); text-overflow: ellipsis; white-space: nowrap; }
.item-thread-steps { flex: none; margin-left: auto; color: var(--muted); font-size: 11px; }
.item-thread-raised { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 8px 10px; border: 1px dashed var(--border); border-radius: 8px; color: var(--muted); font-size: 12px; }
.item-thread-raised > button { flex: none; }
.item-thread-suggest > span { min-width: 0; }
.item-thread-suggest strong { color: var(--text); font-weight: 600; }
.item-thread-compose { display: flex; align-items: flex-end; gap: 6px; padding: 5px 5px 5px 12px; border: 1px solid var(--border); border-radius: 16px; background: var(--subtle-bg); }
.item-thread-compose:focus-within { border-color: var(--accent); }
.item-thread-input { flex: 1; min-width: 0; box-sizing: border-box; resize: none; padding: 5px 0; border: 0; background: transparent; color: var(--text); font: inherit; font-size: 12.5px; line-height: 18px; max-height: 104px; overflow-y: auto; }
.item-thread-input:focus { outline: none; }
.item-thread-send { flex: none; display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 50%; background: var(--accent); color: #fff; cursor: pointer; }
.item-thread-compose.closed { opacity: 0.6; }
.item-thread-input:disabled { cursor: default; }
.item-thread-send:disabled { background: var(--border); color: var(--muted); cursor: default; }
`;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// What was said, in order: `messages` [{ role: 'user' | 'assistant', text, waiting }];
// `renderMarkdown(node, text)` draws the AI's.
export function threadMessages(messages, { renderMarkdown } = {}) {
  shareStyle(CSS);
  return messages.map((message) => {
    if (message.role === 'user') return el('p', `item-thread-message by-user${message.waiting ? ' waiting' : ''}`, message.text);
    const node = el('div', 'item-thread-message by-ai');
    if (renderMarkdown) {
      node.classList.add('markdown');
      renderMarkdown(node, message.text);
    } else node.textContent = message.text;
    return node;
  });
}

// What its AI is doing, step by step, so it's plain something is happening (with how many steps
// it has taken), or its place in its chat's line while it waits; null when neither.
export function threadWorking({ running = false, queued = null, step = null, stepsDone = 0 } = {}) {
  shareStyle(CSS);
  if (running) {
    const working = el('p', 'item-thread-working');
    working.append(el('span', 'item-thread-step', step ? `${step}…` : 'Your AI is starting…'));
    if (stepsDone) working.append(el('span', 'item-thread-steps', `${stepsDone} step${stepsDone === 1 ? '' : 's'} done`));
    return working;
  }
  if (queued) {
    return el('p', 'item-thread-working', queued === 1 ? 'Next in line: your AI answers once the thread it’s on is done.' : `Number ${queued} in line: your AI answers each thread in turn, with what the ones before changed.`);
  }
  return null;
}

// Its AI suggesting the thread be closed, and why (the user's choice, 2026-12-10: only the user closes
// a thread; the AI suggests it, with a reason kept for the record), with Close Thread, which closes
// it as the tick does (the suggestion is already the question). Shown while it stands: the thread
// open, and nothing written by the user since (`messages`, with their times).
export function closingSuggestion({ suggested, messages = [], closed = false, onClose }) {
  if (!suggested?.reason || closed) return null;
  if (messages.some((m) => m.role === 'user' && (m.waiting || (m.at && m.at > suggested.at)))) return null;
  shareStyle(CSS);
  const row = el('div', 'item-thread-raised item-thread-suggest');
  const words = el('span');
  words.append(el('strong', '', 'Your AI suggests closing this thread: '), document.createTextNode(suggested.reason));
  const go = el('button', 'secondary-button', 'Close Thread');
  go.type = 'button';
  go.addEventListener('click', () => onClose());
  row.append(words, go);
  return row;
}

// The box to write in. `onSend(text)` is given what was written. `closed`: the thread is closed (No
// further action, its tick in the head), so nothing can be written until the tick opens it again.
export const CLOSED_PLACEHOLDER = 'Closed. Click the tick above to open it again.';
export function threadCompose({ placeholder = 'Reply to your AI…', label = 'Write to your AI', onSend, closed = false }) {
  shareStyle(CSS);
  const form = el('div', closed ? 'item-thread-compose closed' : 'item-thread-compose');
  const input = el('textarea', 'item-thread-input');
  input.rows = 1;
  input.placeholder = closed ? CLOSED_PLACEHOLDER : placeholder;
  input.disabled = closed;
  input.setAttribute('aria-label', label);
  const send = el('button', 'item-thread-send');
  send.type = 'button';
  send.title = 'Send';
  send.setAttribute('aria-label', 'Send');
  send.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5"/><path d="m5 12 7-7 7 7"/></svg>';
  const fit = () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 5 * 18 + 14)}px`;
    send.disabled = closed || !input.value.trim();
  };
  const submit = () => {
    const text = input.value.trim();
    if (!text || closed) return;
    input.value = '';
    fit();
    onSend(text);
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
  form.input = input;
  return form;
}
