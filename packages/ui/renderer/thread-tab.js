// A card's tab, the family's (SmartDoc's side cards, shared 2026-12-09 so SmartSpec's comments on
// the board are the same card, the user's choice): its kind on the top line, with a pill saying where
// its thread stands, and a short title under it, one line each. What's said is never on it: it opens
// in the card's panel (thread-panel.js). SmartDoc's sit beside its pages, their edge on the side
// facing the page (its own styles); SmartSpec's are dragged about the board.

import { shareStyle } from './shared-styles.js';

const CSS = `
.margin-tab { position: relative; z-index: 1; display: grid; grid-template-rows: 18px 20px; align-content: start; box-sizing: border-box; width: 100%; height: 48px; margin: 0; padding: 8px 12px; border: 0; border-left: 4px solid var(--item-color, var(--accent)); border-radius: 8px; background: var(--item-background, var(--bg)); box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08), 0 2px 8px rgba(0, 0, 0, 0.06); color: var(--text); font: inherit; text-align: left; cursor: pointer; }
.margin-tab:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.margin-tab-head { display: flex; align-items: center; gap: 6px; min-width: 0; }
.margin-tab .margin-kind { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-size: 10.5px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: light-dark(var(--item-kind-color, var(--item-color, var(--accent))), color-mix(in srgb, var(--item-kind-color, var(--item-color, var(--accent))) 62%, white)); }
.margin-tab .margin-title { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.margin-state { display: inline-flex; flex: none; align-items: center; gap: 5px; margin-left: auto; padding: 0 7px; border-radius: 999px; font-size: 10.5px; font-weight: 600; line-height: 16px; letter-spacing: 0; text-transform: none; white-space: nowrap; }
.margin-state.busy, .margin-state.queued, .margin-state.unread { background: color-mix(in srgb, var(--accent) 16%, var(--bg)); color: var(--accent); }
.margin-state.done { background: color-mix(in srgb, #28af55 16%, var(--bg)); color: light-dark(#1f8a43, #5fd38a); }
.margin-spinner { width: 9px; height: 9px; box-sizing: border-box; border: 1.5px solid color-mix(in srgb, currentColor 25%, transparent); border-top-color: currentColor; border-radius: 50%; animation: margin-tab-spin 0.8s linear infinite; }
.margin-state.queued .margin-spinner { animation-duration: 2s; }
@keyframes margin-tab-spin { to { rotate: 360deg; } }
@media (prefers-reduced-motion: reduce) { .margin-spinner { animation-duration: 3s; } }
/* A thread the user deleted (or restored) while its AI undoes (or redoes) its changes. */
.margin-tab.thread-going { opacity: 0.55; }
.margin-tab.thread-going .margin-title { text-decoration: line-through; }
`;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const ORDINAL = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

// Where a card stands, as a pill on its first line: at work or its place in the line of threads
// waiting for the AI, each with a spinner; else Unread (its AI said something not yet read), else
// Completed. Null when none of these.
// `going`: a thread the user deleted, or restored, while its AI undoes or redoes what it changed
// ('Deleting', 'Restoring').
export function statePill({ running = false, queued = null, unread = false, done = false, going = null } = {}) {
  shareStyle(CSS);
  const pill = (words, kind, spin) => {
    const span = el('span', `margin-state ${kind}`, words);
    if (spin) span.append(el('span', 'margin-spinner'));
    return span;
  };
  if (going) return pill(going, 'busy', true);
  if (running) return pill('Working', 'busy', true);
  if (queued) return pill(`${ORDINAL(queued)} in queue`, 'queued', true);
  if (unread) return pill('Unread', 'unread', false);
  if (done) return pill('Completed', 'done', false);
  return null;
}

// The tab: `kind` (its first line), `title`, `pill` (statePill's, or null), `extra` (more for the
// first line, such as how many cards a deck holds), its colours, and `tag` ('button', or 'div' where
// it's dragged about, with the role of a button).
export function threadTab({ kind, title, pill = null, extra = null, color = null, kindColor = null, background = null, tag = 'button' }) {
  shareStyle(CSS);
  const tab = el(tag, 'margin-tab');
  if (tag === 'button') tab.type = 'button';
  else {
    tab.setAttribute('role', 'button');
    tab.tabIndex = 0;
  }
  const head = el('span', 'margin-tab-head');
  head.append(el('span', 'margin-kind', kind));
  if (pill) head.append(pill);
  if (extra) head.append(extra);
  tab.append(head, el('span', 'margin-title', title));
  tab.setAttribute('aria-label', `${kind}: ${title}`);
  if (color) tab.style.setProperty('--item-color', color);
  if (kindColor ?? color) tab.style.setProperty('--item-kind-color', kindColor ?? color);
  if (background) tab.style.setProperty('--item-background', background);
  return tab;
}
