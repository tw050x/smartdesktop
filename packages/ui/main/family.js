// Where the family's apps find each other (for guest tabs, see guests.js), with or without
// SmartDesktop: a folder in the user's Application Support, "SmartDesktop Shared" ("SmartDesktop
// Shared Dev" for development builds, which find only each other; SMARTDESKTOP_SHARED moves it, for
// test copies), holding apps/<id>.json for each app running: { app, name, url, accepts, pid }, `url` its
// guest server's, `hosting` if it shows others' tabs, `serving` if it serves its own. Written as the app's server starts, removed as it quits; one whose process has
// gone (a crash) counts for nothing. And known/<id>.json, what each app takes (`accepts`), kept after
// it quits, so a file dropped on SmartDesktop's window is offered to an app that isn't running too
// (the user's choice, 2026-11-29), started as it's dropped.
import fs from 'node:fs';
import path from 'node:path';

export function familyFolder(app) {
  if (process.env.SMARTDESKTOP_SHARED) return path.resolve(process.env.SMARTDESKTOP_SHARED);
  return path.join(app.getPath('appData'), app.isPackaged ? 'SmartDesktop Shared' : 'SmartDesktop Shared Dev');
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

export function createFamily(folder) {
  const apps = path.join(folder, 'apps');
  const fileOf = (id) => path.join(apps, `${id}.json`);
  const knownDir = path.join(folder, 'known');
  return {
    // This app is running, served at `url`. `accepts`: the files it takes (the user's choice,
    // 2026-11-28: each app registers them, and SmartDesktop's windows offer a file dropped on them to
    // the apps that take it): [{ label, mime }], `mime` the types (`audio/*` for any audio).
    announce({ app, name, url, hosting = false, serving = false, accepts = [] }) {
      fs.mkdirSync(apps, { recursive: true, mode: 0o700 });
      fs.writeFileSync(fileOf(app), JSON.stringify({ app, name, url, hosting, serving, accepts, pid: process.pid }), { mode: 0o600 });
      fs.mkdirSync(knownDir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(path.join(knownDir, `${app}.json`), JSON.stringify({ app, name, accepts }), { mode: 0o600 });
    },
    // What each app takes, as it last said, running or not: { <id>: { app, name, accepts } }.
    known() {
      const found = {};
      let names = [];
      try {
        names = fs.readdirSync(knownDir).filter((name) => name.endsWith('.json'));
      } catch {
        return found;
      }
      for (const name of names) {
        try {
          const entry = JSON.parse(fs.readFileSync(path.join(knownDir, name), 'utf8'));
          if (entry.app && Array.isArray(entry.accepts)) found[entry.app] = entry;
        } catch {
          // A broken file counts for nothing.
        }
      }
      return found;
    },
    // It's quitting (only its own entry: another copy may have taken the name since).
    withdraw(id) {
      try {
        const entry = JSON.parse(fs.readFileSync(fileOf(id), 'utf8'));
        if (entry.pid === process.pid) fs.rmSync(fileOf(id), { force: true });
      } catch {
        // Nothing there.
      }
    },
    // The other apps running, by id.
    others(self) {
      let names = [];
      try {
        names = fs.readdirSync(apps).filter((name) => name.endsWith('.json'));
      } catch {
        return [];
      }
      return names.flatMap((name) => {
        try {
          const entry = JSON.parse(fs.readFileSync(path.join(apps, name), 'utf8'));
          return entry.app !== self && entry.url && alive(entry.pid) ? [entry] : [];
        } catch {
          return [];
        }
      });
    },
    get(id) {
      return this.others(null).find((entry) => entry.app === id) ?? null;
    },
  };
}
