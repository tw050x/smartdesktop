import { webContents } from 'electron';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The trackpad's scroll phases from macOS (native/scroll-phase.mm, built into
// build/native/scroll-phase.node), passed to every page in SmartDesktop's windows (`scroll-phase`:
// { fingers, coasting }), whose rubber banding follows them as a native scroll view does
// (@smartdesktop/ui's renderer/rubber-band.js; each preload passes them on). Only the changes are
// sent: a few each scroll. Without the module (not built, another platform, or it failed to load),
// the pages go on as they did, guessing. The user's choice, 2026-11-28.
const dirname = path.dirname(fileURLToPath(import.meta.url));

export function startScrollPhases() {
  if (process.platform !== 'darwin') return false;
  // (Packaged, native modules are unpacked beside the archive, as they can't load from inside it.)
  const file = path.join(dirname, '../../build/native/scroll-phase.node').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
  let native;
  try {
    native = createRequire(import.meta.url)(file);
  } catch (error) {
    console.error('SmartDesktop’s scroll phases aren’t available:', error.message);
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
