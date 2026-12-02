// Builds the family's native module, @smartdesktop/ui's native/scroll-phase.mm, into the app run from
// (its packages/app, the working directory: every app's build, start and dist run it) as
// build/native/scroll-phase.node: one file for Apple silicon and Intel, with Apple's clang and
// Node-API (Node's own headers, from the Node running this; stable across Node and Electron versions,
// so it needn't be rebuilt for each Electron). macOS only: elsewhere there's nothing to build, and the
// app goes without it.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = process.cwd();
const source = path.join(here, '../native/scroll-phase.mm');
const out = path.join(app, 'build/native/scroll-phase.node');

if (process.platform !== 'darwin') process.exit(0);
// Built already, and the source not changed since: nothing to do.
if (fs.existsSync(out) && fs.statSync(out).mtimeMs >= fs.statSync(source).mtimeMs) process.exit(0);

const include = path.join(path.dirname(path.dirname(process.execPath)), 'include/node');
if (!fs.existsSync(path.join(include, 'node_api.h'))) {
  console.error(`Node-API headers not found in ${include}: the scroll phases aren't built.`);
  process.exit(0);
}
fs.mkdirSync(path.dirname(out), { recursive: true });
execFileSync('xcrun', [
  'clang++', '-bundle', '-undefined', 'dynamic_lookup',
  '-fobjc-arc', '-std=c++17', '-O2',
  '-arch', 'arm64', '-arch', 'x86_64',
  '-mmacosx-version-min=12.0',
  '-I', include,
  '-framework', 'AppKit',
  '-o', out, source,
], { stdio: 'inherit' });
console.log(`Built ${path.relative(app, out)}`);
