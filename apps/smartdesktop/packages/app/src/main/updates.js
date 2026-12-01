import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { app } from 'electron';
import updater from 'electron-updater';
import { combineStatus, installedCopies, needingUpdate, openApps, putInPlace, quitApps, stageUpdates } from '@smartdesktop/ui/main/family-update.js';
import { latestRelease, releaseSource } from '@smartdesktop/ui/main/install-desktop.js';

// Keeps SmartDesktop, and the family's apps with it, up to date from the family's GitHub releases.
// Its own copy is electron-updater's (the newest release's latest-mac.yml): it checks soon after
// starting and every few hours, downloads a new version in the background, and installs it when
// the app quits, or straight away if the user chooses to restart. And the family's (the user's
// choice, 2026-12-01: every app installed updated together, family-update.js): each installed app
// older than the latest release is downloaded and checked in the background too, and Restart to
// Update quits those open, puts the new copies in place and opens them again (after SmartDesktop's
// own restart, if it has one: `reopen-after-update.json`).
// `report(status)` hears each change: { state, version, next?, percent?, message?, asked?, self?,
// apps?, summary? }, where state is 'unavailable' (a development build), 'idle', 'checking',
// 'current', 'downloading', 'ready' or 'error', and `asked` marks a check the user asked for (the
// app menu's Check for Updates…), whose every step the update toast shows (update-toast.js), even
// finding nothing; `summary` is what the toast says of a download or of what's ready.
// `family`: { entries() (the family's apps running, family.js), trash(path), beforeRestart() }.
// A development build checks for no updates of its own; SMARTDESKTOP_FAMILY_UPDATES=1 has it update
// the apps (in SMARTDESKTOP_INSTALL_DIR, checked against SMARTDESKTOP_UPDATE_TEAM), for testing.

const { autoUpdater } = updater;
const FIRST_CHECK_MS = 10 * 1000;
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000;

export function createUpdates({ report, family }) {
  const version = app.getVersion();
  const familyOn = app.isPackaged || process.env.SMARTDESKTOP_FAMILY_UPDATES === '1';
  const staging = path.join(app.getPath('userData'), 'family-updates');
  const reopenFile = path.join(app.getPath('userData'), 'reopen-after-update.json');
  let own = { state: app.isPackaged ? 'idle' : 'unavailable' };
  let fam = { state: 'idle', staged: [] };
  let status = { version, ...own };
  let asked = false; // the check under way was asked for, until it comes to an end
  const emit = () => {
    const combined = combineStatus(own, fam);
    status = { version, ...combined, ...(asked && { asked: true }) };
    if (['current', 'ready', 'error', 'unavailable'].includes(combined.state)) asked = false;
    report(status);
  };
  const setOwn = (next) => {
    own = next;
    emit();
  };
  const setFam = (next) => {
    fam = { ...fam, ...next };
    emit();
  };

  if (app.isPackaged) {
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.logger = null;
    autoUpdater.on('checking-for-update', () => {
      if (own.state !== 'downloading' && own.state !== 'ready') setOwn({ state: 'checking' });
    });
    autoUpdater.on('update-not-available', () => setOwn({ state: 'current' }));
    autoUpdater.on('update-available', (info) => setOwn({ state: 'downloading', next: info.version, percent: 0 }));
    autoUpdater.on('download-progress', (p) => setOwn({ state: 'downloading', next: own.next, percent: Math.floor(p.percent) }));
    autoUpdater.on('update-downloaded', (info) => setOwn({ state: 'ready', next: info.version }));
    autoUpdater.on('error', (error) => {
      if (own.state !== 'ready') setOwn({ state: 'error', message: error?.message ?? String(error) });
    });
  }

  // The family's apps: those installed and older than the latest release, downloaded and checked,
  // ready to put in place. Once ready, they wait for the restart (a newer release is found after).
  let looking = false;
  async function checkFamily() {
    if (!familyOn || looking || fam.state === 'ready') return;
    looking = true;
    setFam({ state: 'checking' });
    try {
      const release = await latestRelease(releaseSource());
      const copies = needingUpdate(await installedCopies(), release.version, { except: ['smartdesktop'] });
      if (!copies.length) return setFam({ state: 'idle', staged: [] });
      setFam({ state: 'downloading', next: release.version, names: copies.map((copy) => copy.name), percent: 0 });
      const staged = await stageUpdates({
        release,
        copies,
        folder: staging,
        team: process.env.SMARTDESKTOP_UPDATE_TEAM || undefined,
        progress: ({ received, total }) => {
          const percent = total ? Math.floor((received * 100) / total) : 0;
          if (percent !== fam.percent) setFam({ percent });
        },
      });
      setFam({ state: 'ready', staged, next: release.version });
    } catch (error) {
      setFam({ state: 'error', message: error?.message ?? String(error) });
    } finally {
      looking = false;
    }
  }

  // `byUser`: the user asked (the app menu), so the toast shows how it goes. Asked while a version
  // is downloading or ready, that's what it shows again (even one put off with Later).
  const check = ({ byUser = false } = {}) => {
    if (byUser) {
      if (status.state === 'downloading' || status.state === 'ready' || (!app.isPackaged && !familyOn)) return report({ ...status, asked: true });
      asked = true;
      if (app.isPackaged) setOwn({ state: 'checking' });
      else emit();
    }
    if (status.state === 'downloading' || status.state === 'ready') return;
    if (app.isPackaged) autoUpdater.checkForUpdates().catch(() => {}); // reported through the 'error' event
    checkFamily();
  };

  let installing = false;
  return {
    get status() {
      return status;
    },
    start() {
      if (!familyOn) return;
      // The apps open before SmartDesktop restarted to update, opened again.
      readFile(reopenFile, 'utf8').then(async (text) => {
        await rm(reopenFile, { force: true });
        await openApps(JSON.parse(text));
      }).catch(() => {});
      setTimeout(check, FIRST_CHECK_MS);
      setInterval(check, CHECK_EVERY_MS);
    },
    check,
    // Puts the apps' new copies in place (those open quit first, and opened again after), then, if
    // SmartDesktop has a new version too, quits, installs it and opens it again.
    async install() {
      if (status.state !== 'ready' || installing) return;
      installing = true;
      try {
        let reopen = [];
        if (fam.state === 'ready') {
          const ids = fam.staged.map((one) => one.id);
          const { quit, stuck } = await quitApps(family.entries().filter((entry) => ids.includes(entry.app)));
          const ready = fam.staged.filter((one) => !stuck.includes(one.id));
          await putInPlace(ready, { trash: family.trash });
          reopen = ready.filter((one) => quit.includes(one.id)).map((one) => one.path);
          fam = { state: 'idle', staged: [] };
        }
        if (own.state === 'ready') {
          if (reopen.length) await writeFile(reopenFile, JSON.stringify(reopen));
          family.beforeRestart();
          autoUpdater.quitAndInstall();
          return;
        }
        await openApps(reopen);
        emit();
      } catch (error) {
        setFam({ state: 'error', message: error?.message ?? String(error) });
      } finally {
        installing = false;
      }
    },
  };
}
