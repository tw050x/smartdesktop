// The preload of SmartDesktop's drop page (tabs.js, `pages.drop`): laid over a whole window while a
// file is dragged over it, offering it to the apps that take its type. It hears what's dragged and
// who takes it (`drop-state`), and gives back the app chosen with the files' places on this Mac
// (`file-drop`), or that the file went elsewhere (`file-drop-cancel`).
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('smartdesktopDrop', {
  platform: process.platform,
  // { types, apps: [{ app, name, type, label, running }], accepted: [{ name, labels }] }
  onState: (callback) => ipcRenderer.on('drop-state', (_event, state) => callback(state)),
  drop: (app, files) => ipcRenderer.send('file-drop', app, [...files].map((file) => webUtils.getPathForFile(file)).filter(Boolean)),
  cancel: () => ipcRenderer.send('file-drop-cancel'),
});
