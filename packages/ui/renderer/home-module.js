// An app's home as a module (the user's choice, 2026-11-27): SmartDesktop's Home is one page of its
// own (its `home.html`), which draws each app's home into it, so switching what home shows swaps one
// app's columns for another's in the same page, with nothing to load and no tab or page replaced.
// Each app builds `home-module.js` (its Vite config), served by its guest server beside its pages,
// exporting `mount(host, api)` from this: the home drawn in a shadow root of `host`, with the app's
// own stylesheet (its `:root` the root's host, its `body` the home's own element), so no app's
// styles reach another's. `api` is the app's, as its pages have it (`window.<app>`), its calls and
// events going to the app through SmartDesktop.
//
// `css`: the app's stylesheet, as text (`import css from './styles.css?inline'`). `start(body, api,
// { layer })`: draws the home in `body` (`layer`: where its dialogs and cards go, `body` too), and
// gives `{ ready, stop }`: `ready` resolving once it's first drawn, `stop()` undoing what it set up
// outside `body`. `status`: the app's status panel (`{ markup, name, kind, askFor }`: its markup,
// the panel as its own page has it, and server-status.js's words), which the top bar's status pill
// opens over Home as over any tab (the user's choice, 2026-11-29: it did nothing on Home).
//
// What the app's own pages set up round their content (app-shell.js) is set up here too, in the
// home's shadow root: the tooltips, the window's top bar's tooltips and the lower halves of its
// pills drawn over the home (see tooltips.js and tab-strip.js), and the status panel.
import { styleRoot } from './shared-styles.js';
import { installTooltips } from './tooltips.js';
import { createServerStatus } from './server-status.js';

// The app's stylesheet for its shadow root: the page's root and body are the root's host and the
// home's own element there.
export function scopeCss(css) {
  return css
    .replace(/:root\b/g, ':host')
    .replace(/(^|[\s,{}>+~(])html(?=[\s,.:#[{>+~)])/g, '$1:host')
    .replace(/(^|[\s,{}>+~(])body(?=[\s,.:#[{>+~)])/g, '$1.home-body');
}

// The home fills the host (SmartDesktop's Home lays each one over the last while they swap).
const OWN = `
:host { display: block; position: absolute; inset: 0; }
.home-body { display: flex; flex-direction: column; height: 100%; }
.home-body > .content { flex: 1; min-height: 0; }
`;

// The tooltips, the top bar's tooltips and tab lines, and the status panel, in `body` of `shadow`;
// gives what lets go of them.
function surround(shadow, body, api, status, tips) {
  const tooltips = installTooltips(shadow, { layer: body, own: tips });
  api.onStripTip?.((tip) => (tip ? tooltips.showAt(tip.text, tip.box, { plain: tip.plain }) : tooltips.hide()));
  const lines = ['active', 'hover'].map(() => Object.assign(document.createElement('div'), { className: 'tab-hover-pill below', hidden: true }));
  body.append(...lines);
  api.onTabLines?.((given) => {
    [given?.active, given?.hover].forEach((box, i) => {
      lines[i].hidden = !box;
      if (box) Object.assign(lines[i].style, { left: `${box.left}px`, width: `${box.width}px` });
    });
  });
  let panel = null;
  if (status?.markup) {
    body.insertAdjacentHTML('beforeend', status.markup);
    // (The pill is the top bar's: the panel's own, in its page's top bar there, is never shown.)
    if (!shadow.getElementById('server-pill')) {
      // (In a box never shown: the app's styles give the pill a display of its own.)
      body.insertAdjacentHTML('beforeend', '<div style="display: none"><button class="server-pill" id="server-pill" type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="mcp-card"><span id="server-pill-label"></span><span id="server-pill-ai" hidden></span></button></div>');
    }
    panel = createServerStatus({ api, name: status.name, kind: status.kind, askFor: status.askFor, root: shadow, body, vars: body });
    api.onAiControl?.((name) => panel.setAiControl(name));
  }
  return () => {
    tooltips.stop();
    panel?.stop();
  };
}

export function homeModule({ css, start, status = null, tips = true }) {
  return {
    async mount(host, api) {
      const shadow = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
      const style = document.createElement('style');
      style.textContent = scopeCss(css) + OWN;
      shadow.append(style);
      const forget = styleRoot(shadow);
      const body = document.createElement('div');
      body.className = `home-body home-tab platform-${api.platform}`;
      shadow.append(body);
      const started = start(body, api, { layer: body });
      const unsurround = surround(shadow, body, api, status, tips);
      await started.ready;
      return {
        unmount() {
          started.stop?.();
          unsurround();
          forget();
        },
      };
    },
  };
}
