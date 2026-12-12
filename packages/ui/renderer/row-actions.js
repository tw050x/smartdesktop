import { shareStyle } from './shared-styles.js';
// Rename and Delete on a home row (the user's choice, 2026-12-11, in every app: SmartSpec's
// domains had them, beside the row's arrow, which they ran into). They're a row of their own at the
// bottom of the row, its third, right-aligned, faint until the row is pointed at, chosen or has the
// focus. The row is a button, so they can't go in it: they go in its container (`box`, which the
// row fills), laid over the room the row keeps for them at its bottom.
//
// `rowActions(box, row, { name, rename, remove })` puts them there and gives the buttons' element.
// Deleting asks first, and a rename asks before it's saved: both are the main process's (each
// app's delete handler; `askToRename` in main/rename-question.js).

const PENCIL = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/></svg>';
const BIN = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';

const STYLE = `
.row-with-actions { position: relative; }
.row-with-actions > .has-row-actions { padding-bottom: 34px; }
.row-actions { position: absolute; right: 6px; bottom: 4px; display: flex; gap: 2px; opacity: 0.45; transition: opacity 0.12s; }
.row-with-actions:hover .row-actions, .row-with-actions:focus-within .row-actions, .row-with-actions:has([aria-pressed="true"]) .row-actions { opacity: 1; }
.row-actions .icon-button { width: 26px; height: 26px; }
/* Pointing at its buttons is still pointing at the row. */
.row-with-actions:hover > .browser-row { background: var(--hover-tint); }
.row-with-actions:hover > .browser-row .browser-arrow { opacity: 1; transform: none; }
`;

function button(label, name, icon, run) {
  const one = document.createElement('button');
  one.type = 'button';
  one.className = 'icon-button row-action';
  one.title = label;
  one.setAttribute('aria-label', `${label} ${name}`);
  one.innerHTML = icon;
  one.addEventListener('click', (event) => {
    event.stopPropagation();
    run();
  });
  // (Not the start of a long-press drag, nor a click on the row.)
  one.addEventListener('pointerdown', (event) => event.stopPropagation());
  return one;
}

export function rowActions(box, row, { name, rename, remove }) {
  shareStyle(STYLE);
  box.classList.add('row-with-actions');
  row.classList.add('has-row-actions');
  const actions = document.createElement('span');
  actions.className = 'row-actions';
  if (rename) actions.append(button('Rename', name, PENCIL, rename));
  if (remove) actions.append(button('Delete', name, BIN, remove));
  box.append(actions);
  return actions;
}
