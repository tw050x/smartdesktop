// The window's top bar's tooltips, in a small window of their own over everything (the user's
// choice, 2026-12-10). The top bar is a page only as tall as the bar, and a tooltip under one of its
// buttons hangs over the tab's page below it: drawn by that page, it was cut off where the two met,
// covered the blue pill under the tab showing, and went whenever that page scrolled. Here it's the
// ordinary tooltip card, as everywhere else (tooltips.js), not the top bar's blue. One window for
// every top bar of the app, made when first needed and kept, hidden, between tooltips; it never takes
// the focus or the pointer. Shared by every app (@smartdesktop/ui).
import { BrowserWindow, screen } from 'electron';

const PAD = 10; // room round the card for its shadow
const GAP = 6; // between the button and the card

const PAGE = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>
  :root { color-scheme: light dark; }
  html, body { margin: 0; background: transparent; overflow: hidden; }
  .tooltip { position: absolute; left: ${PAD}px; top: ${PAD}px; max-width: 320px; padding: 4px 8px; border-radius: 6px;
    background: light-dark(#2b2b30, #f2f2f4); color: light-dark(#f2f2f4, #1c1c1f);
    font: 12px/1.35 -apple-system, BlinkMacSystemFont, system-ui, sans-serif; white-space: pre-line;
    box-shadow: 0 2px 8px rgb(0 0 0 / 0.2); }
</style></head><body><div class="tooltip" id="tip"></div></body></html>`;

export function createStripTooltip() {
  let win = null;
  let ready = null;
  let turn = 0; // the latest show or hide; an older one finishing late does nothing

  function made() {
    if (win && !win.isDestroyed()) return ready;
    win = new BrowserWindow({
      width: 100,
      height: 40,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
    });
    win.excludedFromShownWindowsMenu = true;
    win.setIgnoreMouseEvents(true);
    win.setAlwaysOnTop(true, 'pop-up-menu');
    ready = win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(PAGE)}`).catch(() => {});
    return ready;
  }

  // Its window moving, resizing, going or losing the focus puts it away (the top bar's page may not
  // get to say so).
  let watched = null;
  const away = () => hide();
  const AWAY = ['move', 'resize', 'blur', 'hide', 'minimize', 'closed', 'enter-full-screen', 'leave-full-screen'];
  function watch(owner) {
    if (watched === owner) return;
    if (watched && !watched.isDestroyed()) for (const type of AWAY) watched.off(type, away);
    watched = owner;
    for (const type of AWAY) owner.on(type, away);
  }

  // Shows `text` under `box` (a rect in `owner`'s top bar, which starts at its content's top left),
  // centred on it and kept on the screen it's on.
  async function show(owner, text, box) {
    const mine = ++turn;
    if (!owner || owner.isDestroyed() || !text) return hide();
    watch(owner);
    await made();
    if (mine !== turn || !win || win.isDestroyed()) return;
    const size = await win.webContents.executeJavaScript(`(() => {
      const tip = document.getElementById('tip');
      tip.textContent = ${JSON.stringify(String(text))};
      const rect = tip.getBoundingClientRect();
      return { width: Math.ceil(rect.width), height: Math.ceil(rect.height) };
    })()`).catch(() => null);
    if (!size || mine !== turn || owner.isDestroyed()) return;
    const content = owner.getContentBounds();
    const area = screen.getDisplayMatching(content).workArea;
    const width = size.width + 2 * PAD;
    const height = size.height + 2 * PAD;
    const centre = content.x + box.left + box.width / 2;
    let x = Math.round(centre - width / 2);
    x = Math.max(area.x - PAD + 4, Math.min(area.x + area.width - width + PAD - 4, x));
    let y = Math.round(content.y + box.bottom + GAP - PAD);
    // No room below (the window at the screen's foot): above it.
    if (y + height > area.y + area.height) y = Math.round(content.y + box.top - GAP - size.height - PAD);
    win.setBounds({ x, y, width, height });
    win.showInactive();
  }

  function hide() {
    turn += 1;
    if (win && !win.isDestroyed() && win.isVisible()) win.hide();
  }

  return { show, hide };
}
