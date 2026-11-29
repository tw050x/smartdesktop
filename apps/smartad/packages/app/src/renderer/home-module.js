// SmartAd's home as a module, for SmartDesktop's Home (@smartdesktop/ui's renderer/home-module.js):
// the ads' columns, drawn in the home's own element, with what Home does beside it: New Ad's card
// (File › New Ad), the icon picker and the chat's lines. Built as `home-module.js` (see
// vite.config.js); SmartAd's own Home tab (without SmartDesktop) is its index.html, as before.
import css from './styles.css?inline';
import { STATUS_MARKUP } from './app-markup.js';
import { homeModule } from '@smartdesktop/ui/renderer/home-module.js';
import { createIconPicker } from '@smartdesktop/ui/renderer/icon-picker.js';
import { createAds } from './ads.js';
import { startChat } from './chat-link.js';

export const { mount } = homeModule({
  css,
  status: { markup: STATUS_MARKUP, name: 'SmartAd', kind: 'smartad', askFor: 'design an ad in SmartAd' },
  start(body, api, { layer }) {
    const content = Object.assign(document.createElement('main'), { className: 'content' });
    // (Home shows no ad, toolbar or actions bar: these stay empty, out of the page.)
    const adView = Object.assign(document.createElement('div'), { hidden: true });
    const bottomBar = document.createElement('footer');
    const draftNav = document.createElement('div');
    body.append(content);
    const iconPicker = createIconPicker({ api, layer });
    api.onIconPicker?.((request) => iconPicker.open(request));
    const chat = startChat(api);
    return createAds({ el: content, adView, bottomBar, draftNav, api, layer, onShown: chat.shown, onCards: chat.cards, onNote: chat.note, onChooseIcon: (request) => iconPicker.open(request) });
  },
});
