// The panel a card opens in, floating over the window, the family's (SmartDoc's, from its
// margin-review.js, shared 2026-12-09 so SmartSpec's threads are the same card, the user's choice):
// free of the page (it doesn't scroll or zoom with it), moved by its head, resized from its edges and
// corners as a window is, its size and place kept on this Mac. Its head: the card's kind, its status,
// anything the app adds (SmartDoc's ‹ 2 of 3 ›) and its close button, which minimises a thread to its
// card (–: the conversation's kept) and closes anything else (×); a title under them unless it's a
// chat. Then what it says, scrolling, and its foot (a thread's box to write in, a finding's decision).
//
// Drawn again (a reply come in, a choice made), it keeps what's being typed and where it was
// scrolled, unless the user was at its end or something new was said: then the latest message.
// Where it opens is the app's to say (`place`), the first time and whenever it opens another card;
// after that it stays where it is, kept in view as it grows, unless the user moved it.

import { shareStyle } from './shared-styles.js';

const CSS = `
.margin-opened { position: fixed; z-index: 35; display: flex; flex-direction: column; width: min(380px, calc(100vw - 16px)); max-height: min(70vh, 620px); border: 1px solid var(--border); border-radius: 12px; background: var(--bg); color: var(--text); box-shadow: 0 4px 12px rgb(0 0 0 / 0.12), 0 16px 40px rgb(0 0 0 / 0.22); overflow: visible; }
.margin-opened[hidden] { display: none; }
.margin-opened-head { display: grid; gap: 2px; padding: 10px 12px 10px; border-bottom: 1px solid var(--border); border-top: 3px solid var(--item-color, var(--accent)); border-radius: 11px 11px 0 0; cursor: grab; }
.margin-opened.moving, .margin-opened.moving .margin-opened-head { cursor: grabbing; user-select: none; }
.margin-opened-top { display: flex; align-items: center; gap: 8px; min-width: 0; }
.margin-opened-top .margin-kind { flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.margin-opened-top .margin-status { color: var(--muted); font-size: 12px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.margin-opened .margin-kind { font-size: 10.5px; font-weight: 700; letter-spacing: 0.05em; text-transform: uppercase; color: light-dark(var(--item-kind-color, var(--item-color, var(--accent))), color-mix(in srgb, var(--item-kind-color, var(--item-color, var(--accent))) 62%, white)); }
.margin-opened-title { font-size: 15px; font-weight: 600; line-height: 1.35; user-select: text; }
.margin-close { display: grid; place-items: center; width: 26px; height: 26px; margin-right: -6px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font: inherit; font-size: 16px; cursor: pointer; }
.margin-close:hover { background: var(--button-hover); color: var(--text); }
.thread-head-buttons { flex: none; display: flex; align-items: center; gap: 2px; margin-right: -6px; }
.margin-opened-top .comment-done { flex: none; display: grid; place-items: center; width: 26px; height: 26px; margin: 0; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--muted); cursor: pointer; opacity: 1; }
.margin-opened-top .comment-done:hover { background: var(--button-hover); color: var(--text); }
.margin-opened-top .comment-done[aria-pressed="true"] { color: var(--accent); }
.margin-opened-top .thread-delete { flex: none; display: grid; place-items: center; width: 26px; height: 26px; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--muted); cursor: pointer; }
.margin-opened-top .thread-delete:hover { background: var(--button-hover); color: var(--del-text, #d64545); }
.margin-opened-body { flex: 1; min-height: 0; padding: 12px; overflow-y: auto; overscroll-behavior: contain; }
.margin-opened-body::-webkit-scrollbar-thumb { border-radius: 0; }
.margin-opened-foot { display: flex; flex-wrap: wrap; justify-content: flex-end; align-items: center; gap: 8px; padding: 10px 12px; border-top: 1px solid var(--border); }
.margin-opened.chat { max-height: min(60vh, 460px); }
.margin-opened.chat .margin-opened-body { display: flex; flex-direction: column; gap: 8px; padding-bottom: 18px; -webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - 26px), transparent); mask-image: linear-gradient(to bottom, #000 calc(100% - 26px), transparent); }
.margin-opened.chat .margin-opened-foot { border-top: 0; padding: 0 10px 10px; }
.margin-opened.chat .margin-opened-foot > .item-thread-compose { flex: 1 0 100%; }
.margin-opened.sized, .margin-opened.chat.sized { max-height: none; }
.margin-opened.resizing { user-select: none; }
.panel-grip { position: absolute; z-index: 2; }
.panel-grip-n, .panel-grip-s { left: 12px; right: 12px; height: 11px; cursor: ns-resize; }
.panel-grip-n { top: -6px; }
.panel-grip-s { bottom: -6px; }
.panel-grip-e, .panel-grip-w { top: 12px; bottom: 12px; width: 11px; cursor: ew-resize; }
.panel-grip-e { right: -6px; }
.panel-grip-w { left: -6px; }
.panel-grip-ne, .panel-grip-nw, .panel-grip-se, .panel-grip-sw { width: 22px; height: 22px; }
.panel-grip-ne { top: -8px; right: -8px; cursor: nesw-resize; }
.panel-grip-sw { bottom: -8px; left: -8px; cursor: nesw-resize; }
.panel-grip-nw { top: -8px; left: -8px; cursor: nwse-resize; }
.panel-grip-se { bottom: -8px; right: -8px; cursor: nwse-resize; }
.panel-grip::after { content: ''; position: absolute; opacity: 0; pointer-events: none; transition: opacity 0.12s; filter: drop-shadow(0 0 3px color-mix(in srgb, var(--accent) 70%, transparent)); }
.panel-grip:hover::after { opacity: 1; transition: opacity 0.15s 0.35s; }
.panel-grip.active::after { opacity: 1; transition: none; }
.margin-opened:has(> .panel-grip-n:hover) :is(.panel-grip-nw, .panel-grip-ne)::after,
.margin-opened:has(> .panel-grip-s:hover) :is(.panel-grip-sw, .panel-grip-se)::after,
.margin-opened:has(> .panel-grip-e:hover) :is(.panel-grip-ne, .panel-grip-se)::after,
.margin-opened:has(> .panel-grip-w:hover) :is(.panel-grip-nw, .panel-grip-sw)::after { opacity: 1; transition: opacity 0.15s 0.35s; }
.margin-opened:has(> .panel-grip-n.active) :is(.panel-grip-nw, .panel-grip-ne)::after,
.margin-opened:has(> .panel-grip-s.active) :is(.panel-grip-sw, .panel-grip-se)::after,
.margin-opened:has(> .panel-grip-e.active) :is(.panel-grip-ne, .panel-grip-se)::after,
.margin-opened:has(> .panel-grip-w.active) :is(.panel-grip-nw, .panel-grip-sw)::after { opacity: 1; transition: none; }
.panel-grip-n::after, .panel-grip-s::after { left: -2px; right: -2px; height: 3px; border-radius: 2px; background: var(--accent); }
.panel-grip-n::after { top: 4px; }
.panel-grip-s::after { bottom: 4px; }
.panel-grip-e::after, .panel-grip-w::after { top: -2px; bottom: -2px; width: 3px; border-radius: 2px; background: var(--accent); }
.panel-grip-e::after { right: 4px; }
.panel-grip-w::after { left: 4px; }
.panel-grip-ne::after, .panel-grip-nw::after, .panel-grip-se::after, .panel-grip-sw::after { width: 22px; height: 22px; border: 0 solid var(--accent); box-sizing: border-box; }
.panel-grip-nw::after { top: 6px; left: 6px; border-top-width: 3px; border-left-width: 3px; border-top-left-radius: 13px; }
.panel-grip-ne::after { top: 6px; right: 6px; border-top-width: 3px; border-right-width: 3px; border-top-right-radius: 13px; }
.panel-grip-sw::after { bottom: 6px; left: 6px; border-bottom-width: 3px; border-left-width: 3px; border-bottom-left-radius: 13px; }
.panel-grip-se::after { bottom: 6px; right: 6px; border-bottom-width: 3px; border-right-width: 3px; border-bottom-right-radius: 13px; }
`;

const MIN_W = 300;
const MIN_H = 200;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// `layer`: what it's shown over (its document's body takes it). `key`: where its size and place are
// kept (`<key>-size`, `<key>-place-l` and `-r`, one place for the cards on each side). `floor()`: how
// far down it may go while kept wholly in view (above a bottom bar). `onChange()`: it moved, was
// resized or shown, for what's under it to make room. `onMenu(event)`: its right-click menu.
export function createThreadPanel({ layer = document.body, key = 'opened-card', floor = null, onChange = () => {}, onMenu = null } = {}) {
  shareStyle(CSS);
  const doc = layer.ownerDocument;
  const panel = el('div', 'margin-opened');
  panel.setAttribute('role', 'dialog');
  panel.hidden = true;
  doc.body.append(panel);
  let side = 'l';
  let shownId = null;
  let saidCount = 0;
  const state = { dragged: false };

  const ceiling = () => doc.querySelector('.top-bar')?.getBoundingClientRect().bottom ?? 0;
  const view = () => doc.documentElement;
  const placeKey = () => `${key}-place-${side}`;
  const sizeKey = `${key}-size`;
  function keepPlace() {
    try {
      localStorage.setItem(placeKey(), JSON.stringify({ left: panel.offsetLeft, top: panel.offsetTop }));
    } catch {}
  }
  function keptPlace() {
    try {
      const place = JSON.parse(localStorage.getItem(placeKey()));
      return Number.isFinite(place?.left) && Number.isFinite(place?.top) ? place : null;
    } catch {
      return null;
    }
  }
  function keptSize() {
    try {
      const size = JSON.parse(localStorage.getItem(sizeKey));
      return size?.width > 0 && size?.height > 0 ? size : null;
    } catch {
      return null;
    }
  }

  // Inside the window, below its top bar. `whole`: all of it in view, above the floor (as it opens,
  // and as what's in it grows); dragged, it can go lower, part of it in view.
  function place(left, top, { whole = false } = {}) {
    const bottom = whole && floor ? floor() : view().clientHeight;
    const w = panel.offsetWidth;
    const h = panel.offsetHeight;
    panel.style.left = `${Math.round(Math.max(8, Math.min(view().clientWidth - w - 8, left)))}px`;
    panel.style.top = `${Math.round(Math.max(ceiling() + 8, Math.min(bottom - (whole ? h : Math.min(h, 120)) - 8, top)))}px`;
  }

  // Dragged by its head (not its buttons), anywhere in the window; where it's left is kept.
  panel.addEventListener('pointerdown', (event) => {
    const head = event.target.closest('.margin-opened-head');
    if (!head || event.target.closest('button') || event.button !== 0) return;
    event.preventDefault();
    const at = panel.getBoundingClientRect();
    const from = { x: event.clientX - at.left, y: event.clientY - at.top };
    head.setPointerCapture(event.pointerId);
    panel.classList.add('moving');
    const move = (m) => {
      state.dragged = true; // where the user puts it is theirs till it opens another card
      place(m.clientX - from.x, m.clientY - from.y);
      onChange();
    };
    const end = () => {
      head.removeEventListener('pointermove', move);
      head.removeEventListener('lostpointercapture', end);
      panel.classList.remove('moving');
      onChange();
      keepPlace();
    };
    head.addEventListener('pointermove', move);
    head.addEventListener('lostpointercapture', end);
  });
  if (onMenu) {
    panel.addEventListener('contextmenu', (event) => {
      if (event.target.closest('input, textarea') || !doc.getSelection().isCollapsed) return;
      onMenu(event);
    });
  }
  // The window resized: still wholly in it.
  doc.defaultView.addEventListener('resize', () => {
    if (!panel.hidden) place(panel.offsetLeft, panel.offsetTop);
    onChange();
  });

  function applySize() {
    const size = keptSize();
    if (!size) return;
    panel.style.width = `${Math.min(size.width, view().clientWidth - 16)}px`;
    panel.style.height = `${Math.min(size.height, view().clientHeight - 16)}px`;
    panel.classList.add('sized');
  }
  // Resized from its edges and corners, as a window is; its size kept for every card.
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
        panel.classList.add('resizing', 'sized');
        grip.classList.add('active');
        const move = (m) => {
          const dx = m.clientX - start.x;
          const dy = m.clientY - start.y;
          let { left, top, width, height } = start.box;
          if (edge.includes('e')) width = Math.max(MIN_W, Math.min(view().clientWidth - left - 8, width + dx));
          if (edge.includes('s')) height = Math.max(MIN_H, Math.min(view().clientHeight - top - 8, height + dy));
          if (edge.includes('w')) {
            const w = Math.max(MIN_W, Math.min(start.box.right - 8, width - dx));
            left = start.box.right - w;
            width = w;
          }
          if (edge.includes('n')) {
            const h = Math.max(MIN_H, Math.min(start.box.bottom - ceiling() - 8, height - dy));
            top = start.box.bottom - h;
            height = h;
          }
          Object.assign(panel.style, { left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, width: `${Math.round(width)}px`, height: `${Math.round(height)}px` });
          onChange();
        };
        const end = () => {
          grip.removeEventListener('pointermove', move);
          grip.removeEventListener('lostpointercapture', end);
          panel.classList.remove('resizing');
          grip.classList.remove('active');
          try {
            localStorage.setItem(sizeKey, JSON.stringify({ width: panel.offsetWidth, height: panel.offsetHeight }));
          } catch {}
          keepPlace();
          onChange();
        };
        grip.addEventListener('pointermove', move);
        grip.addEventListener('lostpointercapture', end);
      });
      // Double-clicking an edge goes back to the panel's own size.
      grip.addEventListener('dblclick', () => {
        try {
          localStorage.removeItem(sizeKey);
        } catch {}
        panel.style.width = '';
        panel.style.height = '';
        panel.classList.remove('sized');
        onChange();
      });
      panel.append(grip);
    }
  }

  // Shows a card: `id` (the same id drawn again keeps its place and scroll), `color` and `kindColor`
  // (its edge and kind), `kind`, `status`, `title` (none for a chat), `extra` (a node before its close
  // button), `chat` (drawn as a conversation), `minimise` (a thread: minimised, not closed; as `chat`
  // unless said), `onClose`, `body` and `foot` (nodes), `side`
  // ('l' or 'r', which kept place it takes), `place(width)`: where to open it ({ left, top }) when
  // there's no kept place; `again`: whether it's the same card drawn again (by default, the same id
  // still showing), for an app that carries a card on under another id (SmartDoc's question becoming
  // its comment, the panel staying where it is).
  function show({ id, color = null, kindColor = null, kind = '', status = '', title = '', extra = null, chat = false, minimise = chat, onClose, body = [], foot = [], side: onSide = 'l', place: where = null, again: same = null, label = null }) {
    const again = same ?? (shownId === id && !panel.hidden);
    // What's being typed in it is kept as it's drawn again.
    const typing = panel.contains(doc.activeElement) && doc.activeElement.matches('input, textarea') ? doc.activeElement : null;
    const kept = typing && { className: typing.className, value: typing.value, start: typing.selectionStart, end: typing.selectionEnd };
    const before = again ? panel.querySelector('.margin-opened-body') : null;
    const scrolled = before?.scrollTop ?? 0;
    const atEnd = !before || before.scrollTop + before.clientHeight >= before.scrollHeight - 4;

    panel.style.setProperty('--item-color', color ?? 'var(--accent)');
    panel.style.setProperty('--item-kind-color', kindColor ?? color ?? 'var(--accent)');
    panel.setAttribute('aria-label', label ?? title ?? kind);
    panel.classList.toggle('chat', chat);
    // No title over it (the user's choice, 2026-12-09): it's moved by dragging, as a window is.
    const head = el('div', 'margin-opened-head');
    const close = el('button', 'margin-close', minimise ? '–' : '×');
    close.type = 'button';
    close.title = minimise ? 'Minimise' : 'Close';
    close.setAttribute('aria-label', close.title);
    close.addEventListener('click', () => onClose?.());
    const top = el('div', 'margin-opened-top');
    top.append(el('span', 'margin-kind', kind), el('span', 'margin-status', status));
    if (extra) top.append(extra);
    top.append(close);
    head.append(top);
    if (title && !chat) head.append(el('div', 'margin-opened-title', title));
    const bodyEl = el('div', 'margin-opened-body');
    bodyEl.append(...body.filter(Boolean));
    const footEl = el('div', 'margin-opened-foot');
    footEl.append(...foot.filter(Boolean));
    // Only messages count as something said: a line saying a choice was made isn't news.
    const said = bodyEl.querySelectorAll('.item-thread-message:not(.finding-message)').length;
    const grew = said > saidCount;
    saidCount = said;
    panel.replaceChildren(head, bodyEl);
    if (footEl.childElementCount) panel.append(footEl);
    addResizers();
    panel.hidden = false;
    // Opened, or a new message come in: at the top of the latest message, to start reading it; at
    // its end already and drawn again with nothing new, it stays at the end.
    const latest = [...bodyEl.querySelectorAll('.item-thread-message')].at(-1);
    const toLatest = () => (latest ? Math.max(0, bodyEl.scrollTop + latest.getBoundingClientRect().top - bodyEl.getBoundingClientRect().top - 8) : bodyEl.scrollHeight);
    if (!chat) bodyEl.scrollTop = scrolled;
    else if (!again || grew) bodyEl.scrollTop = toLatest();
    else bodyEl.scrollTop = atEnd ? bodyEl.scrollHeight : scrolled;
    const whole = { whole: true };
    if (!again) {
      shownId = id;
      state.dragged = false;
      side = onSide === 'r' ? 'r' : 'l';
      const kept = keptPlace();
      const asked = !kept && where?.(panel.offsetWidth);
      if (kept) place(kept.left, kept.top, whole);
      else if (asked) place(asked.left, asked.top, whole);
      else place((view().clientWidth - panel.offsetWidth) / 2, 120, whole);
    } else if (!state.dragged && !panel.classList.contains('moving')) {
      // What's in it grew: still all in view.
      place(panel.offsetLeft, panel.offsetTop, whole);
    }
    if (kept) {
      const field = panel.querySelector(`.${kept.className.split(' ')[0]}`);
      if (field) {
        field.value = kept.value;
        field.dispatchEvent(new Event('input'));
        field.focus();
        field.setSelectionRange(kept.start, kept.end);
      }
    }
    onChange();
    return { head, body: bodyEl, foot: footEl };
  }

  function hide() {
    panel.hidden = true;
    shownId = null;
    onChange();
  }

  return {
    el: panel,
    show,
    hide,
    place,
    get shown() {
      return panel.hidden ? null : shownId;
    },
    get dragged() {
      return state.dragged;
    },
  };
}
