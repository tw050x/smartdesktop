// The family's preload, for every page of an app that gives its API as data (its main/api.js, see
// tabs.js's `api`): it asks the main process for that list as it starts (synchronously, as a
// sandboxed preload can load no file of its own), and makes `window.<app>` from it, each call
// resolving with its value or rejecting with the main process's error, and each event taking a
// callback. With `platform`, `windowId` and `tabKind` from the page's arguments, as before; and
// `pathForFile(file)`, a dropped file's place on this Mac, which only the desktop can give (a page in
// a browser has none).
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const { id, calls, events } = ipcRenderer.sendSync('preload-api');

const call = async (channel, ...args) => {
  const result = await ipcRenderer.invoke(channel, ...args);
  if (!result.ok) throw new Error(result.error);
  return result.value;
};
const on = (channel) => (callback) => ipcRenderer.on(channel, (_event, value) => callback(value));
const argument = (name) => process.argv.find((arg) => arg.startsWith(`--${id}-${name}=`))?.split('=')[1];

const api = { platform: process.platform, windowId: argument('window'), tabKind: argument('tab') ?? null, pathForFile: (file) => webUtils.getPathForFile(file) };
for (const [name, channel] of Object.entries(calls)) api[name] = (...args) => call(channel, ...args);
for (const [name, channel] of Object.entries(events)) api[name] = on(channel);

contextBridge.exposeInMainWorld(id, api);

// A file dragged in from outside (the Finder, say): in SmartDesktop's windows, its drop page is laid
// over the whole window, offering the file to the apps that take it (tabs.js, `file-drag`); anywhere
// else nothing hears this. Only its types: a file's name and place aren't known until it's dropped.
// (Each preload has this: a sandboxed preload can load no file of its own.)
window.addEventListener('dragenter', (event) => {
  if (!event.dataTransfer?.types.includes('Files')) return;
  ipcRenderer.send('file-drag', [...event.dataTransfer.items].filter((item) => item.kind === 'file').map((item) => item.type));
}, true);

// The trackpad's scroll phases from macOS, in the app's own windows and SmartDesktop's (scroll-phase.js): passed to
// the page's rubber banding (@smartdesktop/ui's renderer/rubber-band.js) as an event on the window
// named for the state, `smartdesktop-scroll-fingers`, `-coasting` or `-idle`.
ipcRenderer.on('scroll-phase', (_event, phase) => {
  window.dispatchEvent(new Event(`smartdesktop-scroll-${phase?.fingers ? 'fingers' : phase?.coasting ? 'coasting' : 'idle'}`));
});
