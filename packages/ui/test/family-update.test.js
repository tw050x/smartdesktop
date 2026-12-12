import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { combineStatus, compareVersions, installedCopies, namesOf, needingUpdate, putInPlace, quitApps } from '../main/family-update.js';

test('versions compare part by part, as numbers', () => {
  assert.ok(compareVersions('0.26.0', '0.27.0') < 0);
  assert.ok(compareVersions('0.27.10', '0.27.9') > 0);
  assert.equal(compareVersions('0.27.0', '0.27'), 0);
});

test('only older copies need updating, openp41ge’s left to its own updater', () => {
  const copies = [
    { id: 'openp41ge', version: '0.26.0' },
    { id: 'smartdoc', version: '0.26.0' },
    { id: 'smartplan', version: '0.27.0' },
    { id: 'smartspec', version: null },
    { id: 'smartstudio', version: '0.28.0' },
  ];
  assert.deepEqual(needingUpdate(copies, '0.27.0', { except: ['openp41ge'] }).map((one) => one.id), ['smartdoc']);
});

test('names read as a list', () => {
  assert.equal(namesOf(['SmartDoc']), 'SmartDoc');
  assert.equal(namesOf(['SmartDoc', 'SmartPlan']), 'SmartDoc and SmartPlan');
  assert.equal(namesOf(['openp41ge', 'SmartDoc', 'SmartPlan']), 'openp41ge, SmartDoc and SmartPlan');
});

test('one toast for openp41ge and the apps: a download, then one restart for all', () => {
  const idle = { state: 'idle', staged: [] };
  // Only openp41ge's own.
  assert.equal(combineStatus({ state: 'ready', next: '0.27.1' }, idle).summary, 'openp41ge 0.27.1 is ready to install.');
  // Both downloading: the slower one's percent, everything named.
  const both = combineStatus({ state: 'downloading', next: '0.27.1', percent: 80 }, { state: 'downloading', names: ['SmartDoc', 'SmartPlan'], next: '0.27.1', percent: 30 });
  assert.equal(both.state, 'downloading');
  assert.equal(both.percent, 30);
  assert.equal(both.summary, 'Downloading openp41ge, SmartDoc and SmartPlan 0.27.1');
  // openp41ge's ready while the apps still download: still downloading.
  assert.equal(combineStatus({ state: 'ready', next: '0.27.1' }, { state: 'downloading', names: ['SmartDoc'], percent: 10 }).state, 'downloading');
  // Both ready.
  const ready = combineStatus({ state: 'ready', next: '0.27.1' }, { state: 'ready', staged: [{ name: 'SmartDoc' }, { name: 'SmartSpec' }], next: '0.27.1' });
  assert.deepEqual([ready.state, ready.self, ready.apps], ['ready', true, ['SmartDoc', 'SmartSpec']]);
  assert.equal(ready.summary, 'openp41ge, SmartDoc and SmartSpec 0.27.1 are ready to install.');
  // openp41ge up to date, an app behind (as after installing one app's older release).
  const apps = combineStatus({ state: 'current' }, { state: 'ready', staged: [{ name: 'SmartDoc' }], next: '0.27.0' });
  assert.deepEqual([apps.state, apps.self, apps.summary], ['ready', false, 'SmartDoc 0.27.0 is ready to install.']);
  // The apps still being looked for keep a check the user asked for going.
  assert.equal(combineStatus({ state: 'current' }, { state: 'checking' }).state, 'checking');
  assert.equal(combineStatus({ state: 'current' }, { state: 'error', message: 'offline' }).message, 'offline');
  assert.equal(combineStatus({ state: 'current' }, idle).state, 'current');
});

test('new copies go in their old ones’ places, the old ones to the Bin', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'family-update-'));
  const make = (place, text) => {
    mkdirSync(path.join(place, 'Contents'), { recursive: true });
    writeFileSync(path.join(place, 'Contents/which'), text);
  };
  make(path.join(dir, 'Applications/SmartDoc.app'), 'old');
  make(path.join(dir, 'staged/SmartDoc.app'), 'new');
  const binned = [];
  const done = await putInPlace([{ id: 'smartdoc', path: path.join(dir, 'Applications/SmartDoc.app'), staged: path.join(dir, 'staged/SmartDoc.app') }], {
    trash: async (place) => {
      binned.push(readFileSync(path.join(place, 'Contents/which'), 'utf8'));
      const { rm } = await import('node:fs/promises');
      await rm(place, { recursive: true });
    },
  });
  assert.deepEqual(binned, ['old']);
  assert.equal(readFileSync(path.join(dir, 'Applications/SmartDoc.app/Contents/which'), 'utf8'), 'new');
  assert.equal(existsSync(path.join(dir, 'staged/SmartDoc.app')), false);
  assert.deepEqual(done, [path.join(dir, 'Applications/SmartDoc.app')]);
});

test('a copy under its former name is found, and replaced by one under the new name', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'family-renamed-'));
  const old = path.join(dir, 'SmartDesktop.app');
  mkdirSync(path.join(old, 'Contents'), { recursive: true });
  writeFileSync(path.join(old, 'Contents/Info.plist'), '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>0.30.0</string></dict></plist>');
  const [copy] = await installedCopies({ dirs: [dir] });
  assert.deepEqual(copy, { id: 'openp41ge', name: 'openp41ge', path: old, version: '0.30.0', into: path.join(dir, 'openp41ge.app') });
  mkdirSync(path.join(dir, 'staged/openp41ge.app'), { recursive: true });
  const done = await putInPlace([{ ...copy, staged: path.join(dir, 'staged/openp41ge.app') }]);
  assert.deepEqual(done, [path.join(dir, 'openp41ge.app')]);
  assert.equal(existsSync(old), false);
  assert.equal(existsSync(path.join(dir, 'openp41ge.app')), true);
});

test('open apps are asked to quit, and one that can’t be asked is sent SIGTERM', async () => {
  const sleeper = () => spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  const polite = sleeper();
  const old = sleeper();
  const asked = [];
  const result = await quitApps([
    { app: 'smartdoc', url: 'http://127.0.0.1:1/t1/', pid: polite.pid },
    { app: 'smartplan', url: 'http://127.0.0.1:1/t2', pid: old.pid },
    { app: 'smartspec', url: 'http://127.0.0.1:1/t3', pid: 999999 }, // not running
  ], {
    post: async (url) => {
      asked.push(url);
      // The current copy quits when asked; the old one has no quit to answer.
      if (url.includes('/t1/')) {
        polite.kill();
        return { json: async () => ({ ok: true }) };
      }
      return { json: async () => ({ error: 'Not found' }) };
    },
  });
  assert.deepEqual(asked, ['http://127.0.0.1:1/t1/quit', 'http://127.0.0.1:1/t2/quit']);
  assert.deepEqual(result, { quit: ['smartdoc', 'smartplan'], stuck: [] });
});
