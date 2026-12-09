// A right-click menu drawn by the page, in the family's own look (menu-picker.js's menu: the user's
// choice, 2026-12-02, over the system's menu). `openContextMenu({ x, y, items })` shows it at a point
// (kept inside the window) and resolves with the id of the item chosen, or null once it's closed
// without one: a press elsewhere, Escape, a scroll, or the window losing the focus. `items`:
// [{ id, label, enabled? } | { separator: true }]. One shows at a time: opening another closes it.
import { arrowKeysIn } from './menu-keys.js';
import { shareStyle } from './shared-styles.js';

const STYLE = `
.context-menu { position: fixed; z-index: 1000; display: grid; min-width: 160px; padding: 4px; border-radius: 9px; background: var(--bg); box-shadow: 0 0 0 1px color-mix(in srgb, var(--text) 8%, transparent), 0 2px 4px rgba(0, 0, 0, 0.08), 0 10px 28px rgba(0, 0, 0, 0.16); font-family: inherit; }
.context-menu button { padding: 6px 10px; border: 0; border-radius: 6px; background: transparent; color: var(--text); font: inherit; font-size: 12px; font-weight: 400; text-align: left; white-space: nowrap; cursor: pointer; }
.context-menu button:hover:not(:disabled), .context-menu button:focus-visible { background: var(--subtle-bg); outline: none; }
.context-menu button:disabled { color: var(--muted); cursor: default; }
.context-menu hr { height: 1px; margin: 4px 6px; border: 0; background: var(--border); }
`;

let closeOpen = null; // closes the menu showing, if one is

export function openContextMenu({ x, y, items, root = document.body }) {
  shareStyle(STYLE);
  closeOpen?.(null);
  return new Promise((resolve) => {
    const menu = document.createElement('div');
    menu.className = 'context-menu';
    menu.setAttribute('role', 'menu');
    const was = document.activeElement;
    const done = (chosen) => {
      if (closeOpen !== done) return;
      closeOpen = null;
      menu.remove();
      removeEventListener('pointerdown', outside, true);
      removeEventListener('wheel', away, true);
      removeEventListener('blur', away);
      removeEventListener('resize', away);
      if (was?.isConnected) was.focus?.({ preventScroll: true });
      resolve(chosen);
    };
    closeOpen = done;
    for (const item of items) {
      if (item.separator) {
        menu.append(document.createElement('hr'));
        continue;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.textContent = item.label;
      button.disabled = item.enabled === false;
      button.addEventListener('click', () => done(item.id));
      menu.append(button);
    }
    const outside = (event) => {
      if (!event.composedPath().includes(menu)) done(null);
    };
    const away = () => done(null);
    menu.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Escape') done(null);
    });
    menu.addEventListener('contextmenu', (event) => event.preventDefault());
    arrowKeysIn(menu);
    root.append(menu);
    // At the point, turned back from the window's right and bottom edges where it doesn't fit.
    const { width, height } = menu.getBoundingClientRect();
    const left = x + width > innerWidth - 4 ? Math.max(4, x - width) : x;
    const top = y + height > innerHeight - 4 ? Math.max(4, y - height) : y;
    Object.assign(menu.style, { left: `${left}px`, top: `${top}px` });
    menu.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
    addEventListener('pointerdown', outside, true);
    addEventListener('wheel', away, true);
    addEventListener('blur', away);
    addEventListener('resize', away);
  });
}
