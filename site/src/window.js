// The site's app window (window.html): SmartDesktop's window as the app draws it. Its top bar is the
// family's own (@smartdesktop/ui's tab-strip.js, the code SmartDesktop's windows run), given the
// window's tabs by a stand-in for the app's API; each tab's pane is that app's demo, with its own top
// bar off (?bare), or a still for an app with no demo yet. The AI's pill shows in a tab while its
// demo's AI is at work, as the demo's stand-in API says (its chat running).
//
// The home page drives it, through window.siteWindow:
//   show(id)    makes a tab the one showing
//   ready(id)   resolves with { demo, api, frame } once that tab's demo is loaded (null for a still)
//   tabs        the tabs, as below
import { createTabStrip } from './ui/renderer/tab-strip.js';

// The window's tabs: Home, then one for each app's work (the site's own made-up work, as the demos').
const TABS = [
  { id: 'smartdoc', title: 'Alex CV', icon: 'contact', demo: 'smartdoc' },
  { id: 'smartspec', title: 'Checkout', icon: 'shopping-cart', demo: 'smartspec' },
  { id: 'smartplan', title: 'Fernway website relaunch', icon: 'rocket', still: 'boards', cut: 56 },
  { id: 'smartprep', title: 'Backend engineer at Larder', icon: 'briefcase', still: 'topics', cut: 56 },
];

const panesEl = document.querySelector('.panes');
const dark = matchMedia('(prefers-color-scheme: dark)');
let active = TABS[0].id;
const running = new Set(); // the tabs whose AI is at work

const strip = createTabStrip({ el: document.getElementById('tab-strip'), api: {} });
function render() {
  strip.render({
    tabs: [
      { id: 'home', home: true, active: false },
      ...TABS.map((tab) => ({ id: tab.id, title: tab.title, icon: tab.icon, active: tab.id === active, ai: running.has(tab.id) ? 'Claude' : null })),
    ],
    back: false,
    forward: false,
    status: { state: 'running', label: 'Ready' },
  });
  for (const pane of panesEl.children) pane.classList.toggle('shown', pane.dataset.id === active);
}

// Each tab's pane: its demo loaded at once (so a tab chosen later is ready), or its still.
const loading = new Map(); // id → Promise of { demo, api, frame }
for (const tab of TABS) {
  const pane = document.createElement('div');
  pane.className = 'pane';
  pane.dataset.id = tab.id;
  panesEl.append(pane);
  if (tab.still) {
    const img = document.createElement('img');
    img.alt = '';
    const set = () => {
      img.src = `shots/${tab.still}-${dark.matches ? 'dark' : 'light'}.webp`;
    };
    set();
    dark.addEventListener('change', set);
    pane.style.setProperty('--cut', `${tab.cut ?? 0}px`);
    pane.append(img);
    loading.set(tab.id, Promise.resolve(null));
    continue;
  }
  const frame = document.createElement('iframe');
  frame.src = `demos/${tab.demo}/demo.html?bare`;
  frame.title = `${tab.title}, in ${tab.demo}`;
  frame.tabIndex = -1;
  pane.append(frame);
  loading.set(tab.id, new Promise((resolve) => {
    frame.addEventListener('load', async () => {
      while (!frame.contentWindow.demo) await new Promise((r) => setTimeout(r, 30));
      const api = frame.contentWindow.demoApi;
      // The AI's pill while its chat's conversation runs.
      api?.onAgentEvent?.((event) => {
        if (event?.type !== 'running') return;
        if (event.running) running.add(tab.id);
        else running.delete(tab.id);
        render();
      });
      resolve({ demo: frame.contentWindow.demo, api, frame });
    }, { once: true });
  }));
}

window.siteWindow = {
  tabs: TABS,
  show(id) {
    if (id === active) return;
    active = id;
    render();
  },
  ready: (id) => loading.get(id),
  // A demo's frame showing what it's drawn (once its first scene is built).
  reveal(id) {
    panesEl.querySelector(`[data-id="${id}"] iframe`)?.classList.add('ready');
  },
};
render();
window.dispatchEvent(new Event('site-window'));
