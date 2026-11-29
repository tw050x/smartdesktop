// The preload of SmartDesktop's Home (its home.html; tabs.js's createDesktopHome): one page drawing
// each app's home as a module (renderer/home-module.js), so switching what home shows happens in
// the page (the user's choice, 2026-11-27). It gives the page `smartdesktopHome`: each app's
// connection (its API as data, and its home module's address), calls to an app, and the events
// each app sends its home, all through this window's main process (tabs.js), as a guest tab's do.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const argument = (name) => process.argv.find((arg) => arg.startsWith(`--smartdesktop-home-${name}=`))?.split('=')[1];
const answer = async (promise) => {
  const result = await promise;
  if (!result.ok) throw new Error(result.error);
  return result.value;
};

contextBridge.exposeInMainWorld('smartdesktopHome', {
  platform: process.platform,
  // A dropped file's place on this Mac, for an app's home that opens dropped files (SmartDoc's New
  // document card), as the family's preload gives each app's pages.
  pathForFile: (file) => webUtils.getPathForFile(file),
  // The app whose home it opens on.
  first: argument('app') ?? null,
  // { app, name, gid, calls, events, module } (module null: the app has no home module).
  connect: (app, gid = null) => answer(ipcRenderer.invoke('home-connect', app, gid)),
  call: (app, channel, args) => answer(ipcRenderer.invoke('home-call', app, channel, args)),
  // The app whose home shows now; or an app with no home module, to show the old way.
  showing: (app) => ipcRenderer.invoke('home-showing', app),
  fallback: (app) => answer(ipcRenderer.invoke('home-fallback', app)),
  // The apps running whose homes it could show.
  apps: () => answer(ipcRenderer.invoke('home-apps')),
  onEvent: (callback) => ipcRenderer.on('home-event', (_event, value) => callback(value)),
  // SmartDesktop asking it to show an app's home (an app opened in this window), with the tab that
  // app made for it, if it made one.
  onSwitch: (callback) => ipcRenderer.on('home-switch', (_event, value) => callback(value)),
  onGone: (callback) => ipcRenderer.on('home-gone', (_event, app) => callback(app)),
  // What the window sends the tab showing (tabs.js's SHELL_CHANNELS), for the home showing: the
  // top bar's tooltips and the lower halves of its pills, drawn over it, and its status pill's
  // clicks, opening its status panel. ({ channel, value })
  onShell: (callback) => {
    for (const channel of ['tab-lines', 'strip-tip', 'toggle-status']) ipcRenderer.on(channel, (_event, value) => callback({ channel, value }));
  },
});

// A file dragged in from outside (the Finder, say): in SmartDesktop's windows, its drop page is laid
// over the whole window, offering the file to the apps that take it (tabs.js, `file-drag`); anywhere
// else nothing hears this. Only its types: a file's name and place aren't known until it's dropped.
// (Each preload has this: a sandboxed preload can load no file of its own.)
window.addEventListener('dragenter', (event) => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  ipcRenderer.send('file-drag', [...event.dataTransfer.items].filter((item) => item.kind === 'file').map((item) => item.type));
}, true);

// The trackpad's scroll phases from macOS, in SmartDesktop's windows (its scroll-phase.js): passed to
// the page's rubber banding (@smartdesktop/ui's renderer/rubber-band.js) as an event on the window
// named for the state, `smartdesktop-scroll-fingers`, `-coasting` or `-idle`.
ipcRenderer.on('scroll-phase', (_event, phase) => {
  window.dispatchEvent(new Event(`smartdesktop-scroll-${phase?.fingers ? 'fingers' : phase?.coasting ? 'coasting' : 'idle'}`));
});
