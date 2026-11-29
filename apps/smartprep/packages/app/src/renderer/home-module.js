// SmartPrep's home as a module, for SmartDesktop's Home (@smartdesktop/ui's renderer/home-module.js):
// the topics' column, drawn in the home's own element, with what Home does beside it: New Topic's
// card (File › New Topic), the icon picker and the chat's lines. Built as `home-module.js` (see
// vite.config.js); SmartPrep's own Home tab (without SmartDesktop) is its index.html, as before.
import css from './styles.css?inline';
import { STATUS_MARKUP } from './app-markup.js';
import { homeModule } from '@smartdesktop/ui/renderer/home-module.js';
import { createIconPicker } from '@smartdesktop/ui/renderer/icon-picker.js';
import { createTopics } from './topics.js';
import { startChat } from './chat-link.js';

export const { mount } = homeModule({
  css,
  status: { markup: STATUS_MARKUP, name: 'SmartPrep', kind: 'smartprep', askFor: 'help you prepare in SmartPrep' },
  start(body, api, { layer }) {
    const content = Object.assign(document.createElement('main'), { className: 'content' });
    // (Home has no toolbar or actions bar: these stay empty, out of the page.)
    const bottomBar = document.createElement('footer');
    const goal = document.createElement('div');
    body.append(content);
    const iconPicker = createIconPicker({ api, layer });
    api.onIconPicker?.((request) => iconPicker.open(request));
    const chat = startChat(api);
    return createTopics({ el: content, bottomBar, goal, api, layer, onShown: chat.shown, onCards: chat.cards, onNote: chat.note, onAsk: chat.ask, onChooseIcon: (request) => iconPicker.open(request) });
  },
});
