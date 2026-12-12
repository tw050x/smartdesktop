import { iconSvg } from '@smartdesktop/ui/main/icons.js';
import { createColumnBrowser } from '@smartdesktop/ui/renderer/column-browser.js';
import { homeTypePicker } from '@smartdesktop/ui/renderer/home-type.js';
import { sortPicker } from '@smartdesktop/ui/renderer/menu-picker.js';
import { showAd } from './ad-view.js';
import { createDraftPicker } from './draft-picker.js';
import { rubberBand } from '@smartdesktop/ui/renderer/rubber-band.js';
import { focusedFrom } from '@smartdesktop/ui/renderer/shared-styles.js';
import { watchHomeDrag } from '@smartdesktop/ui/renderer/home-drag.js';
import { rowActions } from '@smartdesktop/ui/renderer/row-actions.js';

// The tab's content: home (the user's ads, in folders), or one ad, at a draft or the proposal
// waiting on it. The main process owns the ads; this asks for what it shows, again whenever they
// change. The ad itself is drawn by ad-view.js, in the stage; this draws everything round it: the
// toolbar's drafts, and the bottom bar.

function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'onclick') element.addEventListener('click', value);
    else if (value !== undefined && value !== null && value !== false) element.setAttribute(key === 'className' ? 'class' : key, value);
  }
  element.append(...children.filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}
const pill = (text, kind = '') => h('span', { className: `pill ${kind}` }, text);
// Status pills come from the app, for what needs the user's attention: here, a proposal waiting
// for them to review. They sit on the title row if they all fit, else beneath it.
const REVIEW = () => pill('Review', 'proposed');
const statusPills = (...pills) => (pills.some(Boolean) ? h('span', { className: 'status-pills' }, ...pills) : null);
const svg = (markup, className) => {
  const span = h('span', { className, 'aria-hidden': 'true' });
  span.innerHTML = markup;
  return span;
};
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
// Home's folders (as SmartPlan's, SmartDoc's and SmartSpec's), and its columns' buttons, each an
// icon with a plus (the user's choice): a folder, and an ad, a frame holding a banner.
const FOLDER_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>';
const NEW_FOLDER_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M12 11v5M9.5 13.5h5"/></svg>';
const NEW_AD_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h6"/><path d="M15 12.5v5M12.5 15h5"/></svg>';
const ARROW_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M16.18,13H4V11H16.18l-5.6-5.6L12,4l8,8l-8,8l-1.42-1.4l5.6-5.6Z"/></svg>';

// `onShown({ chatId, name, line })` hears where the tab is, for the chat (see app-shell.js), with
// the chat's line of context for going there: home ('home', name null), or an ad: a draft
// (`<ad>/<draft>`), the proposal waiting on it (`<ad>/proposal`) or a new ad's first proposal
// (`<ad>/new`). `onCards(cards, shortcuts)` hears what there is to decide about what it shows
// (drawn in the bottom bar: see showBar) and what to ask the AI about it, as the chat's shortcuts;
// `onNote(note)` gives the chat a line of context for the AI, about what the user did; and
// `onChooseIcon(request)` opens the icon picker for an ad. `layer`: where its dialogs go, and whose
// class says an ad is open (the page's body; the home's own element in SmartDesktop's Home,
// home-module.js). Gives `{ ready, stop }`: `ready` once first drawn, `stop()` its keys let go.
export function createAds({ el, adView, bottomBar, draftNav, api, layer = document.body, onShown = () => {}, onCards = () => {}, onNote = () => {}, onChooseIcon = () => {} }) {
  // Home's columns, in the family's column browser, its first column's title the selection box of
  // what home shows (@smartdesktop/ui's renderer/column-browser.js, home-type.js). A subfolder's
  // column lies over its folder's: one clicked goes back to that folder.
  const homeColumns = createColumnBrowser({
    className: 'browser home-ads',
    onCrumb: (key) => {
      if (!key?.startsWith('folder:')) return;
      const id = key.slice('folder:'.length);
      showFolder(id === 'top' ? null : id);
    },
  });
  // Its sort, at the right of the column's title, as every home column has (the user's choice,
  // 2026-11-26; menu-picker.js): the list comes most recently changed first.
  const homeSort = sortPicker({
    key: 'home-sort-ads',
    sorts: [
      ['updated', 'Recently updated', (list) => list],
      ['created', 'Date created', (list) => [...list].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))],
      ['name', 'Name', (list) => [...list].sort((a, b) => a.name.localeCompare(b.name))],
    ],
    onChange: () => render(),
  });
  // What the tab shows: null for home, else { adId, draftId (null for the latest), proposal, name }.
  let here = null;
  let rendering = 0;
  let naming = null; // the ad being renamed on home
  let homeShowing = false; // home's column rises in only as it arrives, not each time it's drawn again
  let aiWaiting = []; // the proposals an AI in another app is waiting on (`smartad wait`)
  let showingKey = null; // what the stage shows, so it's drawn again only when that changes

  // Which tab this is (see main.js): Home, the only one showing home, which opens an ad in a tab of
  // its own; or an ad's, which never shows home (going home shows the Home tab).
  const inHome = api.tabKind === 'home';
  const inTab = api.tabKind === 'document';
  let hadAd = false; // an ad's tab has shown its ad (and closes once it's gone)

  // The drafts' card, made when an ad first shows (home has none: in SmartDesktop's Home it would
  // only leave a card and listeners in that page).
  let draftPicker = null;
  const drafts = {
    close: () => draftPicker?.close(),
    button: (...args) => (draftPicker ??= createDraftPicker({
      listDrafts: (id) => api.listDrafts(id),
      onChoose: ({ proposal = false, draftId = null }) => {
        if (!here) return;
        here = { ...here, proposal, draftId };
        remember();
        render();
      },
    })).button(...args),
  };

  // Back and forward: where this tab has been, as a browser keeps it: each stop is the draft or
  // proposal showing. Choosing somewhere new drops what was ahead. The buttons are in the window's
  // top bar (tab-strip.js), which asks this tab to go back or forward (`onHistoryStep`) and is told
  // when it can (`historyState`).
  const HISTORY_LIMIT = 200;
  const stop = () => JSON.stringify(here && { adId: here.adId, draftId: here.draftId, proposal: here.proposal, name: here.name });
  // (An ad's tab starts with nothing: its first stop is its ad, never home.)
  let visited = inTab ? [] : [stop()];
  let visiting = visited.length - 1;
  let historyShown = null;
  const showHistory = () => {
    const state = { back: visiting > 0, forward: visiting < visited.length - 1 };
    if (JSON.stringify(state) === historyShown) return;
    historyShown = JSON.stringify(state);
    api.historyState?.(state);
  };
  function remember() {
    const now = stop();
    if (visited[visiting] === now) return;
    visited = [...visited.slice(0, visiting + 1), now].slice(-HISTORY_LIMIT);
    visiting = visited.length - 1;
    showHistory();
  }
  function travel(delta) {
    const next = visiting + delta;
    if (next < 0 || next >= visited.length) return;
    visiting = next;
    here = JSON.parse(visited[next]);
    showHistory();
    drafts.close();
    render();
  }
  api.onHistoryStep?.((delta) => travel(delta));
  showHistory();
  const historyKeys = (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
    if (layer.querySelector('dialog[open]')) return;
    if (event.key === '[') travel(-1);
    else if (event.key === ']') travel(1);
  };
  document.addEventListener('keydown', historyKeys);

  // Shows an ad: from Home, in a tab of its own (the one already showing it, unless `newTab`);
  // in an ad's tab, here.
  function open(next, { newTab = false } = {}) {
    if (inHome) {
      api.openInTab({ ...next, newTab });
      return;
    }
    here = { adId: next.adId, draftId: next.draftId ?? null, proposal: Boolean(next.proposal), name: next.name ?? '' };
    remember();
    render();
  }

  async function render() {
    const ticket = ++rendering;
    const view = here ? await adPage(here) : inTab ? waitingView() : await homeView();
    if (ticket !== rendering) return;
    // Home's list keeps its place when it's drawn again.
    const listTop = el.querySelector('.browser-list')?.scrollTop ?? 0;
    const active = focusedFrom(el);
    const focused = active?.dataset?.ad && `[data-ad="${CSS.escape(active.dataset.ad)}"]`;
    const showingAd = Boolean(here && view.shown);
    layer.classList.toggle('has-ad', showingAd);
    adView.hidden = !showingAd;
    el.hidden = showingAd;
    if (!showingAd) {
      // Home arriving (at launch): its column rises in, as SmartDoc's and SmartSpec's do.
      if (!homeShowing && !inTab) view.classList.add('arriving');
      homeShowing = !inTab;
      el.replaceChildren(view);
      const list = el.querySelector('.browser-list');
      if (list) {
        list.scrollTop = listTop;
        if (!list.dataset.banded) {
          rubberBand(list);
          list.dataset.banded = '1';
        }
      }
      if (focused) el.querySelector(focused)?.focus({ preventScroll: true });
    } else {
      homeShowing = false;
      // The ad itself, drawn again only when what's showing changes.
      const key = view.stageKey;
      if (key !== showingKey) {
        showingKey = key;
        showAd(view.shown.content, here.proposal ? { proposal: view.shown, getAd: (adId, draftId) => api.getAd(adId, draftId) } : { draft: view.shown });
      }
    }
    if (!showingAd) showingKey = null;
    draftNav.replaceChildren(...(view.draftNav ?? []));
    draftNav.hidden = !view.draftNav;
    showBar(view.bottomBar);
    onCards(view.bottomBar?.cards ?? [], view.bottomBar?.shortcuts ?? []);
  }

  // An ad's tab with no ad yet (an AI's, opening one): nothing, under the line saying so
  // (#tab-waiting).
  const waitingView = () => h('div', { className: 'tab-waiting-view' });

  // --- Home ---------------------------------------------------------------------------------

  // Home: the user's ads, in folders (the user's choice, 2026-11-28: all folders work the same, as
  // SmartPlan's boards, SmartDoc's documents and SmartSpec's domains: @smartdesktop/ui's
  // main/folders.js), a column for each folder open from the top level, each subfolder's stacked
  // over its folder's so their titles read as breadcrumbs (column-browser.js). A column is its
  // folders, by name, then its ads, most recently changed first; under its title, New folder and
  // New ad. Each ad's row is its icon and name, when it last changed, and Review while a proposal
  // waits on it (a folder says Review too while any ad in it, at any depth, has one). Clicking one
  // opens it in its tab; its right-click menu opens it in a new tab, renames it, cuts it, changes
  // its icon or deletes it. Ads and folders move by dragging (onto a folder, held there a moment to
  // open it, or a column's list) or by Cut and Paste.
  let folderState = { folders: [], placement: {} };
  let shownFolder = null; // the last folder open, its column the last, or null for the top level
  let folderNaming = null; // a folder's name being typed: { id } to rename, or { id: null, place } for a new one
  let cut = null; // { kind: 'ad' | 'folder', id }, waiting to be pasted
  let drag = null; // { kind, id, from }: what's being moved (home-drag.js)
  const folderById = (id) => folderState.folders.find((f) => f.id === id);
  const folderOfAd = (id) => folderState.placement[id] ?? null;
  const foldersIn = (place) => folderState.folders.filter((f) => (f.parentId ?? null) === place).sort((a, b) => a.name.localeCompare(b.name));
  function pathTo(folderId) {
    const path = [];
    const seen = new Set();
    for (let f = folderById(folderId); f && !seen.has(f.id); f = folderById(f.parentId)) {
      seen.add(f.id);
      path.unshift(f);
    }
    return path;
  }
  // Whether an ad or folder can go to a place: not where it is already, nor a folder inside itself.
  function canGo({ kind, id }, place) {
    if (kind === 'ad') return folderOfAd(id) !== place;
    if ((folderById(id)?.parentId ?? null) === place) return false;
    return !pathTo(place).some((f) => f.id === id);
  }
  const moveItem = ({ kind, id }, place) => (kind === 'ad' ? api.moveAd(id, place) : api.moveFolder(id, place));
  function showFolder(id) {
    shownFolder = id;
    folderNaming = null;
    render();
  }
  api.onFolders?.((next) => {
    folderState = next;
    if (shownFolder && !folderById(shownFolder)) shownFolder = null;
    if (!here) render();
  });

  async function homeView() {
    onShown({ chatId: 'home', name: null, line: { text: 'Went home', detail: 'The window shows SmartAd\'s home.' } });
    const [all, state] = await Promise.all([api.listAds(), api.folders?.() ?? folderState]);
    folderState = state;
    if (shownFolder && !folderById(shownFolder)) shownFolder = null;
    const ads = homeSort.order(all);
    if (naming && !ads.some((ad) => ad.id === naming)) naming = null;
    if (cut && !(cut.kind === 'folder' ? folderById(cut.id) : ads.some((ad) => ad.id === cut.id))) cut = null;
    // How many ads in a folder, at any depth, have a proposal waiting for the user.
    const waitingIn = (folderId, seen = new Set()) => {
      if (seen.has(folderId)) return 0;
      seen.add(folderId);
      return ads.filter((ad) => folderOfAd(ad.id) === folderId && ad.proposal).length
        + foldersIn(folderId).reduce((sum, f) => sum + waitingIn(f.id, seen), 0);
    };
    const levels = [null, ...pathTo(shownFolder).map((f) => f.id)];
    const columns = levels.map((place, index) => {
      const open = levels[index + 1] ?? null;
      const newRow = folderNaming && !folderNaming.id && folderNaming.place === place && folderNamingRow('');
      const rows = [
        ...(newRow ? [newRow] : []),
        ...foldersIn(place).map((f) => folderRow(f, f.id === open, waitingIn(f.id), ads)),
        ...ads.filter((ad) => folderOfAd(ad.id) === place).map((ad) => (naming === ad.id ? namingRow(ad) : adRow(ad))),
      ];
      return { key: `folder:${place ?? 'top'}`, el: column(place, rows), stack: index > 0 };
    });
    return homeColumns.show(columns);
  }

  const when = (iso) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  // An ad with no draft yet opens on its proposal; else on its latest draft, which says when a
  // proposal is waiting.
  const openTarget = (ad) => ({ adId: ad.id, name: ad.name, draftId: null, proposal: !ad.drafts && Boolean(ad.proposal) });

  function adRow(ad) {
    const mark = h('span', { className: 'home-doc-icon', 'aria-hidden': 'true' });
    mark.innerHTML = iconSvg(ad.icon, 15);
    const drafted = ad.drafts === 1 ? '1 draft' : ad.drafts ? `${ad.drafts} drafts` : 'No draft yet';
    const button = h('button', { className: `browser-row${cut?.kind === 'ad' && cut.id === ad.id ? ' browser-cut' : ''}`, type: 'button', 'data-ad': ad.id, title: ad.name, onclick: () => open(openTarget(ad)) },
      h('span', { className: 'title-row' }, h('strong', {}, mark, ad.name), statusPills(ad.proposal && REVIEW())),
      h('span', { className: 'browser-row-text' }, ad.proposal?.note ?? drafted),
      h('span', { className: 'browser-row-meta' }, `${drafted} · ${when(ad.updatedAt)}`));
    button.addEventListener('contextmenu', async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const box = button.getBoundingClientRect();
      const chosen = await api.showHomeMenu([
        { id: 'open', label: 'Open in New Tab' },
        { separator: true },
        { id: 'rename', label: 'Rename…' },
        { id: 'cut', label: 'Cut' },
        { id: 'icon', label: 'Change Icon…' },
        { separator: true },
        { id: 'delete', label: 'Delete Ad…' },
      ]);
      if (chosen === 'open') open(openTarget(ad), { newTab: true });
      else if (chosen === 'rename') {
        naming = ad.id;
        render();
      } else if (chosen === 'cut') cutItem({ kind: 'ad', id: ad.id });
      else if (chosen === 'icon') onChooseIcon({ docId: ad.id, current: ad.icon, name: ad.name, at: { left: box.left + 24, top: box.bottom + 4 } });
      else if (chosen === 'delete' && await api.deleteAd(ad.id)) render();
    });
    makeDraggable(button, 'ad', ad.id);
    // Rename and Delete in a row of their own at its foot, at its right (row-actions.js).
    const holder = h('div', {}, button);
    rowActions(holder, button, {
      name: ad.name,
      rename: () => {
        naming = ad.id;
        render();
      },
      remove: async () => { if (await api.deleteAd(ad.id)) render(); },
    });
    return holder;
  }

  // `open`: whether it's open, its column after this one. `waiting`: how many ads in it have a
  // proposal waiting.
  function folderRow(folder, open, waiting, ads) {
    if (folderNaming?.id === folder.id) return folderNamingRow(folder.name);
    const inside = foldersIn(folder.id).length + ads.filter((ad) => folderOfAd(ad.id) === folder.id).length;
    const name = h('strong', { className: 'folder-title' }, svg(FOLDER_ICON, 'home-doc-icon'), folder.name);
    const arrow = svg(ARROW_ICON, 'browser-arrow');
    const button = h('button', { className: `browser-row folder-row${cut?.kind === 'folder' && cut.id === folder.id ? ' browser-cut' : ''}`, type: 'button', 'data-folder': folder.id, 'aria-pressed': String(open), title: folder.name, onclick: () => showFolder(folder.id) },
      h('span', { className: 'title-row' }, name, statusPills(waiting > 0 && REVIEW())),
      h('span', { className: 'browser-row-meta' }, inside ? many(inside, 'item') : 'Empty'),
      arrow);
    button.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      event.stopPropagation();
      openMenu([
        { id: 'open', label: 'Open' },
        { id: 'rename', label: 'Rename' },
        { id: 'cut', label: 'Cut' },
        { separator: true },
        { id: 'delete', label: 'Delete Folder' },
      ], {
        open: () => showFolder(folder.id),
        rename: () => startFolderNaming({ id: folder.id }),
        cut: () => cutItem({ kind: 'folder', id: folder.id }),
        // (What was in it goes up a level: deleting a folder never deletes an ad.)
        delete: () => api.deleteFolder(folder.id),
      });
    });
    makeDraggable(button, 'folder', folder.id);
    dropTarget(button, folder.id, { opens: true });
    return button;
  }

  async function openMenu(items, actions) {
    const chosen = await api.showHomeMenu(items);
    actions[chosen]?.();
  }
  function cutItem(item) {
    cut = item;
    render();
  }
  // Into a column's folder (the last open, from the Edit menu).
  async function paste(place = shownFolder) {
    if (!cut || !canGo(cut, place)) return;
    const item = cut;
    cut = null;
    await moveItem(item, place);
    render();
  }
  // The Edit menu's Cut and Paste, and their keys, on home, outside anything being typed in.
  const typing = (event) => event.target.closest?.('input, textarea, select, [contenteditable]') || here || layer.querySelector('dialog[open]');
  const onCut = (event) => {
    if (typing(event) || window.getSelection()?.toString()) return;
    const on = focusedFrom(el)?.closest?.('[data-folder], [data-ad]');
    if (on?.dataset.folder) cutItem({ kind: 'folder', id: on.dataset.folder });
    else if (on?.dataset.ad) cutItem({ kind: 'ad', id: on.dataset.ad });
  };
  const onPaste = (event) => {
    if (!typing(event) && cut) paste();
  };
  const onEscape = (event) => {
    if (event.key === 'Escape' && cut && !here) cutItem(null);
  };
  document.addEventListener('cut', onCut);
  document.addEventListener('paste', onPaste);
  document.addEventListener('keydown', onEscape);

  function startFolderNaming(target) {
    folderNaming = target;
    render();
  }
  // A folder's name being written: a new one's, at the top of its column, or a rename. Enter or
  // leaving it saves, Escape doesn't, and a name that's refused says why, keeping what was typed.
  function folderNamingRow(name) {
    const target = folderNaming;
    const field = h('input', { className: 'name-input', type: 'text', value: name, 'aria-label': target.id ? 'Folder name' : 'New folder name', placeholder: 'Folder name', maxlength: '80' });
    const said = h('span', { className: 'name-error', role: 'alert' });
    let done = false;
    const finish = async (save) => {
      if (done) return;
      const named = field.value.trim();
      done = true;
      if (!save || !named || named === name) {
        folderNaming = null;
        return render();
      }
      try {
        if (target.id) await api.renameFolder(target.id, named);
        else await api.createFolder(named, target.place ?? null);
        folderNaming = null;
        render();
      } catch (error) {
        done = false;
        said.textContent = String(error.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
        field.focus();
      }
    };
    field.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter') finish(true);
      else if (event.key === 'Escape') finish(false);
    });
    field.addEventListener('blur', () => setTimeout(() => focusedFrom(field) !== field && finish(true)));
    setTimeout(() => {
      field.focus();
      field.select();
    });
    // (A skeleton of the folder's row: its icon, the name where its title goes, a bar for its line.)
    return h('div', { className: 'naming' }, h('span', { className: 'naming-title' }, svg(FOLDER_ICON, 'naming-icon'), field), said, h('span', { className: 'naming-bar' }));
  }

  // Moving ads and folders: a long press and a drag, the family's (home-drag.js; the user's choice,
  // 2026-11-28, as in every app with folders). What can be dropped on is a folder's row or a column's
  // list (its folder, TOP for the top level); a folder's row opens when held over, the drag going on
  // into its column.
  const TOP = 'top';
  const placeOf = (target) => (target === TOP ? null : target);
  function dropTarget(node, place, { opens = false } = {}) {
    node.dataset.drop = place ?? TOP;
    if (opens) node.dataset.dropOpens = '';
  }
  function makeDraggable(node, kind, id) {
    node.dataset.drag = `${kind}:${id}`;
  }
  watchHomeDrag(el, {
    layer,
    canDrop: (item, target) => canGo(item, placeOf(target)),
    async drop(item, target) {
      await moveItem(item, placeOf(target));
      render();
    },
    open: (target) => showFolder(placeOf(target)),
    onStart: (item) => {
      drag = { ...item, from: shownFolder };
    },
    onEnd: (dropped) => {
      const { from } = drag ?? {};
      drag = null;
      // Called off: back where it started, with nothing moved.
      if (!dropped) shownFolder = from ?? null;
      render();
    },
  });

  // An ad's name being written over its row. Enter or leaving it saves, Escape doesn't, and a name
  // that's refused says why, keeping what was typed.
  function namingRow(ad) {
    const field = h('input', { className: 'name-input', type: 'text', value: ad.name, 'aria-label': 'Ad name', maxlength: '200' });
    const said = h('span', { className: 'name-error', role: 'alert' });
    let done = false;
    const finish = async (save) => {
      if (done) return;
      const named = field.value.trim();
      done = true;
      if (!save || !named || named === ad.name) {
        naming = null;
        return render();
      }
      try {
        // (Asked first: false if the user kept the old name.)
        if (await api.renameAd(ad.id, named) !== false) onNote({ text: `Renamed “${ad.name}” to “${named}”`, detail: `Renamed the ad “${ad.name}” (ad_id ${ad.id}) to “${named}”` });
        naming = null;
        render();
      } catch (error) {
        done = false;
        said.textContent = String(error.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
        field.focus();
      }
    };
    field.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter') finish(true);
      else if (event.key === 'Escape') finish(false);
    });
    field.addEventListener('blur', () => setTimeout(() => focusedFrom(field) !== field && finish(true)));
    setTimeout(() => {
      field.focus();
      field.select();
    });
    // (A skeleton of its row: its icon, the name where its title goes, a bar for its line.)
    const mark = h('span', { className: 'naming-icon', 'aria-hidden': 'true' });
    mark.innerHTML = iconSvg(ad.icon, 15);
    return h('div', { className: 'naming' }, h('span', { className: 'naming-title' }, mark, field), said, h('span', { className: 'naming-bar' }));
  }

  // A folder's column (`place`, null for the top level): its title (the top level's the selection
  // box of what home shows, home-type.js), its sort, then New folder and New ad in a row of their
  // own under it, at its left (the user's choice), then its list, which takes what's dropped on it.
  // The top level with nothing in it says so ("No ads yet"; the user's choice, 2026-11-28: it showed
  // placeholder rows, fading out); an empty folder says how to fill it.
  function column(place, rows) {
    const name = place === null ? 'Ads' : folderById(place)?.name ?? '';
    const tool = (label, icon, onclick) => {
      const button = h('button', { className: 'icon-button', type: 'button', title: label, 'aria-label': label, onclick });
      button.innerHTML = icon;
      return button;
    };
    let list;
    if (rows.length) list = h('ul', { className: 'browser-list' }, ...rows.map((one) => h('li', {}, one)));
    else if (place !== null) list = h('ul', { className: 'browser-list' }, h('li', { className: 'browser-empty' }, 'This folder is empty. Drag ads here, or start one with New ad above.'));
    else list = h('ul', { className: 'browser-list' }, h('li', { className: 'browser-empty' }, 'No ads yet'));
    dropTarget(list, place);
    list.addEventListener('contextmenu', (event) => {
      if (event.target.closest('.browser-row, .naming')) return;
      event.preventDefault();
      openMenu([
        { id: 'ad', label: 'New Ad…' },
        { id: 'folder', label: 'New Folder' },
        { id: 'paste', label: 'Paste', enabled: Boolean(cut && canGo(cut, place)) },
      ], {
        ad: () => newAd(place),
        folder: () => startFolderNaming({ id: null, place }),
        paste: () => paste(place),
      });
    });
    return h('section', { className: `browser-column${rows.length || place !== null ? '' : ' browser-column-unused'}`, 'aria-label': name },
      h('div', { className: 'browser-head' }, h('h2', { title: place === null ? '' : name }, place === null ? homeTypePicker(api, 'Ads') : h('span', { className: 'browser-column-name' }, name)), homeSort.el),
      h('div', { className: 'browser-tools' },
        tool('New folder', NEW_FOLDER_ICON, () => startFolderNaming({ id: null, place })),
        tool('New ad', NEW_AD_ICON, () => newAd(place))),
      list);
  }

  // A new ad: what it's for, and a prompt asking the AI to design it, from the File menu, or New ad
  // in a folder's column (`place`), which the prompt asks the AI to put it in.
  function newAd(place = null) {
    const folder = typeof place === 'string' ? folderById(place) : null;
    if (layer.querySelector('.prompt-dialog')) return;
    const field = h('textarea', { className: 'prompt-input', id: 'new-ad-goal', rows: 3, 'aria-label': 'What the ad is for', placeholder: 'What should your AI design? For example: a banner for our spring sale, in every display size' });
    const copy = h('button', { className: 'primary-button', type: 'button', id: 'new-ad-copy' }, 'Copy the prompt');
    let reset;
    copy.addEventListener('click', async () => {
      await api.copyText([
        field.value.trim() ? `Design a new ad in SmartAd: ${field.value.trim()}` : 'Ask me what the ad is for, then propose a new ad in SmartAd.',
        folder && `Put it in my folder “${folder.name}” (propose_ad's folder_id ${folder.id}).`,
        api.windowId && `Take over SmartAd window ${api.windowId} with use_window first.`,
      ].filter(Boolean).join(' '));
      copy.textContent = 'Copied';
      clearTimeout(reset);
      reset = setTimeout(() => { copy.textContent = 'Copy the prompt'; }, 1500);
    });
    const dialog = h('dialog', { className: 'prompt-dialog', 'aria-labelledby': 'prompt-title' },
      h('h2', { id: 'prompt-title' }, 'New ad'),
      h('p', {}, `Your AI designs it, and you accept it here${folder ? `, in “${folder.name}”` : ''}.`),
      field,
      h('div', { className: 'prompt-buttons' },
        h('button', { className: 'secondary-button', type: 'button', id: 'new-ad-close', onclick: () => dialog.close() }, 'Close'),
        copy));
    dialog.addEventListener('close', () => dialog.remove());
    layer.append(dialog);
    dialog.showModal();
    field.focus();
  }

  // --- One ad -------------------------------------------------------------------------------

  // An ad's page: its draft or proposal (the stage, timeline and sizes are ad-view.js's), its
  // drafts in the toolbar and its bottom bar. Refreshes overlap (a change arrives as the user's
  // answer returns), so each works out for itself what to show: a proposal that has gone means the
  // draft it became, or the one it was set against.
  async function adPage(at) {
    let shown = null;
    if (at.proposal) {
      shown = await api.getProposal(at.adId).catch(() => null);
      if (!shown) {
        at.proposal = false;
        at.draftId = null;
      }
    }
    if (!shown) shown = await api.getAd(at.adId, at.draftId).catch(() => null);
    // A new ad has only its proposal.
    if (!shown && !at.draftId) {
      shown = await api.getProposal(at.adId).catch(() => null);
      if (shown) at.proposal = true;
    }
    if (!shown) {
      // It's gone (discarded, or deleted): an ad's tab with nothing left in it closes.
      if (inTab && hadAd) api.tabClose();
      here = null;
      return inTab ? waitingView() : homeView();
    }
    hadAd = true;
    at.name = shown.name;
    const isNew = at.proposal && !shown.total;
    const opened = at.proposal ? (isNew ? `Reviewing the new ad “${shown.name}”` : `Reviewing the proposed changes to “${shown.name}”`) : `Opened “${shown.name}”, draft ${shown.number} of ${shown.total}`;
    onShown({ chatId: `${at.adId}/${at.proposal ? (isNew ? 'new' : 'proposal') : shown.draftId}`, name: shown.name, line: { text: opened, detail: `${opened} (ad_id ${at.adId})` } });
    return {
      shown,
      stageKey: at.proposal ? `${at.adId}/proposal/${shown.proposalId}/${shown.updatedAt}` : `${at.adId}/${shown.draftId}`,
      draftNav: [drafts.button(at, shown)],
      bottomBar: reviewBar(at, shown),
    };
  }

  // The bottom bar is the actions bar: what there is to decide about the view (a card), what it is
  // and a line on what's happening now and what deciding does, on the left, with its buttons on the
  // right; with nothing to decide, its sentence on what's going on. It explains, and no more: what's
  // in the proposal, and the AI's note on it, are for the stage and the chat (the family's rule).
  const reviewLine = (said) => h('p', { className: 'review-bar-text', title: said }, said);
  function showBar(view) {
    bottomBar.hidden = !view;
    if (!view) return bottomBar.replaceChildren();
    const card = view.cards?.[0];
    if (!card) return bottomBar.replaceChildren(reviewLine(view.said));
    const line = [...(card.lines ?? []), card.decide].filter(Boolean).join(' ');
    bottomBar.replaceChildren(
      h('div', { className: 'review-bar-card' },
        h('div', { className: 'review-bar-title' }, card.title),
        line && h('div', { className: 'review-bar-line', title: line }, line),
      ),
      h('div', { className: 'review-bar-actions' }, ...(card.actions ?? []).map((action) => h('button', {
        className: action.kind === 'primary' ? 'primary-button' : 'secondary-button',
        type: 'button',
        'data-action': action.id,
        title: action.title ?? null,
        onclick: () => action.run?.(),
      }, action.label))));
  }
  const bar = (said, card = null, shortcuts = []) => ({ said, cards: card ? [card] : [], shortcuts: shortcuts.filter(Boolean) });

  // What the bar says, in the first of these that applies: a proposal under review (Discard,
  // Accept); a proposal waiting on the ad (Review); an earlier draft (Go to the latest); else what
  // the user is doing.
  function reviewBar(at, shown) {
    const name = shown.name;
    if (at.proposal) {
      const isNew = !shown.total;
      const aiWaits = aiWaiting.includes(shown.proposalId);
      return bar(isNew ? `You're reviewing ${name}, a new ad the AI has proposed.` : `You're reviewing changes the AI has proposed to ${name}.`, {
        id: `proposal-${shown.proposalId}`,
        at: shown.updatedAt ?? null,
        title: isNew ? `New ad: ${name}` : `Proposed changes to ${name}`,
        lines: [aiWaits ? 'Your AI is waiting for your answer.' : null].filter(Boolean),
        decide: isNew ? 'Accept to make it an ad, or discard it.' : `Accept to make it draft ${shown.total + 1} of ${name}, or discard it.`,
        actions: [
          { id: 'proposal-discard', label: 'Discard', run: () => answer(async () => {
            await api.discardProposal(at.adId);
            // The chat stays the draft's, so it knows what became of the proposal.
            onNote({ text: `Discarded the proposed ${isNew ? 'new ad' : 'changes to'} ${name}`, detail: `Discarded the proposed ${isNew ? 'new ad' : 'changes to'} ${name} (ad_id ${at.adId})` });
          }) },
          { id: 'proposal-accept', label: 'Accept', kind: 'primary', run: () => answer(async () => {
            if (await api.acceptProposal(at.adId) === 'accepted') onNote({ text: `Accepted ${isNew ? name : `the changes to ${name}`}`, detail: `Accepted the proposed ${isNew ? 'new ad' : 'changes to'} ${name} (ad_id ${at.adId}), as draft ${shown.total + 1}` });
          }) },
        ],
      });
    }
    if (shown.proposal) {
      return bar(`The AI has proposed changes to ${name} for you to review.`, {
        id: `proposal-${shown.proposal.id}`,
        at: shown.proposal.createdAt ?? null,
        title: `Proposed changes to ${name}`,
        decide: 'Review them to accept or discard them.',
        actions: [{ id: 'view-proposal', label: 'Review', kind: 'primary', run: () => { here = { ...at, proposal: true, draftId: null }; remember(); render(); } }],
      });
    }
    if (shown.number < shown.total) {
      return bar(`You're looking at draft ${shown.number} of ${name}. Draft ${shown.total} is the latest.`, {
        id: `earlier-${shown.draftId}`,
        at: null,
        title: `Draft ${shown.number} of ${shown.total}`,
        decide: `This is an earlier draft of ${name}. Draft ${shown.total} is the latest.`,
        actions: [{ id: 'latest-draft', label: 'Go to the latest', run: () => { here = { ...at, draftId: null }; remember(); render(); } }],
      });
    }
    return bar(`You're working on ${name}. Ask your AI in the chat for what you'd like changed.`);
  }

  // The answer can be refused, or asked about first: either way the tab then shows what's so.
  async function answer(act) {
    try {
      await act();
    } finally {
      render();
    }
  }

  api.onAdsChanged(render);
  // While an AI in another app waits on a proposal, the bar says so.
  const heardWaiting = (list) => {
    aiWaiting = list ?? [];
    if (here) render();
  };
  api.aiWaiting?.().then(heardWaiting, () => {});
  api.onAiWaiting?.(heardWaiting);
  api.onNewAd(() => newAd(here ? null : shownFolder));
  // An ad opened from Home, or an AI's proposal, in this tab (see main.js's openInTab).
  api.onOpenAd?.((request) => {
    if (!request?.adId) return;
    if (inHome) return open(request);
    here = { adId: request.adId, draftId: request.draftId ?? null, proposal: Boolean(request.proposal), name: request.name ?? '' };
    remember();
    render();
  });
  const ready = render();
  return {
    ready,
    stop: () => {
      document.removeEventListener('keydown', historyKeys);
      document.removeEventListener('cut', onCut);
      document.removeEventListener('paste', onPaste);
      document.removeEventListener('keydown', onEscape);
    },
  };
}
