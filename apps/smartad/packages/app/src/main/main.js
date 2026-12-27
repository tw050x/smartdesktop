import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, shell } from 'electron';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDesktop } from './desktop.js';
import { guessIcon, isIcon } from '@smartdesktop/ui/main/icons.js';
import { startScrollPhases } from '@smartdesktop/ui/main/scroll-phase.js';
import { createItemIcons } from './item-icons.js';
import { holderId, tabToReturnTo } from '@smartdesktop/ui/main/session-tabs.js';
import { createTabs } from '@smartdesktop/ui/main/tabs.js';
import { API } from './api.js';
import { createConnect } from './connect.js';
import { MCP_PORT, portHolder, startMcpServer } from './mcp-server.js';
import { clientLabel, createSessions } from './sessions.js';
import { buildMenu } from './menu.js';
import { createFamily, familyFolder } from '@smartdesktop/ui/main/family.js';
import * as folders from '@smartdesktop/ui/main/folders.js';
import { createStore } from './store.js';
import { PICTURES } from './mcp-tools.js';
import { checkAd as checkAdSizes, summarize, validateAd } from './ad-model.js';
import { createUpdates } from './updates.js';
import { WaitRefused, createWaits } from './waits.js';

const dirname = path.dirname(fileURLToPath(import.meta.url));
const SWEEP_MS = 15 * 1000;
const TOP_BAR_HEIGHT = 44;
// Height of the area macOS reserves for the traffic lights (the circles sit centred in it).
const TRAFFIC_LIGHTS_HEIGHT = 16;

// A development copy keeps its data in a folder of its own, SmartAd Dev (and its MCP server on a
// port of its own, see mcp-server.js), so it never reads or overwrites the installed app's data,
// and the two can run side by side: the app allows one copy per data folder. Automated tests
// point it at a separate folder again (SMARTAD_USER_DATA) and port (SMARTAD_PORT), so a test
// copy can run beside both. Set before the app is ready so Chromium's own storage moves too. The
// packaged app ignores both.
if (!app.isPackaged) {
  app.setPath('userData', process.env.SMARTAD_USER_DATA ? path.resolve(process.env.SMARTAD_USER_DATA) : path.join(app.getPath('appData'), 'SmartAd Dev'));
}

// One copy of the app runs at a time (per data folder). Every AI app connects to it, and opening
// it again just brings its window forward.
if (!app.requestSingleInstanceLock()) app.exit(0);
// A tab in SmartDesktop's window has no window of its own here: opened again then, the app does
// as when it's activated (its tabs brought forward there, or a window of its own).
app.on('second-instance', () => {
  if (!app.isReady()) return;
  const own = lastFocused?.win;
  if (!own || own.isDestroyed()) return app.emit('activate');
  if (own.isMinimized()) own.restore();
  own.focus();
});

// The window's name, which Mission Control shows over it: a development copy says so, so it can be
// told from the installed app when both are open. The page's own title doesn't replace it.
const WINDOW_TITLE = app.isPackaged ? 'SmartAd' : 'SmartAd Development';

const windows = new Map(); // a tab's webContents id → its tab: { id, host, home, view, contents, win, ready, session, untouched, where, name }
let lastFocused = null;
let mcp = null; // { url, token } once the MCP server is listening
let mcpStarting = true;
let mcpProblem = null; // why it isn't running: { reason: 'port-in-use', port, holder } or { reason: 'error', message }
let lastMcpStatus = null;
let mcpRetry = null;
const MCP_RETRY_MS = 5000; // while the port is taken, how often to try again, so it starts once it's free
// The ads. Their content is checked before it's proposed: ad-model.js's check goes in `validate`
// once it's written (it's let through as it is until then).
const store = createStore(app.getPath('userData'), { validate: checkAd });
// What the AI proposes, as ad-model.js checks it: refused with every mistake and where it is, or
// kept as the AI wrote it (JSON text read first), not normalised, so a default changed later still
// reaches it.
function checkAd(content) {
  const parsed = typeof content === 'string' ? (() => {
    try {
      return JSON.parse(content);
    } catch (error) {
      throw new Error(`content isn't valid JSON: ${error.message}`);
    }
  })() : content;
  const checked = validateAd(parsed);
  if (!checked.ok) throw new Error(`The ad isn't valid, so nothing was proposed. Fix these and propose it again:\n${checked.errors.map((e) => `- ${e}`).join('\n')}`);
  return parsed;
}
// For the AI, beside an ad's content: what each layer is and does when (summarize), and what may
// not work at each size (checkAd's warnings: text too small, off the canvas, too long to run).
function aboutAd(content) {
  const checked = validateAd(content);
  if (!checked.ok) return {};
  return { summary: summarize(checked.ad), warnings: checkAdSizes(checked.ad).map((w) => `${w.size}${w.layer ? ` ${w.layer}` : ''}: ${w.message}`) };
}
const waits = createWaits({ store, onChange: () => broadcast('ai-waiting', waits.active()) });

// For every window: what's the same in all of them.
const broadcast = (channel, value) => {
  for (const { contents } of windows.values()) contents.send(channel, value);
};

// --- Appearance ----------------------------------------------------------------------------

// Light, dark, or as the system is: chosen in Settings and kept in settings.json, with the app's
// data. Electron's theme then has the interface's styles follow it (their light-dark() colours,
// see styles.css), and its native menus and dialogs too.
const APPEARANCES = ['system', 'light', 'dark'];
const settingsFile = path.join(app.getPath('userData'), 'settings.json');
function readSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsFile, 'utf8'));
  } catch {
    return {};
  }
}
function setAppearance(appearance) {
  if (!APPEARANCES.includes(appearance)) return;
  nativeTheme.themeSource = appearance;
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
  fs.writeFileSync(settingsFile, JSON.stringify({ ...readSettings(), appearance }, null, 2));
}
nativeTheme.themeSource = APPEARANCES.includes(readSettings().appearance) ? readSettings().appearance : 'system';

// The window's own colours, which the interface can't set: its background (showing as it opens
// or resizes) and, on Windows and Linux, the title bar's (the top bar's, see styles.css).
const windowColours = () => (nativeTheme.shouldUseDarkColors
  ? { background: '#161618', bar: '#1f1f22', symbols: '#d1d1d6' }
  : { background: '#ebebef', bar: '#dcdce1', symbols: '#3c3c43' });
nativeTheme.on('updated', () => {
  const colours = windowColours();
  for (const host of hosts) {
    host.win.setBackgroundColor(colours.bar);
    for (const tab of host.tabs) tab.view.setBackgroundColor(colours.background);
    if (process.platform !== 'darwin') host.win.setTitleBarOverlay({ color: colours.bar, symbolColor: colours.symbols, height: TOP_BAR_HEIGHT });
  }
});

// --- Windows and their tabs ------------------------------------------------------------------
// The family's windows of tabs (@smartdesktop/ui's main/tabs.js): Home first, pinned, and each other
// tab showing one ad, opened from Home (or an AI's proposal there) in a tab, the one already showing
// it if there is one. The window says where each tab is as it moves (`chat-shows`: `where`, and the
// ad's `name`). What's SmartAd's own is given here.
const hosts = new Set(); // { win, tabs: [home, …], active }
const tabs = createTabs({
  id: 'smartad',
  title: WINDOW_TITLE,
  // The pages' API as data (api.js), which the family's preload builds `window.smartad` from.
  api: API,
  pages: {
    tabs: path.join(dirname, '../../build/renderer/tabs.html'),
    index: path.join(dirname, '../../build/renderer/index.html'),
  },
  topBar: TOP_BAR_HEIGHT,
  trafficLights: TRAFFIC_LIGHTS_HEIGHT,
  windows,
  hosts,
  colours: windowColours,
  desktop: () => desktop,
  onFocused: (ctx) => {
    lastFocused = ctx;
  },
  changed: () => updateMenu(),
  tabReady: (ctx) => {
    ctx.contents.send('mcp-status', mcpStatus());
    if (ctx.session) ctx.contents.send('ai-control', clientLabel(ctx.session.client));
  },
  tabState: (ctx) => ({ title: tabTitle(ctx), icon: tabIcon(ctx), ai: ctx.session ? clientLabel(ctx.session.client) : null }),
  status: () => appStatus(),
  docOf: (ctx) => adOf(ctx),
  // The AI gets a new tab, the next time it needs one.
  release: (ctx) => {
    if (ctx.session) ctx.session.ctx = null;
  },
  // Guest tabs: an ad's tab can be shown in another app's window (SmartDesktop's, say), opening the
  // same ad there (its latest draft); and SmartAd's windows show other apps' tabs.
  name: 'SmartAd',
  family: createFamily(familyFolder(app)),
  guestOpen: (ctx) => (adOf(ctx) ? { adId: adOf(ctx), name: ctx.name } : null),
  guestOpened: (ctx, request) => ctx.contents.send('open-ad', request),
  // With SmartDesktop running, SmartAd has no windows of its own: its tabs are in SmartDesktop's
  // (the user's choice, 2026-11-26), and it has no Dock icon.
  windowless: true,
});
// A menu, a question or a sheet over a tab's window (in a guest tab, the window showing it shows them).
const { popupMenu, messageBox, confirmSheet, createWindow, createTab, activateTab, closeTab, moveTab, sendTabs, sendAllTabs, homeOf, stepTab, openChatFor, strips } = tabs;

// Where a tab is: 'home', or `<ad>/<draft>`, `<ad>/new` (a new ad's first proposal) or
// `<ad>/proposal` (a proposal to change it), as the tab says (chat-shows).
const adOf = (ctx) => (ctx.where && ctx.where !== 'home' ? ctx.where.split('/')[0] : null);
// The tab showing an ad that no chat owns, if one does: in Home's window, or with SmartDesktop's
// windows (Home a guest tab there), any of this app's tabs.
const tabShowing = (home, id) => (home.host.guest ? [...windows.values()] : home.host.tabs).find((t) => !t.home && !t.chat && adOf(t) === id);

// An ad opened from Home goes to its own tab (the one already showing it, if one is, unless
// the user asked for a new tab), with what to open there (`request`); an AI working in Home goes
// with it.
async function openInTab(home, { newTab = false, ...request }) {
  // A chat's AI gets a tab of its own, even with the ad open in another (the same ad can be
  // open in several tabs, each a different chat's); the user, the tab showing it that no chat owns,
  // if there is one.
  const reuse = !newTab && !fromDesktop(home.session) && tabShowing(home, request.adId);
  const tab = reuse || createTab(home.host.guest ? null : home.host);
  await tab.ready;
  tab.opening = request.adId;
  tab.contents.send('open-ad', request);
  const { session } = home;
  if (session && session.ctx === home) {
    releaseWindow(session);
    if (!tab.session) setSessionWindow(session, tab);
  }
  activateTab(tab);
  return tab;
}

// Each ad's icon, set by the user or the AI (see item-icons.js), on its tab and on home: its own,
// or the guess from its name.
const FALLBACK_ICON = 'presentation';
const itemIcons = createItemIcons(app.getPath('userData'), {
  onChange: () => {
    sendAllTabs();
    broadcast('ads-changed');
  },
});
const iconOfAd = (id, name) => {
  const own = itemIcons.get(id)?.icon;
  return isIcon(own) ? own : guessIcon(name, FALLBACK_ICON);
};
const tabIcon = (ctx) => (adOf(ctx) ? iconOfAd(adOf(ctx), ctx.name) : FALLBACK_ICON);
const withIcons = (list) => list.map((one) => ({ ...one, icon: iconOfAd(one.id, one.name) }));

// A tab's name in the top bar (each ad's by its name and icon, with the AI working in it).
function tabTitle(ctx) {
  if (ctx.home) return 'Home';
  if (ctx.name) return ctx.name;
  return ctx.session ? `${clientLabel(ctx.session.client)} is opening an ad…` : 'Opening…';
}
// The app's status, for the pill at the end of the top bar (see server-status.js for the panel it
// opens): the server's, and once it's running, whether SmartDesktop, which runs the chat, is there.
function appStatus() {
  const server = mcpStatus();
  const state = server.state !== 'running' ? server.state : desktop.status === 'missing' ? 'setup' : 'running';
  const label = { starting: 'Starting…', running: 'Ready', setup: 'Get SmartDesktop', off: 'Not running' }[state];
  const title = server.state === 'off' && server.reason === 'port-in-use'
    ? (server.holder?.kind === 'smartad' ? 'Another copy of SmartAd is running the server' : 'SmartAd’s server port is in use by another app')
    : { starting: 'SmartAd is starting', running: 'SmartAd is ready to work with your AI', setup: 'SmartAd’s server is running, but SmartDesktop, which runs the AI chat, isn’t installed', off: 'SmartAd’s server isn’t running' }[state];
  return { state, label, title };
}
const mcpStatus = () => (mcp ? { state: 'running', url: mcp.url } : mcpStarting ? { state: 'starting' } : { state: 'off', ...mcpProblem });

// Starts the MCP server, or says why it couldn't. A taken port is tried again every few seconds
// (another copy of the app may be quitting); anything else waits for the user's Try again.
async function startMcp() {
  clearTimeout(mcpRetry);
  if (mcp) return mcpStatus();
  try {
    mcp = await startMcpServer(aiForServer, app.getPath('userData'));
    mcpProblem = null;
    desktop.connect();
    setInterval(sweepSessions, SWEEP_MS).unref();
  } catch (error) {
    mcp = null;
    mcpProblem = error?.code === 'EADDRINUSE'
      ? { reason: 'port-in-use', port: MCP_PORT, holder: await portHolder(MCP_PORT) }
      : { reason: 'error', message: error?.message ?? String(error) };
    if (error?.code === 'EADDRINUSE') mcpRetry = setTimeout(startMcp, MCP_RETRY_MS);
  }
  const changed = mcpStarting || JSON.stringify(mcpStatus()) !== lastMcpStatus;
  mcpStarting = false;
  if (changed) {
    lastMcpStatus = JSON.stringify(mcpStatus());
    broadcast('mcp-status', mcpStatus());
    sendAllTabs();
  }
  return mcpStatus();
}

function updateMenu() {
  // (Through the family's tabs: with no windows of its own, SmartDesktop's menu bar shows it too.)
  tabs.setMenu(buildMenu({
    hasWindow: windows.size > 0,
    inHome: Boolean(lastFocused?.home),
    actions: {
      newWindow: () => createWindow(),
      // An ad's tab, or the window from Home (its pinned tab can't close).
      close: () => lastFocused && closeTab(lastFocused),
      nextTab: (delta) => stepTab(delta),
      showChat: () => lastFocused && desktop.chat(lastFocused.id, true),
      newAd: async () => {
        const ctx = lastFocused ?? createWindow();
        await ctx.ready;
        ctx.contents.send('new-ad');
      },
      showConnectAi,
      showSettings: () => lastFocused?.contents.send('show-settings'),
      // Its answer shows in the update toast, in a window (one is opened if none is).
      checkForUpdates: async () => {
        if (!lastFocused) await createWindow().ready;
        updates.check({ byUser: true });
      },
    },
  }));
}

// --- AI sessions ---------------------------------------------------------------------------
// Each AI session works in a tab of its own, whatever tabs the user has open: theirs are left
// alone. The one exception is the window SmartAd opened on launch, when the AI's launcher is what
// started it. The tab is opened only once there's something for the user to see (a proposal), and
// a tab closed is opened again the next time there is.

const sessions = createSessions();

// A chat's AI in SmartDesktop (its session `smartdesktop-<chat id>`, its client `smartdesktop-<AI>`).
const fromDesktop = (session) => Boolean(session?.client?.startsWith('smartdesktop-'));

function setSessionWindow(session, ctx) {
  session.ctx = ctx;
  ctx.session = session;
  ctx.untouched = false;
  ctx.heldBy = holderId(session);
  session.leftTab = false;
  ctx.ready.then(() => ctx.contents.send('ai-control', clientLabel(session.client)));
  // A chat's AI taking a tab makes it that chat's (SmartDesktop says so back: `owners`).
  if (fromDesktop(session) && !ctx.home) desktop.sessionTab(ctx.id, session.id);
  sendTabs(ctx.host);
}

// SmartDesktop's chat works in the window the user was last in, which it names: the session takes that
// window over, unless another AI is working in it.
function bindWindow(session, windowId, { strict = false } = {}) {
  const ctx = [...windows.values()].find((c) => c.id === windowId);
  if (!ctx) return;
  if (ctx.session && ctx.session !== session && sessions.alive(ctx.session)) {
    if (strict) throw new Error(`${clientLabel(ctx.session.client)} is working in this SmartAd window. Tell the user: they can release it from the status pill's panel.`);
    return;
  }
  if (session.ctx === ctx) return;
  if (session.ctx) releaseWindow(session);
  setSessionWindow(session, ctx);
}

// Gives a window back to the user, whichever way the session stopped.
function releaseWindow(session, { keepClaims = false } = {}) {
  if (!keepClaims) sessions.releaseClaims(session);
  const { ctx } = session;
  session.ctx = null;
  if (ctx) {
    ctx.session = null;
    ctx.contents.send('ai-control', null);
    sendTabs(ctx.host);
    // An AI's tab it left with nothing in it isn't worth keeping.
    if (!ctx.home && !ctx.hadAd && !ctx.opening) closeTab(ctx);
  }
}

// An AI session's tab, opened when it first has something to show: in the window last used (or a
// new window), behind the one showing unless the AI started SmartAd or is a chat's (the user is
// working with it).
async function windowForSession(session, startedApp) {
  if (session.ctx) return session.ctx;
  // Its tab goes in SmartDesktop's window: started if the app runs on with it gone (an agent's MCP
  // server stays up whether SmartDesktop is running or not).
  await tabs.ensureSmartDesktop();
  // The window SmartAd opened as it started, if the AI started it: its tab on home, untouched.
  const launched = startedApp && [...hosts].find((h) => h.tabs.length === 1 && h.tabs[0].untouched && !h.tabs[0].session);
  // (With no windows of its own, the tab is SmartDesktop's to place: no window is made for it here.)
  const host = tabs.inSmartDesktop() ? null : launched || (lastFocused?.host ?? createWindow({ focus: false }).host);
  // (Having left a tab for this, see settleTab, it opens behind: the user may be reviewing what's there.)
  const show = fromDesktop(session) && !session.leftTab;
  const ctx = createTab(host, { focus: Boolean(show) });
  if (launched || show) activateTab(ctx);
  await ctx.ready;
  setSessionWindow(session, ctx);
  if (ctx.win && !ctx.win.isVisible()) ctx.win.showInactive();
  return ctx;
}

// A tab keeps to the ad it was opened with (the user's choice, 2026-12-27: with an AI working on
// two at once, the one they were reviewing was replaced by the other). Before an ad is shown, a
// session whose tab shows another lets go of it, as it is, and goes back to the tab it left open on
// this one, if there is one; else a tab of its own opens for it (windowForSession). What it claimed
// stays claimed: it's still waiting on the user there.
const shownIn = (ctx) => adOf(ctx) ?? ctx.opening ?? null; // `opening`: sent to it, not yet said to show
function settleTab(session, id) {
  const { ctx } = session;
  if (ctx && (ctx.home || shownIn(ctx) === id)) return;
  const back = tabToReturnTo(windows.values(), session, (t) => shownIn(t) === id, sessions.alive);
  if (!back && !(ctx && shownIn(ctx))) return;
  if (ctx) releaseWindow(session, { keepClaims: true });
  session.leftTab = Boolean(ctx);
  if (back) setSessionWindow(session, back);
}

// A prompt copied from a window names it, so the AI that gets it takes that window over.
function takeOverWindow(session, windowId) {
  const ctx = [...windows.values()].find((one) => one.id === windowId);
  if (!ctx) throw new Error(`There's no SmartAd window ${windowId} open now. Carry on without it: SmartAd opens a tab of your own when you propose something.`);
  if (ctx.session && ctx.session !== session && sessions.alive(ctx.session)) {
    throw new Error(`${clientLabel(ctx.session.client)} is already working in window ${windowId}. Tell the user: they can release it from the status pill's panel.`);
  }
  if (ctx.session && ctx.session !== session) releaseWindow(ctx.session);
  const old = session.ctx;
  if (old && old !== ctx) {
    releaseWindow(session);
    if (!old.home && !old.where) closeTab(old); // a tab the session opened for itself, with nothing in it, isn't worth leaving behind
  }
  setSessionWindow(session, ctx);
  return { window: windowId };
}

const adClaim = (adId) => `ad:${adId}`;

// The ads as an AI session may use them. Its proposals show in its own tab, which is opened only
// when a call shows something in it (a proposal): reading needs none, and a tab opened for it waited
// for an ad that never came, which looked frozen (the user found it so in SmartDoc and SmartSpec).
// `tab()` opens it (windowForSession).
//
// view_frames (see mcp-tools.js) goes here too: it asks the session's tab, or the tab last used, to
// draw the pictures, as SmartDoc's drawPictures does, without the tab moving.
// Pictures of an ad at chosen moments and sizes (view_frames), so the AI sees what it made. Drawn
// at the ad's real size by a window of its own that's never shown (frames.html: the tab's drawing,
// at scale 1), not by a tab, so the user's tabs never move or flicker; one at a time, and closed a
// while after the last. Each picture is at most `width` pixels wide (never enlarged).
const FRAMES_IDLE_MS = 60 * 1000;
let framesWin = null;
let framesClosing = null;
let framesQueue = Promise.resolve();
async function framesWindow() {
  if (framesWin && !framesWin.isDestroyed()) return framesWin;
  framesWin = new BrowserWindow({
    show: false,
    width: 400,
    height: 400,
    useContentSize: true,
    enableLargerThanScreen: true,
    transparent: true,
    webPreferences: { offscreen: true, contextIsolation: true, sandbox: true },
  });
  framesWin.webContents.setFrameRate(60);
  await framesWin.loadFile(path.join(dirname, '../../build/renderer/frames.html'));
  return framesWin;
}
function drawFrames(content, shots, width) {
  const run = framesQueue.then(async () => {
    clearTimeout(framesClosing);
    const win = await framesWindow();
    const pictures = [];
    for (const { sizeId, t } of shots) {
      const drawn = await win.webContents.executeJavaScript(`window.drawFrame(${JSON.stringify(content)}, ${JSON.stringify(sizeId)}, ${t})`);
      const [w, h] = win.getContentSize();
      if (w !== drawn.width || h !== drawn.height) {
        win.setContentSize(drawn.width, drawn.height);
        await win.webContents.executeJavaScript(`window.drawFrame(${JSON.stringify(content)}, ${JSON.stringify(sizeId)}, ${t})`);
      }
      let image = await win.webContents.capturePage({ x: 0, y: 0, width: drawn.width, height: drawn.height });
      if (image.getSize().width > width) image = image.resize({ width, quality: 'best' });
      pictures.push({ sizeId, t, width: drawn.width, height: drawn.height, png: image.toPNG() });
    }
    return pictures;
  });
  framesQueue = run.catch(() => {}).then(() => {
    framesClosing = setTimeout(() => framesWin?.destroy(), FRAMES_IDLE_MS);
  });
  return run;
}

const adsFor = (session, tab) => ({
  // Each with the folder it's in on home, by its path ("Clients › Spring"), if it's in one.
  list: async () => (await store.list()).map((one) => {
    const folder = folders.pathOf(folderState, folderState.placement[one.id] ?? null).map((f) => f.name).join(' › ');
    return { ...one, icon: itemIcons.get(one.id)?.icon ?? null, ...(folder && { folder }) };
  }),
  // Home's folders, each with its path and what's directly in it.
  listFolders: () => folderState.folders.map((f) => ({
    id: f.id,
    name: f.name,
    path: folders.pathOf(folderState, f.id).map((one) => one.name).join(' › '),
    ads: Object.values(folderState.placement).filter((at) => at === f.id).length,
    folders: folderState.folders.filter((one) => one.parentId === f.id).length,
  })),
  // The user's folders, changed when they ask (as SmartPlan's, SmartDoc's and SmartSpec's): a new
  // one (at the top level, or in another), renamed, or an ad moved into one (null: the top level).
  createFolder(name, parentId = null) {
    const id = `f-${randomUUID().replace(/-/g, '').slice(0, 8)}`;
    setFolders(folders.createFolder(folderState, { id, name: folderName(name), parentId }));
    return { folder_id: id, path: folders.pathOf(folderState, id).map((one) => one.name).join(' › ') };
  },
  renameFolder(id, name) {
    setFolders(folders.renameFolder(folderState, id, folderName(name)));
    return { folder_id: id, name: folderName(name) };
  },
  async moveAd(adId, folderId = null) {
    const ad = (await store.list()).find((one) => one.id === adId);
    if (!ad) throw new Error(`No ad ${adId}. list_ads shows the ones there are.`);
    placeAd(adId, folderId);
    const folder = folders.pathOf(folderState, folderId).map((one) => one.name).join(' › ');
    return { ad_id: adId, folder: folder || null };
  },
  get: async (id, options) => {
    const ad = await store.get(id, options);
    return { ...ad, icon: itemIcons.get(id)?.icon ?? null, ...aboutAd(ad.content) };
  },
  // view_frames: the ad's draft (the latest, or one named) or the proposal waiting, at the sizes
  // and moments asked for (default every size, at most 4, and for an animated ad halfway and the
  // end; a still at 0), at most 8 pictures.
  async viewFrames({ adId = null, draftId = null, proposal = false, sizes = null, times = null, width = 800 }) {
    const id = adId ?? (session.ctx && adOf(session.ctx));
    if (!id) throw new Error('This window shows no ad. Name the ad with ad_id.');
    const source = proposal ? await store.getProposal(id) : await store.get(id, { draftId });
    if (!source) throw new Error('No proposal is waiting on this ad. Leave out proposal to see its latest draft.');
    const checked = validateAd(source.content);
    if (!checked.ok) throw new Error(`This ad's content can't be drawn: ${checked.errors.join('; ')}`);
    const { ad } = checked;
    const known = ad.sizes.map((size) => size.id);
    const wanted = sizes?.length ? sizes : known.slice(0, 4);
    const unknown = wanted.filter((sizeId) => !known.includes(sizeId));
    if (unknown.length) throw new Error(`This ad isn't made in ${unknown.join(', ')}. Its sizes: ${known.join(', ')}.`);
    const end = Math.max(0, ad.duration - 1 / 30);
    const moments = times?.length ? times : ad.duration ? [ad.duration / 2, end] : [0];
    const late = moments.filter((t) => t < 0 || t > ad.duration);
    if (late.length) throw new Error(`Times must be within 0–${ad.duration} s (the ad's duration).`);
    const shots = wanted.flatMap((sizeId) => moments.map((t) => ({ sizeId, t })));
    if (shots.length > 8) throw new Error(`That's ${shots.length} pictures; ask for at most 8 at once (fewer sizes or moments).`);
    const pictures = await drawFrames(source.content, shots, width);
    return {
      ad: id,
      ...(proposal ? { proposal: source.proposalId } : { draft: source.draftId, number: source.number }),
      pictures: pictures.map(({ sizeId, t, width: w, height: h }) => ({ size: sizeId, t, width: w, height: h })),
      [PICTURES]: pictures.map((picture) => ({ label: `${picture.sizeId} at ${picture.t.toFixed(2)} s`, data: picture.png.toString('base64') })),
    };
  },
  getProposal: async (id) => {
    const proposal = await store.getProposal(id);
    return proposal && { ...proposal, ...aboutAd(proposal.content) };
  },
  rename: (id, name) => store.rename(id, name),
  // An ad's icon (set_icon), the one named or the one the window shows: the user's choice is kept
  // over the AI's.
  async setIcon(icon, adId = null) {
    const id = adId ?? (session.ctx && adOf(session.ctx));
    if (!id) throw new Error('This window shows no ad. Name the ad with ad_id.');
    await store.list().then((all) => {
      if (!all.some((one) => one.id === id)) throw new Error(`No ad ${id}. list_ads shows the ones there are.`);
    });
    const { icon: shown, kept } = itemIcons.set(id, icon, 'ai');
    return kept ? { icon: shown, note: 'The user chose this ad\'s icon, so it stays.' } : { icon: shown };
  },
  async propose(proposal) {
    if (proposal.adId) {
      const holder = sessions.claim(session, adClaim(proposal.adId));
      if (holder) throw new Error(`${clientLabel(holder.client)} is already proposing a change to this ad, so this one wasn't made. You can still read it. Tell the user: they can answer its proposal, or release its window from the status pill's panel.`);
    }
    // A new ad's icon (propose_ad's icon) isn't part of it: it's kept apart, as the AI's. So is the
    // folder it goes in on home (folder_id), named first, so a new ad isn't made where it can't go.
    // (A new ad is there from its first proposal, so it's placed then; discarded, it goes, and its
    // place with it.)
    const { icon, folderId, ...rest } = proposal;
    if (folderId && rest.adId) throw new Error('folder_id is for a new ad. To move one there is, use move_ad (only when the user asks).');
    if (folderId && !folderState.folders.some((f) => f.id === folderId)) throw new Error(`There's no folder ${folderId}.`);
    const made = await store.propose(rest);
    sessions.claim(session, adClaim(made.ad));
    if (folderId) placeAd(made.ad, folderId);
    if (icon && !itemIcons.get(made.ad)) itemIcons.set(made.ad, icon, 'ai');
    // In the AI's tab (on home, it goes there, as a browser tab goes to a page).
    const request = { adId: made.ad, proposal: true, name: (await store.list()).find((one) => one.id === made.ad)?.name ?? '' };
    settleTab(session, made.ad);
    const ctx = await tab();
    // From Home, in a tab of its own.
    if (ctx.home) await openInTab(ctx, request);
    else {
      ctx.opening = made.ad;
      ctx.contents.send('open-ad', request);
    }
    // (A guest tab's window is another app's.)
    if (ctx.win && !ctx.win.isVisible()) ctx.win.showInactive();
    const { warnings = [] } = aboutAd(checkAd(rest.content));
    return {
      ...made,
      ...(warnings.length && { warnings, warningsNote: 'Proposed, but these may not work at their sizes: look at them with view_frames, and propose again if they need fixing.' }),
      status: 'waiting_for_user',
      wait: waitCommand('proposal', '--id', made.proposal),
      message: 'Nothing has changed yet. Tell the user straight away to switch to the SmartAd app and accept or discard this: only they can. To hear their answer, run the wait command in the background if you can, or call get_ad later.',
    };
  },
});

const aiForServer = {
  // SmartDesktop's chat says which window its AI works in (the one the user was last in) as each of
  // its messages starts, and keeps the session alive while the AI thinks.
  alive: ({ session, client, window, turn }) => {
    const touched = sessions.touch(session, client);
    // Only as a message starts (`turn`), or with no window yet: within a message the AI stays where
    // it went (into a tab of its own, say), though the window it was sent from is still named.
    if (window && (turn || !touched.ctx)) bindWindow(touched, window, { turn });
  },
  wait({ what, proposal } = {}) {
    if (what !== 'proposal') throw new WaitRefused(`Can't wait for "${what}".`, 400);
    return waits.forProposal(proposal);
  },
  ended({ session }) {
    const ended = session && sessions.get(session);
    if (!ended) return;
    releaseWindow(ended);
    sessions.end(session);
  },
  async call({ session: id, client, startedApp, window }, name, _args, run) {
    const session = sessions.touch(id, client);
    if (window && !session.ctx) bindWindow(session, window, { strict: true });
    // Taking a window over is the one call that mustn't open one of its own.
    if (name === 'use_window') return run({ useWindow: (windowId) => takeOverWindow(session, windowId) });
    return run(adsFor(session, () => windowForSession(session, startedApp)));
  },
};

function sweepSessions() {
  for (const { session } of windows.values()) {
    if (session && !sessions.alive(session)) releaseWindow(session);
  }
  sessions.sweep();
}

// --- Connecting an AI --------------------------------------------------------------------
// AI apps start SmartAd's MCP launcher, which is inside the app (see connect.js). The MCP panel
// (opened from the status pill, or Connect an AI in the menu) shows how to set up each AI app,
// and can add SmartAd to Claude Desktop itself.

const { setups, claudeDesktopStatus, addToClaudeDesktop, waitCommand } = createConnect({
  isPackaged: app.isPackaged,
  execPath: process.execPath,
  resourcesPath: process.resourcesPath,
  appPath: app.getAppPath(),
  userData: app.getPath('userData'),
  port: MCP_PORT,
});

async function showConnectAi() {
  const ctx = lastFocused ?? createWindow();
  await ctx.ready;
  ctx.contents.send('show-connect');
}

async function confirmAddToClaudeDesktop(ctx) {
  const status = await claudeDesktopStatus();
  const { response } = await messageBox(ctx, {
    type: 'question',
    message: status.state === 'different' ? 'Update SmartAd in Claude Desktop?' : 'Add SmartAd to Claude Desktop?',
    detail: 'SmartAd adds itself to Claude Desktop’s settings file (claude_desktop_config.json), and keeps a copy of the file as it was. Then quit Claude Desktop and open it again to connect.',
    buttons: [status.state === 'different' ? 'Update' : 'Add', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) return status;
  return addToClaudeDesktop();
}

// macOS: AI apps start SmartAd from where it's installed, so a copy run from the disk image or
// Downloads is offered a move to Applications (which opens it again from there).
async function offerMoveToApplications(ctx) {
  if (!app.isPackaged || process.platform !== 'darwin' || app.isInApplicationsFolder()) return;
  const { response } = await messageBox(ctx, {
    type: 'question',
    message: 'Move SmartAd to your Applications folder?',
    detail: 'Your agent opens SmartAd from where it’s installed, so it works best in Applications.',
    buttons: ['Move to Applications', 'Not Now'],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) return;
  try {
    app.moveToApplicationsFolder();
  } catch (error) {
    dialog.showErrorBox('SmartAd couldn’t be moved', `${error.message}\n\nDrag SmartAd into your Applications folder in Finder instead.`);
  }
}

// --- Updates -----------------------------------------------------------------------------

const updates = createUpdates({ report: (status) => broadcast('updates', status) });
// As the app quits, an AI waiting on the user (`wait`) is told, and whether it's restarting to
// install an update, so it carries on once the app is back rather than thinking it's gone.
app.on('before-quit', () => mcp?.endWaits(updates.restarting));

// --- The chat, in SmartDesktop (see desktop.js) -----------------------------------------------
// The AI chat is SmartDesktop's, an app of its own, for the family's apps: chat windows over the
// apps' windows, and one conversation across them (the user's choice). SmartAd tells it about each
// tab (what it shows, when it has the focus, lines of context, the shortcuts to offer), and its AI
// uses SmartAd's tools through the MCP server, on the tab the user was last in (see aiForServer).

const desktop = createDesktop({
  appData: app.getPath('appData'),
  packaged: app.isPackaged,
  version: app.getVersion(),
  mcp: () => mcp,
  onEvent(event) {
    // A shortcut in the chat that's an action here (the go-ahead to an AI waiting in another app).
    if (event.type === 'action') [...windows.values()].find((c) => c.id === event.windowId)?.contents.send('chat-action', event.id);
    // The chat opened or closed: each window's chat button says so.
    if (event.type === 'chat-open') broadcast('chat-open', event.open);
    // Which chat owns which tab (each tab at most one chat's): marked on the tab.
    if (event.type === 'owners') {
      for (const ctx of windows.values()) {
        const owner = event.tabs?.[ctx.id];
        ctx.chat = owner ? { id: owner.chat, title: owner.title ?? 'New chat' } : null;
      }
      sendAllTabs();
    }
  },
  onStatus: (status) => {
    broadcast('desktop-status', status);
    sendAllTabs();
  },
});

// What the tab shows, for the AI: home, or an ad (by name and id), and whether it's a proposal
// waiting to be accepted. `where` is as the tab says (see adOf).
async function chatWhere(where = 'home') {
  if (where === 'home') return 'The window shows SmartAd\'s home: the user\'s ads. To make a new ad, propose one.';
  const [adId, draft] = where.split('/');
  const name = (await store.list().catch(() => [])).find((one) => one.id === adId)?.name;
  const called = name ? `“${name}”` : 'an ad';
  if (draft === 'new') return `The window shows ${called} (ad_id ${adId}), a new ad proposed and waiting for the user to accept it.`;
  if (draft === 'proposal') return `The window shows the proposal waiting on the ad ${called} (ad_id ${adId}), for the user to accept or discard. “This ad” means this one.`;
  return `The window shows the ad ${called} (ad_id ${adId}, draft_id ${draft}). “This ad” means this one.`;
}

// --- Window requests ---------------------------------------------------------------------

// Whatever a window asks for, it asks about itself: each handler gets that window first.
// (Each is kept by its channel too, for a guest tab's calls: see the guest server below.)
const handlers = new Map(); // channel → handler
const run = async (ctx, channel, args) => {
  try {
    return { ok: true, value: await handlers.get(channel)(ctx, ...args) };
  } catch (error) {
    return { ok: false, error: error.message };
  }
};
const handle = (channel, fn) => {
  handlers.set(channel, fn);
  ipcMain.handle(channel, (event, ...args) => run(windows.get(event.sender.id) ?? strips.get(event.sender.id)?.active ?? lastFocused, channel, args));
};

// Setup for each AI app, shown and copied for pasting (see connect.js).
async function mcpSetup(target) {
  const all = await setups();
  if (!all[target]) throw new Error(`Unknown AI app: ${target}`);
  return all[target];
}

store.events.on('changed', () => broadcast('ads-changed'));

// Folders on home (the user's choice, 2026-11-28: all folders work the same, as SmartPlan's,
// SmartDoc's and SmartSpec's): they only organise the list, an ad's place kept in folders.json with
// the app's data, never in the ad (@smartdesktop/ui's main/folders.js). Every tab hears the state as
// it changes (`folders`).
const foldersFile = path.join(app.getPath('userData'), 'folders.json');
let folderState = (() => {
  try {
    return folders.readFolders(JSON.parse(fs.readFileSync(foldersFile, 'utf8')));
  } catch {
    return folders.NO_FOLDERS;
  }
})();
function setFolders(next) {
  folderState = next;
  fs.mkdirSync(path.dirname(foldersFile), { recursive: true });
  fs.writeFileSync(`${foldersFile}.tmp`, JSON.stringify(folderState, null, 2));
  fs.renameSync(`${foldersFile}.tmp`, foldersFile);
  broadcast('folders', folderState);
  return folderState;
}
const folderName = (name) => {
  const said = String(name ?? '').trim().replace(/\s+/g, ' ');
  if (said.length > 80) throw new Error('A folder\'s name can be up to 80 characters.');
  return said;
};
// An ad into a folder (null: the top level), as the user drags it, or the AI proposes it there.
const placeAd = (adId, folderId) => setFolders(folders.moveDocument(folderState, adId, folderId ?? null));
// An ad gone (deleted, or a new one discarded) takes its place with it.
const unplaceAd = (adId) => setFolders(folders.removeDocument(folderState, adId));

// Asks first when there's no way back: the AI would have to write the proposal again.
async function discardProposal(ctx, adId) {
  const proposal = await store.getProposal(adId);
  if (!proposal) return;
  const { response } = await messageBox(ctx, {
    type: 'warning',
    message: proposal.total ? 'Discard this proposed change?' : `Discard “${proposal.name}”?`,
    detail: proposal.total ? 'The ad stays as it is. Your AI would have to propose the change again.' : 'It has no accepted draft, so the ad goes with it. Your AI would have to propose it again.',
    buttons: ['Cancel', 'Discard'],
    defaultId: 0,
    cancelId: 0,
  });
  if (response !== 1) return;
  const { removed } = await store.discard(adId);
  if (removed) unplaceAd(adId);
  sessions.release(adClaim(adId));
}

// Asks first, in a window of its own attached to the app's (confirm.js), as a draft can't be taken
// back. (Comments the AI hasn't answered will be raised there too, as SmartSpec's are, once there
// are comments.) Says what was done: 'accepted' or 'cancel'.
async function acceptProposal(ctx, adId) {
  const proposal = await store.getProposal(adId);
  if (!proposal) return 'cancel';
  const question = proposal.total
    ? { title: `Accept these changes to ${proposal.name}?`, message: `They become draft ${proposal.total + 1} of ${proposal.name}.` }
    : { title: `Accept ${proposal.name}?`, message: `It becomes ${proposal.name}’s first draft.` };
  const choice = await confirmSheet(ctx, { ...question, buttons: [{ label: 'Cancel', choice: 'cancel' }, { label: 'Accept', choice: 'accept', kind: 'primary' }] });
  if (choice !== 'accept') return 'cancel';
  await store.accept(adId);
  sessions.release(adClaim(adId));
  return 'accepted';
}

// The user deletes an ad from home, asked first, as it can't be had back: its drafts and any
// proposal go with it, and the tabs showing it close (each sees it's gone). The AI has no tool for
// this, as in SmartDoc and SmartSpec.
async function deleteAd(ctx, adId) {
  const ad = (await store.list()).find((one) => one.id === adId);
  if (!ad) return false;
  const drafts = ad.drafts === 1 ? 'its draft' : ad.drafts ? `its ${ad.drafts} drafts` : null;
  const going = [drafts, ad.proposal && 'the proposal waiting on it'].filter(Boolean);
  const goes = going.join(' and ');
  const plural = ad.drafts > 1 || going.length > 1;
  const { response } = await messageBox(ctx, {
    type: 'warning',
    message: `Delete “${ad.name}”?`,
    detail: `${goes ? `${goes.charAt(0).toUpperCase()}${goes.slice(1)} ${plural ? 'go' : 'goes'} with it.` : ''}This can't be undone.`,
    buttons: ['Cancel', 'Delete'],
    defaultId: 0,
    cancelId: 0,
  });
  if (response !== 1) return false;
  await store.delete(adId);
  unplaceAd(adId);
  sessions.release(adClaim(adId));
  return true;
}

handle('list-ads', async () => withIcons(await store.list()));
handle('list-drafts', (_ctx, id) => store.listDrafts(id));
handle('get-ad', (_ctx, id, draftId) => store.get(id, { draftId: draftId ?? undefined }));
handle('get-proposal', (_ctx, id) => store.getProposal(id));
handle('accept-proposal', (ctx, id) => acceptProposal(ctx, id));
handle('discard-proposal', (ctx, id) => discardProposal(ctx, id));
handle('rename-ad', (_ctx, id, name) => store.rename(id, name));
handle('delete-ad', (ctx, id) => deleteAd(ctx, id));
// Home's folders: what's in them, and the user making, renaming, moving and deleting them (what was
// in a folder deleted goes up a level: no ad goes with it), and moving ads between them.
handle('folders', () => folderState);
handle('create-folder', (_ctx, name, parentId) => {
  const id = `f-${randomUUID().replace(/-/g, '').slice(0, 8)}`;
  setFolders(folders.createFolder(folderState, { id, name: folderName(name), parentId: parentId ?? null }));
  return { id };
});
handle('rename-folder', (_ctx, id, name) => setFolders(folders.renameFolder(folderState, id, folderName(name))));
handle('delete-folder', (_ctx, id) => setFolders(folders.deleteFolder(folderState, id)));
handle('move-folder', (_ctx, id, parentId) => setFolders(folders.moveFolder(folderState, id, parentId ?? null)));
handle('move-ad', (_ctx, id, folderId) => placeAd(id, folderId));
handle('ai-waiting', () => waits.active());
// A right-click menu on home, as SmartDoc's: the chosen item's id, or null if none was chosen.
handle('home-menu', (ctx, items) => popupMenu(ctx, Array.isArray(items) ? items : []));
handle('copy-text', (_ctx, text) => clipboard.writeText(String(text)));
// The user can always take a window back from an AI, in the MCP panel.
handle('ai-control-release', ({ session }) => {
  if (session) releaseWindow(session);
});
handle('mcp-setup', (_ctx, target) => mcpSetup(target));
// Asked for by the window as it starts, so it never waits on a status sent before it was listening.
handle('mcp-status', () => mcpStatus());
handle('mcp-retry', () => startMcp());
handle('copy-mcp-setup', async (_ctx, target) => clipboard.writeText(await mcpSetup(target)));
handle('claude-desktop-status', () => claudeDesktopStatus());
handle('add-to-claude-desktop', (ctx) => confirmAddToClaudeDesktop(ctx));
handle('get-updates', () => updates.status);
handle('install-update', () => {
  // The waits are told before the windows close (macOS quits the app only once they have).
  if (updates.status.state === 'ready') mcp?.endWaits(true);
  return updates.install();
});
// The chat, in SmartDesktop (see desktop.js): the window's chat button, where the window is (the line
// for the chat when that changes, and what the AI is told), the shortcuts and the hint it offers,
// lines of context, and requests for the AI.
handle('chat-toggle', (ctx) => desktop.chat(ctx.id, 'toggle'));
handle('chat-shows', async (ctx, where, line, name = null) => {
  // Where the tab is, for its name and icon in the top bar (and to find the tab showing an ad).
  ctx.where = where;
  ctx.name = where === 'home' ? null : name;
  if (!ctx.home && where !== 'home') ctx.hadAd = true;
  sendTabs(ctx.host);
  const detail = await chatWhere(where);
  return desktop.window(ctx.id, { shows: { key: where, text: line, detail }, title: where === 'home' ? 'Home' : name, home: Boolean(ctx.home) });
});
handle('chat-shortcuts', (ctx, { hint = null, shortcuts = [] } = {}) => desktop.window(ctx.id, { hint, shortcuts }));
handle('chat-note', (ctx, note) => desktop.note(ctx.id, note));
handle('chat-ask', (ctx, text) => desktop.ask(ctx.id, text));
handle('desktop-status', () => desktop.status);
// The top bar's requests (choosing, closing and dragging tabs, back and forward, the status pill,
// going home), the family's (@smartdesktop/ui's main/tabs.js).
tabs.handlers(handle);
// The user's choice of an ad's icon, which the AI never replaces.
handle('set-icon', (_ctx, adId, icon) => itemIcons.set(adId, icon, 'user'));
// An ad opened from home in a new tab (see openInTab): `request` is { adId, draftId, proposal, name }.
handle('open-in-tab', (ctx, request) => {
  if (!request?.adId || !ctx) return null;
  openInTab(ctx, request);
  return null;
});
// Opens SmartDesktop's page, to download it.
handle('get-desktop', () => shell.openExternal('https://smartdesktop.tw050x.net/'));
handle('get-appearance', () => nativeTheme.themeSource);
handle('set-appearance', (_ctx, appearance) => setAppearance(appearance));

// --- App lifecycle -----------------------------------------------------------------------

app.whenReady().then(async () => {
  // A development build's Dock icon: the app's, marked as a development build (make-family-icons.mjs).
  if (!app.isPackaged) app.dock?.setIcon(path.join(dirname, '../../resources/icon-dev.png'));
  // The trackpad's scroll phases, for the pages' rubber banding in the app's own windows, as in
  // SmartDesktop's (@smartdesktop/ui's scroll-phase.js).
  startScrollPhases(path.join(dirname, '../../build/native/scroll-phase.node'));
  // The app is in beta, and its About panel says so (as Settings does).
  app.setAboutPanelOptions({ credits: 'SmartAd is in beta, so it may change significantly from one version to the next.' });
  // Its pages served to other apps' windows (SmartDesktop's), each a guest tab of its own here, its
  // calls run by the same handlers; and other apps' tabs shown in its windows.
  await tabs.serveGuests({ files: path.join(dirname, '../../build/renderer'), run, quit: () => updates.quitToUpdate() }).catch((error) => console.error('Guest tabs can’t be served:', error.message));
  // Its MCP server first: SmartDesktop is told it as the app says hello (for the chat's AI's tools).
  await startMcp();
  // Its tabs are SmartDesktop's, which it starts if it isn't running; gone from this Mac, it offers to
  // reinstall it (else a window of its own).
  if (!(await tabs.ensureSmartDesktop())) await tabs.offerReinstall();
  const first = createWindow();
  updates.start();
  await first.ready;
  offerMoveToApplications(first);
  // Opened again (from the Finder, say): its tabs are in SmartDesktop (started if need be), the one
  // last used brought forward, or a new one on home; without SmartDesktop, a window of its own.
  app.on('activate', async () => {
    if ((await tabs.ensureSmartDesktop()) || (await tabs.offerReinstall())) {
      if (!tabs.showTabs()) createWindow();
    } else if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
