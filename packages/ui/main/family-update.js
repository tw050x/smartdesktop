// The family's apps updated together (the user's choice, 2026-12-01: whatever's installed is the
// same release, as every app is released at one version). openp41ge finds each family app
// installed on this Mac that's older than the latest release, downloads and checks each new copy in
// the background (install-desktop.js's fetchApp: the release's checksum, the developer team), and
// keeps it ready; when the user restarts to update, the apps that are open are asked to quit (their
// guest server's quit, see guests.js), the new copies are put in place (the old ones to the Bin),
// and those that were open are opened again. openp41ge's own copy is its updater's
// (electron-updater), as before. No Electron here, so it can be tested on its own.
import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { fetchApp } from './install-desktop.js';

const run = promisify(execFile);

// The family's apps, by id and name (each bundle com.tw050x.<id>, <Name>.app). `formerly`, the
// name an app's copies had before (openp41ge was SmartDesktop until 2026-12-12): such a copy is
// replaced by one under the new name.
export const FAMILY = [
  { id: 'openp41ge', name: 'openp41ge', formerly: 'SmartDesktop' },
  { id: 'smartdoc', name: 'SmartDoc' },
  { id: 'smartspec', name: 'SmartSpec' },
  { id: 'smartplan', name: 'SmartPlan' },
  { id: 'smartprep', name: 'SmartPrep' },
  { id: 'smartad', name: 'SmartAd' },
  { id: 'smartstudio', name: 'SmartStudio' },
];

// Where apps are installed: OPENP41GE_INSTALL_DIR (for testing), else both Applications folders.
export const appDirs = () => (process.env.OPENP41GE_INSTALL_DIR ? [path.resolve(process.env.OPENP41GE_INSTALL_DIR)] : ['/Applications', path.join(os.homedir(), 'Applications')]);

// Compares two versions ("0.27.1"), numbers part by part: below 0 if a is older.
export function compareVersions(a, b) {
  const parts = (v) => String(v).split('.').map((part) => Number.parseInt(part, 10) || 0);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

// An installed app's version, from its Info.plist (null if it can't be read).
export async function versionOf(app) {
  try {
    const { stdout } = await run('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', path.join(app, 'Contents/Info.plist')]);
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

// Every family app installed in `dirs`: [{ id, name, path, version }]. A copy under its former
// name has `into`, where its new copy goes (its old one going to the Bin).
export async function installedCopies({ dirs = appDirs(), family = FAMILY } = {}) {
  const found = [];
  for (const dir of dirs) {
    for (const { id, name, formerly } of family) {
      for (const called of [name, formerly].filter(Boolean)) {
        const place = path.join(dir, `${called}.app`);
        if (!existsSync(place)) continue;
        const into = called === name ? null : path.join(dir, `${name}.app`);
        found.push({ id, name, path: place, version: await versionOf(place), ...(into && { into }) });
      }
    }
  }
  return found;
}

// Those of `copies` older than `version` (none whose version can't be read), but for `except` (ids).
export const needingUpdate = (copies, version, { except = [] } = {}) =>
  copies.filter((copy) => copy.version && !except.includes(copy.id) && compareVersions(copy.version, version) < 0);

// Downloads and checks the new copy of each of `copies` from `release` into `folder` (its own
// folder for the version, so a later version starts afresh), and gives them ready:
// [{ ...copy, next, staged }], `staged` the new .app's path. One already there (from an earlier
// check) isn't downloaded again. `progress({ received, total })` across them all.
export async function stageUpdates({ release, copies, folder, team, progress = () => {}, fetcher = fetch }) {
  const into = path.join(folder, release.version);
  await mkdir(into, { recursive: true });
  // Other versions' leftovers go.
  for (const name of await readdir(folder)) if (name !== release.version) await rm(path.join(folder, name), { recursive: true, force: true });
  const ready = [];
  const sizes = Object.fromEntries(copies.map((copy) => [copy.id, 0]));
  const total = () => copies.reduce((sum, copy) => sum + (release.assets.find((one) => one.name.startsWith(`${copy.id}-`) && one.name.endsWith(`-mac-${process.arch}.zip`))?.size ?? 0), 0);
  for (const copy of copies) {
    const staged = path.join(into, `${copy.name}.app`);
    if (!existsSync(staged)) {
      const work = path.join(into, `.work-${copy.id}`);
      await rm(work, { recursive: true, force: true });
      await mkdir(work, { recursive: true });
      try {
        const app = await fetchApp({
          release, id: copy.id, name: copy.name, team, work, fetcher,
          progress: ({ received }) => {
            if (received === undefined) return;
            sizes[copy.id] = received;
            progress({ received: Object.values(sizes).reduce((a, b) => a + b, 0), total: total() });
          },
        });
        await rename(app, staged);
      } finally {
        await rm(work, { recursive: true, force: true });
      }
    }
    ready.push({ ...copy, next: release.version, staged });
  }
  return ready;
}

// Puts each staged copy in its place (`into` for a copy under its former name, else where it
// was), the old one to the Bin first (`trash(path)`, Electron's shell.trashItem; else removed).
// Gives the paths put in place.
export async function putInPlace(staged, { trash } = {}) {
  const done = [];
  for (const one of staged) {
    if (!existsSync(one.staged)) continue;
    const target = one.into ?? one.path;
    for (const old of new Set([one.path, target])) {
      if (!existsSync(old)) continue;
      if (trash) await trash(old);
      else await rm(old, { recursive: true, force: true });
    }
    await rename(one.staged, target).catch(async () => {
      await run('/usr/bin/ditto', [one.staged, target]);
      await rm(one.staged, { recursive: true, force: true });
    });
    done.push(target);
  }
  return done;
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Asks each running app in `entries` (the family folder's, family.js: { app, url, pid }) to quit,
// through its guest server, and waits for it to go: up to `wait` ms, then it's sent SIGTERM (an
// older copy with no quit, or one that didn't go), which Electron takes as quitting. Gives
// { quit, stuck }: the ids of those that were running and have gone, and of those still running
// (not to be replaced). `post(url)` posts to a server (fetch, by default).
export async function quitApps(entries, { wait = 20000, grace = 10000, post = (url) => fetch(url, { method: 'POST' }) } = {}) {
  const running = entries.filter((entry) => entry.pid && alive(entry.pid));
  const gone = await Promise.all(running.map(async (entry) => {
    const answer = await post(`${entry.url.replace(/\/$/, '')}/quit`).then((res) => res.json()).catch(() => null);
    const until = Date.now() + (answer?.ok ? wait : 0);
    while (alive(entry.pid) && Date.now() < until) await sleep(100);
    if (!alive(entry.pid)) return true;
    try {
      process.kill(entry.pid, 'SIGTERM');
    } catch {
      // Gone meanwhile.
    }
    const last = Date.now() + grace;
    while (alive(entry.pid) && Date.now() < last) await sleep(100);
    return !alive(entry.pid);
  }));
  return {
    quit: running.filter((_, i) => gone[i]).map((entry) => entry.app),
    stuck: running.filter((_, i) => !gone[i]).map((entry) => entry.app),
  };
}

// Opens apps (their .app paths) in the background, as openp41ge starts them: their tabs go to it.
export const openApps = (paths) => Promise.all(paths.map((place) => run('/usr/bin/open', ['-g', place]).catch(() => {})));

// "SmartDoc", "SmartDoc and SmartPlan", "SmartDoc, SmartPlan and SmartSpec".
export const namesOf = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

// openp41ge's update status, from its own (`own`, electron-updater's: { state, next, percent,
// message }) and the family's (`family`: { state: idle, checking, downloading, ready or error,
// names (the apps being downloaded), staged (those ready), next, percent, message }), as the update
// toast shows it: one download, then one Restart to Update for all (`self`, openp41ge's own
// among them; `apps`, the others' names; `summary`, what the toast says).
export function combineStatus(own, family, name = 'openp41ge') {
  const apps = family.state === 'ready' ? family.staged.map((one) => one.name) : [];
  const next = own.next ?? family.next;
  const loading = [own, family].filter((one) => one.state === 'downloading');
  if (loading.length) {
    const names = [...(own.state === 'downloading' ? [name] : []), ...(family.state === 'downloading' ? family.names ?? [] : [])];
    return { ...own, state: 'downloading', next, percent: Math.min(...loading.map((one) => one.percent ?? 0)), summary: `Downloading ${namesOf(names)} ${next}` };
  }
  const self = own.state === 'ready';
  if (self || apps.length) {
    const names = [...(self ? [name] : []), ...apps];
    return { ...own, state: 'ready', next, self, apps, summary: `${namesOf(names)} ${next} ${names.length > 1 ? 'are' : 'is'} ready to install.` };
  }
  if (family.state === 'checking' && ['idle', 'current', 'unavailable', 'checking'].includes(own.state)) return { ...own, state: 'checking' };
  if (family.state === 'error' && own.state !== 'checking') return { ...own, state: 'error', message: family.message };
  return own;
}
