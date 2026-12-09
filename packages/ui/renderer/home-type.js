// What a home shows, as a choice in place of its first column's title (the user's choice,
// 2026-11-26): Documents, Domains, Boards, Topics, Ads, Projects, one for each app of the family
// installed on this Mac (not what has data). Choosing another shows that app's home in this tab, the
// window's Home (starting the app if it isn't running): see homeTypes and switchHome in
// @smartdesktop/ui's main/tabs.js. The family's own menu (menu-picker.js, as the columns' sorts
// are), drawn as the title. Without those calls (the website's demo), it's the title as it was.
//
// `api`: the page's (homeTypes, switchHome); `title`: this app's type, shown until the list comes.
import { createMenuPicker } from './menu-picker.js';
import { shareStyle } from './shared-styles.js';

const STYLE = `
.home-type { margin-left: -22px; }
.home-type .menu-picker-menu { min-width: 220px; }
.home-type .menu-picker-button { position: relative; height: 26px; padding: 0 8px 0 22px; color: inherit; font: inherit; letter-spacing: inherit; text-transform: inherit; }
.home-type .menu-picker-button:hover, .home-type .menu-picker-button[aria-expanded="true"] { color: var(--text); }
/* Its chevron hangs off to the left of the name, not indenting it, so the name lines up with the other
   columns' titles (the user's choice, 2026-11-28: it was after the name): the button reaches out left
   as far as the name moves back, the chevron inside it, so its hover background takes the chevron in
   too (the user's choice). */
.home-type .menu-picker-button svg { position: absolute; top: 50%; left: 6px; translate: 0 -50%; }
/* (Under a subfolder's column the title is a breadcrumb, clipped to itself: no menu, no chevron.) */
.column-covered .home-type .menu-picker-button svg { visibility: hidden; }
/* Nor any background when pointed at (the user's choice, 2026-12-08: it showed cut off by the column
   over it): a breadcrumb is lit by nothing, as the rest of a column underneath is. */
.column-covered .home-type .menu-picker-button, .column-covered .home-type .menu-picker-button:hover { background: transparent; }
`;
// While the other home is coming (its app starting, say), a spinner where the first column was,
// shown only after a moment, so a quick swap doesn't flash it (the user's choice, 2026-11-28).
const WAITING = `
.home-type-waiting { position: fixed; z-index: 5; display: grid; place-items: center; width: 28px; height: 28px; pointer-events: none; opacity: 0; transition: opacity 0.2s ease-out; }
.home-type-waiting.shown { opacity: 1; }
.home-type-waiting::before { content: ''; width: 20px; height: 20px; box-sizing: border-box; border: 2px solid color-mix(in srgb, currentColor 18%, transparent); border-top-color: var(--accent, #0a84ff); border-radius: 50%; animation: home-type-spin 0.8s linear infinite; }
@keyframes home-type-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .home-type-waiting::before { animation-duration: 2.4s; } }
`;
const WAITING_AFTER_MS = 250;
const addStyle = () => shareStyle(STYLE + WAITING);

// The spinner over the first column's place in `row` (the column browser), taken away by `stop()`
// (or with the home, when the other one takes its place).
function showWaiting(row) {
  const column = row?.firstElementChild;
  if (!column) return () => {};
  const spinner = document.createElement('div');
  spinner.className = 'home-type-waiting';
  spinner.setAttribute('role', 'status');
  spinner.setAttribute('aria-label', 'Loading');
  // (Beside the row, not in it: its children are its columns.)
  const box = column.getBoundingClientRect();
  spinner.style.left = `${box.left + box.width / 2 - 14}px`;
  spinner.style.top = `${box.top + Math.min(box.height / 2, 160) - 14}px`;
  (row.parentElement ?? document.body).append(spinner);
  const timer = setTimeout(() => spinner.classList.add('shown'), WAITING_AFTER_MS);
  return () => {
    clearTimeout(timer);
    spinner.remove();
  };
}
const CHEVRON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>';

export function homeTypePicker(api, title) {
  if (!api?.homeTypes || !api.switchHome) return document.createTextNode(title);
  addStyle();
  let types = [];
  const picker = createMenuPicker({
    options: [{ id: '', label: title }],
    value: '',
    icon: CHEVRON,
    align: 'left',
    className: 'home-type',
    ariaLabel: (label) => `Home shows: ${label}`,
    // Another app's home takes this one's place; until it does, this one stays chosen. The columns
    // after the first go first, one after another (the user's choice: only the first column's
    // content swaps): the first column fades out, and the other home's fades in, in the same place.
    onChoose: async (id) => {
      const current = types.find((one) => one.current);
      if (current) picker.set(current.app);
      const row = picker.el.closest('.column-browser');
      await row?.leave?.(1);
      await row?.fadeOut?.();
      const stop = showWaiting(row);
      // (Shown, the other home takes this one's place, spinner and all; failing, this one comes back.
      // Should this one stay anyway, the spinner goes after a while.)
      api.switchHome(id).then(() => setTimeout(stop, 15000), () => {
        stop();
        row?.fadeBack?.();
      });
    },
  });
  const fill = (next) => {
    if (!Array.isArray(next) || !next.length) return;
    types = next;
    const current = next.find((one) => one.current);
    picker.setOptions(next.map((one) => ({ id: one.app, label: one.type, detail: one.name })), current?.app ?? '');
  };
  const load = () => api.homeTypes().then(fill, () => {});
  load();
  // Apps installed (or started) since: looked for again as it's about to open.
  picker.button.addEventListener('pointerenter', load);
  picker.button.addEventListener('focus', load);
  return picker.el;
}
