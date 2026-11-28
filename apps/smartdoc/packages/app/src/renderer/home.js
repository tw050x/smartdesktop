// The home screen, shown with no document open: columns to browse the documents in the list, in the
// family's column browser (@smartdesktop/ui's renderer/column-browser.js: each choice adds a column
// on the right, the row of them scrolling sideways). Choosing a document lists its variations ("Original", its own drafts, then one per
// purpose, such as a job a CV is tailored to); choosing a variation lists its drafts, newest
// first, each with a line for each review it has (one per tool: where it stands), which opens
// the draft in that tool. Clicking a draft opens it in the tool it was last used in. Right-clicking a draft gives a menu to start a new variation
// from it (the variation card, with a prompt for the AI) or make it a document of its own.
// Right-clicking a document gives a menu to cut it or delete it for good.
//
// The first column is the top level, its folders and documents sorted together (see home-level.js);
// opening a folder adds a column of its own after it (the user's choice, 2026-11-26: no path back
// above the list, the columns are the path), so folders nest to any depth, a column each. The first
// column's title is what home shows, to choose another app's (home-type.js). Things move by
// dragging onto a folder or a column's list, where hovering over a folder opens it on the way; or by
// Cut and Paste. Folders only organise the list (see @smartdesktop/ui/main/folders.js).
//
// What waits on the user shows as a pill: on a draft, what its review needs (Decide, Apply), and a
// draft preview waiting as a row of its own at the top of the drafts; on a variation, a document and
// a folder, the most pressing of what's in it, a draft preview first (home-review-state.js).
//
// Documents, variations and drafts can have labels the user defines, at the bottom of their rows:
// right-click an item to add one, typing a name or choosing one of its scope, and right-click a label
// for its color. Labels show on everything below the item they're on (see main/labels.js).

import { iconSvg } from '@smartdesktop/ui/main/icons.js';
import { fillFocusCard } from './focus-picker.js';
import { TOOLS } from './tool-switcher.js';
import { takeOverNote } from './take-over-note.js';
import { levelOf } from './home-level.js';
import { actionFor, firstTodo, todoOf } from '../main/home-review-state.js';
import { LABEL_COLORS, NO_LABELS, labelsOn, labelsToChoose } from '../main/labels.js';
import { createColumnBrowser } from '@smartdesktop/ui/renderer/column-browser.js';
import { homeTypePicker } from '@smartdesktop/ui/renderer/home-type.js';
import { sortPicker } from '@smartdesktop/ui/renderer/menu-picker.js';
import { focusedFrom } from '@smartdesktop/ui/renderer/shared-styles.js';

const icon = (paths, size = 14) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const arrowIcon = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M16.18,13H4V11H16.18l-5.6-5.6L12,4l8,8l-8,8l-1.42-1.4l5.6-5.6Z"/></svg>';
// Drafts open rather than lead to another column, so theirs is an open icon.
const openIcon = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M5,21q-0.83,0-1.41-0.59T3,19V5Q3,4.17 3.59,3.59T5,3h7V5H5V19H19V12h2v7q0,0.82-0.59,1.41T19,21H5Zm4.7-5.3L8.3,14.3L17.6,5H14V3h7v7H19V6.4L9.7,15.7Z"/></svg>';
const folderIcon = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>';
const newFolderIcon = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M12 11v5M9.5 13.5h5"/></svg>';
// New document and New variation, as New folder is: a page with a plus, and a copy with a plus (a
// variation is the document copied to go its own way). The user's choice, 2026-11-27: it was a plus.
const newDocumentIcon = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8Z"/><path d="M14 3v5h5"/><path d="M12 11.5v6M9 14.5h6"/></svg>';
const newVariationIcon = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16a2 2 0 0 1-1-1.73V5a2 2 0 0 1 2-2h9.27A2 2 0 0 1 16 4"/><path d="M14.5 11.5v6M11.5 14.5h6"/></svg>';
// Each column's sort orders, the first the default. The list comes in its default order; each
// option reorders a copy. The choice is remembered in this window's storage.
const SORTS = {
  documents: [
    ['recent', 'Recently opened', (list) => list],
    ['added', 'Date added', (list) => [...list].sort((a, b) => b.importedAt.localeCompare(a.importedAt))],
    ['name', 'Name', (list) => [...list].sort((a, b) => a.name.localeCompare(b.name))],
  ],
  variations: [
    ['created', 'Date created', (list) => list],
    ['updated', 'Recently updated', (list) => [...list].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))],
    ['name', 'Name', (list) => [...list].sort((a, b) => a.name.localeCompare(b.name))],
  ],
  drafts: [
    ['newest', 'Newest first', (list) => list],
    ['oldest', 'Oldest first', (list) => [...list].reverse()],
  ],
};
const HOVER_OPENS_MS = 500; // holding a dragged item over a folder
const ITEM_TYPE = 'application/x-smartdoc-item';
const formatDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');

// A column: { el, head, title (its h2), tools, list }: its title and sort along the top, then a row
// of its buttons (New folder, New document) under it, at its left (the user's choice), then its list.
// `id` for its list, as the website's demo finds them.
function makeColumn(name, id) {
  const el = Object.assign(document.createElement('section'), { className: 'home-column' });
  el.setAttribute('aria-label', name);
  const head = Object.assign(document.createElement('div'), { className: 'home-column-head' });
  const title = document.createElement('h2');
  title.textContent = name;
  head.append(title);
  const tools = Object.assign(document.createElement('div'), { className: 'home-column-tools', hidden: true });
  const list = Object.assign(document.createElement('ul'), { className: 'home-list' });
  if (id) list.id = id;
  el.append(head, tools, list);
  return { el, head, title, tools, list };
}

// `homeEl`: where the columns go. `onNewVariation(request)`: the new variation card (variation-card.js).
// `layer`: where its cards go (the page's body; the home's own element in SmartDesktop's Home,
// home-module.js). Gives `update(documents)`, `select(docId)` and `stop()`, letting go of what it
// listens to on the page.
export function createHome({ homeEl, api, onNewVariation = null, layer = document.body }) {
  // What it listens to on the page, let go of all at once by `stop()`.
  const listening = [];
  const listen = (target, type, callback, options) => {
    target.addEventListener(type, callback, options);
    listening.push(() => target.removeEventListener(type, callback, options));
  };
  // A subfolder's column lies over its folder's, their titles the breadcrumbs (column-browser.js):
  // one clicked goes back to that folder.
  const browser = createColumnBrowser({
    el: homeEl,
    chooses: (row) => !row.closest('.home-draft'),
    onCrumb: (key) => {
      if (!key?.startsWith('folder:')) return;
      const id = key.slice('folder:'.length);
      showFolder(id === 'top' ? null : id);
    },
  });
  const top = makeColumn('Documents', 'home-documents');
  top.title.replaceChildren(homeTypePicker(api, 'Documents'));
  const variationsColumn = makeColumn('Variations', 'home-variations');
  const draftsColumn = makeColumn('Drafts', 'home-drafts');
  const documentsEl = top.list;
  const variationsEl = variationsColumn.list;
  const draftsEl = draftsColumn.list;
  // Home rises in as it arrives.
  requestAnimationFrame(() => homeEl.classList.add('arriving'));
  // The card for starting a review on a draft, as the top bar's focus menu has it, under the
  // draft's line: its earlier drafts' focuses to run again, or a new one. Copying a prompt makes
  // that draft its document's current place (prepare-draft), where the agent then finds it.
  const startCard = Object.assign(document.createElement('div'), { className: 'tool-card focus-card home-start-card', hidden: true });
  startCard.setAttribute('role', 'dialog');
  startCard.setAttribute('aria-label', 'Start a review');
  layer.append(startCard);
  let startFrom = null; // the line that opened it
  async function openStartCard(line, doc, variationId, draftId, tool) {
    startFrom = line;
    const r = line.getBoundingClientRect();
    startCard.style.left = `${Math.min(r.left, innerWidth - 376)}px`;
    startCard.style.top = `${r.bottom + 6}px`;
    startCard.hidden = false;
    startCard.replaceChildren(Object.assign(document.createElement('p'), { className: 'focus-loading', textContent: 'Loading…' }));
    let focuses;
    try {
      focuses = await api.focusesFor(doc.id, variationId, draftId, tool);
    } catch {
      focuses = { current: [], earlier: [] };
    }
    if (startFrom !== line) return;
    fillFocusCard(startCard, { tool, doc, focuses, copyText: api.copyText, onCopy: () => api.prepareDraft(doc.id, variationId, draftId, tool) });
    const note = takeOverNote(api);
    if (note) startCard.append(note);
    // Above the line instead if it would run off the bottom of the window.
    const h = startCard.offsetHeight;
    if (r.bottom + 6 + h > innerHeight - 8) startCard.style.top = `${Math.max(8, r.top - 6 - h)}px`;
    startCard.querySelector('.focus-goal-input')?.focus();
  }
  function closeStartCard() {
    startCard.hidden = true;
    startFrom = null;
  }
  listen(document, 'pointerdown', (e) => {
    if (!startCard.hidden && !startCard.contains(e.target) && !startFrom?.contains(e.target)) closeStartCard();
  });
  listen(document, 'keydown', (e) => {
    if (e.key === 'Escape' && !startCard.hidden) closeStartCard();
  });

  let documents = [];
  let selected = { doc: null, variation: null };
  let tree = null; // the selected document's variations and drafts
  let loading = 0;
  // A sort at the right of every column's title (the user's choice, 2026-11-26), the family's
  // (menu-picker.js): its name, then its icon, opening a menu of the sorts. The documents' sort is
  // every folder's column's, each column with its own button, all kept alike.
  const sorts = {};
  const documentSorts = new Set();
  const render = { documents: () => renderDocuments(), variations: () => renderVariations(), drafts: () => renderDrafts() };
  function sortFor(column) {
    const picker = sortPicker({
      key: `home-sort-${column}`,
      sorts: SORTS[column],
      onChange: (id) => {
        sorts[column] = picker;
        if (column === 'documents') for (const other of documentSorts) other.set(id);
        render[column]();
      },
    });
    sorts[column] = picker;
    if (column === 'documents') documentSorts.add(picker);
    return picker;
  }
  top.head.append(sortFor('documents').el);
  variationsColumn.head.append(sortFor('variations').el);
  // + under the variations' title (the user's choice, 2026-11-26): a new variation, from the latest
  // draft of the variation chosen, else the original's, with the card asking what it's for.
  if (onNewVariation) {
    variationsColumn.tools.append(iconButton(newVariationIcon, 'New variation', () => {
      if (!tree) return;
      const from = tree.variations.find((v) => v.id === selected.variation) ?? tree.variations.find((v) => v.id === 'original') ?? tree.variations[0];
      if (!from) return;
      onNewVariation({ docId: tree.id, docName: tree.name, variationId: from.id, variationName: from.name, draft: from.drafts.length - 1 });
    }));
    variationsColumn.tools.hidden = false;
  }
  draftsColumn.head.append(sortFor('drafts').el);
  const sorted = (column, list) => sorts[column].order(list);

  // (Arrow keys between rows and columns: the column browser's.)

  // --- Labels --------------------------------------------------------------------------------
  const labelsEnabled = Boolean(api.labels);
  let labelState = NO_LABELS;
  let labelling = null; // the path of the item a label is being added to, and what's typed so far
  let labelTyped = '';
  const sameItem = (a, b) => a?.join('/') === b?.join('/');
  function renderLabelled() {
    renderDocuments();
    renderVariations();
    renderDrafts();
  }
  function startLabelling(item) {
    labelling = item;
    labelTyped = '';
    renderLabelled();
  }
  function stopLabelling() {
    if (!labelling) return;
    labelling = null;
    renderLabelled();
  }
  if (labelsEnabled) {
    api.onLabels((next) => {
      labelState = next;
      renderLabelled();
    });
    api.labels().then((next) => {
      labelState = next;
      renderLabelled();
    });
    api.onLabelRequested(startLabelling);
    listen(document, 'pointerdown', (e) => {
      if (labelling && !e.target.closest?.('.home-label-editor')) stopLabelling();
    });
  }
  // A label's right-click menu: its color, and taking it off the item it's on. `item` is null where
  // it isn't on the item, inherited from above or still to be chosen.
  function labelMenu(label, item) {
    openMenu([
      ...LABEL_COLORS.map(([id, name]) => ({ id, label: id === label.color ? `✓ ${name}` : name })),
      ...(item ? [{ separator: true }, { id: 'remove', label: 'Remove Label' }] : []),
    ], {
      ...Object.fromEntries(LABEL_COLORS.map(([id]) => [id, () => api.setLabelColor(label.id, id)])),
      remove: () => api.removeLabel(item, label.id),
    });
  }
  function labelChip(label, onMenu) {
    const chip = el('span', 'home-label', label.name);
    chip.style.setProperty('--label-color', LABEL_COLORS.find(([id]) => id === label.color)[2]);
    chip.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      onMenu();
    });
    return chip;
  }
  // The labels at the bottom of an item's row, if it has any.
  function labelsRow(item) {
    const shown = labelsOn(labelState, item);
    if (!shown.length) return null;
    const row = el('span', 'home-labels');
    for (const label of shown) {
      const chip = labelChip(label, () => labelMenu(label, label.inherited ? null : item));
      if (label.inherited) chip.title = 'Inherited from above';
      row.append(chip);
    }
    return row;
  }
  // Where a label is typed, or chosen from those its scope already has. It stays open to add more,
  // until Esc, Enter with nothing typed or a click elsewhere.
  function labelEditor(item) {
    if (!sameItem(labelling, item)) return null;
    const editor = el('div', 'home-label-editor');
    const input = el('input', 'home-folder-name');
    input.value = labelTyped;
    input.placeholder = 'Label name';
    input.setAttribute('aria-label', 'Label name');
    input.addEventListener('input', () => {
      labelTyped = input.value;
    });
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') stopLabelling();
      if (e.key !== 'Enter') return;
      const name = input.value.trim();
      if (!name) return stopLabelling();
      labelTyped = '';
      input.value = '';
      api.addLabel(item, name);
    });
    editor.append(input);
    const choices = labelsToChoose(labelState, item);
    if (choices.length) {
      const list = el('div', 'home-labels');
      for (const label of choices) {
        const chip = labelChip(label, () => labelMenu(label, null));
        chip.classList.add('home-label-choice');
        chip.addEventListener('click', () => api.addLabel(item, label.name));
        list.append(chip);
      }
      editor.append(list);
    }
    requestAnimationFrame(() => input.focus());
    return editor;
  }

  // --- Folders -------------------------------------------------------------------------------
  const foldersOn = Boolean(api.showHomeMenu);
  let folderState = { folders: [], placement: {} };
  let shownFolder = null; // the last folder open (each before it on its path has a column too), or null for the top level
  let naming = null; // a name being typed: { folderId } to rename, or { parentId } for a new folder
  let cut = null; // { kind: 'document' | 'folder', id }, waiting to be pasted
  let drag = null; // { kind, id, from, itemEl, dropped }
  let hover = null; // { key, timer }: a dragged item held over something that opens

  const folderOf = (docId) => folderState.placement[docId] ?? null;
  const folderById = (id) => folderState.folders.find((f) => f.id === id);
  const foldersIn = (parentId) => folderState.folders.filter((f) => (f.parentId ?? null) === parentId).sort((a, b) => a.name.localeCompare(b.name));
  const documentsIn = (folderId) => documents.filter((d) => folderOf(d.id) === folderId);
  // What a folder's documents wait on the user for, at any depth (see todoOf).
  const todoInFolder = (folderId, seen = new Set()) => {
    if (seen.has(folderId)) return null;
    seen.add(folderId);
    return firstTodo([...documentsIn(folderId).map((d) => d.todo), ...foldersIn(folderId).map((f) => todoInFolder(f.id, seen))]);
  };
  // A title with the pill saying what it waits on the user for, beside it or under it if it doesn't fit.
  const titleWith = (title, todo) => {
    const head = el('span', 'home-title-row');
    head.append(title);
    if (todo) {
      const pills = el('span', 'home-pills');
      pills.append(el('span', 'home-pill', todo));
      head.append(pills);
    }
    return head;
  };
  function pathTo(folderId) {
    const path = [];
    const seen = new Set();
    for (let f = folderById(folderId); f && !seen.has(f.id); f = folderById(f.parentId)) {
      seen.add(f.id);
      path.unshift(f);
    }
    return path;
  }
  // Whether an item can go to a place: not where it is already, nor a folder inside itself.
  function canGo({ kind, id }, place) {
    if (kind === 'document') return folderOf(id) !== place;
    if ((folderById(id)?.parentId ?? null) === place) return false;
    return !pathTo(place).some((f) => f.id === id);
  }
  const moveItem = ({ kind, id }, place) => (kind === 'document' ? api.moveDocument(id, place) : api.moveFolder(id, place));

  // Opening a folder adds its column after the one it's in, those after that going (and the
  // document chosen, unless it's in there). Opened by the user (not by a drag), its first row takes
  // the focus, so the keyboard carries on from there.
  function showFolder(id, { keepSelection = false, focus = false } = {}) {
    shownFolder = id;
    naming = null;
    if (!keepSelection) followList();
    renderDocuments();
    if (focus) folderColumn(id).list.querySelector('.home-row')?.focus();
  }

  // Each folder open has a column of its own, made as it opens: its name, New folder and New
  // document, and its list, which takes what's dropped on it.
  const folderColumns = new Map(); // folder id → column
  function iconButton(icon, label, onClick) {
    const button = el('button', 'icon-button home-new-folder');
    button.type = 'button';
    button.innerHTML = icon;
    button.setAttribute('aria-label', label);
    button.title = label;
    button.addEventListener('click', onClick);
    return button;
  }
  function setUpColumn(column, place) {
    if (!foldersOn) return;
    // An empty document, named here, in this column's folder (as SmartSpec's + makes a domain).
    column.tools.append(iconButton(newFolderIcon, 'New folder', () => startNaming({ parentId: place })));
    if (api.createDocument) column.tools.append(iconButton(newDocumentIcon, 'New document', () => startNaming({ parentId: place, document: true })));
    column.tools.hidden = false;
    dropTarget(column.list, () => place);
    column.list.addEventListener('contextmenu', (e) => {
      if (e.target.closest('.home-item')) return;
      e.preventDefault();
      openMenu([...(api.createDocument ? [{ id: 'document', label: 'New Document' }] : []), { id: 'new', label: 'New Folder' }, pasteItem(place)], { document: () => startNaming({ parentId: place, document: true }), new: () => startNaming({ parentId: place }), paste: () => paste(place) });
    });
  }
  function folderColumn(place) {
    if (place === null) return top;
    let column = folderColumns.get(place);
    if (!column) {
      column = makeColumn(folderById(place)?.name ?? '');
      column.title.className = 'home-column-name';
      column.head.append(sortFor('documents').el);
      setUpColumn(column, place);
      folderColumns.set(place, column);
    }
    return column;
  }
  setUpColumn(top, null);
  if (foldersOn) {
    api.onFolders((next) => {
      folderState = next;
      afterFoldersChange();
    });
    api.folders().then((next) => {
      folderState = next;
      afterFoldersChange();
    });
    // The Edit menu's Cut and Paste, and their keys, outside anything being typed in.
    const typing = (e) => e.target.closest?.('input, textarea, select, [contenteditable]') || !documentsEl.offsetParent;
    listen(document, 'cut', (e) => {
      if (typing(e) || window.getSelection()?.toString()) return;
      const folderId = focusedFrom(homeEl)?.closest?.('[data-folder]')?.dataset.folder;
      if (folderId) cutItem({ kind: 'folder', id: folderId });
      else if (selected.doc && folderOf(selected.doc) === shownFolder) cutItem({ kind: 'document', id: selected.doc });
    });
    listen(document, 'paste', (e) => {
      if (!typing(e) && cut) paste();
    });
    listen(document, 'keydown', (e) => {
      if (e.key === 'Escape' && cut && documentsEl.offsetParent) cutItem(null);
    });
  }

  function afterFoldersChange() {
    if (shownFolder && !folderById(shownFolder)) shownFolder = null;
    if (cut && !itemExists(cut)) cut = null;
    followList();
    renderDocuments();
  }
  // The other columns show a document chosen in the last folder open, unless a drag is on its way
  // through. Nothing is ever chosen but by the user (the user's choice, 2026-11-26: each column
  // waits for a click to show the next), so with none chosen there, none.
  function followList() {
    if (drag || !selected.doc || folderOf(selected.doc) === shownFolder) return;
    selected = { doc: null, variation: null };
    load();
  }
  const itemExists = ({ kind, id }) => (kind === 'folder' ? folderById(id) : documents.some((d) => d.id === id));

  function cutItem(item) {
    cut = item;
    renderDocuments();
  }
  // Into a column's folder (the last open, from the Edit menu).
  const pasteItem = (place) => ({ id: 'paste', label: 'Paste', enabled: Boolean(cut && canGo(cut, place)) });
  async function paste(place = shownFolder) {
    if (!cut || !canGo(cut, place)) return;
    const item = cut;
    cut = null;
    await moveItem(item, place);
  }
  async function openMenu(items, actions) {
    const chosen = await api.showHomeMenu(items);
    actions[chosen]?.();
  }

  function startNaming(target) {
    naming = target;
    renderDocuments();
  }
  // A row to type a name in. Enter or leaving it keeps the name; Esc, nothing typed or no change
  // leaves things as they were.
  // With `suffix` (a document's ".pdf"), it shows faintly just after what's typed, as if part of it,
  // but isn't in the field: it's added to the name when it's kept, unless typed already.
  // The row is a skeleton of the entry it makes (the user's choice, 2026-11-28): its icon, then the
  // name where its title goes, typed in, and a placeholder bar where its line under it goes.
  function nameRow(value, placeholder, save, done, { suffix = null, icon = null } = {}) {
    const item = el('li', 'home-item home-naming');
    const title = el('span', 'home-naming-title');
    if (icon) {
      const mark = el('span', 'home-naming-icon');
      mark.innerHTML = icon;
      title.append(mark);
    }
    item.append(title);
    const input = el('input', 'home-folder-name');
    input.value = value;
    input.placeholder = placeholder;
    input.setAttribute('aria-label', placeholder);
    if (suffix) {
      // A copy of the text, invisible, with the suffix after it, laid over the field in its font and
      // padding, and scrolled with it, so the suffix always sits at the end of the text.
      const typed = el('span', 'home-name-typed');
      const after = el('span', 'home-name-suffix', suffix);
      const ghost = el('span', 'home-name-ghost');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.append(typed, after);
      const field = el('span', 'home-name-field');
      field.append(input, ghost);
      const follow = () => {
        typed.textContent = input.value;
        after.hidden = !input.value || input.value.trim().toLowerCase().endsWith(suffix.toLowerCase());
        ghost.scrollLeft = input.scrollLeft;
      };
      for (const event of ['input', 'scroll', 'keyup', 'select', 'focus']) input.addEventListener(event, () => requestAnimationFrame(follow));
      follow();
      const keep = save;
      save = (name) => keep(name.toLowerCase().endsWith(suffix.toLowerCase()) ? name : `${name}${suffix}`);
      title.append(field);
    }
    let finished = false;
    const finish = async (keep) => {
      if (finished) return;
      finished = true;
      const name = input.value.trim();
      done();
      if (keep && name && name !== value) await save(name);
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
    if (!suffix) title.append(input);
    item.append(el('span', 'home-naming-bar'));
    requestAnimationFrame(() => {
      input.focus();
      input.select();
    });
    return item;
  }
  function namingRow() {
    const target = naming;
    const done = () => {
      naming = null;
      renderDocuments();
    };
    if (target.document) return nameRow('', 'Document name', (name) => api.createDocument(name, target.parentId), done, { suffix: '.pdf', icon: iconSvg('file-text', 15) });
    if (target.docId) {
      const name = documents.find((d) => d.id === target.docId)?.name ?? '';
      const icon = documents.find((d) => d.id === target.docId)?.icon ?? 'file-text';
      return nameRow(name.replace(/\.pdf$/i, ''), 'Document name', (next) => api.renameDocument(target.docId, next), done, { suffix: '.pdf', icon: iconSvg(icon, 15) });
    }
    const save = target.folderId ? (name) => api.renameFolder(target.folderId, name) : (name) => api.createFolder(name, target.parentId);
    return nameRow(target.folderId ? folderById(target.folderId)?.name ?? '' : '', 'Folder name', save, done, { icon: folderIcon });
  }

  // Something a dragged item can be dropped on. `place()` is where that puts it; with `opens`, held
  // over it for a moment it opens there instead, and the drag carries on.
  function dropTarget(node, place, { opens = false, key = null } = {}) {
    const leave = () => {
      node.classList.remove('home-drop');
      if (opens && hover?.key === (key ?? place())) stopHover();
    };
    node.addEventListener('dragover', (e) => {
      if (!drag) return;
      e.stopPropagation();
      const to = place();
      // A folder doesn't open as itself is dragged over it.
      if (opens && !hover && to !== drag.id) {
        hover = { key: key ?? to, timer: setTimeout(() => {
          hover = null;
          showFolder(to, { keepSelection: true });
        }, HOVER_OPENS_MS) };
      }
      if (!canGo(drag, to)) {
        e.dataTransfer.dropEffect = 'none';
        return;
      }
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      node.classList.add('home-drop');
    });
    // Moving between a target's own parts fires dragleave too; only leaving its bounds counts.
    node.addEventListener('dragleave', (e) => {
      const box = node.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX >= box.right || e.clientY < box.top || e.clientY >= box.bottom) leave();
    });
    node.addEventListener('drop', async (e) => {
      if (!drag) return;
      e.preventDefault();
      e.stopPropagation();
      leave();
      stopHover();
      const to = place();
      if (!canGo(drag, to)) return;
      drag.dropped = true;
      await moveItem(drag, to);
    });
  }
  function stopHover() {
    clearTimeout(hover?.timer);
    hover = null;
  }
  function makeDraggable(item, kind, id) {
    if (!foldersOn) return;
    item.draggable = true;
    item.addEventListener('dragstart', (e) => {
      e.dataTransfer.setData(ITEM_TYPE, id);
      e.dataTransfer.effectAllowed = 'move';
      drag = { kind, id, from: shownFolder, itemEl: item, dropped: false };
      item.classList.add('home-dragging');
    });
    item.addEventListener('dragend', () => {
      const { from, dropped } = drag ?? {};
      drag = null;
      stopHover();
      item.remove();
      // Called off: back where it started, with nothing moved.
      if (!dropped && from !== shownFolder) showFolder(from);
      else {
        followList();
        renderDocuments();
      }
    });
  }

  // `open`: whether it's open, its column after this one.
  function folderRow(f, open) {
    if (naming?.folderId === f.id) return namingRow();
    const item = el('li', 'home-item home-folder');
    if (cut?.kind === 'folder' && cut.id === f.id) item.classList.add('home-cut');
    const row = rowButton(open, () => showFolder(f.id, { focus: true }));
    row.dataset.folder = f.id;
    const name = el('span', 'home-title home-folder-title');
    name.innerHTML = folderIcon;
    name.append(el('span', null, f.name));
    const count = foldersIn(f.id).length + documentsIn(f.id).length;
    row.append(titleWith(name, todoInFolder(f.id)), el('span', 'home-meta', count ? `${count} item${count === 1 ? '' : 's'}` : 'Empty'));
    row.title = f.name;
    item.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      openMenu([
        { id: 'open', label: 'Open' },
        { id: 'rename', label: 'Rename' },
        { id: 'cut', label: 'Cut' },
        { separator: true },
        { id: 'delete', label: 'Delete Folder' },
      ], {
        open: () => showFolder(f.id, { focus: true }),
        rename: () => startNaming({ folderId: f.id }),
        cut: () => cutItem({ kind: 'folder', id: f.id }),
        delete: () => api.deleteFolder(f.id),
      });
    });
    makeDraggable(item, 'folder', f.id);
    dropTarget(item, () => f.id, { opens: true });
    item.append(row);
    return item;
  }

  // Every folder's column, from the top level to the last open, and then the columns after them.
  function renderDocuments() {
    // A dragged row stays in the page while the lists change under it, or the drag would end.
    if (drag?.itemEl) dragHolder().append(drag.itemEl);
    const levels = [null, ...(foldersOn ? pathTo(shownFolder).map((f) => f.id) : [])];
    for (const [id, column] of folderColumns) {
      if (levels.includes(id)) continue;
      folderColumns.delete(id);
      for (const picker of documentSorts) if (column.head.contains(picker.el)) documentSorts.delete(picker);
    }
    // A document's row from the document itself (its icon, what it waits on), not the level's entry.
    const byId = new Map(documents.map((d) => [d.id, d]));
    levels.forEach((place, index) => {
      const column = folderColumn(place);
      const open = levels[index + 1] ?? null;
      const list = column.list;
      list.replaceChildren();
      if (place !== null) {
        const name = folderById(place)?.name ?? '';
        column.title.replaceChildren(el('span', 'home-column-name', name));
        column.title.title = name;
        column.el.setAttribute('aria-label', name);
      }
      if (naming?.parentId !== undefined && (naming.parentId ?? null) === place) list.append(namingRow());
      const shown = sorted('documents', levelOf(folderState, documents, place));
      if (!shown.length && !list.firstChild) {
        list.append(el('li', 'home-empty', place ? 'This folder is empty. Drag documents here, or right-click to paste.' : 'No documents yet. Drop a PDF here, or use File › Open.'));
        return;
      }
      for (const i of shown) list.append(i.kind === 'folder' ? folderRow(folderById(i.id), i.id === open) : documentRow(byId.get(i.id) ?? i));
    });
    layout();
  }

  // The columns in place: each folder's, then the chosen document's variations, then the chosen
  // variation's drafts. (A document chosen is in the last folder open.)
  function layout() {
    const levels = [null, ...(foldersOn ? pathTo(shownFolder).map((f) => f.id) : [])];
    // (Each subfolder's column stacked over its folder's: the titles are the breadcrumbs.)
    const columns = levels.map((place, index) => ({ key: `folder:${place ?? 'top'}`, el: folderColumn(place).el, stack: index > 0 }));
    const doc = tree && tree.id === selected.doc && (!foldersOn || folderOf(selected.doc) === shownFolder) ? tree : null;
    if (doc) {
      // (Tinted, apart from the folders before it: the user's choice.)
      columns.push({ key: `variations:${doc.id}`, el: variationsColumn.el, tint: true });
      if (doc.variations.some((v) => v.id === selected.variation)) columns.push({ key: `drafts:${doc.id}/${selected.variation}`, el: draftsColumn.el });
    }
    browser.show(columns);
  }

  function documentRow(d) {
    if (naming?.docId === d.id) return namingRow();
    const item = el('li', 'home-item');
    if (cut?.kind === 'document' && cut.id === d.id) item.classList.add('home-cut');
    const row = rowButton(d.id === selected.doc, () => choose(d.id));
    // Its icon (main/icons.js) before its name, as on its tab.
    const title = el('span', 'home-title');
    const icon = el('span', 'home-doc-icon');
    icon.innerHTML = iconSvg(d.icon ?? 'file-text', 15);
    title.append(icon, document.createTextNode(d.name));
    row.append(titleWith(title, d.todo), el('span', 'home-meta', `Added ${formatDate(d.importedAt)}`));
    const labelled = labelsRow([d.id]);
    if (labelled) row.append(labelled);
    row.title = d.name;
    item.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!foldersOn) return;
      openMenu([
        { id: 'rename', label: 'Rename' },
        { id: 'cut', label: 'Cut' },
        { id: 'label', label: 'Add Label…' },
        { id: 'icon', label: 'Change Icon…' },
        { separator: true },
        { id: 'delete', label: 'Delete Document…' },
      ], {
        icon: () => {
          const r = row.getBoundingClientRect();
          api.chooseIcon?.({ docId: d.id, current: d.icon, name: d.name, at: { left: r.left + 24, top: r.bottom + 4 } });
        },
        rename: () => startNaming({ docId: d.id }),
        cut: () => cutItem({ kind: 'document', id: d.id }),
        label: () => startLabelling([d.id]),
        delete: () => api.deleteDocument(d.id),
      });
    });
    makeDraggable(item, 'document', d.id);
    item.append(row);
    const editor = labelEditor([d.id]);
    if (editor) item.append(editor);
    return item;
  }
  let holder = null;
  function dragHolder() {
    holder ??= Object.assign(layer.appendChild(document.createElement('ul')), { className: 'home-drag-holder' });
    return holder;
  }

  let namingVariation = null; // the variation whose name is being typed
  api.onRenameVariation?.(({ docId, variationId }) => {
    if (tree?.id !== docId) return;
    namingVariation = variationId;
    renderVariations();
  });

  function renderVariations() {
    variationsEl.replaceChildren();
    for (const v of sorted('variations', tree?.variations ?? [])) {
      if (namingVariation === v.id) {
        const docId = tree.id;
        variationsEl.append(nameRow(v.name, 'Variation name', (name) => api.renameVariation(docId, v.id, name), () => {
          namingVariation = null;
          renderVariations();
        }));
        continue;
      }
      const item = el('li', 'home-item');
      const row = rowButton(v.id === selected.variation, () => {
        selected.variation = v.id;
        renderVariations();
        renderDrafts();
      });
      row.append(titleWith(el('span', 'home-title', v.name), todoOf(v.drafts)));
      if (v.purpose && v.purpose !== v.name) row.append(el('span', 'home-purpose', v.purpose));
      const count = v.drafts.length - 1;
      row.append(el('span', 'home-meta', [count ? `${count} draft${count === 1 ? '' : 's'}` : 'No drafts yet', v.from && `from ${v.from}`].filter(Boolean).join(' · ')));
      const labelled = labelsRow([tree.id, v.id]);
      if (labelled) row.append(labelled);
      item.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        api.showVariationMenu({ docId: tree.id, variationId: v.id });
      });
      item.append(row);
      const editor = labelEditor([tree.id, v.id]);
      if (editor) item.append(editor);
      variationsEl.append(item);
    }
  }

  function renderDrafts() {
    draftsEl.replaceChildren();
    layout();
    const variation = tree?.variations.find((v) => v.id === selected.variation);
    if (!variation) return;
    // Drafts come newest first; each keeps its number in the variation whatever the order.
    const numbered = variation.drafts.map((d, i) => ({ d, number: variation.drafts.length - 1 - i }));
    // A draft preview waiting comes first, whatever the order, as a proposal does on SmartSpec's
    // home: it's the next draft, if the user accepts it. Opening it opens the draft it was written
    // from, then the preview.
    for (const { d, number } of numbered) {
      const preview = d.reviews?.improve?.preview;
      if (!preview) continue;
      const item = el('li', 'home-item home-draft home-preview');
      const row = rowButton(false, async () => {
        await api.openDraft(tree.id, variation.id, d.id, 'improve', { preview: true });
      }, openIcon);
      row.title = `Open the draft preview written from ${d.label}`;
      const head = el('span', 'home-title-row');
      head.append(el('span', 'home-title', `Draft ${number + 1} preview`));
      const pills = el('span', 'home-pills');
      pills.append(el('span', 'home-pill', 'Waiting for you'));
      head.append(pills);
      row.append(head, el('span', 'home-meta', [preview.at && formatDate(preview.at), `from ${d.label}`].filter(Boolean).join(' · ')));
      if (preview.summary) row.append(el('span', 'home-summary', preview.summary));
      item.append(row);
      draftsEl.append(item);
    }
    for (const { d, number } of sorted('drafts', numbered)) {
      const item = el('li', 'home-item home-draft');
      const row = rowButton(false, () => api.openDraft(tree.id, variation.id, d.id), openIcon);
      row.title = `Open ${d.label}`;
      // What the draft's review is waiting for the user to do: its labels all beside the title, or
      // all under it if they don't fit.
      const head = el('span', 'home-title-row');
      head.append(el('span', 'home-title', d.label));
      const action = actionFor(d.reviews?.improve);
      if (action) {
        const pills = el('span', 'home-pills');
        pills.append(el('span', 'home-pill', action));
        head.append(pills);
      }
      row.append(head, el('span', 'home-meta', [formatDate(d.createdAt), d.shared && `from ${d.shared}`].filter(Boolean).join(' · ')));
      if (d.summary) row.append(el('span', 'home-summary', d.summary));
      const labelled = labelsRow([tree.id, variation.id, d.id]);
      if (labelled) row.append(labelled);
      item.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        api.showDraftMenu({ docId: tree.id, variationId: variation.id, draftId: d.id, draft: number });
      });
      item.append(row);
      const editor = labelEditor([tree.id, variation.id, d.id]);
      if (editor) item.append(editor);
      // A line per tool: where its review stands, or, with none yet, a way to start one (a card
      // saying what it's for, see openStartCard).
      const list = el('div', 'home-reviews');
      for (const t of TOOLS) {
        const r = d.reviews?.[t.id];
        const line = el('button', r ? 'home-review' : 'home-review start');
        line.type = 'button';
        line.style.setProperty('--review-color', t.color);
        line.innerHTML = t.icon;
        line.append(el('span', 'home-review-text', r ? reviewStatus(t.id, r) : START[t.id]));
        line.title = r ? `Open ${d.label} in ${t.label}` : `Start ${t.label} on ${d.label}`;
        line.addEventListener('click', () => {
          if (r) return api.openDraft(tree.id, variation.id, d.id, t.id);
          if (startFrom === line) return closeStartCard();
          openStartCard(line, { id: tree.id, name: tree.name }, variation.id, d.id, t.id);
        });
        list.append(line);
      }
      item.append(list);
      draftsEl.append(item);
    }
  }

  // A document chosen in a column: the folders' columns after it go.
  async function choose(docId) {
    if (foldersOn) shownFolder = folderOf(docId);
    naming = null;
    selected = { doc: docId, variation: null };
    renderDocuments();
    await load();
  }

  async function load() {
    const ticket = ++loading;
    const next = selected.doc ? await api.variationsOf(selected.doc).catch(() => null) : null;
    if (ticket !== loading) return;
    tree = next;
    // (A variation shows its drafts only once the user chooses it.)
    if (!tree?.variations.some((v) => v.id === selected.variation)) selected.variation = null;
    renderVariations();
    renderDrafts();
  }

  return {
    // The documents in the list, newest first; the selection stays if its document is still there.
    update(list) {
      documents = list;
      if (cut && !itemExists(cut)) cut = null;
      // If the chosen document has gone: none.
      if (selected.doc && !documents.some((d) => d.id === selected.doc)) selected = { doc: null, variation: null };
      renderDocuments();
      load();
    },
    // Shows a document in its folder's column, chosen.
    select: (docId) => choose(docId),
    stop: () => listening.splice(0).forEach((forget) => forget()),
  };
}

// A tool's line on a draft with no review of its kind yet.
const START = { improve: 'Start a review', highlights: 'Find the key information' };

// Where a draft's review stands, in a few words.
function reviewStatus(tool, r) {
  if (tool === 'improve') {
    if (r.waitingForAi) return `${r.title} · ${r.comments} comment${r.comments === 1 ? '' : 's'}`;
    if (r.status !== 'committed') return `${r.title} · AI reviewing`;
    if (r.preview) return `${r.title} · draft preview to accept`;
    if (r.applied) return `${r.title} · next draft written`;
    return `${r.title} · ${r.decided} of ${r.findings} decided`;
  }
  const others = r.others ? ` · +${r.others} more` : '';
  if (r.status !== 'committed') return `${r.title} · AI highlighting${others}`;
  return `${r.title} · ${r.count} highlight${r.count === 1 ? '' : 's'}${others}`;
}

function rowButton(selected, onClick, icon = arrowIcon) {
  const row = el('button', 'home-row');
  row.type = 'button';
  row.setAttribute('aria-pressed', String(selected));
  row.addEventListener('click', onClick);
  const arrow = el('span', 'home-arrow');
  arrow.innerHTML = icon;
  row.append(arrow);
  return row;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
