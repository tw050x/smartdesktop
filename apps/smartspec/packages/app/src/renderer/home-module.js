// SmartSpec's home as a module, for SmartDesktop's Home (@smartdesktop/ui's renderer/home-module.js):
// the domains' columns, then the schematics and their drafts, drawn in the home's own element, with
// what Home does beside it: New Schematic's card (File › New Schematic), the icon picker and the
// chat's lines. Built as `home-module.js` (see vite.config.js); SmartSpec's own Home tab (without
// SmartDesktop) is its index.html, as before.
import css from './styles.css?inline';
import { STATUS_MARKUP } from './app-markup.js';
import { homeModule } from '@smartdesktop/ui/renderer/home-module.js';
import { createIconPicker } from '@smartdesktop/ui/renderer/icon-picker.js';
import { createSchemas } from './schemas.js';
import { startChat } from './chat-link.js';

export const { mount } = homeModule({
  css,
  status: { markup: STATUS_MARKUP, name: 'SmartSpec', kind: 'smartspec', askFor: 'design something in SmartSpec' },
  start(body, api, { layer }) {
    const content = Object.assign(document.createElement('main'), { className: 'content' });
    // (Home has no toolbar or actions bar: what a schematic's tab has there stays empty, in a toolbar
    // of its own that never shows, as schemas.js measures where its parts sit.)
    const toolbar = Object.assign(document.createElement('div'), { hidden: true });
    const part = (tag = 'div') => toolbar.appendChild(Object.assign(document.createElement(tag), { hidden: true }));
    body.append(content, toolbar);
    const iconPicker = createIconPicker({ api, layer });
    api.onIconPicker?.((request) => iconPicker.open(request));
    const chat = startChat(api);
    return createSchemas({
      el: content,
      bottomBar: part('footer'),
      crumbs: part('nav'),
      draftNav: part(),
      modeCard: part(),
      focusMenu: part(),
      viewSwitch: part(),
      api,
      layer,
      onShown: chat.shown,
      onCards: chat.cards,
      onAsk: chat.ask,
      onNote: chat.note,
      onChooseIcon: (request) => iconPicker.open(request),
    });
  },
});
