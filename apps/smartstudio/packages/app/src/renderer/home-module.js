// SmartStudio's home as a module, for SmartDesktop's Home (@smartdesktop/ui's
// renderer/home-module.js): the projects' column, drawn in the home's own element, with what Home
// does beside it: the icon picker and the chat's lines. Built as `home-module.js` (see
// vite.config.js); SmartStudio's own Home tab (without SmartDesktop) is its index.html, as before.
import css from './styles.css?inline';
import { STATUS_MARKUP } from './app-markup.js';
import { homeModule } from '@smartdesktop/ui/renderer/home-module.js';
import { createIconPicker } from '@smartdesktop/ui/renderer/icon-picker.js';
import { createStudio } from './studio.js';
import { startChat } from './chat-link.js';

export const { mount } = homeModule({
  css,
  status: { markup: STATUS_MARKUP, name: 'SmartStudio', kind: 'smartstudio', askFor: 'make something in SmartStudio' },
  start(body, api, { layer }) {
    const content = Object.assign(document.createElement('main'), { className: 'content' });
    // (Home has no toolbar or actions bar: these stay empty, out of the page.)
    const bottomBar = document.createElement('footer');
    const goal = document.createElement('div');
    body.append(content);
    const iconPicker = createIconPicker({ api, layer });
    api.onIconPicker?.((request) => iconPicker.open(request));
    const chat = startChat(api);
    return createStudio({ el: content, bottomBar, goal, api, layer, onShown: chat.shown, onCards: chat.cards, onNote: chat.note, onAsk: chat.ask, onChooseIcon: (request) => iconPicker.open(request) });
  },
});
