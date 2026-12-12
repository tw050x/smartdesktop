import { iconSvg } from '@smartdesktop/ui/main/icons.js';
import { createColumnBrowser } from '@smartdesktop/ui/renderer/column-browser.js';
import { homeTypePicker } from '@smartdesktop/ui/renderer/home-type.js';
import { sortPicker } from '@smartdesktop/ui/renderer/menu-picker.js';
import { rubberBand } from '@smartdesktop/ui/renderer/rubber-band.js';
import { focusedFrom } from '@smartdesktop/ui/renderer/shared-styles.js';
import { watchHomeDrag } from '@smartdesktop/ui/renderer/home-drag.js';
import { rowActions } from '@smartdesktop/ui/renderer/row-actions.js';
import { clock, createTimeline } from './timeline.js';

// The tab's content: home (the user's projects, in folders), or one project: a prompt to make
// a take (music or video) above its takes, newest first, each with its player once it's made. The
// main process owns the projects and makes the takes (generator.js, on the generation server);
// this asks for what it shows, again whenever they change, and keeps each take's player as it is
// while the rest changes, so a song playing isn't stopped by another finishing.
//
// Each finished take plays on a timeline (timeline.js), where the user selects a stretch of it: to
// play it again, note something about it, ask the AI about it, or (music) have it made again, the
// rest of the song kept. One stretch is selected at a time in a tab, and the main process keeps it
// for the AI (get_selection), with a clip's frames from it; the chat is told, and offers what to
// ask about it.

function h(tag, props = {}, ...children) {
  const element = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === 'onclick') element.addEventListener('click', value);
    else if (key === 'className') element.className = value;
    else if (value !== undefined && value !== null && value !== false) element.setAttribute(key, value);
  }
  element.append(...children.filter((child) => child !== null && child !== undefined && child !== false));
  return element;
}
const icon = (name, size = 14, className = 'studio-icon') => {
  const span = h('span', { className, 'aria-hidden': 'true' });
  span.innerHTML = iconSvg(name, size);
  return span;
};
const pill = (text, kind = '') => h('span', { className: `pill ${kind}` }, text);
const statusPills = (...pills) => (pills.some(Boolean) ? h('span', { className: 'status-pills' }, ...pills) : null);
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const when = (iso) => new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const length = (seconds) => (seconds >= 60 ? `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}` : `${seconds}s`);
const short = (text, most = 48) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);
const span = ({ start, end }) => `${clock(start, true)}–${clock(end, true)}`;
const cleanError = (error) => String(error?.message ?? error).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const svg = (markup, className) => {
  const element = h('span', { className, 'aria-hidden': 'true' });
  element.innerHTML = markup;
  return element;
};
// Home's folders (as SmartPlan's, SmartDoc's and SmartSpec's), and its columns' buttons, each an
// icon with a plus (the user's choice): a folder, and a project, a clapperboard.
const FOLDER_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>';
const NEW_FOLDER_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><path d="M12 11v5M9.5 13.5h5"/></svg>';
const NEW_PROJECT_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9.5h18M8 5l-1.5 4.5M14 5l-1.5 4.5"/><path d="M12 12.5v5M9.5 15h5"/></svg>';
const ARROW_ICON = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M16.18,13H4V11H16.18l-5.6-5.6L12,4l8,8l-8,8l-1.42-1.4l5.6-5.6Z"/></svg>';

const KIND = {
  music: {
    label: 'Music',
    icon: 'music',
    prompt: 'Describe the music: genre, instruments, mood, voice, tempo. For example: warm neo-soul, live drums, Rhodes piano, soft female vocals, 90 bpm',
    lengths: [30, 60, 120, 180],
    usual: 60,
  },
  video: {
    label: 'Video',
    icon: 'film',
    prompt: 'Describe the shot: subject, action, camera, light and sound. For example: a slow dolly through a rainy neon street at night, reflections on wet tarmac, distant thunder',
    lengths: [3, 5, 10],
    usual: 5,
  },
};
const STATUS = { queued: 'Waiting', running: 'Making…', failed: 'Failed' };

// `onShown({ chatId, name, line })` hears where the tab is, for the chat (see app-shell.js), with
// the chat's line of context for going there: home ('home', name null), or a project (its id).
// `onCards(cards, shortcuts)` hears what to offer in the chat about what it shows (nothing yet);
// `onNote(note)` gives the chat a line of context for the AI, about what the user did; and
// `onChooseIcon(request)` opens the icon picker for a project; and `onAsk(text)` sends the AI a
// request, in the chat.
// Where a take's file plays from: studio-media:// in SmartStudio's own window (main.js serves it);
// shown in another app's window, or a browser, the page is served over HTTP, and so is its media,
// beside its pages (see @smartdesktop/ui's main/guests.js).
function takeSource(projectId, file) {
  const take = `take/${encodeURIComponent(projectId)}/${encodeURIComponent(file)}`;
  if (!/^https?:$/.test(location.protocol)) return `studio-media://${take}`;
  const base = location.href.split('/page/')[0];
  return `${base}/media/${take}`;
}

// Where a resource's file plays from: as a take's, studio-media://resource/… or the guest server's
// media/resource/….
function resourceSource(projectId, file) {
  const resource = `resource/${encodeURIComponent(projectId)}/${encodeURIComponent(file)}`;
  if (!/^https?:$/.test(location.protocol)) return `studio-media://${resource}`;
  return `${location.href.split('/page/')[0]}/media/${resource}`;
}
const IMAGE_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg>';
const bytes = (size) => (size >= 1024 ** 3 ? `${(size / 1024 ** 3).toFixed(1)} GB` : size >= 1024 ** 2 ? `${(size / 1024 ** 2).toFixed(1)} MB` : `${Math.max(1, Math.round(size / 1024))} KB`);

// `layer`: whose class says a project is open (the page's body; the home's own element in
// SmartDesktop's Home, home-module.js). Gives `{ ready, stop }`: `ready` once first drawn, `stop()`
// its keys let go.
export function createStudio({ el, bottomBar, goal: goalEl, api, layer = document.body, onShown = () => {}, onCards = () => {}, onNote = () => {}, onChooseIcon = () => {}, onAsk = () => {} }) {
  // Home's columns, in the family's column browser, its first column's title the selection box of
  // what home shows (@smartdesktop/ui's renderer/column-browser.js, home-type.js). A subfolder's
  // column lies over its folder's: one clicked goes back to that folder.
  const homeColumns = createColumnBrowser({
    className: 'browser home-projects',
    onCrumb: (key) => {
      if (!key?.startsWith('folder:')) return;
      const id = key.slice('folder:'.length);
      showFolder(id === 'top' ? null : id);
    },
  });
  // Its sort, at the right of the column's title, as every home column has (the user's choice,
  // 2026-11-26; menu-picker.js): the list comes most recently changed first.
  const homeSort = sortPicker({
    key: 'home-sort-projects',
    sorts: [
      ['updated', 'Recently updated', (list) => list],
      ['created', 'Date created', (list) => [...list].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))],
      ['name', 'Name', (list) => [...list].sort((a, b) => a.name.localeCompare(b.name))],
    ],
    onChange: () => render(),
  });
  // What the tab shows: null for home, else { projectId, name }.
  let here = null;
  let rendering = 0;
  let naming = null; // the project being renamed on home
  let homeShowing = false; // home's column rises in only as it arrives, not each time it's drawn again
  let view = null; // the project showing: { projectId, root, update(project) }
  let server = { reachable: false, checking: true };

  // Which tab this is (see main.js): Home, the only one showing home, which opens a project in a
  // tab of its own; or a project's, which never shows home (going home shows the Home tab).
  const inHome = api.tabKind === 'home';
  const inTab = api.tabKind === 'document';
  let hadProject = false; // a project's tab has shown its project (and closes once it's gone)

  // Back and forward: where this tab has been, as a browser keeps it. The buttons are in the
  // window's top bar (tab-strip.js), which asks this tab to go back or forward and is told when it can.
  const HISTORY_LIMIT = 200;
  const stop = () => JSON.stringify(here && { projectId: here.projectId, name: here.name });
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
    render();
  }
  api.onHistoryStep?.((delta) => travel(delta));
  showHistory();
  const historyKeys = (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey) return;
    if (event.target instanceof HTMLTextAreaElement || event.target instanceof HTMLInputElement) return;
    if (event.key === '[') travel(-1);
    else if (event.key === ']') travel(1);
  };
  document.addEventListener('keydown', historyKeys);

  // Shows a project: from Home, in a tab of its own (the one already showing it, unless `newTab`);
  // in a project's tab, here.
  function open(next, { newTab = false } = {}) {
    if (inHome) {
      api.openInTab({ ...next, newTab });
      return;
    }
    here = { projectId: next.projectId, name: next.name ?? '' };
    remember();
    render();
  }

  async function render() {
    const ticket = ++rendering;
    if (here) {
      const project = await api.getProject(here.projectId).catch(() => null);
      if (ticket !== rendering) return;
      if (!project) {
        // It's gone (deleted): a project's tab with nothing left in it closes.
        if (inTab && hadProject) api.tabClose();
        here = null;
        view = null;
        return render();
      }
      hadProject = true;
      here.name = project.name;
      if (view?.projectId !== project.id) {
        view = projectView(project);
        el.replaceChildren(view.root);
      }
      view.update(project);
      layer.classList.add('has-project');
      homeShowing = false;
      goalEl.textContent = project.description ?? '';
      goalEl.title = project.description ?? '';
      const opened = `Opened “${project.name}”`;
      onShown({ chatId: project.id, name: project.name, line: { text: opened, detail: `${opened} (project_id ${project.id})` } });
      onCards([], view.shortcuts());
      return;
    }
    view = null;
    layer.classList.remove('has-project');
    const next = inTab ? h('div', { className: 'tab-waiting-view' }) : await homeView();
    if (ticket !== rendering) return;
    const listTop = el.querySelector('.browser-list')?.scrollTop ?? 0;
    if (!homeShowing && !inTab) next.classList.add('arriving');
    homeShowing = !inTab;
    el.replaceChildren(next);
    const list = el.querySelector('.browser-list');
    if (list) {
      list.scrollTop = listTop;
      rubberBand(list);
    }
    goalEl.textContent = '';
    showBar(null);
    onCards([], []);
  }

  // --- Home ---------------------------------------------------------------------------------

  // Home: the user's projects, in folders (the user's choice, 2026-11-28: all folders work the same,
  // as SmartPlan's boards, SmartDoc's documents and SmartSpec's domains: @smartdesktop/ui's
  // main/folders.js), a column for each folder open from the top level, each subfolder's stacked
  // over its folder's so their titles read as breadcrumbs (column-browser.js). A column is its
  // folders, by name, then its projects, most recently changed first; under its title, New folder
  // and New project. Each project's row is its icon and name, the last thing asked of it, and how
  // many takes; clicking one opens it in its tab; its right-click menu opens it in a new tab,
  // renames it, cuts it, changes its icon or deletes it. Projects and folders move by dragging
  // (onto a folder, held there a moment to open it, or a column's list) or by Cut and Paste.
  let folderState = { folders: [], placement: {} };
  let shownFolder = null; // the last folder open, its column the last, or null for the top level
  let folderNaming = null; // a folder's name being typed: { id } to rename, or { id: null, place } for a new one
  let cut = null; // { kind: 'project' | 'folder', id }, waiting to be pasted
  let drag = null; // { kind, id, from }: what's being moved (home-drag.js)
  const folderById = (id) => folderState.folders.find((f) => f.id === id);
  const folderOfProject = (id) => folderState.placement[id] ?? null;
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
  // Whether a project or folder can go to a place: not where it is already, nor a folder inside itself.
  function canGo({ kind, id }, place) {
    if (kind === 'project') return folderOfProject(id) !== place;
    if ((folderById(id)?.parentId ?? null) === place) return false;
    return !pathTo(place).some((f) => f.id === id);
  }
  const moveItem = ({ kind, id }, place) => (kind === 'project' ? api.moveProject(id, place) : api.moveFolder(id, place));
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
    onShown({ chatId: 'home', name: null, line: { text: 'Went home', detail: 'The window shows SmartStudio\'s home.' } });
    // (A row being dragged stays in the page while home is drawn again under it, or the drag ends.)
    const [all, state] = await Promise.all([api.listProjects(), api.folders?.() ?? folderState]);
    folderState = state;
    if (shownFolder && !folderById(shownFolder)) shownFolder = null;
    const projects = homeSort.order(all);
    if (naming && !projects.some((project) => project.id === naming)) naming = null;
    if (cut && !(cut.kind === 'folder' ? folderById(cut.id) : projects.some((project) => project.id === cut.id))) cut = null;
    // What's in a folder, at any depth, that the user hasn't seen (takes the AI made), and what's
    // still being made, as each project's row says of itself.
    const within = (folderId, seen = new Set()) => {
      if (seen.has(folderId)) return { running: 0, unread: 0 };
      seen.add(folderId);
      const sum = { running: 0, unread: 0 };
      for (const project of projects.filter((one) => folderOfProject(one.id) === folderId)) {
        sum.running += project.running ?? 0;
        sum.unread += project.unread ?? 0;
      }
      for (const f of foldersIn(folderId)) {
        const inner = within(f.id, seen);
        sum.running += inner.running;
        sum.unread += inner.unread;
      }
      return sum;
    };
    const levels = [null, ...pathTo(shownFolder).map((f) => f.id)];
    const columns = levels.map((place, index) => {
      const open = levels[index + 1] ?? null;
      const newRow = folderNaming && !folderNaming.id && folderNaming.place === place && folderNamingRow('');
      const rows = [
        ...(newRow ? [newRow] : []),
        ...foldersIn(place).map((f) => folderRow(f, f.id === open, within(f.id), projects)),
        ...projects.filter((project) => folderOfProject(project.id) === place).map((project) => (naming === project.id ? namingRow(project) : projectRow(project))),
      ];
      return { key: `folder:${place ?? 'top'}`, el: column(place, rows), stack: index > 0 };
    });
    return homeColumns.show(columns);
  }

  function projectRow(project) {
    const mark = h('span', { className: 'home-doc-icon', 'aria-hidden': 'true' });
    mark.innerHTML = iconSvg(project.icon, 15);
    const kinds = project.kinds.map((kind) => KIND[kind].label.toLowerCase()).join(' and ');
    const button = h('button', { className: `browser-row${cut?.kind === 'project' && cut.id === project.id ? ' browser-cut' : ''}`, type: 'button', 'data-project': project.id, title: project.name, onclick: () => open({ projectId: project.id, name: project.name }) },
      h('span', { className: 'title-row' }, h('strong', {}, mark, project.name), statusPills(project.running > 0 && pill(`Making ${project.running}`, 'proposed'), project.unread > 0 && pill(`${project.unread} new`, 'proposed'))),
      (project.description || project.last?.prompt) && h('span', { className: 'browser-row-text' }, project.description || project.last.prompt),
      h('span', { className: 'browser-row-meta' }, `${project.takes ? `${many(project.takes, 'take')}${kinds ? `, ${kinds}` : ''}` : 'No takes yet'} · ${when(project.updatedAt)}`));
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
        { id: 'delete', label: 'Delete Project…' },
      ]);
      if (chosen === 'open') open({ projectId: project.id, name: project.name }, { newTab: true });
      else if (chosen === 'rename') {
        naming = project.id;
        render();
      } else if (chosen === 'cut') cutItem({ kind: 'project', id: project.id });
      else if (chosen === 'icon') onChooseIcon({ docId: project.id, current: project.icon, name: project.name, at: { left: box.left + 24, top: box.bottom + 4 } });
      else if (chosen === 'delete' && await api.deleteProject(project.id)) render();
    });
    makeDraggable(button, 'project', project.id);
    // Rename and Delete in a row of their own at its foot, at its right (row-actions.js).
    const holder = h('div', {}, button);
    rowActions(holder, button, {
      name: project.name,
      rename: () => {
        naming = project.id;
        render();
      },
      remove: async () => { if (await api.deleteProject(project.id)) render(); },
    });
    return holder;
  }

  // `open`: whether it's open, its column after this one; `within`: what's inside it being made or
  // not yet seen, at any depth, as its projects' rows say.
  function folderRow(folder, open, within, projects) {
    if (folderNaming?.id === folder.id) return folderNamingRow(folder.name);
    const inside = foldersIn(folder.id).length + projects.filter((project) => folderOfProject(project.id) === folder.id).length;
    const name = h('strong', { className: 'folder-title' }, svg(FOLDER_ICON, 'home-doc-icon'), folder.name);
    const arrow = svg(ARROW_ICON, 'browser-arrow');
    const button = h('button', { className: `browser-row folder-row${cut?.kind === 'folder' && cut.id === folder.id ? ' browser-cut' : ''}`, type: 'button', 'data-folder': folder.id, 'aria-pressed': String(open), title: folder.name, onclick: () => showFolder(folder.id) },
      h('span', { className: 'title-row' }, name, statusPills(within.running > 0 && pill(`Making ${within.running}`, 'proposed'), within.unread > 0 && pill(`${within.unread} new`, 'proposed'))),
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
        // (What was in it goes up a level: deleting a folder never deletes a project.)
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
    const on = focusedFrom(el)?.closest?.('[data-folder], [data-project]');
    if (on?.dataset.folder) cutItem({ kind: 'folder', id: on.dataset.folder });
    else if (on?.dataset.project) cutItem({ kind: 'project', id: on.dataset.project });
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
        said.textContent = cleanError(error);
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

  // Moving projects and folders: a long press and a drag, the family's (home-drag.js; the user's
  // choice, 2026-11-28, as in every app with folders). What can be dropped on is a folder's row or a
  // column's list (its folder, TOP for the top level); a folder's row opens when held over, the drag
  // going on into its column.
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

  // A new project in a folder's column (`place`, null for the top level), from its New project:
  // made empty and opened, as File › New Project makes one, named after the first take asked for
  // in it.
  async function newProject(place = null) {
    const made = await api.createProject({ folderId: place });
    open({ projectId: made.project, name: made.name });
  }

  // A project's name being written over its row. Enter or leaving it saves, Escape doesn't, and a
  // name that's refused says why, keeping what was typed.
  function namingRow(project) {
    const field = h('input', { className: 'name-input', type: 'text', value: project.name, 'aria-label': 'Project name', maxlength: '200' });
    const said = h('span', { className: 'name-error', role: 'alert' });
    let done = false;
    const finish = async (save) => {
      if (done) return;
      const named = field.value.trim();
      done = true;
      if (!save || !named || named === project.name) {
        naming = null;
        return render();
      }
      try {
        // (Asked first: false if the user kept the old name.)
        if (await api.renameProject(project.id, named) !== false) onNote({ text: `Renamed “${project.name}” to “${named}”`, detail: `Renamed the project “${project.name}” (project_id ${project.id}) to “${named}”` });
        naming = null;
        render();
      } catch (error) {
        done = false;
        said.textContent = cleanError(error);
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
    const mark = h('span', { className: 'naming-icon', 'aria-hidden': 'true' });
    mark.innerHTML = iconSvg(project.icon, 15);
    return h('div', { className: 'naming' }, h('span', { className: 'naming-title' }, mark, field), said, h('span', { className: 'naming-bar' }));
  }

  // A folder's column (`place`, null for the top level): its title (the top level's the selection
  // box of what home shows, home-type.js), its sort, then New folder and New project in a row of
  // their own under it, at its left (the user's choice), then its list, which takes what's dropped
  // on it. The top level with nothing in it says so ("No projects yet"; the user's choice,
  // 2026-11-28: it showed placeholder rows, fading out); an empty folder says how to fill it.
  function column(place, rows) {
    const name = place === null ? 'Projects' : folderById(place)?.name ?? '';
    const tool = (label, markup, onclick) => {
      const button = h('button', { className: 'icon-button', type: 'button', title: label, 'aria-label': label, onclick });
      button.innerHTML = markup;
      return button;
    };
    let list;
    if (rows.length) list = h('ul', { className: 'browser-list' }, ...rows.map((one) => h('li', {}, one)));
    else if (place !== null) list = h('ul', { className: 'browser-list' }, h('li', { className: 'browser-empty' }, 'This folder is empty. Drag projects here, or start one with New project above.'));
    else list = h('ul', { className: 'browser-list' }, h('li', { className: 'browser-empty' }, 'No projects yet'));
    dropTarget(list, place);
    list.addEventListener('contextmenu', (event) => {
      if (event.target.closest('.browser-row, .naming')) return;
      event.preventDefault();
      openMenu([
        { id: 'project', label: 'New Project' },
        { id: 'folder', label: 'New Folder' },
        { id: 'paste', label: 'Paste', enabled: Boolean(cut && canGo(cut, place)) },
      ], {
        project: () => newProject(place),
        folder: () => startFolderNaming({ id: null, place }),
        paste: () => paste(place),
      });
    });
    return h('section', { className: `browser-column${rows.length || place !== null ? '' : ' browser-column-unused'}`, 'aria-label': name },
      h('div', { className: 'browser-head' }, h('h2', { title: place === null ? '' : name }, place === null ? homeTypePicker(api, 'Projects') : h('span', { className: 'browser-column-name' }, name)), homeSort.el),
      h('div', { className: 'browser-tools' },
        tool('New folder', NEW_FOLDER_ICON, () => startFolderNaming({ id: null, place })),
        tool('New project', NEW_PROJECT_ICON, () => newProject(place))),
      list);
  }

  // --- One project --------------------------------------------------------------------------

  // A project: the prompt (what to make, and how long), and its takes below, newest first. Made
  // once for the project, then updated as it changes: the prompt keeps what's typed, and each
  // take's element is kept while it's the same, so its player keeps playing.
  function projectView(first) {
    const projectId = first.id;
    let kind = 'music';
    let seconds = { music: KIND.music.usual, video: KIND.video.usual };
    let busy = false;
    let selected = null; // the stretch selected: { takeId, kind, prompt, start, end }
    const timelines = new Map(); // take id → its timeline

    // What to make: Music or Video.
    const kinds = h('div', { className: 'segmented', role: 'radiogroup', 'aria-label': 'What to make' });
    for (const [key, about] of Object.entries(KIND)) {
      kinds.append(h('button', { type: 'button', role: 'radio', 'data-kind': key, 'aria-checked': String(key === kind), onclick: () => choose(key) }, icon(about.icon, 13), about.label));
    }
    const prompt = h('textarea', { className: 'prompt-input studio-prompt', rows: '3', 'aria-label': 'What to make', maxlength: '4000' });
    const lyrics = h('textarea', { className: 'prompt-input studio-lyrics', rows: '4', 'aria-label': 'Lyrics', maxlength: '10000', placeholder: '[Verse]\nThe words, in sections such as [Verse], [Chorus] and [Bridge]\n\nLeave empty for an instrumental' });
    const lyricsBox = h('details', { className: 'studio-lyrics-box' }, h('summary', {}, 'Lyrics'), lyrics);
    const lengths = h('div', { className: 'segmented studio-lengths', role: 'radiogroup', 'aria-label': 'Length' });
    const go = h('button', { className: 'primary-button studio-go', type: 'button', title: 'Generate (⌘↩)', onclick: () => generate() }, 'Generate');
    const note = h('p', { className: 'studio-note', role: 'status' });
    const composer = h('section', { className: 'studio-composer', 'aria-label': 'Make a take' },
      h('div', { className: 'studio-row' }, kinds, h('span', { className: 'studio-spacer' }), lengths),
      prompt,
      lyricsBox,
      h('div', { className: 'studio-row' }, note, h('span', { className: 'studio-spacer' }), go));
    const takes = h('div', { className: 'studio-takes', 'aria-label': 'Takes' });
    const empty = h('p', { className: 'studio-empty' }, 'Nothing made yet. Describe what you want above and press Generate. Your AI can make takes here too.');
    // The user's files given to the project, to steer what's made (resources: dropped on a
    // SmartDesktop window), each with its player; shown only once there are any.
    const resourceList = h('div', { className: 'studio-resources', 'aria-label': 'Resources' });
    const resourceHeading = h('h2', { className: 'studio-heading', hidden: true }, 'Resources');
    let resourcesShown = null;
    const root = h('div', { className: 'studio' }, composer, resourceHeading, resourceList, h('h2', { className: 'studio-heading' }, 'Takes'), empty, takes);

    function resourceView(resource) {
      const [what] = resource.type.split('/');
      const kindIcon = what === 'image' ? svg(IMAGE_ICON, 'take-kind') : icon(what === 'video' ? 'film' : 'music', 15, 'take-kind');
      const source = resourceSource(projectId, resource.file);
      const player = what === 'image'
        ? h('img', { className: 'resource-picture', src: source, alt: resource.name })
        : h(what, { className: 'take-player', src: source, controls: '', preload: 'metadata' });
      return h('article', { className: 'take resource', 'data-resource': resource.id },
        h('div', { className: 'take-head' },
          kindIcon,
          h('div', { className: 'take-title' },
            h('p', { className: 'take-prompt', title: resource.name }, resource.name),
            h('p', { className: 'take-meta' }, [bytes(resource.size), `added ${when(resource.addedAt)}`].join(' · ')))),
        player,
        h('div', { className: 'take-actions' }, h('button', { className: 'secondary-button', type: 'button', onclick: () => api.showResourceFile(projectId, resource.file) }, 'Show in Finder')));
    }
    function showResources(list = []) {
      const key = JSON.stringify(list.map((one) => one.id));
      if (key === resourcesShown) return;
      resourcesShown = key;
      resourceHeading.hidden = !list.length;
      resourceList.replaceChildren(...list.map(resourceView));
    }

    prompt.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        generate();
      }
    });
    lyrics.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        generate();
      }
    });
    prompt.addEventListener('input', () => showNote());

    function choose(next) {
      kind = next;
      for (const button of kinds.querySelectorAll('[data-kind]')) button.setAttribute('aria-checked', String(button.dataset.kind === kind));
      prompt.placeholder = KIND[kind].prompt;
      lyricsBox.hidden = kind !== 'music';
      lengths.replaceChildren(...KIND[kind].lengths.map((value) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(value === seconds[kind]), onclick: () => { seconds[kind] = value; choose(kind); } }, length(value))));
      showNote();
    }

    // Whether the server can make this kind now, and why not; Generate waits on it.
    function blocker() {
      if (server.checking && !server.reachable) return 'Checking the generation server…';
      if (!server.reachable) return `Can't reach the generation server${server.url ? ` at ${server.url}` : ''}. Check it's running, and its address in Settings.`;
      const ready = server.kinds?.[kind];
      if (ready && !ready.ready) return `${KIND[kind].label} isn't set up on the generation server yet: it needs ${ready.missing.join(', ')}.`;
      return null;
    }
    function showNote(said = null) {
      const why = blocker();
      note.textContent = said ?? why ?? (server.device ? `Made on ${server.device}${server.version ? ` with ComfyUI ${server.version}` : ''}.` : '');
      note.classList.toggle('problem', Boolean(said || why));
      go.disabled = busy || Boolean(why);
    }

    async function generate(fields = null) {
      const asked = fields ?? { kind, prompt: prompt.value, lyrics: kind === 'music' ? lyrics.value : '', seconds: seconds[kind] };
      if (!fields && !asked.prompt.trim()) {
        prompt.focus();
        return showNote('Say what to make first.');
      }
      if (blocker()) return showNote();
      busy = true;
      showNote();
      try {
        const take = await api.generate(projectId, asked);
        onNote({ text: `Asked for ${take.kind === 'video' ? 'a clip' : 'a song'}`, detail: `The user asked for a ${take.kind} take (${take.id}, ${take.seconds}s) in the project “${here?.name}” (project_id ${projectId}): ${take.prompt}` });
        busy = false;
        showNote();
      } catch (error) {
        busy = false;
        showNote(cleanError(error));
      }
    }

    // A take: what was asked, how it's going, and once made, its player.
    const elements = new Map(); // take id → { key, element }
    function takeView(take) {
      const about = KIND[take.kind];
      const state = take.status === 'done' ? null : pill(STATUS[take.status] ?? take.status, take.status === 'failed' ? 'failed' : 'proposed');
      const head = h('div', { className: 'take-head' },
        icon(about.icon, 15, 'take-kind'),
        h('div', { className: 'take-title' },
          h('p', { className: 'take-prompt', title: take.prompt }, take.prompt),
          h('p', { className: 'take-meta' }, [take.from ? `${span(take.from)} made again` : null, length(take.seconds), `seed ${take.seed}`, when(take.createdAt), take.by === 'ai' ? 'asked for by your AI' : null].filter(Boolean).join(' · '))),
        h('span', { className: 'status-pills' }, Object.assign(pill('New', 'proposed take-new'), { hidden: !take.unread }), state));
      const body = [];
      if (take.lyrics) body.push(h('details', { className: 'take-lyrics' }, h('summary', {}, 'Lyrics'), h('pre', {}, take.lyrics)));
      let parts = null;
      if (take.status === 'done' && take.file) {
        parts = takeTimeline(take);
        body.push(parts.timeline.element, parts.panel, parts.notes);
      } else if (take.status === 'failed') {
        body.push(h('p', { className: 'take-error' }, take.error || 'It couldn’t be made.'));
      } else {
        const bar = h('div', { className: 'take-progress', role: 'progressbar', 'aria-label': 'How far along', 'data-take': take.id }, h('span', {}));
        body.push(bar);
        setProgress(bar, take.progress);
      }
      const actions = h('div', { className: 'take-actions' });
      const button = (label, run) => actions.append(h('button', { className: 'secondary-button', type: 'button', onclick: run }, label));
      const reuse = () => {
        choose(take.kind);
        prompt.value = take.prompt;
        if (take.kind === 'music') {
          lyrics.value = take.lyrics;
          lyricsBox.open = Boolean(take.lyrics);
        }
        if (KIND[take.kind].lengths.includes(take.seconds)) {
          seconds[take.kind] = take.seconds;
          choose(take.kind);
        }
        prompt.focus();
        root.closest('.content')?.scrollTo({ top: 0, behavior: 'smooth' });
      };
      if (take.status === 'done') {
        button('Show in Finder', () => api.showTakeFile(projectId, take.file));
        button('Use This Prompt', reuse);
      } else if (take.status === 'failed' && take.from) {
        button('Try Again', () => remake(take.from.take, take.from));
      } else if (take.status === 'failed') {
        button('Try Again', () => generate({ kind: take.kind, prompt: take.prompt, lyrics: take.lyrics, seconds: take.seconds }));
        button('Use This Prompt', reuse);
      } else {
        button('Stop', () => api.stopTake(projectId, take.id).catch((error) => showNote(cleanError(error))));
      }
      const element = h('article', { className: `take ${take.status}`, 'data-take': take.id }, head, ...body, actions);
      return { element, parts };
    }

    // A finished take's timeline, with what to do with the stretch selected on it (a panel shown
    // while it's selected), and its notes, listed.
    function takeTimeline(take) {
      const timeline = createTimeline({
        kind: take.kind,
        src: takeSource(projectId, take.file),
        seconds: take.seconds,
        notes: take.notes,
        remade: take.from,
        loadLevels: () => api.getLevels(projectId, take.id),
        saveLevels: (levels) => api.setLevels(projectId, take.id, levels),
        onSelect: (stretch) => selectedOn(take, stretch),
        onPlay: () => {
          for (const [id, other] of timelines) if (id !== take.id) other.pause();
        },
        onNoteClick: (note) => timeline.select(note),
      });
      timelines.set(take.id, timeline);

      const label = h('span', { className: 'take-part-span' });
      const said = h('input', { className: 'take-part-input', type: 'text', maxlength: '2000', 'aria-label': 'A note on this part, or a question for your AI', placeholder: take.kind === 'music' ? 'What’s wrong here? (a note, or ask your AI)' : 'What’s happening here? (a note, or ask your AI)' });
      const problem = h('p', { className: 'take-part-note', role: 'status' });
      const partButton = (text, title, run, primary = false) => h('button', { className: primary ? 'primary-button' : 'secondary-button', type: 'button', title, onclick: run }, text);
      const again = take.kind === 'music' ? partButton('Make Again', 'Make this part of the song again; the rest stays as it is', () => remake(take.id, timeline.selection())) : null;
      const panel = h('div', { className: 'take-part', hidden: '' },
        h('div', { className: 'take-part-row' },
          label,
          said,
          partButton('Save Note', 'Note this on the timeline', () => saveNote()),
          partButton('Ask AI', 'Ask your AI about this part, in the chat', () => askAbout()),
          again,
          h('button', { className: 'icon-button take-part-close', type: 'button', 'aria-label': 'Let go of the selection', title: 'Let go (Esc)', onclick: () => timeline.select(null) }, '×')),
        problem);
      said.addEventListener('keydown', (event) => {
        event.stopPropagation();
        if (event.key === 'Enter') {
          event.preventDefault();
          if (event.metaKey || event.ctrlKey) askAbout();
          else saveNote();
        } else if (event.key === 'Escape') timeline.select(null);
      });
      const tell = (text) => {
        problem.textContent = text ?? '';
        problem.hidden = !text;
      };
      async function saveNote() {
        const stretch = timeline.selection();
        const text = said.value.trim();
        if (!stretch) return;
        if (!text) {
          said.focus();
          return tell('Write the note first.');
        }
        try {
          await api.addNote(projectId, take.id, { ...stretch, text });
          onNote({ text: `Noted ${span(stretch)}: “${short(text, 60)}”`, detail: `The user noted ${stretch.start}s to ${stretch.end}s of take ${take.id} (${take.kind}: “${take.prompt}”) in the project “${here?.name}” (project_id ${projectId}): ${text}` });
          said.value = '';
          tell(null);
        } catch (error) {
          tell(cleanError(error));
        }
      }
      function askAbout() {
        const stretch = timeline.selection();
        if (!stretch) return;
        const text = said.value.trim();
        onAsk(text
          ? `About the part I’ve selected (${span(stretch)} of take ${take.id}): ${text}`
          : `Have a look at the part I’ve selected (${span(stretch)} of take ${take.id}) and tell me what you notice.`);
        said.value = '';
      }
      function showPanel(stretch) {
        panel.hidden = !stretch;
        if (!stretch) return tell(null);
        label.textContent = `${span(stretch)} · ${(stretch.end - stretch.start).toFixed(1)}s`;
        if (again) {
          const why = remakeBlocker(stretch);
          again.disabled = Boolean(why);
          again.title = why ?? 'Make this part of the song again; the rest stays as it is';
        }
      }

      const notes = h('ul', { className: 'take-notes', 'aria-label': 'Notes' });
      function showNotes(list) {
        timeline.setNotes(list);
        notes.hidden = !list.length;
        notes.replaceChildren(...list.map((note) => h('li', { className: `take-note${note.by === 'ai' ? ' by-ai' : ''}` },
          h('button', { className: 'take-note-span', type: 'button', title: 'Select this part', onclick: () => timeline.select(note) }, span(note)),
          h('span', { className: 'take-note-text' }, note.text),
          note.by === 'ai' ? pill('AI', 'proposed') : null,
          h('button', { className: 'icon-button take-note-remove', type: 'button', 'aria-label': 'Remove note', title: 'Remove note', onclick: () => api.removeNote(projectId, take.id, note.id).catch((error) => showNote(cleanError(error))) }, '×'))));
      }
      showNotes(take.notes);
      return { timeline, panel, notes, showPanel, showNotes };
    }

    // Why a part can't be made again now, or null.
    function remakeBlocker(stretch) {
      if (stretch.end - stretch.start < 1) return 'Select at least a second to make it again';
      if (!server.reachable) return 'The generation server isn’t reachable';
      const feature = server.features?.repaint;
      if (feature && !feature.ready) return `The generation server needs SmartStudio’s own nodes for this (${feature.missing.join(', ') || 'music models'}): run scripts/install-comfy-nodes.sh`;
      return null;
    }

    async function remake(takeId, stretch) {
      if (!stretch) return;
      try {
        const take = await api.remakePart(projectId, takeId, { start: stretch.start, end: stretch.end });
        onNote({ text: `Asked for ${span(stretch)} again`, detail: `The user asked for ${stretch.start}s to ${stretch.end}s of take ${takeId} to be made again (the new take ${take.id}) in the project “${here?.name}” (project_id ${projectId}).` });
      } catch (error) {
        showNote(cleanError(error));
      }
    }

    // A stretch selected (or let go of) on a take's timeline: the only one in the tab, kept for the
    // AI, with a clip's frames, and said in the chat, which offers what to ask about it.
    let framing = 0;
    function selectedOn(take, stretch) {
      if (!stretch) {
        elements.get(take.id)?.parts?.showPanel(null);
        if (selected?.takeId !== take.id) return;
        selected = null;
        api.setSelection(null).catch(() => {});
        onCards([], shortcuts());
        return;
      }
      for (const [id, other] of timelines) {
        if (id !== take.id && other.selection()) {
          other.select(null, { quiet: true });
          elements.get(id)?.parts?.showPanel(null);
        }
      }
      selected = { takeId: take.id, kind: take.kind, prompt: take.prompt, ...stretch };
      elements.get(take.id)?.parts?.showPanel(stretch);
      const base = { projectId, takeId: take.id, ...stretch };
      api.setSelection(base).catch(() => {});
      const ticket = ++framing;
      if (take.kind === 'video') {
        timelines.get(take.id)?.frames(stretch).then((frames) => {
          if (ticket === framing) api.setSelection({ ...base, frames }).catch(() => {});
        }).catch(() => {});
      }
      onNote({
        text: `Selected ${span(stretch)} of “${short(take.prompt)}”`,
        detail: `The user selected ${stretch.start}s to ${stretch.end}s of take ${take.id} (${take.kind}, ${take.seconds}s: “${take.prompt}”) in the project “${here?.name}” (project_id ${projectId}). get_selection says what's there${take.kind === 'video' ? ', with frames from it' : ''}.`,
        focus: true,
      });
      onCards([], shortcuts());
    }

    // What the chat offers to ask, about the stretch selected.
    function shortcuts() {
      if (!selected) return [];
      const where = span(selected);
      return selected.kind === 'music'
        ? [
          { id: 'part-look', label: 'What’s off in this part?', text: `Listen to the part I’ve selected (${where}) and tell me what you notice.` },
          { id: 'part-fix', label: 'Fix this part', text: `Something’s not right in the part I’ve selected (${where}). Have a look, then make just that part again so it fits the song.` },
        ]
        : [
          { id: 'part-look', label: 'What’s happening here?', text: `Look at the part of the clip I’ve selected (${where}) and tell me what you see, and anything that looks wrong.` },
        ];
    }

    function update(project) {
      showResources(project.resources);
      const newest = [...project.takes].reverse();
      empty.hidden = newest.length > 0;
      const keep = new Set();
      for (const [index, take] of newest.entries()) {
        keep.add(take.id);
        // Rebuilt only when what it shows changes, so its player isn't stopped: whether it's new is
        // its pill alone.
        const key = JSON.stringify([take.status, take.file, take.error]);
        let known = elements.get(take.id);
        if (!known || known.key !== key) {
          const { element, parts } = takeView(take);
          if (known) {
            known.element.replaceWith(element);
            if (selected?.takeId === take.id) selectedOn(take, null);
          }
          if (!parts) timelines.delete(take.id);
          known = { key, element, parts, noted: JSON.stringify(take.notes) };
          elements.set(take.id, known);
        } else if (known.parts) {
          // Its notes, as they change, without stopping it playing.
          const noted = JSON.stringify(take.notes);
          if (known.noted !== noted) known.parts.showNotes(take.notes);
          known.noted = noted;
        } else if (take.progress) {
          const bar = known.element.querySelector('.take-progress');
          if (bar) setProgress(bar, take.progress);
        }
        const isNew = known.element.querySelector('.take-new');
        if (isNew) isNew.hidden = !take.unread;
        // In its place, newest first (by index: an element just replaced is no longer there).
        const current = takes.children[index] ?? null;
        if (known.element !== current) takes.insertBefore(known.element, current);
        // A take the AI asked for is seen once it's shown here, finished.
        if (take.unread && document.visibilityState === 'visible') setTimeout(() => api.markSeen(projectId, take.id).catch(() => {}), 1500);
      }
      for (const [id, known] of elements) {
        if (!keep.has(id)) {
          known.element.remove();
          elements.delete(id);
          timelines.delete(id);
          if (selected?.takeId === id) {
            selected = null;
            api.setSelection(null).catch(() => {});
          }
        }
      }
      const making = project.takes.filter((take) => take.status === 'queued' || take.status === 'running').length;
      showBar(making
        ? `Making ${many(making, 'take')} on the generation server. They wait their turn there, one at a time; you can carry on meanwhile.`
        : project.takes.length
          ? `${many(project.takes.length, 'take')}. Drag across a take’s timeline to select a part: to play it again, note it, ask your AI about it, or make it again.`
          : 'Describe what to make, choose Music or Video, and press Generate (⌘↩). Your AI can make takes here too.');
    }

    choose('music');
    return {
      projectId,
      root,
      update,
      serverChanged: () => {
        showNote();
        if (selected) elements.get(selected.takeId)?.parts?.showPanel(selected);
      },
      shortcuts,
      focus: () => prompt.focus(),
    };
  }

  function setProgress(bar, progress) {
    const fill = bar.firstChild;
    if (progress?.max > 0) {
      const share = Math.max(0, Math.min(1, progress.value / progress.max));
      bar.classList.remove('waiting');
      fill.style.width = `${Math.round(share * 100)}%`;
      bar.setAttribute('aria-valuenow', String(Math.round(share * 100)));
    } else {
      bar.classList.add('waiting');
      fill.style.width = '';
    }
  }

  // --- The bottom bar -------------------------------------------------------------------------

  // The bottom bar is the actions bar: with nothing to decide (as yet), a sentence on what's going on.
  function showBar(said) {
    bottomBar.hidden = !said;
    bottomBar.replaceChildren(...(said ? [h('p', { className: 'review-bar-text', title: said }, said)] : []));
  }

  // How far along a take is, as the generator says: only its bar changes.
  api.onTakeProgress?.(({ projectId, takeId, value, max }) => {
    if (view?.projectId !== projectId) return;
    const bar = view.root.querySelector(`.take-progress[data-take="${CSS.escape(takeId)}"]`);
    if (bar) setProgress(bar, { value, max });
  });
  // The generation server's state: what Generate waits on.
  const serverChanged = (state) => {
    server = state ?? { reachable: false };
    view?.serverChanged();
  };
  api.onServerCheck?.(serverChanged);
  api.getServer?.().then(({ state }) => serverChanged(state)).catch(() => {});
  api.onProjectsChanged((id) => {
    if (!here || !id || id === here.projectId) render();
  });
  // A project opened from Home, or an AI's, in this tab (see main.js's openInTab).
  api.onOpenProject?.((request) => {
    if (!request?.projectId) return;
    if (inHome) return open(request);
    here = { projectId: request.projectId, name: request.name ?? '' };
    remember();
    render().then(() => view?.focus());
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
