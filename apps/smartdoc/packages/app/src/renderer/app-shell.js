import { GlobalWorkerOptions } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { clearPages, nearestTextPosition, pageTexts, registerPage, selectionAnchors, sentenceAnchorAt } from './anchors.js';
import { longPressed, watchLongPress } from '@smartdesktop/ui/renderer/long-press.js';
import { createCommentComposer } from './comment-composer.js';
import { promptNamingWindow } from './take-over-note.js';
import { createCompareView } from './compare.js';
import { createFindBar } from './find-bar.js';
import { createFocusPicker } from './focus-picker.js';
import { createHistoryNav } from './history-nav.js';
import { createTabStrip } from '@smartdesktop/ui/renderer/tab-strip.js';
import { createIconPicker } from '@smartdesktop/ui/renderer/icon-picker.js';
import { createHighlightsList } from './highlights-list.js';
import { CARD_INSET, MIN_CARD_WIDTH, PAGE_SPACE, createMarginReview } from './margin-review.js';
import { createDraftPicker } from './draft-picker.js';
import { installTooltips } from '@smartdesktop/ui/renderer/tooltips.js';
import { rubberBandAll } from '@smartdesktop/ui/renderer/rubber-band.js';
import { customScrollbar } from '@smartdesktop/ui/renderer/scrollbar.js';
import { redraw, revealAnchors, setMarks } from './overlays.js';
import { RENDER_SCALE, drawPage, fitPageTo, sharpenPage } from './pdf-page.js';
import { getDocument, getDocumentForPictures, useOwnReader, usingOwnReader } from './pdf-engine.js';
import { parsePages } from '../main/text-stats.js';
import { createHome } from './home.js';
import { createServerStatus } from '@smartdesktop/ui/renderer/server-status.js';
import { createSettings } from './settings.js';
import { createUpdateToast } from '@smartdesktop/ui/renderer/update-toast.js';
import { createToolSwitcher } from './tool-switcher.js';
import { createVariationCard } from './variation-card.js';
import { APP_MARKUP } from './app-markup.js';

GlobalWorkerOptions.workerSrc = workerUrl;

// The window's interface, given the API it works through: the app's (window.smartdoc, from the
// preload script, talking to the main process), or the website demo's stand-in (see demo.js).
// It fills the empty body with the window's markup first.
export function startApp(appApi) {
  // A prompt copied from this window names it, so the AI that gets it takes it over.
  const api = appApi.windowId
    ? { ...appApi, copyText: (text) => appApi.copyText(promptNamingWindow(text, appApi.windowId)) }
    : appApi;
  document.body.innerHTML = APP_MARKUP;
  // No tooltips of its own (the user's choice, 2026-12-08), only the top bar's drawn here; the
  // website's demo, whose top bar is in this page, keeps them.
  const tooltips = installTooltips(document, { own: Boolean(api.isDemo) });
  // Every scrolling area rubber banded at its ends, as the chat's (rubber-band.js).
  rubberBandAll();
  // The window's top bar's tooltips, drawn here, over this page (see tooltips.js).
  api.onStripTip?.((tip) => (tip ? tooltips.showAt(tip.text, tip.box, { plain: tip.plain }) : tooltips.hide()));
  // Choosing a document's icon, from its tab's right-click menu (or its home row's: see home.js).
  const iconPicker = createIconPicker({ api });
  api.onIconPicker?.((request) => iconPicker.open(request));
  // (Home's rows open it too: see home.js.)
  api.chooseIcon = (request) => iconPicker.open(request);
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
  const { platform, onFullScreenChange } = api;
  // A dropped file, opened from its place on this Mac (only the desktop has one); the website's demo
  // gives its own.
  const openDroppedFile = api.openDroppedFile ?? ((file) => api.openPath(api.pathForFile(file)));
  document.body.classList.add(`platform-${platform}`);
  // Which tab this is: Home (the only one showing home) or a document's (see main.js). The website's
  // demo is neither: it's a whole window, and draws the window's top bar itself (tab-strip.js).
  if (api.tabKind) document.body.classList.add(`${api.tabKind}-tab`);
  else {
    const stripEl = document.getElementById('tab-strip');
    stripEl.hidden = false;
    const strip = createTabStrip({ el: stripEl, api });
    api.onTabs?.((state) => strip.render(state));
  }
  onFullScreenChange((isFullScreen) => {
    document.body.classList.toggle('full-screen', isFullScreen);
  });
  const serverStatus = createServerStatus({ api, name: 'SmartDoc', kind: 'smartdoc', askFor: 'review your document' });
  api.onAiControl?.((name) => {
    serverStatus.setAiControl(name);
    requestAnimationFrame(placeDraftNav);
  });
  createSettings({ dialog: document.getElementById('settings-dialog'), api });
  createUpdateToast({ api, name: 'SmartDoc' });
  const toolSwitcher = createToolSwitcher({
    button: document.getElementById('tool-button'),
    label: document.getElementById('tool-label'),
    card: document.getElementById('tool-card'),
    api,
  });
  // One tool, Review and draft (the user's choice, 2026-12-08: what's wanted, findings or highlights,
  // is asked for with a long press): its menu is gone from the app, as is the focus menu (shown only
  // for a highlights review, which the app no longer opens). The website's demo keeps them until its
  // scenes are made again.
  if (!api.isDemo) document.getElementById('tool-button').style.display = 'none';
  const focusPicker = createFocusPicker({
    button: document.getElementById('focus-button'),
    label: document.getElementById('focus-label'),
    card: document.getElementById('focus-card'),
    api,
  });
  // Back and forward through where the tab has been, from the window's top bar (tab-strip.js),
  // which is told when they can be used. The website's demo can't open somewhere again, so its
  // arrows stay off.
  const historyNav = createHistoryNav({
    api,
    canTravel: !api.isDemo,
    onState: (state) => api.historyState?.(state),
  });
  api.onHistoryStep?.((delta) => historyNav.travel(delta));
  // The draft showing, and with it the stop it makes (see history-nav.js). A preview is a stop on
  // the draft it was written from.
  let atDraft = null; // { docId, variationId, draftId } of the draft last opened, not a preview
  function noteWhereAt() {
    // (A document's tab never shows home: with no document, it's waiting for one.)
    if (!current.doc) return api.tabKind === 'document' ? undefined : historyNav.observe({ home: true });
    if (!atDraft || atDraft.docId !== current.doc.id) return;
    const focus = current.tool === 'highlights' && current.review?.type === 'highlights' ? current.review.id : null;
    historyNav.observe({ ...atDraft, tool: current.tool, focus, preview: Boolean(current.preview) });
  }

  // --- PDF view ----------------------------------------------------------------------------

  const documentEl = document.getElementById('document');
  const pagesEl = document.getElementById('pages');
  const compareEl = document.getElementById('compare');
  // The scrollbar's marks: the review's cards on the document, the changes on the comparison; the
  // view showing has its own (see showTrack).
  const tracks = { document: [], compare: [] };
  const showTrack = () => updateScrollUi.marks(comparing ? tracks.compare : tracks.document);
  const compareView = createCompareView({
    el: compareEl,
    api,
    onTrack: (marks) => {
      tracks.compare = marks;
      showTrack();
    },
  });
  let comparing = false;
  // The pages take the middle 60% of the view, leaving a fifth either side for the review's margins,
  // unless the user has dragged them to another size (see the page resizers below).
  const DEFAULT_PAGE_SHARE = 0.6;
  const PAGE_SHARE_KEY = 'page-share';
  const storedPageShare = () => {
    const share = Number(localStorage.getItem(PAGE_SHARE_KEY));
    return share > 0 && share <= 1 ? share : null;
  };
  let pageShare = storedPageShare() ?? DEFAULT_PAGE_SHARE;
  const A4_WIDTH = 595; // points; an A4 page's width, which fitPage never enlarges beyond

  let loading = 0; // newest draft wins if drafts are switched quickly

  // The PDF showing, kept (a copy: pdf.js takes the bytes it's given) to draw again when the
  // reader is switched.
  let shownPdf = null;
  async function showPdf(data, { docId, draftId }) {
    const ticket = ++loading;
    shownPdf = { data: new Uint8Array(data).slice(), docId, draftId };
    const pdf = await getDocument({ data }).promise;
    if (ticket !== loading) return;
    pagesEl.replaceChildren();
    clearPages();
    setHasDocument(true);
    pagesTotal = pdf.numPages;
    placePages();

    for (let n = 1; n <= pdf.numPages; n++) {
      const { items, textDivs, contentEl, textLayerEl } = await drawPage(await pdf.getPage(n), (pageEl) => {
        pagesEl.append(pageEl);
        placePages();
        fitPage(pageEl);
      });
      if (ticket !== loading) return;
      keepSelectionSteady(textLayerEl);
      registerPage(n, items, textDivs, contentEl);
      findBar.pageDrawn(n);
      // Each page's review cards can be placed once its text is known.
      relayout();
      if (n === 1 && dropping) endDrop(); // a dropped file's first page, drawn under the drop indicator
    }
    // The app needs the page texts to place the AI's quotes and to give the AI the document, and
    // the PDF's details to describe it.
    const details = await pdfDetails(pdf);
    if (ticket !== loading) return;
    await api.reportPageTexts(docId, draftId, pageTexts(), details);
    redraw();
  }

  // The PDF's own details (title, author, subject, the app that made it, dates) and its outline
  // (bookmarks) as [{ title, page, level }]. Either can be missing; neither stops the document
  // loading.
  const OUTLINE_LIMIT = 300;
  async function pdfDetails(pdf) {
    const info = {};
    try {
      const { info: raw } = await pdf.getMetadata();
      for (const [key, name] of [['Title', 'title'], ['Author', 'author'], ['Subject', 'subject'], ['Creator', 'createdWith'], ['Producer', 'producer']]) {
        if (typeof raw?.[key] === 'string' && raw[key].trim()) info[name] = raw[key].trim();
      }
      for (const [key, name] of [['CreationDate', 'created'], ['ModDate', 'modified']]) {
        const date = pdfDate(raw?.[key]);
        if (date) info[name] = date;
      }
    } catch {}
    const outline = [];
    try {
      const walk = async (items, level) => {
        for (const item of items ?? []) {
          if (outline.length >= OUTLINE_LIMIT) return;
          outline.push({ title: item.title, page: await outlinePage(pdf, item.dest), level });
          await walk(item.items, level + 1);
        }
      };
      await walk(await pdf.getOutline(), 1);
    } catch {}
    return { info, outline };
  }

  async function outlinePage(pdf, dest) {
    try {
      const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : dest;
      return Array.isArray(explicit) ? (await pdf.getPageIndex(explicit[0])) + 1 : null;
    } catch {
      return null;
    }
  }

  // PDF dates look like D:20261031142500+00'00'; given back as YYYY-MM-DD.
  function pdfDate(value) {
    const match = typeof value === 'string' && value.match(/^(?:D:)?(\d{4})(\d{2})?(\d{2})?/);
    return match ? [match[1], match[2] ?? '01', match[3] ?? '01'].join('-') : null;
  }

  // --- Zoom ----------------------------------------------------------------------------------
  // Controls at the bottom left of the document (−, the zoom, +), and pinching on the trackpad
  // (or ⌘ and scrolling), zoom the pages from their fitted size, keeping what's under the pointer
  // (or the middle of the view) where it is. 100% is the fitted size; clicking it goes back to that.
  // Zoomed in, the pages are drawn again, sharper, once the zoom settles (sharpenPage).
  const ZOOM_MIN = 0.5;
  const ZOOM_MAX = 3;
  const ZOOM_STEPS = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
  let zoom = 1;
  let sharpenTimer = null;
  function sharpenSoon() {
    clearTimeout(sharpenTimer);
    sharpenTimer = setTimeout(() => {
      for (const pageEl of pagesEl.querySelectorAll('.page')) sharpenPage(pageEl);
    }, 250);
  }
  function zoomTo(next, at) {
    next = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, next));
    if (Math.abs(next - zoom) < 0.001) return;
    const view = documentEl.getBoundingClientRect();
    const x = (at?.x ?? view.left + view.width / 2) - view.left;
    const y = (at?.y ?? view.top + view.height / 2) - view.top;
    const fx = (documentEl.scrollLeft + x) / documentEl.scrollWidth;
    const fy = (documentEl.scrollTop + y) / documentEl.scrollHeight;
    zoom = next;
    pagesEl.querySelectorAll('.page').forEach(fitPage);
    documentEl.scrollLeft = fx * documentEl.scrollWidth - x;
    documentEl.scrollTop = fy * documentEl.scrollHeight - y;
    document.body.classList.toggle('zoomed', zoom !== 1);
    showZoom();
    relayout();
  }
  const zoomControls = document.getElementById('zoom-controls');
  const zoomLevel = document.getElementById('zoom-level');
  function showZoom() {
    zoomLevel.textContent = `${Math.round(zoom * 100)}%`;
    document.getElementById('zoom-out').disabled = zoom <= ZOOM_MIN + 0.001;
    document.getElementById('zoom-in').disabled = zoom >= ZOOM_MAX - 0.001;
  }
  const step = (direction) => zoomTo(direction > 0 ? ZOOM_STEPS.find((z) => z > zoom + 0.001) ?? ZOOM_MAX : [...ZOOM_STEPS].reverse().find((z) => z < zoom - 0.001) ?? ZOOM_MIN);
  document.getElementById('zoom-in').addEventListener('click', () => step(1));
  document.getElementById('zoom-out').addEventListener('click', () => step(-1));
  zoomLevel.addEventListener('click', () => zoomTo(1));
  // A pinch on the trackpad arrives as a wheel with Ctrl held (as does ⌘-scroll here).
  documentEl.addEventListener('wheel', (event) => {
    if (!event.ctrlKey && !event.metaKey) return;
    if (!document.body.classList.contains('has-document')) return;
    event.preventDefault();
    zoomTo(zoom * Math.exp(-event.deltaY * 0.01), { x: event.clientX, y: event.clientY });
  }, { passive: false });
  showZoom();

  // Beside the find bar's column, the pages keep their share of what's left (so the cards keep their
  // gutters), and stay clear of it.
  const FIND_GUTTER = 24;
  function fitPage(pageEl) {
    const { classList } = document.body;
    const docked = classList.contains('find-docked');
    const room = documentEl.clientWidth - (docked ? parseFloat(getComputedStyle(documentEl).paddingRight) : 0);
    const besideFind = classList.contains('find-docked') ? room - 2 * FIND_GUTTER : Infinity;
    let width = Math.min(room * pageShare, besideFind);
    // Side by side, each page as wide as one alone, or narrower to leave the cards their gutters.
    const shown = layoutShown();
    if (shown !== 'single') width = Math.min(width, (Math.min(room, besideFind) - 2 * SPREAD_GUTTER - (shown === 'two' ? SPREAD_GAP : 0)) / 2);
    // Zoomed, the fitted size times the zoom: in, a page can grow past the size it was drawn at.
    fitPageTo(pageEl, Math.max(1, width) * zoom, Math.max(1, zoom));
    if (pageEl.scale > 1) sharpenSoon();
    // The page resizers sit at the pages' edges.
    documentEl.parentElement.style.setProperty('--page-width', pageEl.style.width);
  }

  // --- Page layout ---------------------------------------------------------------------------
  // One page under another (as it was), two side by side (1 and 2, 3 and 4…), or as a printed book
  // (the user's choice, for documents printed across facing pages, to see what's printed across
  // the two line up in the middle): the first page alone, centred, then each left-hand page facing
  // its right-hand one with nothing between them, and a last left-hand page alone, centred. Chosen
  // by the buttons beside the zoom, pressed again to go back to one under another; two pages need
  // a document of two or more, a book three or more. Kept for every document, as the pages' size is.
  const LAYOUT_KEY = 'page-layout';
  const LAYOUTS = ['single', 'two', 'book'];
  const SPREAD_GAP = 16; // between two pages side by side (a book's touch)
  let layout = (() => {
    try {
      const kept = localStorage.getItem(LAYOUT_KEY);
      return LAYOUTS.includes(kept) ? kept : 'single';
    } catch {
      return 'single';
    }
  })();
  let pagesTotal = 0; // the document's pages, as it starts loading
  function layoutShown() {
    if (layout === 'two' && pagesTotal >= 2) return 'two';
    if (layout === 'book' && pagesTotal >= 3) return 'book';
    return 'single';
  }
  const layoutButtons = { two: document.getElementById('layout-two'), book: document.getElementById('layout-book') };
  // Each page's place: in two columns, against the middle from the left or the right, or alone.
  function placePages() {
    const shown = layoutShown();
    document.body.classList.toggle('two-up', shown === 'two');
    document.body.classList.toggle('book', shown === 'book');
    [...pagesEl.children].forEach((pageEl, i) => {
      const n = i + 1;
      let at = null;
      if (shown === 'two') at = n % 2 ? 'left' : 'right';
      if (shown === 'book') at = n === 1 || (n % 2 === 0 && n === pagesTotal) ? 'solo' : n % 2 ? 'right' : 'left';
      pageEl.classList.toggle('at-left', at === 'left');
      pageEl.classList.toggle('at-right', at === 'right');
      pageEl.classList.toggle('solo', at === 'solo');
    });
    layoutButtons.two.hidden = pagesTotal < 2;
    layoutButtons.book.hidden = pagesTotal < 3;
    document.getElementById('layout-divider').hidden = pagesTotal < 2;
    for (const [name, button] of Object.entries(layoutButtons)) button.setAttribute('aria-pressed', String(shown === name));
  }
  // Another layout, keeping the page at the top of the view where it was.
  function setLayout(next) {
    const pages = [...pagesEl.children];
    const { scrollTop } = documentEl;
    const at = pages.find((p) => p.offsetTop + p.offsetHeight > scrollTop);
    const within = at ? (scrollTop - at.offsetTop) / at.offsetHeight : 0;
    layout = next;
    try {
      if (next === 'single') localStorage.removeItem(LAYOUT_KEY);
      else localStorage.setItem(LAYOUT_KEY, next);
    } catch {}
    placePages();
    pages.forEach(fitPage);
    if (at) documentEl.scrollTop = at.offsetTop + within * at.offsetHeight;
    relayout();
  }
  layoutButtons.two.addEventListener('click', () => setLayout(layoutShown() === 'two' ? 'single' : 'two'));
  layoutButtons.book.addEventListener('click', () => setLayout(layoutShown() === 'book' ? 'single' : 'book'));

  // --- Page resizers -------------------------------------------------------------------------
  // A handle in each gutter, at the page's edge. Dragging either resizes the pages from both sides
  // at once, staying centred, trading page width for room for the review's cards. Double-clicking
  // goes back to the usual size. The size is kept for every document.
  const MIN_PAGE_WIDTH = 300;
  const MIN_GUTTER = MIN_CARD_WIDTH + CARD_INSET + PAGE_SPACE;
  const SPREAD_GUTTER = MIN_GUTTER + 4; // the least room either side of pages side by side: the cards' icons
  const NEAR_PAGE_EDGE = 48; // px either side of a page edge that bring up its resize handle
  const MAX_PAGE_WIDTH = A4_WIDTH * RENDER_SCALE;
  const firstPage = () => pagesEl.querySelector('.page');

  // Makes a change to what the pages fit and redraws, keeping the same part of the document at the
  // top of the view.
  function refitPages(change) {
    const before = firstPage()?.offsetWidth;
    const pagesTop = firstPage()?.offsetTop ?? 0;
    const { scrollTop } = documentEl;
    change();
    pagesEl.querySelectorAll('.page').forEach(fitPage);
    const after = firstPage()?.offsetWidth;
    if (before && after && scrollTop > pagesTop) documentEl.scrollTop = pagesTop + (scrollTop - pagesTop) * (after / before);
    relayout();
  }
  const setPageShare = (share) => refitPages(() => { pageShare = share; });

  for (const handle of document.querySelectorAll('.page-resizer')) {
    const side = handle.classList.contains('left') ? -1 : 1;
    handle.addEventListener('pointerdown', (e) => {
      const first = firstPage();
      if (!first) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const startWidth = first.offsetWidth;
      document.body.classList.add('page-resizing');
      const onMove = (m) => {
        const view = documentEl.clientWidth;
        const largest = Math.max(MIN_PAGE_WIDTH, Math.min(MAX_PAGE_WIDTH, view - 2 * MIN_GUTTER));
        // Twice the pointer's travel: the far edge moves as much as the near one.
        const width = Math.min(largest, Math.max(MIN_PAGE_WIDTH, startWidth + 2 * side * (m.clientX - startX)));
        setPageShare(width / view);
      };
      const onEnd = () => {
        handle.removeEventListener('pointermove', onMove);
        handle.removeEventListener('lostpointercapture', onEnd);
        document.body.classList.remove('page-resizing');
        if (pageShare !== DEFAULT_PAGE_SHARE) localStorage.setItem(PAGE_SHARE_KEY, String(pageShare));
      };
      handle.addEventListener('pointermove', onMove);
      handle.addEventListener('lostpointercapture', onEnd);
    });
    handle.addEventListener('dblclick', () => {
      localStorage.removeItem(PAGE_SHARE_KEY);
      setPageShare(DEFAULT_PAGE_SHARE);
    });
    handle.addEventListener('wheel', (e) => documentEl.scrollBy(e.deltaX, e.deltaY), { passive: true });
  }

  // A handle stays faint until the pointer is near its page edge, at any height in the view. Watched
  // from the document, as the cards in the gutters would catch a hover area's events.
  const pageResizers = [...document.querySelectorAll('.page-resizer')];
  const showNearResizers = (x, y) => {
    const view = documentEl.getBoundingClientRect();
    const inView = y >= view.top && y < view.bottom && x >= view.left && x < view.right;
    for (const handle of pageResizers) {
      const box = handle.getBoundingClientRect();
      handle.classList.toggle('near', inView && Math.abs(x - (box.left + box.right) / 2) <= NEAR_PAGE_EDGE);
    }
  };
  document.addEventListener('pointermove', (e) => showNearResizers(e.clientX, e.clientY), { passive: true });
  document.documentElement.addEventListener('pointerleave', () => showNearResizers(-1, -1));

  new ResizeObserver(() => {
    pagesEl.querySelectorAll('.page').forEach(fitPage);
    relayout();
  }).observe(documentEl);

  // The review's cards and marks follow the pages: placed again (once per frame at most) whenever
  // a page is drawn or the pages change size.
  let relayoutQueued = false;
  function relayout() {
    if (relayoutQueued) return;
    relayoutQueued = true;
    requestAnimationFrame(() => {
      relayoutQueued = false;
      marginReview.layout();
      composer.place();
    });
  }

  // --- Scrolling ---------------------------------------------------------------------------
  // The PDF view uses a custom scrollbar: the native one is hidden, and this one is drawn over
  // the scrolling area's right edge with no visible track. In the PDF view,
  // loaded pages scroll the PDF view itself; the empty view doesn't scroll.


  // Only an open document scrolls; the empty pages shown without one don't.
  const updateScrollUi = customScrollbar({
    scrollbarEl: document.getElementById('scrollbar'),
    scrollers: [documentEl, compareEl],
    scroller: () => (comparing ? compareEl : documentEl),
    watch: [documentEl, pagesEl, compareEl],
  });

  // The preview beside the draft it was written from (see compare.js), in place of the document.
  function setComparing(on) {
    if (on === comparing) return;
    comparing = on;
    if (on) findBar.close();
    composer.close();
    document.body.classList.toggle('comparing', on);
    if (on) compareView.open();
    else compareView.close();
    showTrack();
    marginReview.update({ comparing: on });
    updateScrollUi();
  }

  // Find works on the document's pages, so it brings them back from the views that replace them.
  const findBar = createFindBar({
    el: document.getElementById('find-bar'),
    api,
    scroller: documentEl,
    reveal: (match) => revealAnchors([match], documentEl),
    beforeOpen: () => {
      setComparing(false);
      if (document.body.classList.contains('list-view-open')) setView('document');
    },
    // Open, it has a column of its own beside the pages, so it never covers them, and the review's
    // cards make way (see .find-docked).
    onToggle: () => {
      const open = findBar.isOpen();
      if (open !== document.body.classList.contains('find-docked')) refitPages(() => document.body.classList.toggle('find-docked', open));
    },
  });
  api.onFind?.((which) => {
    if (current.doc && !document.querySelector('dialog[open]')) findBar.command(which);
  });

  // The home screen browses the documents, their variations and drafts. A new variation, from a
  // draft there or from the menu, is made by the AI from the prompt on the variation card.
  const newVariation = createVariationCard({ dialog: document.getElementById('variation-dialog'), api });
  api.onVariationRequested(newVariation);
  const home = createHome({
    homeEl: document.getElementById('home'),
    onNewVariation: newVariation,
    api,
  });
  api.onRecentDocuments((documents) => home.update(documents));
  // A document made from a draft shows on the home screen.
  api.onDocumentMade((docId) => home.select(docId));

  // --- Document, draft and review ----------------------------------------------------------
  // The main process owns the document and its drafts and reviews (it drives the menu and the MCP
  // server); the window shows them and sends the user's decisions back.

  // The draft controls, centred in the top bar: the draft showing ("Original" before there are any)
  // with arrows to the ones either side; hovering the label gives the draft's summary.
  const draftNav = document.getElementById('draft-nav');
  const draftLabel = document.getElementById('draft-label');
  const draftPicker = createDraftPicker({ button: document.getElementById('draft-button'), card: document.getElementById('draft-card'), api, getTool: () => current.tool });

  // They're centred in the top bar while there's room. When the breadcrumb reaches them they move
  // along to sit just after it; when that leaves no room before the right-hand controls, the
  // breadcrumb's tool shrinks to its icon, then the draft label goes, then the controls too. Each
  // time starts from everything shown, so the result only depends on the room there is.
  // (The document's toolbar's own: the window's top bar, above it in the website's demo, has a
  // .top-bar-end of its own, and when it's hidden its measures are nothing.)
  const topBar = document.querySelector('.top-bar.toolbar');
  const topBarStart = topBar.querySelector('.top-bar-start');
  const topBarEnd = topBar.querySelector('.top-bar-end');
  const DRAFT_NAV_GAP = 12; // the least space kept either side of the controls
  // What goes beside the drafts menu, just after it, on its row.
  const besideEl = document.getElementById('toolbar-beside');
  function placeDraftNav() {
    placeDraftNavOnly();
    if (!besideEl) return;
    besideEl.hidden = draftNav.hidden;
    if (draftNav.hidden) return;
    const bar = topBar.getBoundingClientRect();
    const nav = draftNav.getBoundingClientRect();
    Object.assign(besideEl.style, { left: `${nav.right - bar.left + DRAFT_NAV_GAP}px`, top: `${nav.top - bar.top}px`, height: `${nav.height}px` });
  }
  function placeDraftNavOnly() {
    if (draftNav.hidden) return;
    draftNav.classList.remove('compact', 'collapsed');
    topBarStart.classList.remove('tight');
    const bar = topBar.getBoundingClientRect();
    // Short of the buttons at the right, and of what's centred in the bar (Document | List, zoom).
    const middle = topBar.querySelector('.toolbar-middle').getBoundingClientRect();
    const end = Math.min(topBarEnd.getBoundingClientRect().left, middle.width ? middle.left : Infinity) - DRAFT_NAV_GAP - bar.left;
    // What goes beside the drafts menu needs its room too.
    const besideWidth = besideEl?.childElementCount ? besideEl.offsetWidth + DRAFT_NAV_GAP : 0;
    // Left-aligned, just after the tool and focus, not centred.
    const fits = () => {
      // Nothing before it (the tool menu gone, 2026-12-08): at the toolbar's edge, as far in as the
      // buttons at the right end are from theirs.
      const start = topBarStart.offsetWidth ? topBarStart.getBoundingClientRect().right + DRAFT_NAV_GAP - bar.left : topBarStart.getBoundingClientRect().left - bar.left;
      draftNav.classList.add('pushed');
      draftNav.style.left = `${start}px`;
      return start + draftNav.offsetWidth + besideWidth <= end;
    };
    if (fits()) return;
    topBarStart.classList.add('tight');
    if (fits()) return;
    draftNav.classList.add('compact');
    if (fits()) return;
    draftNav.classList.add('collapsed');
  }
  new ResizeObserver(placeDraftNav).observe(topBar);
  new ResizeObserver(placeDraftNav).observe(topBarStart);
  new ResizeObserver(placeDraftNav).observe(topBarEnd);
  new ResizeObserver(placeDraftNav).observe(topBar.querySelector('.toolbar-middle'));


  // --- Views: the document, or a highlights review as a list -------------------------------
  // The list view only applies to a highlights review. Which view a document was last left in is
  // remembered for it on this computer.
  const listViewEl = document.getElementById('list-view');
  let current = { doc: null, review: null, tool: 'improve' };
  const viewKey = (docId) => `smartdoc.view.${docId}`;
  function storedView(docId) {
    try {
      return localStorage.getItem(viewKey(docId)) === 'list' ? 'list' : 'document';
    } catch {
      return 'document';
    }
  }
  function setView(view) {
    try {
      if (current.doc) localStorage.setItem(viewKey(current.doc.id), view);
    } catch {}
    showView();
  }
  // The list shows when it's chosen and there's a highlights review to list. The switch between the
  // two sits at the right of the top bar whenever there's a highlights review.
  const viewSwitch = document.getElementById('view-switch');
  for (const button of viewSwitch.querySelectorAll('button')) {
    button.addEventListener('click', () => setView(button.dataset.view));
  }
  function showView() {
    const listable = Boolean(current.doc && current.tool === 'highlights' && current.review?.type === 'highlights');
    const list = listable && storedView(current.doc.id) === 'list';
    viewSwitch.hidden = !listable;
    draftNav.hidden = !current.doc;
    focusPicker.update({ doc: current.doc, tool: current.tool, review: current.review });
    // The breadcrumb may have grown or shrunk with the tool and focus.
    requestAnimationFrame(placeDraftNav);
    for (const button of viewSwitch.querySelectorAll('button')) {
      button.setAttribute('aria-pressed', String(button.dataset.view === (list ? 'list' : 'document')));
    }
    if (list) findBar.close();
    document.body.classList.toggle('list-view-open', Boolean(list));
    highlightsList.update(list ? current.review : null);
    marginReview.update({ view: list ? 'list' : 'document' });
  }

  const highlightsList = createHighlightsList({
    container: listViewEl,
    onShow: (id) => {
      setView('document');
      // The pages need a frame to come back before the card can be placed.
      requestAnimationFrame(() => marginReview.openItem(id));
    },
  });


  // The chat is SmartDesktop's (see main/desktop.js), floating over the apps' windows. This window
  // tells it what to offer while it's about this window: the review's next step to ask the AI for
  // (or the go-ahead an AI in another app waits for), as a shortcut, and what to say while the chat
  // is empty; and lines of context about what the user looks at and decides here.
  let suggestion = null; // what to ask the AI next (see renderBar in margin-review.js)
  let sentShortcuts = null;
  function sendShortcuts() {
    const shortcuts = [];
    if (suggestion && !suggestion.sent && suggestion.what !== 'start') {
      shortcuts.push(suggestion.waiting
        ? { id: `confirm-${suggestion.what}`, label: suggestion.what === 'preview' ? 'Confirm comments to your AI' : 'Confirm changes to your AI', kind: 'primary' }
        : { id: `ask-${suggestion.what}`, label: suggestion.label, text: suggestion.prompt });
    }
    const hint = current.doc ? 'Ask about this document, or ask for a review. Each step shows here as it’s done.' : 'Ask your AI to find a document and open it, or to review one.';
    const next = JSON.stringify({ hint, shortcuts });
    if (next === sentShortcuts) return;
    sentShortcuts = next;
    api.chatShortcuts?.(JSON.parse(next));
  }
  // A shortcut that's an action here: the go-ahead to the AI waiting in another app.
  api.onChatAction?.((id) => {
    if (id.startsWith('confirm-')) api.sendToAi(id.slice('confirm-'.length));
  });
  const marginReview = createMarginReview({
    layer: document.getElementById('margin-layer'),
    pagesEl,
    bar: document.getElementById('review-bar'),
    actions: document.getElementById('toolbar-actions'),
    beside: document.getElementById('toolbar-beside'),
    // Whether the AI has a draft preview waiting, for the drafts card's first row.
    onPreview: (waiting) => draftPicker.setPreview(waiting),
    api,
    onMarks: setMarks,
    // What the user looked at and decided goes to the chat as context. Opening an item doesn't open
    // the chat (the user found it popping up each time annoying).
    onNote: (note) => api.chatNote?.(note),
    // The cards' places along the scrollbar, as fractions of the pages' scrolling height.
    onTrack: (marks) => {
      const wrap = document.getElementById('pages-wrap');
      const top = wrap.getBoundingClientRect().top - documentEl.getBoundingClientRect().top + documentEl.scrollTop;
      const height = documentEl.scrollHeight || 1;
      tracks.document = marks.map(({ y, color, bright }) => ({ at: (top + y) / height, color, bright }));
      showTrack();
    },
    onSuggestion: (next) => {
      suggestion = next;
      sendShortcuts();
    },
    onChange: () => sendShortcuts(),
    onCompare: () => setComparing(!comparing),
    // A gutter the user has widened is for the cards to use.
    pagesResized: () => storedPageShare() !== null || document.body.classList.contains('page-resizing'),
    onReveal: (anchors) => revealAnchors(anchors, documentEl),
    onClearFilter: () => {
      getSelection().removeAllRanges();
      marginReview.update({ filter: null });
    },
  });
  // A chat left open, chosen in the question before accepting a preview (main.js's accept-preview).
  api.onOpenItem?.((id) => marginReview.openChat(id));

  // Comments can be added to the newest draft, in Review and draft, or to a draft preview (not in
  // the website's demo).
  const canComment = () => Boolean(api.addRequest && current.doc && !findBar.isOpen() && (current.preview || (current.newest && current.tool === 'improve')));

  const composer = createCommentComposer({
    wrapEl: document.getElementById('pages-wrap'),
    api,
    canComment,
    cardPlace: () => marginReview.cardPlace(),
    onDone: (added) => {
      getSelection().removeAllRanges();
      marginReview.update({ filter: null });
      // With SmartDesktop, the comment is a conversation: it opens, its AI already answering.
      if (added?.id) marginReview.openWhenShown(added.id);
    },
  });

  // Selecting text on the page fades the review's cards that aren't about it; clicking on the page
  // without selecting brings them all back. Only a press that starts on a page counts, so working
  // in a card (which moves the selection there) keeps the filter.
  let pressedOnPage = false;
  pagesEl.addEventListener('mousedown', () => (pressedOnPage = true));
  const offerSelection = () => {
    const anchors = selectionAnchors();
    marginReview.update({ filter: anchors.length ? anchors : null });
    composer.offer(anchors);
  };
  window.addEventListener('mouseup', () => {
    if (!pressedOnPage) return;
    pressedOnPage = false;
    document.body.classList.remove('ask-selecting');
    if (longPressed()) return; // the long press asked about it
    // With a new question open, what's selected joins it (margin-review.js's askSelected), shown as
    // its one highlight, and the browser's selection goes.
    const selected = selectionAnchors();
    if (marginReview.askSelected(selected)) {
      if (selected.length) getSelection().removeAllRanges();
      return;
    }
    setTimeout(offerSelection);
  });
  // A long press on a page asks about what it's on (the user's choice, 2026-12-02: the family's
  // way to prompt about a tab's content, as SmartSpec's comments are made): on selected text, that
  // text; elsewhere on the page, the sentence nearest the spot pressed. It opens the box to write in
  // (comment-composer.js), and with SmartDesktop the conversation that follows (margin-review.js).
  // Pressing on the selection doesn't let it go (the browser keeps it until the pointer comes up,
  // for a drag), so it's read as the press fires.
  const pressedInSelection = (event) => {
    const selection = getSelection();
    if (!selection.rangeCount || selection.isCollapsed) return false;
    return [...selection.getRangeAt(0).getClientRects()].some((r) => event.clientX >= r.left - 2 && event.clientX <= r.right + 2 && event.clientY >= r.top - 2 && event.clientY <= r.bottom + 2);
  };
  // Off the pages (the space round them and between them, the margins), a long press asks about the
  // whole document (the user's choice, 2026-12-08: to ask for a review of it all, its ideas then
  // coming as cards of their own, each its own chat), with SmartDesktop only: a comment box with
  // nothing to point at has nowhere to go.
  const offPages = (target) => !target.closest?.('.page, .margin-layer > *, button, a, input, textarea, [contenteditable]');
  watchLongPress(document.getElementById('pages-wrap'), {
    accept: (event) => canComment() && (Boolean(event.target.closest?.('.page-content')) || (offPages(event.target) && marginReview.chatting())),
    fire: (event) => {
      const contentEl = event.target.closest('.page-content');
      if (!contentEl) {
        getSelection().removeAllRanges();
        marginReview.update({ filter: null });
        marginReview.ask([], { whole: true, at: { x: event.clientX, y: event.clientY } });
        return;
      }
      const selected = pressedInSelection(event) ? selectionAnchors() : [];
      const anchors = selected.length ? selected : [sentenceAnchorAt(contentEl, event.clientX, event.clientY)].filter(Boolean);
      if (!anchors.length) return;
      getSelection().removeAllRanges();
      marginReview.update({ filter: null });
      // With SmartDesktop, the same chat panel as an item's; without, the comment box.
      if (!marginReview.ask(anchors, { inferred: !selected.length })) composer.openAt(anchors);
    },
  });

  // A selection made without the pointer (⌘A, or Select All from the Edit menu, which in
  // SmartDesktop's window is its menu's) is offered too, once it settles.
  let mouseDown = false;
  window.addEventListener('mousedown', () => (mouseDown = true), true);
  window.addEventListener('mouseup', () => (mouseDown = false), true);
  let selectionTimer = null;
  document.addEventListener('selectionchange', () => {
    // Dragging a selection on the page with a new question open: shown as part of the question's
    // highlight as it goes, not as a highlight of its own (the browser's is hidden meanwhile).
    if (mouseDown && pressedOnPage) document.body.classList.toggle('ask-selecting', marginReview.askSelecting(selectionAnchors()));
    if (mouseDown) return;
    clearTimeout(selectionTimer);
    selectionTimer = setTimeout(() => {
      const at = document.activeElement;
      if (at?.closest?.('input, textarea, [contenteditable]')) return;
      offerSelection();
    }, 150);
  });

  // A selection can start anywhere on a page, not only on the text: a press in the space around it
  // starts from the nearest character, and dragging extends to the character nearest the pointer
  // (across pages too). Presses on the text itself select natively. Shift-click extends the
  // current selection.
  const onText = (target) => target.nodeType === Node.ELEMENT_NODE && target.closest('.textLayer') && [...target.childNodes].some((c) => c.nodeType === Node.TEXT_NODE);
  const contentAt = (x, y) => document.elementsFromPoint(x, y).map((el) => el.closest?.('.page-content')).find(Boolean);
  pagesEl.addEventListener('mousedown', (e) => {
    const contentEl = e.target.closest?.('.page-content');
    if (e.button !== 0 || !contentEl || onText(e.target)) return;
    const start = nearestTextPosition(contentEl, e.clientX, e.clientY);
    if (!start) return;
    e.preventDefault();
    const selection = getSelection();
    if (e.shiftKey && selection.rangeCount && !selection.isCollapsed) {
      selection.extend(start.node, start.offset);
      return;
    }
    selection.setBaseAndExtent(start.node, start.offset, start.node, start.offset);
    let last = contentEl;
    const move = (m) => {
      last = contentAt(m.clientX, m.clientY) ?? last;
      const focus = nearestTextPosition(last, m.clientX, m.clientY);
      if (focus) selection.setBaseAndExtent(start.node, start.offset, focus.node, focus.offset);
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });

  // The review's cards go in the margins and its marks on the page (the margin review sends them).
  const showReview = (review) => {
    current.review = review;
    marginReview.update({ review });
    showView();
    noteWhereAt();
  };

  // The draft's label in the top bar.
  let labelled = null; // { doc, variation, draft }
  function showDraftLabel({ doc, variation, draft }) {
    labelled = { doc, variation, draft };
    // A variation other than the original is named before the draft.
    const which = draft.isPreview ? `Draft ${draft.number} preview` : draft.isOriginal ? 'Original' : `Draft ${draft.number} of ${draft.total}`;
    draftLabel.textContent = variation.isOriginal ? which : `${variation.name} · ${which}`;
    draftLabel.title = draft.summary ?? (draft.isOriginal ? `${doc.name}, as imported` : doc.name);
    draftPicker.update({ doc, variation, draft });
    requestAnimationFrame(placeDraftNav);
  }
  // The document showing, or its variation, has a new name.
  api.onNames?.(({ document: name, variation }) => {
    if (!current.doc || !labelled) return;
    current.doc = { ...current.doc, name };
    marginReview.update({ document: current.doc });
    showDraftLabel({ ...labelled, doc: current.doc, variation: { ...labelled.variation, name: variation } });
  });

  api.onDraftOpened(async ({ document: doc, variation, draft, pdf, review, tool }) => {
    if (dropping) dropping.opened = true;
    // A new draft preview in place of the one showing (the AI wrote it again): it stays where the
    // user was in it, compared still if it was.
    const again = Boolean(current.preview && draft.isPreview && current.doc?.id === doc.id);
    // The same draft, or its preview, drawn again (the AI wrote into it, or its first card made it):
    // only the pages change (the user's choice, 2026-12-08: the whole view started again, closing
    // the thread open and the comment being written), the place scrolled to kept.
    // (Told by what showed last, not the draft come from: a tab opening on a preview has none.)
    const sameDraft = current.doc?.id === doc.id && current.variationId === variation.id && current.draftId === draft.id;
    const keep = again || sameDraft ? { scroll: documentEl.scrollTop, comparing: again && comparing } : null;
    toolSwitcher.update(tool);
    showDraftLabel({ doc, variation, draft });
    requestAnimationFrame(placeDraftNav);
    setComparing(false);
    if (!sameDraft) composer.close();
    const preview = draft.isPreview ? { number: draft.number, setsAside: draft.setsAside, comparesWith: draft.comparesWith } : null;
    // The only draft that can still change.
    const newest = !draft.isPreview && draft.number === draft.total;
    current = { doc, review, tool, preview, newest, variationId: variation.id, draftId: draft.id };
    if (!draft.isPreview) atDraft = { docId: doc.id, variationId: variation.id, draftId: draft.id };
    noteWhereAt();
    // (Reset first: after, it closed a card asked to open once shown, as a highlight's line to its
    // change on the preview does.)
    if (!sameDraft) marginReview.reset();
    marginReview.update({ document: doc, review, earlier: draft.earlierComments ?? [], tool, preview, filter: null, commentable: newest || Boolean(preview) });
    showView();
    sendShortcuts();
    if (!sameDraft) documentEl.scrollTop = 0;
    findBar.draftOpened({ docId: doc.id, draftId: draft.id });
    await showPdf(pdf, { docId: doc.id, draftId: draft.id });
    if (keep) {
      documentEl.scrollTop = keep.scroll;
      if (keep.comparing) setComparing(true);
    }
    updateScrollUi();
  });

  // The reader drawing the pages: pdf.js, or SmartDoc's own (experimental), as the user has it,
  // switched from the top bar at will; switching draws the document showing again with the other.
  const switchReader = (on) => {
    const was = usingOwnReader();
    useOwnReader(on, api);
    if (Boolean(on) !== was && shownPdf) showPdf(shownPdf.data, shownPdf).then(updateScrollUi);
  };
  api.getExperimental?.().then((e) => switchReader(e?.reader));

  // Pictures of a PDF's pages for the AI, to look at a draft's design (view_pages, see main.js):
  // `pages` as get_document takes them, `width` in pixels. Drawn by SmartDoc's own reader, in its
  // worker, whichever reader shows the document: this tab may not be showing.
  const MOST_PICTURES = 4;
  api.onDrawPictures?.(async ({ id, pdf, pages, width }) => {
    let task = null;
    try {
      task = getDocumentForPictures({ data: pdf });
      const doc = await task.promise;
      const numbers = parsePages(pages ?? '1', doc.numPages);
      if (numbers.length > MOST_PICTURES) throw new Error(`That's ${numbers.length} pages: ask for ${MOST_PICTURES} at most at a time.`);
      const pictures = [];
      for (const n of numbers) {
        const page = await doc.getPage(n);
        const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
        const canvas = new OffscreenCanvas(Math.round(viewport.width), Math.round(viewport.height));
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport }).promise;
        const blob = await canvas.convertToBlob({ type: 'image/png' });
        pictures.push({ page: n, width: canvas.width, height: canvas.height, png: new Uint8Array(await blob.arrayBuffer()) });
      }
      api.picturesDrawn(id, { total: doc.numPages, pictures });
    } catch (error) {
      api.picturesDrawn(id, { error: error?.message ?? String(error) });
    } finally {
      task?.destroy?.();
    }
  });
  api.onExperimental?.((e) => switchReader(e?.reader));

  api.onDocumentClosed(() => {
    shownPdf = null;
    loading++;
    setComparing(false);
    composer.close();
    findBar.close();
    clearPdf();
    clearPages();
    toolSwitcher.close();
    current = { doc: null, review: null, tool: current.tool, preview: null };
    sendShortcuts();
    marginReview.update({ document: null, review: null, earlier: [], preview: null, filter: null });
    showView();
    noteWhereAt();
    updateScrollUi();
  });

  api.onReview(showReview);
  api.onAiWaiting?.((aiWaiting) => marginReview.update({ aiWaiting }));
  // Who's working on what this tab shows, and what they're doing (see aiAtWork in main.js).
  api.onAiAtWork?.((aiAtWork) => marginReview.update({ aiAtWork }));
  api.aiAtWork?.().then((aiAtWork) => marginReview.update({ aiAtWork }));
  api.aiWaiting?.().then((aiWaiting) => marginReview.update({ aiWaiting }));
  // The active tool, switched by the user or the AI.
  api.onTool((tool) => {
    toolSwitcher.update(tool);
    current.tool = tool;
    marginReview.update({ tool });
    showView();
    noteWhereAt();
  });
  // Where the window starts is the first stop: home, unless a draft opens straight away, which the
  // stop's settling then takes instead.
  noteWhereAt();

  // As in pdf.js's own viewer: while selecting, an unselectable layer fills the gaps between the
  // text, so a cursor between lines doesn't make the selection jump to text further down the page
  // (styles.css places .endOfContent and stretches it under .selecting).
  function keepSelectionSteady(textLayerEl) {
    const end = document.createElement('div');
    end.className = 'endOfContent';
    textLayerEl.append(end);
    textLayerEl.addEventListener('mousedown', () => textLayerEl.classList.add('selecting'));
  }
  const stopSelecting = () => {
    for (const layer of document.querySelectorAll('.textLayer.selecting')) layer.classList.remove('selecting');
  };
  document.addEventListener('pointerup', stopSelecting);
  window.addEventListener('blur', stopSelecting);

  // Select All selects the document's text when working in the viewer, a field's text when typing,
  // and nothing anywhere else (the rest of the app isn't selectable).
  let inViewer = false;
  document.addEventListener('pointerdown', (e) => { inViewer = documentEl.contains(e.target); }, true);
  document.addEventListener('focusin', (e) => { if (!documentEl.contains(e.target)) inViewer = false; });
  document.addEventListener('keydown', (e) => {
    const selectAll = e.key.toLowerCase() === 'a' && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey;
    if (!selectAll || document.activeElement?.matches('input, textarea, [contenteditable]')) return;
    e.preventDefault();
    if (!inViewer || !pagesEl.querySelector('.textLayer')) {
      getSelection().removeAllRanges();
      return;
    }
    const range = document.createRange();
    range.selectNodeContents(pagesEl);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  });

  function clearPdf() {
    pagesEl.replaceChildren();
    setHasDocument(false);
  }

  // Switching between the empty view and a document happens in one step, with no transitions.
  function setHasDocument(on) {
    if (document.body.classList.contains('has-document') === on) return;
    document.body.classList.add('switching-document');
    document.body.classList.toggle('has-document', on);
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('switching-document')));
  }

  // The drop indicator takes the first page's place and size, wherever the view is scrolled to.
  const dropZone = document.getElementById('drop-zone');
  documentEl.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes('Files')) return; // something being moved on the home screen
    e.preventDefault();
    dropZone.style.top = `${documentEl.scrollTop + parseFloat(getComputedStyle(pagesEl).paddingTop)}px`;
    dropZone.style.width = `${Math.min(documentEl.clientWidth * pageShare, A4_WIDTH * RENDER_SCALE)}px`;
    documentEl.classList.add('dragging');
  });
  documentEl.addEventListener('dragleave', (e) => {
    // Moving between the pages fires dragleave too; only clear when leaving the view itself.
    if (!documentEl.contains(e.relatedTarget)) documentEl.classList.remove('dragging');
  });
  // Dropped, the indicator stays until the document's first page is drawn, so what was behind it
  // doesn't show for a moment in between; or, if no document opens (the switch was cancelled, or
  // the file couldn't be read), until opening's over.
  let dropping = null; // a dropped file being opened: { opened } once its document starts drawing
  function endDrop() {
    dropping = null;
    documentEl.classList.remove('dragging');
  }
  documentEl.addEventListener('drop', async (e) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    // A PDF, or a file SmartDoc can turn into one (the main process says so if that's turned off).
    const file = [...e.dataTransfer.files].find((f) => f.type === 'application/pdf' || /\.(pdf|docx|xlsx|pptx|md|markdown|txt|png|jpe?g|doc|xls|ppt)$/i.test(f.name));
    if (!file) return void documentEl.classList.remove('dragging');
    const drop = (dropping = {});
    try {
      await openDroppedFile(file);
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 100)); // the document opening, if it is, arrives first
    if (dropping === drop && !drop.opened) endDrop();
  });
}
