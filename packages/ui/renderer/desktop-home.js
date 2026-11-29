// SmartDesktop's Home (the user's choice, 2026-11-27): one page, its `home.html`, as the Home of
// each app window, drawing each app's home as a module (home-module.js) in place. Choosing another
// type in the first column swaps one app's home for the other's here: the new one drawn over the
// old, held back until it has drawn, then the old taken away and the new one's first column faded
// in. No tab, view or page is replaced, and nothing loads: the modules of the apps running are
// imported as the page starts, and their connections made.
//
// `bridge`: the page's `smartdesktopHome` (main/home-preload.cjs).
import { rubberBandAll } from './rubber-band.js';

export function startDesktopHome(bridge) {
  // Every scrolling area of the homes rubber banded at its ends, as the chat's (rubber-band.js).
  rubberBandAll();
  const listeners = new Map(); // `<app>/<channel>` → Set of callbacks
  const emit = (app, channel, value) => {
    for (const callback of listeners.get(`${app}/${channel}`) ?? []) callback(value);
  };
  bridge.onEvent(({ app, channel, value }) => emit(app, channel, value));
  // The window's own, to the home showing (its tab lines kept, for a home shown later).
  let lines = null;
  bridge.onShell?.(({ channel, value }) => {
    if (channel === 'tab-lines') lines = value;
    if (current) emit(current.app, channel, value);
  });

  // Each app's connection and module, once asked for (module null: an app with no home module).
  const loaded = new Map(); // app → Promise<{ conn, module }>
  const load = (app, gid = null) => {
    if (!loaded.has(app)) {
      const made = bridge.connect(app, gid).then(async (conn) => ({ conn, module: conn.module ? await import(/* @vite-ignore */ conn.module) : null }));
      made.catch(() => loaded.delete(app));
      loaded.set(app, made);
    }
    return loaded.get(app);
  };
  bridge.onGone((app) => loaded.delete(app));

  // The app's API, as its own pages have it (`window.<app>`), for one drawing of its home: its
  // events' callbacks let go when that drawing goes (`subs`). Switching home happens here.
  function apiFor(conn, subs) {
    const api = { platform: bridge.platform, windowId: conn.gid, tabKind: 'home', pathForFile: (file) => bridge.pathForFile?.(file) ?? null };
    for (const [name, channel] of Object.entries(conn.calls)) api[name] = (...args) => bridge.call(conn.app, channel, args);
    for (const [name, channel] of Object.entries(conn.events)) {
      api[name] = (callback) => {
        const key = `${conn.app}/${channel}`;
        if (!listeners.has(key)) listeners.set(key, new Set());
        listeners.get(key).add(callback);
        subs.push(() => listeners.get(key)?.delete(callback));
      };
    }
    api.switchHome = (app) => show(app, { swap: true });
    return api;
  }

  let current = null; // { app, el, mounted, subs }
  let asked = 0;
  // Shows `app`'s home. `swap`: in place of the one showing, faded in (its columns don't rise in).
  async function show(app, { swap = false, gid = null } = {}) {
    if (current?.app === app) return;
    const ticket = ++asked;
    let loaded;
    try {
      loaded = await load(app, gid);
    } catch (error) {
      // An app that isn't running (Topics chosen with SmartPrep quit, say) is started by SmartDesktop
      // (switchHome), which then has its home shown here (`onSwitch`). Before, its connection failed
      // and the home before it came back, so choosing Topics showed Boards again.
      if (ticket !== asked || !/isn’t running/.test(error?.message ?? '')) throw error;
      return bridge.fallback(app);
    }
    const { conn, module } = loaded;
    if (ticket !== asked) return;
    // An app whose home isn't a module (an older copy of it) opens its home the ordinary way, by
    // SmartDesktop, in this Home's place.
    if (!module) return bridge.fallback(app);
    const el = document.createElement('div');
    el.className = 'home-app';
    el.dataset.app = app;
    globalThis.smartdesktopArrival = swap ? 'swap' : null;
    document.body.append(el);
    const subs = [];
    let mounted;
    try {
      mounted = await module.mount(el, apiFor(conn, subs));
    } catch (error) {
      subs.forEach((drop) => drop());
      el.remove();
      throw error;
    }
    if (ticket !== asked) {
      mounted.unmount();
      subs.forEach((drop) => drop());
      el.remove();
      return;
    }
    const before = current;
    current = { app, el, mounted, subs };
    if (before) {
      before.mounted.unmount();
      before.subs.forEach((drop) => drop());
      before.el.remove();
    }
    bridge.showing(app);
    emit(app, 'tab-lines', lines);
    if (swap) window.dispatchEvent(new Event('smartdesktop-shown'));
  }

  // A home that couldn't be drawn leaves the one showing; with none showing, the window's first app's
  // is shown rather than nothing (a home that failed to mount left the window's Home empty).
  const recover = (app) => (error) => {
    console.error(`SmartDesktop's Home couldn't show ${app}'s home:`, error);
    if (!current && app !== bridge.first) show(bridge.first).catch(() => {});
  };
  bridge.onSwitch(({ app }) => show(app, { swap: Boolean(current) }).catch(recover(app)));
  show(bridge.first).catch(recover(bridge.first));
  // The other apps' homes, ready to show at once.
  bridge.apps().then((apps) => apps.filter((app) => app !== bridge.first).forEach((app) => load(app).catch(() => {}))).catch(() => {});
}
