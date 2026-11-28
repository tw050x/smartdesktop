// The preload of a guest tab: another app's page shown in this app's window (see tabs.js's
// createGuestTab, guests.js). It makes the same `window.<app>` that app's own preload does, from
// the API it gives as data (asked of this app's main process, which has it from that app), but
// every call goes to this app's main process, which passes it on to that app's server, and the
// events come back the same way. The page can't tell it's a guest.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const { id, calls, events } = ipcRenderer.sendSync('guest-api');

const call = async (channel, ...args) => {
  const result = await ipcRenderer.invoke('guest-call', channel, args);
  if (!result.ok) throw new Error(result.error);
  return result.value;
};
const on = (channel) => (callback) => ipcRenderer.on(channel, (_event, value) => callback(value));
const argument = (name) => process.argv.find((arg) => arg.startsWith(`--${id}-${name}=`))?.split('=')[1];

// (`pathForFile`: a dropped file's place on this Mac, as the family's preload gives.)
const api = { platform: process.platform, windowId: argument('window'), tabKind: argument('tab') ?? null, pathForFile: (file) => webUtils.getPathForFile(file) };
for (const [name, channel] of Object.entries(calls)) api[name] = (...args) => call(channel, ...args);
for (const [name, channel] of Object.entries(events)) api[name] = on(channel);

contextBridge.exposeInMainWorld(id, api);
// How it arrived: 'swap' for a Home taking another app's Home's place, chosen there (its first
// column's type), which doesn't rise in as home does (column-browser.js).
contextBridge.exposeInMainWorld('smartdesktopArrival', argument('arrive') ?? null);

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
