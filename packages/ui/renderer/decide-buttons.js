// Deciding on a draft preview, the same in every app (the user's choice, 2026-12-11): Discard, then
// "Accept as Draft N" in the accent, always (SmartDoc's went plain while comments were waiting,
// SmartSpec's didn't), each a toolbar button in one capsule, as the draft picker is (`tool-button
// toolbar-action`, `toolbar-primary` for the one to press: the apps' styles). Accepting asks first,
// in each app's main process (`acceptQuestion` in main/confirm/accept.js, whose title matches).

import { acceptLabel } from '../main/confirm/accept.js';

export { acceptLabel };

// A toolbar button: `primary` in the accent.
export function toolbarButton({ label, primary = false, id = null, title = null, group = null, onClick }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = `tool-button toolbar-action${primary ? ' toolbar-primary' : ''}`;
  button.textContent = label;
  if (id) button.dataset.action = id;
  if (title) button.title = title;
  if (group) button.dataset.group = group;
  button.addEventListener('click', () => onClick?.());
  return button;
}

// Discard and Accept as Draft `draft`, as buttons (`onAccept` left out: Discard alone, as for a
// preview with nothing written into it yet).
export function decideButtons({ draft, onDiscard, onAccept = null, group = 'decide' }) {
  return [
    toolbarButton({ label: 'Discard', id: 'preview-discard', group, onClick: onDiscard }),
    onAccept && toolbarButton({ label: acceptLabel(draft), id: 'preview-accept', primary: true, group, onClick: onAccept }),
  ].filter(Boolean);
}

// The capsule they go in.
export function decideGroup(buttons) {
  const group = document.createElement('div');
  group.className = 'toolbar-group';
  group.append(...buttons);
  return group;
}
