import { webContents } from 'electron';
import { createRequire } from 'node:module';
import path from 'node:path';

// The trackpad's scroll phases from macOS (native/scroll-phase.mm, built into each app as
// build/native/scroll-phase.node by scripts/build-native.mjs), passed to every page of the app's
// (`scroll-phase`: { fingers, coasting }), whose rubber banding follows them as a native scroll view
// does (renderer/rubber-band.js; each preload passes them on). Only the changes are sent: a few each
// scroll. Without the module (not built, another platform, or it failed to load), the pages go on
// as they did, guessing. The user's choice, 2026-11-28 for SmartDesktop's windows, 2026-12-02 for the
// apps' own (an app used without SmartDesktop).
//
// `file`: the app's built module (its main.js knows where its build/ is).
export function startScrollPhases(file) {
  if (process.platform !== 'darwin') return false;
  // (Packaged, native modules are unpacked beside the archive, as they can't load from inside it.)
  file = file.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  let native;
  try {
    native = createRequire(import.meta.url)(file);
  } catch (error) {
    console.error('The scroll phases aren’t available:', error.message);
    return false;
  }
  native.start((state) => {
    const phase = { fingers: Boolean(state?.fingers), coasting: Boolean(state?.coasting) };
    for (const page of webContents.getAllWebContents()) {
      if (!page.isDestroyed()) page.send('scroll-phase', phase);
    }
  });
  return true;
}
