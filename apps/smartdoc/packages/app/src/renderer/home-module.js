// SmartDoc's home as a module, for SmartDesktop's Home (@smartdesktop/ui's renderer/home-module.js):
// the documents' columns (a column for each folder open), then the variations and drafts, drawn in
// the home's own element, with what Home does beside it: the new variation card and the icon
// picker. Built as `home-module.js` (see vite.config.js); SmartDoc's own Home tab (without
// SmartDesktop) is its index.html, as before. (Dropping a PDF on home to open it needs the file's
// place on this Mac, which only a page of SmartDoc's own has.)
import css from './styles.css?inline';
import { STATUS_MARKUP } from './app-markup.js';
import { homeModule } from '@smartdesktop/ui/renderer/home-module.js';
import { createIconPicker } from '@smartdesktop/ui/renderer/icon-picker.js';
import { createHome } from './home.js';
import { createVariationCard } from './variation-card.js';

// The new variation card, as app-markup.js has it.
const VARIATION_CARD = `
  <form method="dialog">
    <h2 id="variation-title">New variation</h2>
    <p id="variation-message"></p>
    <label for="variation-purpose">What’s the variation for?</label>
    <textarea id="variation-purpose" rows="4" placeholder="For example: tailor it to the product lead role at Acme. Paste the job spec here."></textarea>
    <div class="variation-buttons">
      <button class="secondary-button" type="button" id="variation-cancel">Cancel</button>
      <button class="primary-button" type="submit" id="variation-copy">Copy the prompt</button>
    </div>
  </form>`;

export const { mount } = homeModule({
  css,
  tips: false, // no tooltips in SmartDoc's pages (the user's choice, 2026-12-08)
  status: { markup: STATUS_MARKUP, name: 'SmartDoc', kind: 'smartdoc', askFor: 'review your document' },
  start(body, api, { layer }) {
    // (The page's own home sits in its empty state, laid over where a document's pages would be.)
    const empty = Object.assign(document.createElement('div'), { className: 'empty-state' });
    const homeEl = Object.assign(document.createElement('div'), { className: 'home' });
    empty.append(homeEl);
    const dialog = Object.assign(document.createElement('dialog'), { className: 'variation-dialog', innerHTML: VARIATION_CARD });
    dialog.setAttribute('aria-labelledby', 'variation-title');
    body.append(empty, dialog);
    const iconPicker = createIconPicker({ api, layer });
    api.onIconPicker?.((request) => iconPicker.open(request));
    // (Home's rows choose an icon through `api.chooseIcon`, as app-shell.js gives it.)
    api.chooseIcon = (request) => iconPicker.open(request);
    const newVariation = createVariationCard({ dialog, api });
    api.onVariationRequested?.(newVariation);
    const home = createHome({ homeEl, api, layer, onNewVariation: newVariation });
    api.onRecentDocuments?.((documents) => home.update(documents));
    // A document made from a draft shows on the home screen.
    api.onDocumentMade?.((docId) => home.select(docId));
    const ready = api.recentDocuments().then((documents) => home.update(documents));
    return { ready, stop: () => home.stop() };
  },
});
