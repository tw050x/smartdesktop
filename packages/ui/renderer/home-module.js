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
// outside `body`.
import { styleRoot } from './shared-styles.js';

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

export function homeModule({ css, start }) {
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
      await started.ready;
      return {
        unmount() {
          started.stop?.();
          forget();
        },
      };
    },
  };
}
