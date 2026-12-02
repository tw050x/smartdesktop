// The site's chat window (chat.html): SmartDesktop's chat window, its chats in columns, each an
// app's demo chat (its own top bar off, ?bare), attached by the home page to that app's demo in the
// site's window (window.js). Only the chat of the app the window shows has the focus: the others'
// tabs lose their blue line.
//
// The home page drives it, through window.siteChat:
//   frame(app)  that app's chat's frame (to attach to its demo)
//   show(app)   the app the window shows: its chat has the focus (and, ?single, is the one drawn)
//   reveal()    shows the chats (once attached and their first scenes built)
const params = new URLSearchParams(location.search);
const apps = (params.get('apps') ?? 'smartdoc,smartspec').split(',');
if (params.has('single')) document.body.classList.add('single');
const columnsEl = document.querySelector('.chat-columns');
const frames = new Map();
for (const app of apps) {
  const column = document.createElement('div');
  column.className = 'chat-column';
  column.dataset.app = app;
  const frame = document.createElement('iframe');
  frame.src = `demos/${app}/demo-chat.html?bare`;
  frame.title = `${app}'s chat`;
  frame.tabIndex = -1;
  column.append(frame);
  columnsEl.append(column);
  frames.set(app, frame);
}
const loaded = Promise.all([...frames.values()].map((frame) => new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }))));
let focused = apps[0];
function focus() {
  for (const [app, frame] of frames) {
    frame.parentElement.classList.toggle('shown', app === focused);
    const doc = frame.contentDocument;
    if (!doc?.head) continue;
    if (!doc.getElementById('site-idle')) {
      const style = doc.createElement('style');
      style.id = 'site-idle';
      style.textContent = '.site-idle .chat-tab.focused::after { display: none; }';
      doc.head.append(style);
    }
    doc.documentElement.classList.toggle('site-idle', app !== focused);
  }
}
window.siteChat = {
  apps,
  loaded,
  frame: (app) => frames.get(app),
  show(app) {
    focused = app;
    focus();
  },
  reveal() {
    focus();
    for (const frame of frames.values()) frame.classList.add('ready');
  },
};
loaded.then(focus);
window.dispatchEvent(new Event('site-chat'));
