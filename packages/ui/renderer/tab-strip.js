// The top bar across a window: room for the traffic lights, back and forward (in the tab showing),
// the window's tabs, and the app's status at its end. Home is the first tab, pinned (the user's
// choice, 2026-11-26, back from a Home button, as in a browser, which took the tab showing home): an
// icon that can't be closed or moved, and the only tab showing home; each other tab shows a document
// (a schematic, a topic, a board…), by its name, with a button to close it. An AI working in a tab
// has its name in a pill at the tab's start, inside it, as Chrome marks a tab an AI controls (the
// user's choice, 2026-11-26); a chat's (SmartDesktop's) brings that chat forward when clicked, any
// other does nothing. The window has tabs rather than opening more windows (the user's choice; more
// windows are still allowed). The status pill opens the status panel (server-status.js) in the tab
// showing.
//
// The tab showing has a blue pill under it, centred on the line between the top bar and the page
// below, and pointing at a tab shows one under it too, in place of a tooltip (the user's choice). In
// the app that line is where the top bar's page ends and the tab's begins, so each draws its half
// (the tab's from `tabLines`, see main.js).
//
// Each tab has its document's icon (see main/icons.js) before its name: as tabs get
// narrow, the name gives way and the icon stays, so a tab can still be told apart (the user's
// choice). Its right-click menu changes the icon.
//
// A tab (not Home) is dragged to move it (the user's choice): along the top bar, into another
// window's, or out of them all to a window of its own. Its picture follows the pointer meanwhile, in
// a window of its own over everything (main/tab-drag.js), and the top bar it's over shows a line
// where it would go. Home stays first.
//
// The app draws it in the window's own page (tabs.html, see tabs.js), above the tabs' pages, from
// what the main process sends (`onTabs`: { tabs, back, forward, status }); the website's demo draws
// it in its page, from what its stand-in API sends. The same in every app (@smartdesktop/ui):
// SmartDoc's New renderer switch shows only when the state says where it stands (`reader`).
import { iconSvg } from '../main/icons.js';
import { shareStyle } from './shared-styles.js';

const HOME_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 10 9-7 9 7"/><path d="M5 9v11h14V9"/></svg>';
// A chat in SmartDesktop owning the tab: a speech bubble, a button beside its close button.
const CHAT_ICON = '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/></svg>';
const CLOSE_ICON = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const CLOSE_PANEL_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
const BACK_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M19 12H5"/><path d="m11 18-6-6 6-6"/></svg>';
const FORWARD_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>';

// The status panel's top (server-status.js; the panel is the tab's, below the top bar): drawn here
// over the bar's right as the panel slides in (the user's choice, 2026-11-28), its close button at
// its right and the status pill sliding along to its left end. `--status-width` is the panel's.
const STATUS_TOP = `
.status-top {
  position: fixed; z-index: 50; top: 0; right: 0; height: var(--top-bar-height, 44px);
  width: var(--status-width, 380px); background: var(--bg);
  box-shadow: -1px 0 0 rgba(0, 0, 0, 0.06), -8px 0 28px rgba(0, 0, 0, 0.12);
  transform: translateX(calc(100% + 28px)); visibility: hidden;
  transition: transform 0.2s ease, visibility 0s 0.2s; pointer-events: none;
}
.status-open .status-top { transform: none; visibility: visible; transition: transform 0.2s ease; }
.top-bar-end .server-pill { position: relative; z-index: 51; transition: transform 0.2s ease, background-color 0.3s ease, border-color 0.3s ease; }
.status-close {
  position: fixed; z-index: 51; top: calc((var(--top-bar-height, 44px) - 30px) / 2); right: 8px;
  width: 30px; height: 30px; display: grid; place-items: center; -webkit-app-region: no-drag;
  opacity: 0; visibility: hidden; transition: opacity 0.15s, visibility 0s 0.15s;
}
.status-open .status-close { opacity: 1; visibility: visible; transition: opacity 0.15s 0.08s; }
.status-resizing .status-top, .status-resizing .top-bar-end .server-pill { transition: none; }
@media (prefers-reduced-motion: reduce) {
  .status-top, .top-bar-end .server-pill, .status-close { transition: none; }
}
`;

export function createTabStrip({ el, api }) {
  shareStyle(STATUS_TOP);
  el.innerHTML = `
    <div class="history-nav" role="group" aria-label="History">
      <button class="icon-button" data-step="-1" type="button" aria-label="Back" title="Back" disabled>${BACK_ICON}</button>
      <button class="icon-button" data-step="1" type="button" aria-label="Forward" title="Forward" disabled>${FORWARD_ICON}</button>
    </div>
    <div class="tabs" role="tablist" aria-label="Tabs"></div>
    <div class="top-bar-end">
      <button class="reader-switch" type="button" role="switch" aria-checked="false" hidden title="Experimental: draw pages with SmartDoc’s own renderer instead of pdf.js">
        <span class="reader-switch-label">New renderer</span><span class="reader-switch-track" aria-hidden="true"><span class="reader-switch-knob"></span></span>
      </button>
      <button class="server-pill" type="button" aria-haspopup="dialog" aria-expanded="false">
        <span class="server-dot" aria-hidden="true"></span><span class="server-pill-labels"><span class="server-pill-label"></span></span>
      </button>
    </div>
    <div class="status-top" aria-hidden="true"></div>
    <button class="icon-button status-close" type="button" aria-label="Close" title="Close">${CLOSE_PANEL_ICON}</button>`;
  const back = el.querySelector('[data-step="-1"]');
  const forward = el.querySelector('[data-step="1"]');
  const tabsEl = el.querySelector('.tabs');
  const pill = el.querySelector('.server-pill');
  // The pills: under the tab showing (`active`), and under the tab pointed at (`hover`), each a box
  // in this page ({ left, width }) or null.
  const pills = { active: document.createElement('div'), hover: document.createElement('div') };
  for (const pill of Object.values(pills)) {
    pill.className = 'tab-hover-pill';
    pill.hidden = true;
    el.append(pill);
  }
  const lines = { active: null, hover: null };
  let sent = null;
  function showLines() {
    for (const [which, box] of Object.entries(lines)) {
      pills[which].hidden = !box;
      if (box) Object.assign(pills[which].style, { left: `${box.left}px`, width: `${box.width}px` });
    }
    const now = JSON.stringify(lines);
    if (now === sent) return;
    sent = now;
    api.tabLines?.({ ...lines });
  }
  const INSET = 10; // the pill's ends, in from the tab's
  const boxOf = (tab) => {
    if (!tab) return null;
    const r = tab.getBoundingClientRect();
    return { left: Math.round(r.left + INSET), width: Math.round(Math.max(12, r.width - 2 * INSET)) };
  };
  let pointed = null; // the tab pointed at
  let sentBoxes = null;
  const measure = () => {
    lines.active = boxOf(el.querySelector('.tab[aria-selected="true"]'));
    lines.hover = pointed?.isConnected && !press?.dragging ? boxOf(pointed) : null;
    showLines();
    sendBoxes();
  };
  // Where the tabs are, for where one dragged over this top bar would go (see main.js).
  const sendBoxes = () => {
    const boxes = [...tabsEl.querySelectorAll('.tab')].map((tab) => {
      const r = tab.getBoundingClientRect();
      return { id: tab.dataset.id, left: Math.round(r.left), width: Math.round(r.width) };
    });
    const now = JSON.stringify(boxes);
    if (now !== sentBoxes) {
      sentBoxes = now;
      api.tabBoxes?.(boxes);
    }
  };
  el.addEventListener('pointerover', (event) => {
    const tab = event.target.closest?.('.tab') ?? null;
    if (tab === pointed) return;
    pointed = tab;
    measure();
  });
  el.addEventListener('pointerleave', () => {
    pointed = null;
    measure();
  });
  addEventListener('resize', measure);

  // Dragging a tab: held and moved a little, it's picked up; the main process follows it from
  // there (points on the screen), and moves it where it's let go. The pointer is captured by the
  // row of tabs (which stays as the tabs are drawn again), so the drag goes on outside the window.
  let press = null; // { id, x, y, pointerId, dragging, point }
  let dragged = false; // a drag just ended: the click that follows isn't one
  const DRAG_START = 5;
  tabsEl.addEventListener('pointerdown', (event) => {
    const tab = event.target.closest('.tab');
    if (event.button !== 0 || !api.tabDragStart || !tab || tab.classList.contains('tab-home') || event.target.closest('button')) return;
    press = { id: tab.dataset.id, x: event.clientX, y: event.clientY, pointerId: event.pointerId, dragging: false, point: null };
  });
  tabsEl.addEventListener('pointermove', (event) => {
    if (!press || event.pointerId !== press.pointerId) return;
    if (!(event.buttons & 1)) return (press = null); // let go outside the tabs, before it was a drag
    press.point = { x: event.screenX, y: event.screenY };
    if (press.dragging) return api.tabDragMove(press.point);
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_START) return;
    const tab = tabsEl.querySelector(`.tab[data-id="${press.id}"]`);
    if (!tab) return (press = null);
    press.dragging = true;
    // Captured only once it's a drag, so a click still goes to the tab.
    tabsEl.setPointerCapture(event.pointerId);
    tabsEl.classList.add('dragging-tab');
    const r = tab.getBoundingClientRect();
    const drag = press;
    // It fades where it was once its picture has been taken.
    const fade = () => drag === press && tabsEl.querySelector(`.tab[data-id="${drag.id}"]`)?.classList.add('dragging');
    api.tabDragStart(press.id, {
      chip: { x: r.left, y: r.top, width: r.width, height: r.height },
      offset: { x: press.x - r.left, y: press.y - r.top },
      point: press.point,
    }).then(fade, fade);
    measure();
  });
  const letGo = (event) => {
    if (!press || event.pointerId !== press.pointerId) return;
    const { dragging, point } = press;
    press = null;
    if (tabsEl.hasPointerCapture(event.pointerId)) tabsEl.releasePointerCapture(event.pointerId);
    if (!dragging) return;
    dragged = true;
    setTimeout(() => (dragged = false));
    tabsEl.classList.remove('dragging-tab');
    for (const tab of tabsEl.querySelectorAll('.tab.dragging')) tab.classList.remove('dragging');
    api.tabDragEnd(event.type === 'pointerup' ? { x: event.screenX, y: event.screenY } : point);
    measure();
  };
  tabsEl.addEventListener('pointerup', letGo);
  tabsEl.addEventListener('pointercancel', letGo);
  tabsEl.addEventListener('lostpointercapture', letGo);
  tabsEl.addEventListener('click', (event) => {
    if (dragged) event.stopPropagation();
  }, true);

  // Where a tab dragged over this top bar would go: a line in the gap there. `index` is among the
  // tabs without the one dragged (it may be this window's); over the gap either side of it, it
  // stays where it is, and the line is on the side the pointer is.
  const dropLine = document.createElement('div');
  dropLine.className = 'tab-drop-line';
  dropLine.hidden = true;
  el.append(dropLine);
  api.onTabDrop?.((drop) => {
    dropLine.hidden = !drop;
    if (!drop) return;
    const all = [...tabsEl.querySelectorAll('.tab')];
    const others = all.filter((tab) => tab.dataset.id !== drop.id);
    const before = others[drop.index - 1];
    const after = others[drop.index];
    const self = all.find((tab) => tab.dataset.id === drop.id);
    const GAP = 3; // half the gap between tabs
    let x;
    const selfBox = self?.getBoundingClientRect();
    const between = self && all.indexOf(self) === all.indexOf(before) + 1;
    if (between) x = drop.x < selfBox.left + selfBox.width / 2 ? selfBox.left - GAP : selfBox.right + GAP;
    else if (after) x = after.getBoundingClientRect().left - GAP;
    else x = (before ?? all.at(-1)).getBoundingClientRect().right + GAP;
    const row = (after ?? before ?? self).getBoundingClientRect();
    const box = el.getBoundingClientRect();
    Object.assign(dropLine.style, { left: `${Math.round(x - box.left - 1.5)}px`, top: `${Math.round(row.top - box.top)}px`, height: `${Math.round(row.height)}px` });
  });
  for (const button of [back, forward]) button.addEventListener('click', () => api.historyStep?.(Number(button.dataset.step)));
  pill.addEventListener('click', () => api.showStatus?.());

  // The status panel's top: open, the pill moves to the panel's left end (8px in, as the close
  // button is from the right), and back to its place as it closes.
  const close = el.querySelector('.status-close');
  close.addEventListener('click', () => api.showStatus?.());
  let panel = { open: false, width: 0 };
  function placePanel() {
    const root = document.documentElement;
    root.classList.toggle('status-open', panel.open);
    root.classList.toggle('status-resizing', Boolean(panel.resizing));
    if (panel.width) root.style.setProperty('--status-width', `${panel.width}px`);
    pill.setAttribute('aria-expanded', String(panel.open));
    // Where it sits in the bar, without its slide (offsets leave transforms out, so a slide under
    // way doesn't count).
    let home = 0;
    for (let node = pill; node; node = node.offsetParent) home += node.offsetLeft;
    const shift = panel.open ? Math.min(0, Math.round(window.innerWidth - panel.width + 8 - home)) : 0;
    pill.style.transform = shift ? `translateX(${shift}px)` : '';
  }
  function showPanel(next) {
    panel = { open: Boolean(next?.open), width: Number(next?.width) || panel.width, resizing: Boolean(next?.resizing) };
    placePanel();
  }
  window.addEventListener('resize', () => panel.open && placePanel());

  // SmartDoc's switch between pdf.js and its own renderer (experimental; the user's choice, in the
  // top bar so it can be flipped at will): shown when the state says where it stands.
  const readerSwitch = el.querySelector('.reader-switch');
  let readerOn = false;
  readerSwitch.addEventListener('click', () => api.setExperimental?.('reader', !readerOn));

  // (While the status panel's handle is dragged, the state is only where the panel stands, `panelOnly`:
  // see tabs.js.)
  function render(state = {}) {
    if (state.panelOnly) return showPanel(state.panel);
    const { tabs = [], back: canBack = false, forward: canForward = false, status = null, reader, panel: shownPanel } = state;
    readerSwitch.hidden = typeof reader !== 'boolean';
    readerOn = reader === true;
    readerSwitch.setAttribute('aria-checked', String(readerOn));
    back.disabled = !canBack;
    forward.disabled = !canForward;
    tabsEl.replaceChildren(...tabs.map((tab) => {
      const node = document.createElement('div');
      node.className = `tab${tab.home ? ' tab-home' : ''}${tab.ai ? ' tab-ai' : ''}`;
      node.setAttribute('role', 'tab');
      node.setAttribute('aria-selected', String(tab.active));
      node.dataset.noTip = '';
      node.dataset.id = tab.id;
      if (press?.dragging && press.id === tab.id && tabsEl.querySelector('.tab.dragging')) node.classList.add('dragging');
      node.addEventListener('mousedown', (event) => {
        // The middle button closes it, as in a browser.
        if (event.button === 1 && !tab.home) {
          event.preventDefault();
          api.tabClose?.(tab.id);
        }
      });
      node.addEventListener('click', (event) => {
        if (!event.target.closest('.tab-close')) api.tabActivate?.(tab.id);
      });
      node.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        const r = node.getBoundingClientRect();
        api.tabMenu?.(tab.id, { left: Math.round(r.left), width: Math.round(r.width) });
      });
      if (tab.home) {
        node.innerHTML = HOME_ICON;
        node.setAttribute('aria-label', 'Home');
      } else {
        const icon = document.createElement('span');
        icon.className = 'tab-icon';
        icon.innerHTML = iconSvg(tab.icon, 15);
        node.append(icon);
        const title = document.createElement('span');
        title.className = 'tab-title';
        title.textContent = tab.title;
        const close = document.createElement('button');
        close.type = 'button';
        close.className = 'tab-close';
        close.innerHTML = CLOSE_ICON;
        close.setAttribute('aria-label', `Close ${tab.title}`);
        close.addEventListener('click', () => api.tabClose?.(tab.id));
        node.append(title);
        // A tab a chat owns, with no AI in it now, has a button beside its close button bringing that
        // chat forward in SmartDesktop, ready to type in (the user's choice); with its AI in it, the
        // pill before the tab does.
        if (tab.chat && !tab.ai) {
          const chat = document.createElement('button');
          chat.type = 'button';
          chat.className = 'tab-chat-button';
          chat.innerHTML = CHAT_ICON;
          chat.setAttribute('aria-label', `Show the chat “${tab.chat.title}”`);
          chat.addEventListener('click', () => api.tabChat?.(tab.id));
          node.append(chat);
        }
        node.append(close);
      }
      if (tab.ai) {
        const pill = document.createElement('button');
        pill.type = 'button';
        pill.className = `tab-ai-pill${tab.chat ? ' chat' : ''}`;
        pill.textContent = tab.ai;
        pill.dataset.noTip = '';
        pill.title = tab.chat ? `${tab.ai} is working in this tab: show the chat “${tab.chat.title}”` : `${tab.ai} is working in this tab`;
        pill.setAttribute('aria-label', pill.title);
        if (tab.chat) {
          pill.addEventListener('click', (event) => {
            event.stopPropagation();
            api.tabChat?.(tab.id);
          });
        }
        node.prepend(pill);
      }
      return node;
    }));
    // A tab with an agent's pill is wider by the pill (the user's choice, 2026-11-26: the pill took
    // its room from the tab's name), when there's room and when the tabs are squeezed alike.
    for (const pill of tabsEl.querySelectorAll('.tab-ai-pill')) {
      const room = Math.ceil(pill.getBoundingClientRect().width) + 2;
      pill.parentElement.style.flexBasis = `${200 + room}px`;
      pill.parentElement.style.minWidth = `${40 + room}px`;
    }
    // The tabs moved or changed: where they are now, at once (a window behind another may get no
    // animation frames, and a tab can be dragged into it meanwhile), and the pills follow.
    sendBoxes();
    requestAnimationFrame(() => {
      if (pointed && !pointed.isConnected) pointed = tabsEl.querySelector(`.tab[data-id="${pointed.dataset.id}"]`);
      measure();
    });
    if (status) {
      pill.dataset.state = status.state;
      pill.querySelector('.server-pill-label').textContent = status.label;
      pill.title = status.title;
      pill.setAttribute('aria-label', status.title);
    }
    if (shownPanel !== undefined) showPanel(shownPanel);
  }
  return { render };
}
