// The kinds of thing a home can show, one for each app of the family (the selection box in place of
// home's first column's title, renderer/home-type.js): those installed on this Mac, whether or not
// they hold anything (the user's choice, 2026-11-26), and those running. A development build lists
// the development apps in this repository (development builds find only each other, see
// family.js, so an installed copy it started would never be found), started with npm start.
import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// `accepts`: the files an app takes until it has said so itself (family.js's `known`), for a file
// dropped while it has never run here.
export const HOME_TYPES = [
  { app: 'smartdoc', name: 'SmartDoc', type: 'Documents', accepts: [{ label: 'PDFs', mime: ['application/pdf'] }] },
  { app: 'smartspec', name: 'SmartSpec', type: 'Domains' },
  { app: 'smartplan', name: 'SmartPlan', type: 'Boards' },
  { app: 'smartprep', name: 'SmartPrep', type: 'Topics' },
  // `hidden`: not offered for now (the user's choice, 2026-12-09: Ads and Projects), even installed
  // or running, nor given dropped files.
  { app: 'smartad', name: 'SmartAd', type: 'Ads', hidden: true },
  { app: 'smartstudio', name: 'SmartStudio', type: 'Projects', hidden: true, accepts: [{ label: 'Audio, video and pictures', mime: ['audio/*', 'video/*', 'image/*'] }] },
];

const bundleOf = (id) => `com.tw050x.${id}`;
const installedAt = (name, dirs) => dirs.some((dir) => fs.existsSync(path.join(dir, `${name}.app`)));
// A development app's folder in this repository (packages/ui is beside apps/).
export const isHidden = (id) => Boolean(HOME_TYPES.find((one) => one.app === id)?.hidden);
export const devAppDir = (id) => fileURLToPath(new URL(`../../../apps/${id}/packages/app/`, import.meta.url));
const inRepo = (id) => fs.existsSync(path.join(devAppDir(id), 'package.json'));
const APP_DIRS = () => [process.env.SMARTDESKTOP_INSTALL_DIR, '/Applications', path.join(os.homedir(), 'Applications')].filter(Boolean);

// The types to offer: `running`, the family's entries serving their pages; `current`, the app whose
// home is showing (always offered). In the family's order, each { app, name, type, current }.
export function homeTypes({ packaged, running = [], current, dirs = APP_DIRS() }) {
  const serving = new Set(running.filter((entry) => entry.serving).map((entry) => entry.app));
  return HOME_TYPES
    .filter((one) => one.app === current || (!one.hidden && serving.has(one.app)) || (!one.hidden && (packaged ? installedAt(one.name, dirs) : inRepo(one.app))))
    .map((one) => ({ ...one, current: one.app === current }));
}

// Starts an app of the family in the background (it opens no window of its own: its tabs go to
// SmartDesktop): installed, by its bundle id; for a development build (`packaged` false), the
// repository's development app, as npm start starts it by hand.
export function launch(id, { packaged = true } = {}) {
  if (!packaged) {
    if (!inRepo(id)) return Promise.resolve(false);
    const child = spawn('npm', ['start'], { cwd: devAppDir(id), detached: true, stdio: 'ignore', env: process.env });
    child.on('error', () => {});
    child.unref();
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    execFile('/usr/bin/open', ['-g', '-b', bundleOf(id)], (error) => resolve(!error));
  });
}
