// The app's status, at the end of the top bar: a pill saying whether the app is ready to work with
// an AI (every app's: each gives its name, its id and what to ask Claude for): Ready (green) once its server is running, Get SmartDesktop (amber)
// while the app that runs the AI chat isn't installed, Starting… (amber) and Not running (red) for
// the server. The user wanted one status for the app, not the server's alone. Clicking it dulls the
// window with a mask (leaving the pill clear) and slides in a full-height panel from the right with
// the chat (SmartDesktop, which sets up the AI: whether it's connected, and getting it), the
// server's details and, folded away, how to connect another AI app by hand. The window's top bar
// draws the panel's top, the pill at its left and its close button at its right. Connect an AI in the menu opens it too. The panel's drag handle, at its left
// edge, resizes it, and closes it when dragged below the minimum width.

import { arrowKeysIn } from './menu-keys.js';

const PANEL_MIN = 300;
const PANEL_MAX_SHARE = 0.66;
const panelMax = () => Math.max(PANEL_MIN, window.innerWidth * PANEL_MAX_SHARE);

const copyIcon = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M9,18q-0.82,0-1.41-0.59T7,16V4Q7,3.17 7.59,2.59T9,2h9q0.82,0 1.41,0.59T20,4V16q0,0.82-0.59,1.41T18,18H9Zm0-2h9V4H9V16ZM5,22q-0.83,0-1.41-0.59T3,20V6H5V20H16v2H5Zm4-6V4V16Z"/></svg>';
const copiedIcon = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

// The pill's short label, and the server's state in the panel.
const LABELS = { starting: 'Starting…', running: 'Ready', setup: 'Get SmartDesktop', off: 'Not running' };
const STATES = { starting: 'Starting…', running: 'Running', off: 'Not running' };

// `name` is the app's ("SmartSpec"), `kind` the id its server answers /whoami with ("smartspec"),
// and `askFor` what to ask Claude for once it's connected ("design something in SmartSpec").
//
// `root`: where its markup is (the page, or a home module's shadow root in SmartDesktop's Home);
// `body`: what its classes go on (mcp-open…, the page's body, or the home's own element); `vars`:
// what its width goes on. `stop()` lets go of what it set up on the page.
export function createServerStatus({ api, name, kind, askFor, root = document, body = document.body, vars = document.documentElement }) {
  const byId = (id) => root.getElementById(id);
  const focused = () => root.activeElement ?? null;
  // (What was pressed, inside a shadow root too.)
  const pressed = (event) => event.composedPath?.()[0] ?? event.target;
  const listening = new AbortController();
  const { signal } = listening;
  // The pill's tooltip, saying what it's about.
  const TITLES = { starting: `${name} is starting`, setup: `${name}’s server is running, but SmartDesktop, which runs the AI chat, isn’t installed`, off: `${name}’s server isn’t running` };

  // Why the server isn't running, for the user: what's using its port, if that's it, and what to do.
  function offReason(status) {
    if (status.reason === 'port-in-use') {
      const { holder, port } = status;
      if (holder?.kind === kind) {
        const which = holder.development ? `A development copy of ${name}` : `Another copy of ${name}`;
        return `${which} is already open and running the server your AI connects to, so this one can’t run its own. Your AI works with that copy. Quit it and this one takes over by itself within a few seconds.`;
      }
      const who = holder?.kind === 'other' ? `Another app, ${holder.name},` : 'Another app on this Mac';
      return `${who} is using port ${port}, which ${name}’s server needs, so your AI can’t connect. Quit that app and ${name} starts its server by itself within a few seconds.`;
    }
    if (status.reason === 'error') return `The server couldn’t start: ${status.message}`;
    return 'The server couldn’t start.';
  }

  // Where Claude Desktop stands (see connect.js), and the button for it, if any.
  const CLAUDE_DESKTOP = {
    'not-installed': { text: `Claude Desktop isn’t on this Mac. Once it is, come back here to add ${name} to it.` },
    'not-added': { text: `${name} can add itself to Claude Desktop for you.`, button: 'Add to Claude Desktop' },
    added: { text: `${name} is in Claude Desktop. If Claude Desktop was open, quit it and open it again to connect, then ask Claude to ${askFor}.` },
    different: { text: `Claude Desktop has ${name} set up from before (perhaps from where the app used to be).`, button: 'Update Claude Desktop' },
    unreadable: { text: `Claude Desktop’s settings file isn’t in a form ${name} can safely change. Add ${name} yourself, below.` },
  };

  const pill = byId('server-pill');
  const label = byId('server-pill-label');
  const mask = byId('mcp-mask');
  const card = byId('mcp-card');
  const stateEl = byId('server-state');
  const urlEl = byId('server-url');
  const off = byId('server-off');
  const offText = byId('server-off-text');
  const retry = byId('server-retry');
  const aiLabel = byId('server-pill-ai');
  const release = byId('ai-release');
  const releaseText = byId('ai-release-text');
  let status = { state: 'starting' };
  let aiName = null;
  let desktop = 'off'; // where SmartDesktop stands: 'connected', 'starting', 'off' or 'missing'

  // The app's state: the server's, and once it's running, whether SmartDesktop is there for the chat.
  const appState = () => {
    if (status.state !== 'running') return status.state;
    return desktop === 'missing' ? 'setup' : 'running';
  };

  function render() {
    const state = appState();
    pill.dataset.state = state;
    stateEl.textContent = STATES[status.state];
    label.textContent = LABELS[state];
    const base = status.state === 'off' && status.reason === 'port-in-use'
      ? (status.holder?.kind === kind ? `Another copy of ${name} is running the server` : `${name}’s server port is in use by another app`)
      : state === 'running' ? `${name} is ready to work with your AI` : TITLES[state];
    const title = aiName ? `${base}. ${aiName} works in this window.` : base;
    pill.title = title;
    pill.setAttribute('aria-label', title);
    urlEl.textContent = status.url ?? '—';
    off.hidden = status.state !== 'off';
    if (status.state === 'off') offText.textContent = offReason(status);
    showDesktop();
  }

  async function showSetups() {
    for (const code of card.querySelectorAll('[data-setup]')) code.textContent = await api.mcpSetup(code.dataset.setup);
  }

  const desktopState = byId('claude-desktop-state');
  const addButton = byId('add-to-claude-desktop');
  const extensionNote = byId('claude-extension-note');
  function showClaudeDesktop(desktop) {
    const shown = CLAUDE_DESKTOP[desktop.state];
    desktopState.textContent = shown.text;
    addButton.hidden = !shown.button;
    addButton.textContent = shown.button ?? '';
    if (extensionNote) extensionNote.hidden = !desktop.extension;
  }
  const refreshClaudeDesktop = () => api.claudeDesktopStatus().then(showClaudeDesktop);
  addButton.addEventListener('click', async () => {
    addButton.disabled = true;
    try {
      showClaudeDesktop(await api.addToClaudeDesktop());
    } catch (error) {
      desktopState.textContent = error.message;
    } finally {
      addButton.disabled = false;
    }
  });

  // The chat: SmartDesktop, an app of its own, which runs the AI chat for every app and sets up the
  // AI. Where it stands, and the one thing to do next: open the chat (which starts it),
  // or get it.
  const chatAppState = byId('desktop-state');
  const chatAppAction = byId('desktop-action');
  const DESKTOP = {
    connected: { text: 'Connected. Open the chat with Window › Show the Chat (⇧⌘C), or from SmartDesktop’s icon in the Dock.' },
    starting: { text: 'Starting…' },
    off: { text: 'Not running. It starts when you open the chat.', button: 'Open the Chat', run: () => api.chatToggle() },
    missing: { text: `Not installed. SmartDesktop runs the AI chat for ${name} and the other apps: download it, then open the chat.`, button: 'Get SmartDesktop', run: () => api.getDesktop() },
  };
  function showDesktop() {
    const shown = DESKTOP[desktop] ?? DESKTOP.off;
    chatAppState.textContent = shown.text;
    chatAppAction.hidden = !shown.button;
    chatAppAction.textContent = shown.button ?? '';
  }
  chatAppAction.addEventListener('click', () => DESKTOP[desktop]?.run?.());
  const setDesktop = (next) => {
    desktop = next ?? 'off';
    render();
  };
  api.desktopStatus?.().then(setDesktop).catch(() => {});
  api.onDesktopStatus?.(setDesktop);

  // The window's top bar draws the panel's top (the user's choice, 2026-11-28): the status pill
  // slides to its left end and its close button is at the right, so the top bar is told where the
  // panel stands (`statusPanel`, kept for the tab by tabs.js, given to the top bar with its tabs).
  // While its handle is dragged, at most once a frame, and `resizing`, so nothing glides.
  let told = null;
  let telling = 0;
  function tell({ resizing = false } = {}) {
    const open = isOpen() && !body.classList.contains('mcp-closing');
    told = { open, width: Math.round(card.getBoundingClientRect().width), resizing };
    if (!resizing) {
      cancelAnimationFrame(telling);
      telling = 0;
      api.statusPanel?.(told).catch(() => {});
    } else if (!telling) {
      telling = requestAnimationFrame(() => {
        telling = 0;
        api.statusPanel?.(told).catch(() => {});
      });
    }
  }
  // The panel takes the focus itself (its close button is the top bar's, in another page).
  card.tabIndex = -1;
  function setOpen(open) {
    if (open) refreshClaudeDesktop();
    const wasIn = card.contains(focused());
    body.classList.toggle('mcp-open', open);
    card.inert = !open;
    pill.setAttribute('aria-expanded', String(open));
    tell();
    // The focus goes into the panel as it opens, and back to the pill as it closes.
    if (open) card.focus({ preventScroll: true });
    else if (wasIn) pill.focus();
  }
  const isOpen = () => body.classList.contains('mcp-open');

  // While the panel is open, Tab goes round its controls only, until Escape or Close closes it.
  const FOCUSABLE = 'button, select, textarea, input, a[href], [tabindex]:not([tabindex="-1"])';
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Tab' || !isOpen() || !card.isConnected) return;
    const stops = [...card.querySelectorAll(FOCUSABLE)].filter((el) => !el.disabled && el.checkVisibility({ visibilityProperty: true }));
    if (!stops.length) return;
    const at = stops.indexOf(focused());
    const next = at < 0 ? (e.shiftKey ? stops.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
    e.preventDefault();
    stops[next].focus();
  }, { signal });

  pill.addEventListener('click', () => setOpen(!isOpen()));

  const handle = byId('mcp-resizer');
  const setWidth = (w) => vars.style.setProperty('--mcp-width', `${Math.round(w)}px`);
  handle.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startWidth = card.getBoundingClientRect().width;
    body.classList.add('mcp-resizing');
    let closing = false;
    let width = startWidth;
    const onMove = (m) => {
      const raw = startWidth - (m.clientX - startX); // its edge is on the left, the panel on the right
      closing = raw < PANEL_MIN;
      body.classList.toggle('mcp-closing', closing);
      width = Math.min(panelMax(), Math.max(0, raw));
      setWidth(width);
      tell({ resizing: !closing });
    };
    // Ends on release, or whenever the handle loses the pointer, so a drag is never left half-done.
    let ended = false;
    const onUp = () => {
      if (ended) return;
      ended = true;
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      handle.removeEventListener('lostpointercapture', onUp);
      body.classList.remove('mcp-resizing');
      if (closing) {
        // It slides out from where it was let go, then opens again at its width before this drag.
        setOpen(false);
        setTimeout(() => setWidth(startWidth), 200);
      }
      body.classList.remove('mcp-closing');
      if (!closing) tell();
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
    handle.addEventListener('lostpointercapture', onUp);
  });
  mask.addEventListener('click', () => setOpen(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) {
      setOpen(false);
      pill.focus();
    }
  }, { signal });

  // The AI app to set up: its button opens a menu of the apps; choosing one shows its setup steps.
  const appButton = byId('app-picker-button');
  const appLabel = byId('app-picker-label');
  const appMenu = byId('app-picker-menu');
  const appOptions = [...appMenu.querySelectorAll('[data-app]')];
  const setAppMenuOpen = (open) => {
    appMenu.hidden = !open;
    appButton.setAttribute('aria-expanded', String(open));
  };
  appButton.addEventListener('click', () => setAppMenuOpen(appMenu.hidden));
  // Up or Down on the button opens the menu on the app chosen.
  appButton.addEventListener('keydown', (e) => {
    if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || !appMenu.hidden) return;
    e.preventDefault();
    setAppMenuOpen(true);
    appOptions.find((o) => o.getAttribute('aria-checked') === 'true')?.focus();
  });
  for (const option of appOptions) {
    option.addEventListener('click', () => {
      for (const o of appOptions) {
        o.setAttribute('aria-checked', String(o === option));
        byId(`setup-${o.dataset.app}`).hidden = o !== option;
      }
      appLabel.textContent = option.textContent;
      setAppMenuOpen(false);
      appButton.focus();
    });
  }
  document.addEventListener('pointerdown', (e) => {
    if (!appMenu.hidden && !appMenu.contains(pressed(e)) && !appButton.contains(pressed(e))) setAppMenuOpen(false);
  }, { signal });
  arrowKeysIn(appMenu);
  appMenu.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation(); // closes just the menu, not the panel
      setAppMenuOpen(false);
      appButton.focus();
    }
  });

  // Copy buttons sit in each code block's corner; a tick shows briefly once copied.
  for (const button of card.querySelectorAll('.code-copy')) {
    const title = button.title;
    let timer = 0;
    button.innerHTML = copyIcon;
    button.addEventListener('click', async () => {
      await api.copyMcpSetup(button.dataset.target);
      button.innerHTML = copiedIcon;
      button.title = 'Copied';
      clearTimeout(timer);
      timer = setTimeout(() => {
        button.innerHTML = copyIcon;
        button.title = title;
      }, 1500);
    });
  }

  api.onMcpStatus((next) => {
    status = next;
    render();
  });
  // Asked for at once too: a status sent before this window was listening (a reload, say) would
  // otherwise leave it saying Starting… for good.
  api.mcpStatus?.().then((next) => {
    status = next;
    render();
  });
  retry.addEventListener('click', async () => {
    retry.disabled = true;
    try {
      status = await api.retryMcp();
      render();
    } finally {
      retry.disabled = false;
    }
  });
  api.onShowConnect(() => setOpen(true));
  // The status pill in the top bar (tab-strip.js) opens and closes it.
  api.onToggleStatus?.(() => setOpen(!isOpen()));
  // The panel's width follows the window's (at most a share of it).
  window.addEventListener('resize', () => isOpen() && tell(), { signal });
  byId('ai-release-button').addEventListener('click', () => api.releaseAiControl());
  render();
  showSetups();
  tell(); // (closed: a page loaded again had none open)

  return {
    stop: () => {
      listening.abort();
      cancelAnimationFrame(telling);
      // (Taken away open, a home swapped for another's, say: the top bar's part of it closes too.)
      if (told?.open) api.statusPanel?.({ open: false, width: 0, resizing: false }).catch(() => {});
    },
    // The AI working in this window, or null: said in the server panel (with a way to release the
    // window). The pill itself only ever shows the server's status; it no longer takes turns with
    // "Controlled by …", which the user found unneeded now the AI works in the chat.
    setAiControl(name) {
      aiName = name;
      aiLabel.hidden = true;
      release.hidden = !name;
      releaseText.textContent = name ? `${name} works in this window.` : '';
      render();
    },
  };
}
