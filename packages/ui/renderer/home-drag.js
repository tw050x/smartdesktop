// Moving things on home by a long press and a drag, the same in every app with folders (the user's
// choice, 2026-11-28: SmartDoc's documents, SmartSpec's domains and schematics, SmartPlan's boards,
// and the folders of each). Held still for a moment, a row lifts (a ring grows round the pointer
// meanwhile, so a click never flashes anything): a copy of it grows a little as it comes up, as
// iOS's lifted items do (the user's choice: it was tilted), and follows the pointer. Over a column,
// the whole column is lit (the user's choice, 2026-11-28: not a line between rows, as the column's
// sort says where it lands, nor the rows passed over, which don't light as pointed at meanwhile);
// over a folder's row, that row is lit, as it goes into it; held there a moment, the folder opens,
// and the drag carries on
// into its column; let go, it moves there. A quick click is still a click (it chooses the row), and
// Escape, or letting go anywhere it can't go, puts it back as it was. It replaced the browser's own
// drag, which started at once, so a row moved when the user meant to click it.
//
// The app marks what it draws: `data-drag="<kind>:<id>"` on a row that can be moved, and
// `data-drop="<place>"` on what it can be dropped on (a folder's row, a column's list: the innermost
// under the pointer that can take what's dragged, so a row that takes only some things, inside a
// list that takes the rest, works for both), with
// `data-drop-opens` on a folder's row, which opens when held over. `watchHomeDrag(root, { layer,
// canDrop, drop, open, onStart, onEnd })`: `canDrop(item, place)` and `drop(item, place)` take the
// item ({ kind, id }) and the place as marked (a string the app reads), `open(place)` opens a folder
// held over, and `onStart(item)` / `onEnd(dropped)` say when a drag begins and ends. `root`: where
// the rows are (in a shadow root too); `layer`: where the copy and the ring go.
import { shareStyle } from './shared-styles.js';

const HOLD_MS = 450; // held this long, still, it lifts
const STILL = 5; // px the pointer may wander while it's held
const SHOW_RING = 120; // ms before the ring shows, so a click doesn't flash it
const OPENS_MS = 600; // held over a folder this long, it opens

const STYLE = `
.home-drag-ring { position: fixed; z-index: 1000; width: 34px; height: 34px; margin: -17px 0 0 -17px; border-radius: 50%; pointer-events: none;
  border: 2px solid var(--accent, #0a84ff); opacity: 0; scale: 0.4; animation: home-drag-ring ${HOLD_MS - SHOW_RING}ms ease-out forwards; }
@keyframes home-drag-ring { to { opacity: 0.9; scale: 1; } }
/* (Doubled, to outweigh the row's own rules it's a copy of: the apps' rows are position: relative,
   which left the copy in the layer's flow, out of sight, not under the pointer.) */
.home-drag-copy.home-drag-copy { position: fixed; z-index: 1000; margin: 0; pointer-events: none; box-sizing: border-box; opacity: 0.96; border-radius: 10px;
  background: var(--bg, Canvas); box-shadow: 0 1px 4px rgb(0 0 0 / 0.12); scale: 1;
  transition: scale 0.32s cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 0.32s ease-out; }
.home-drag-copy.home-drag-up { scale: 1.06; box-shadow: 0 14px 34px rgb(0 0 0 / 0.26), 0 3px 8px rgb(0 0 0 / 0.12); }
.home-drag-lifted { opacity: 0.35; }
.home-drag-over { outline: 2px solid var(--accent, #0a84ff); outline-offset: -2px; border-radius: 8px; background: var(--hover-tint, rgb(127 127 127 / 0.12)); }
/* A column it would go into: tinted over its own background, under its rows, and outlined. */
.home-drag-column { border-radius: 10px; box-shadow: inset 0 0 0 2px var(--accent, #0a84ff), inset 0 0 0 999px color-mix(in srgb, var(--accent, #0a84ff) 9%, transparent); }
/* Rows passed over don't light as they do when pointed at (the family's rows: SmartDoc's home-item,
   the others' browser-row), the one chosen keeping its shade. */
.home-drag-active .browser-row:not([aria-pressed="true"]):hover, .home-drag-active .home-item:not(:has(.home-row[aria-pressed="true"])):hover { background: transparent; }
.home-drag-active, .home-drag-active * { cursor: grabbing !important; user-select: none !important; }
@media (prefers-reduced-motion: reduce) { .home-drag-ring { animation-duration: 1ms; } .home-drag-copy { transition: none; } }
`;

const itemOf = (node) => {
  const marked = node?.closest?.('[data-drag]');
  if (!marked) return null;
  const at = marked.dataset.drag.indexOf(':');
  return { kind: marked.dataset.drag.slice(0, at), id: marked.dataset.drag.slice(at + 1), el: marked };
};

export function watchHomeDrag(root, { layer = document.body, canDrop = () => true, drop = () => {}, open = () => {}, onStart = () => {}, onEnd = () => {} } = {}) {
  shareStyle(STYLE);
  const scope = () => root.getRootNode?.() ?? document;
  const at = (x, y) => (scope().elementFromPoint ? scope().elementFromPoint(x, y) : document.elementFromPoint(x, y));

  root.addEventListener('pointerdown', (down) => {
    if (down.button !== 0 || !down.isPrimary) return;
    // (Not from a field being typed in, or a button inside a row.)
    if (down.target.closest?.('input, textarea, select')) return;
    const item = itemOf(down.target);
    if (!item) return;
    let ring = null;
    const showRing = setTimeout(() => {
      ring = Object.assign(document.createElement('div'), { className: 'home-drag-ring' });
      Object.assign(ring.style, { left: `${down.clientX}px`, top: `${down.clientY}px` });
      layer.append(ring);
    }, SHOW_RING);
    const lift = setTimeout(() => {
      stopHolding();
      begin(item, down);
    }, HOLD_MS);
    const moved = (event) => {
      if (Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > STILL) stopHolding();
    };
    function stopHolding() {
      clearTimeout(showRing);
      clearTimeout(lift);
      ring?.remove();
      removeEventListener('pointermove', moved, true);
      removeEventListener('pointerup', stopHolding, true);
      removeEventListener('pointercancel', stopHolding, true);
      removeEventListener('wheel', stopHolding, true);
    }
    addEventListener('pointermove', moved, true);
    addEventListener('pointerup', stopHolding, true);
    addEventListener('pointercancel', stopHolding, true);
    addEventListener('wheel', stopHolding, true);
  });

  function begin(item, down) {
    // (Drawn again while it was held, the row is its new self: the old one, gone, measures nothing.)
    if (!item.el.isConnected) {
      const again = [...root.querySelectorAll('[data-drag]')].find((one) => one.dataset.drag === `${item.kind}:${item.id}`);
      if (!again) return;
      item.el = again;
    }
    const box = item.el.getBoundingClientRect();
    const offset = { x: down.clientX - box.left, y: down.clientY - box.top };
    const copy = item.el.cloneNode(true);
    copy.removeAttribute('data-drag');
    copy.removeAttribute('data-drop');
    copy.classList.add('home-drag-copy');
    copy.style.width = `${box.width}px`;
    // (It grows from where it's held, so that stays under the pointer.)
    copy.style.transformOrigin = `${offset.x}px ${offset.y}px`;
    layer.append(copy);
    // (Laid out at its first size first, so it grows from there.)
    copy.getBoundingClientRect();
    copy.classList.add('home-drag-up');
    item.el.classList.add('home-drag-lifted');
    document.documentElement.classList.add('home-drag-active');
    if (layer !== document.body) layer.classList.add('home-drag-active');
    root.classList.add('home-drag-active');
    const dragged = { kind: item.kind, id: item.id };
    onStart(dragged);
    let over = null; // { el, place, can }
    let opening = null; // { place, timer }
    const place = (x, y) => Object.assign(copy.style, { left: `${x - offset.x}px`, top: `${y - offset.y}px` });
    place(down.clientX, down.clientY);
    // The innermost place under the pointer that can take it (lit), else the innermost (not lit).
    const targetAt = (x, y) => {
      let first = null;
      for (let node = at(x, y)?.closest?.('[data-drop]'); node; node = node.parentElement?.closest('[data-drop]')) {
        const can = canDrop(dragged, node.dataset.drop);
        if (can) return { el: node, place: node.dataset.drop, can };
        first ??= { el: node, place: node.dataset.drop, can };
      }
      return first;
    };
    // Where it lands: a folder's row (it goes into it) is lit, or for a column's list the whole
    // column (the family's column-browser.js), else the list itself.
    const shown = (target) => (target.hasAttribute('data-drag') ? target : target.closest('.column-browser > *') ?? target);
    const light = (next) => {
      if (over?.el === next?.el && over?.place === next?.place) return;
      if (over) shown(over.el).classList.remove('home-drag-over', 'home-drag-column');
      over = next;
      if (!over?.can) return;
      const el = shown(over.el);
      el.classList.add(el === over.el && over.el.hasAttribute('data-drag') ? 'home-drag-over' : 'home-drag-column');
    };
    const stopOpening = () => {
      clearTimeout(opening?.timer);
      opening = null;
    };
    const move = (event) => {
      place(event.clientX, event.clientY);
      const found = targetAt(event.clientX, event.clientY);
      if (!found) {
        light(null);
        stopOpening();
        return;
      }
      light(found);
      // (A folder opens when it's the innermost under the pointer, whether or not it can take it.)
      const node = at(event.clientX, event.clientY)?.closest?.('[data-drop]');
      const target = node.dataset.drop;
      // Held over a folder (not itself), it opens, and the drag goes on.
      if (node.hasAttribute('data-drop-opens') && !(node.dataset.drag === `${dragged.kind}:${dragged.id}`)) {
        if (opening?.place !== target) {
          stopOpening();
          opening = { place: target, timer: setTimeout(() => {
            opening = null;
            open(target);
          }, OPENS_MS) };
        }
      } else stopOpening();
    };
    // The click that ends the press isn't a click on the row.
    const swallow = (event) => {
      event.preventDefault();
      event.stopPropagation();
    };
    const end = (dropped) => {
      stopOpening();
      light(null);
      copy.remove();
      item.el.classList.remove('home-drag-lifted');
      document.documentElement.classList.remove('home-drag-active');
      layer.classList.remove('home-drag-active');
      root.classList.remove('home-drag-active');
      removeEventListener('pointermove', move, true);
      removeEventListener('pointerup', up, true);
      removeEventListener('pointercancel', cancel, true);
      removeEventListener('keydown', key, true);
      setTimeout(() => removeEventListener('click', swallow, true));
      onEnd(dropped);
    };
    const up = (event) => {
      const found = targetAt(event.clientX, event.clientY);
      const can = Boolean(found?.can);
      end(can);
      if (can) drop(dragged, found.place);
    };
    const cancel = () => end(false);
    const key = (event) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      end(false);
    };
    addEventListener('pointermove', move, true);
    addEventListener('pointerup', up, true);
    addEventListener('pointercancel', cancel, true);
    addEventListener('keydown', key, true);
    addEventListener('click', swallow, true);
  }
}
