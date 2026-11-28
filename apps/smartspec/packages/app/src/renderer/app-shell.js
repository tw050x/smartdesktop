import { APP_MARKUP } from './app-markup.js';
import { watchArrowKeys } from '@smartdesktop/ui/renderer/arrow-nav.js';
import { createTabStrip } from '@smartdesktop/ui/renderer/tab-strip.js';
import { installTooltips } from '@smartdesktop/ui/renderer/tooltips.js';
import { rubberBandAll } from '@smartdesktop/ui/renderer/rubber-band.js';
import { createIconPicker } from '@smartdesktop/ui/renderer/icon-picker.js';
import { createSchemas } from './schemas.js';
import { createServerStatus } from '@smartdesktop/ui/renderer/server-status.js';
import { createSettings } from './settings.js';
import { createUpdateToast } from '@smartdesktop/ui/renderer/update-toast.js';
import { startChat } from './chat-link.js';
import './selection.js';

// The window's interface, given the API it works through (window.smartspec, from the preload
// script, talking to the main process). It fills the empty body with the window's markup first.
export function startApp(api) {
  document.body.innerHTML = APP_MARKUP;
  document.body.classList.add(`platform-${api.platform}`);
  // Which tab this is: Home (the only one showing home) or a schematic's (see main.js). The website's
  // demo is neither: it's a whole window, and draws the window's top bar itself (tab-strip.js).
  if (api.tabKind) document.body.classList.add(`${api.tabKind}-tab`);
  else {
    const stripEl = document.getElementById('tab-strip');
    stripEl.hidden = false;
    const strip = createTabStrip({ el: stripEl, api });
    api.onTabs?.((state) => strip.render(state));
  }
  api.onFullScreenChange((isFullScreen) => document.body.classList.toggle('full-screen', isFullScreen));
  const tooltips = installTooltips();
  // Every scrolling area rubber banded at its ends, as the chat's (rubber-band.js).
  rubberBandAll();
  // The window's top bar's tooltips, drawn here, over this page (see tooltips.js).
  api.onStripTip?.((tip) => (tip ? tooltips.showAt(tip.text, tip.box, { plain: tip.plain }) : tooltips.hide()));
  // Choosing a schematic's icon, from its tab's right-click menu (or its home row's: see schemas.js).
  const iconPicker = createIconPicker({ api });
  api.onIconPicker?.((request) => iconPicker.open(request));
  // The lower halves of the pills under the tab showing and the tab pointed at in the window's top
  // bar (see tab-strip.js).
  const tabLines = ['active', 'hover'].map(() => Object.assign(document.createElement('div'), { className: 'tab-hover-pill below', hidden: true }));
  document.body.append(...tabLines);
  api.onTabLines?.((lines) => {
    [lines?.active, lines?.hover].forEach((box, i) => {
      tabLines[i].hidden = !box;
      if (box) Object.assign(tabLines[i].style, { left: `${box.left}px`, width: `${box.width}px` });
    });
  });
  const serverStatus = createServerStatus({ api, name: 'SmartSpec', kind: 'smartspec', askFor: 'design something in SmartSpec' });
  api.onAiControl((name) => serverStatus.setAiControl(name));
  createSettings({ dialog: document.getElementById('settings-dialog'), api });
  createUpdateToast({ api, name: 'SmartSpec' });
  const chat = startChat(api);
  createSchemas({ el: document.getElementById('content'), bottomBar: document.getElementById('review-bar'), crumbs: document.getElementById('breadcrumb'), draftNav: document.getElementById('draft-nav'), modeCard: document.getElementById('mode-card'), focusMenu: document.getElementById('focus-menu'), viewSwitch: document.getElementById('view-switch'), api, onShown: chat.shown, onCards: chat.cards, onAsk: chat.ask, onNote: chat.note, onChooseIcon: (request) => iconPicker.open(request) });
  watchArrowKeys();
}
