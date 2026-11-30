// SmartDesktop's drop page (the user's choice, 2026-11-28): laid over a whole window while a file is
// dragged over it (tabs.js, `pages.drop`). Each app registers the files it takes (family.js's
// `accepts`). One app taking it: the whole window is the place to drop it. Several: the window is
// split into as many even places across it, one an app, left to right, and their columns lie over
// them as an accordion, the one under the pointer widened to read, the others narrower (the user's
// choice, 2026-11-28: no grid). The columns move as the pointer does, so where a drop goes is
// decided by the even places, not by the columns' edges, which only line up with them as best they
// can. Dropped on an app's place, that's the user choosing that app: the window's Home swaps to it
// and the app is given the file. No app taking it, the whole window says so in red, with what can
// be dropped. The pointer leaving the window, nothing happens. An app installed but not running
// is offered too (the user's choice, 2026-11-29): dropped on, it's started, the page saying so until
// the app has the file (tabs.js hides it then).
//
// `bridge`: the page's `smartdesktopDrop` (main/drop-preload.cjs).
const STYLE = `
:root {
  color-scheme: light dark;
  --text: light-dark(#1d1d1f, #f2f2f7);
  --muted: light-dark(#6e6e73, #a1a1a6);
  --bg: light-dark(#ffffff, #232326);
  --accent: light-dark(#0a64d8, #3b8bff);
  --removed: light-dark(#c62828, #ff5a52);
}
html, body { height: 100%; margin: 0; overflow: hidden; background: transparent; font: 13px/1.4 -apple-system, BlinkMacSystemFont, 'Helvetica Neue', sans-serif; color: var(--text); user-select: none; }
.drop { position: fixed; inset: 0; box-sizing: border-box; padding: 12px; background: light-dark(rgba(235, 235, 239, 0.82), rgba(22, 22, 24, 0.82)); backdrop-filter: blur(6px); opacity: 0; transition: opacity 0.15s ease-out; }
.drop.shown { opacity: 1; }
.drop-targets { display: flex; gap: 12px; height: 100%; }
.drop-target { position: relative; display: grid; align-content: center; justify-items: center; gap: 6px; box-sizing: border-box; flex: 1 1 0; min-width: 0; padding: 24px 16px; overflow: hidden; border: 2px dashed color-mix(in srgb, var(--accent) 45%, transparent); border-radius: 16px; background: color-mix(in srgb, var(--accent) 6%, var(--bg)); text-align: center; transition: flex-grow 0.24s cubic-bezier(0.2, 0.8, 0.2, 1), border-color 0.12s, background-color 0.12s; }
.drop-target > * { max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
/* The one under the pointer: widened to read, lit; the rest narrower, saying only which app. */
.drop-targets.choosing .drop-target { flex-grow: 1; }
.drop-targets.choosing .drop-target.over { flex-grow: 2.6; border-color: var(--accent); border-style: solid; background: color-mix(in srgb, var(--accent) 16%, var(--bg)); }
.drop-targets:not(.choosing) .drop-target.over { border-color: var(--accent); border-style: solid; background: color-mix(in srgb, var(--accent) 12%, var(--bg)); }
.drop-target .drop-label, .drop-target .drop-hint { opacity: 1; transition: opacity 0.15s; }
.drop-targets.choosing .drop-target:not(.over) .drop-label, .drop-targets.choosing .drop-target:not(.over) .drop-hint { opacity: 0; }
.drop-type { color: var(--accent); font-size: 11px; font-weight: 600; letter-spacing: 0.06em; text-transform: uppercase; }
.drop-name { font-size: 18px; font-weight: 600; }
.drop-label, .drop-hint { color: var(--muted); }
.drop-inner { display: grid; place-content: center; justify-items: center; gap: 18px; height: 100%; }
.drop-title { margin: 0; font-size: 15px; font-weight: 600; text-align: center; }
.drop.refused { background: light-dark(rgba(255, 235, 235, 0.88), rgba(48, 16, 16, 0.86)); }
.drop.refused::before { content: ''; position: fixed; inset: 12px; border: 2px dashed var(--removed); border-radius: 16px; pointer-events: none; }
.drop.refused .drop-title { color: var(--removed); }
.drop-starting { display: grid; place-content: center; justify-items: center; gap: 14px; height: 100%; }
.drop-spinner { width: 22px; height: 22px; border: 2px solid color-mix(in srgb, var(--accent) 25%, transparent); border-top-color: var(--accent); border-radius: 50%; animation: drop-spin 0.8s linear infinite; }
@keyframes drop-spin { to { transform: rotate(360deg); } }
.drop-accepted { margin: 0; padding: 0; list-style: none; color: var(--muted); text-align: center; }
@media (prefers-reduced-motion: reduce) { .drop, .drop-target { transition: none; } .drop-spinner { animation-duration: 2.4s; } }
`;

const describe = (types) => {
  const type = types.find(Boolean);
  if (!type) return 'this kind of file';
  const [kind, sub] = type.split('/');
  const known = { 'application/pdf': 'a PDF', 'text/plain': 'a text file', 'text/markdown': 'a Markdown file' }[type];
  if (known) return known;
  if (['audio', 'video', 'image'].includes(kind)) return `${kind === 'video' ? 'a' : 'an'} ${kind} file (${sub.toUpperCase()})`;
  return `a ${sub ?? type} file`;
};

export function startFileDrop(bridge) {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.append(style);
  const root = Object.assign(document.createElement('div'), { className: 'drop' });
  document.body.append(root);
  const make = (tag, className, text) => Object.assign(document.createElement(tag), { className, ...(text !== undefined && { textContent: text }) });

  let lastOver = 0;
  let watching = null;
  let done = false;
  // The drag has left the window (no dragover for a moment: a window's edge gives no event when the
  // pointer leaves quickly), or the file was dropped: the page goes.
  function end(cancel = true) {
    if (done) return;
    done = true;
    clearInterval(watching);
    root.classList.remove('shown');
    if (cancel) bridge.cancel();
  }

  let choices = []; // the apps taking the file, left to right, each an even place across the window
  function draw({ types = [], apps = [], accepted = [] }) {
    done = false;
    lit = -1;
    root.classList.toggle('refused', !apps.length);
    let inner;
    if (apps.length) {
      // A column each, over the window's even places (one app: the whole window).
      inner = make('div', 'drop-targets');
      for (const one of apps) {
        const target = make('div', 'drop-target');
        target.dataset.app = one.app;
        target.append(make('span', 'drop-type', one.type), make('span', 'drop-name', one.name));
        if (one.label) target.append(make('span', 'drop-label', one.label));
        const hint = one.running
          ? (apps.length > 1 ? 'Drop it here' : `Drop it to open it in ${one.name}`)
          : (apps.length > 1 ? `Drop it here to start ${one.name}` : `Drop it to start ${one.name} and open it there`);
        target.append(make('span', 'drop-hint', hint));
        inner.append(target);
      }
      choices = apps;
    } else {
      inner = make('div', 'drop-inner');
      inner.append(make('h1', 'drop-title', `No app here opens ${describe(types)}`));
      if (accepted.length) {
        const list = make('ul', 'drop-accepted');
        for (const one of accepted) list.append(make('li', null, `${one.name} opens ${one.labels.join(', ')}`));
        inner.append(list);
      }
      choices = [];
    }
    root.replaceChildren(inner);
    requestAnimationFrame(() => root.classList.add('shown'));
    lastOver = Date.now() + 1500; // (a moment for the pointer to reach this page)
    clearInterval(watching);
    watching = setInterval(() => {
      if (Date.now() - lastOver > 400) end();
    }, 150);
  }
  bridge.onState(draw);

  // The app dropped on is being started: said, with a spinner, until the page goes.
  function starting(name) {
    done = true;
    clearInterval(watching);
    root.classList.remove('refused');
    const inner = make('div', 'drop-starting');
    inner.append(make('div', 'drop-spinner'), make('h1', 'drop-title', `Starting ${name}…`));
    root.replaceChildren(inner);
    choices = [];
  }

  // The app whose place the pointer is in: the window split evenly across, whatever the columns'
  // edges (they move).
  const placeAt = (event) => (choices.length ? Math.min(choices.length - 1, Math.max(0, Math.floor((event.clientX / innerWidth) * choices.length))) : -1);
  let lit = -1;
  const light = (place) => {
    if (lit === place) return;
    lit = place;
    const targets = root.querySelector('.drop-targets');
    if (!targets) return;
    targets.classList.toggle('choosing', choices.length > 1 && place >= 0);
    [...targets.children].forEach((target, i) => target.classList.toggle('over', i === place));
  };
  document.addEventListener('dragover', (event) => {
    event.preventDefault();
    lastOver = Date.now();
    const place = placeAt(event);
    event.dataTransfer.dropEffect = place >= 0 ? 'copy' : 'none';
    light(place);
  });
  document.addEventListener('dragleave', (event) => {
    if (!event.relatedTarget && choices.length > 1) light(-1);
  });
  document.addEventListener('drop', (event) => {
    event.preventDefault();
    const place = placeAt(event);
    light(-1);
    if (place < 0 || choices[place].running) end(place < 0);
    // (As an array of files: a FileList doesn't cross to the preload.)
    if (place < 0) return;
    const chosen = choices[place];
    if (!chosen.running) starting(chosen.name);
    bridge.drop(chosen.app, [...event.dataTransfer.files]);
  });
}
