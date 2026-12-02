// Builds the family's website (smartdesktop.tw050x.net) into site/build from site/src. It copies the
// pages as they are, @smartdesktop/ui's interface code (ui/: the window's top bar and what it needs,
// for the site's window component), and each app's demo (its own interface with made-up data, built by `npm run
// demo` in the app's folder into apps/<app>/site/demo) into demos/<app>, where the home page's
// carousel plays it. The docs (Markdown, made into pages in the site's design), their
// Markdown copies, llms.txt and the sitemap are to come (the family board's Docs cards).
// `node scripts/build-site.mjs`; `node scripts/serve-site.mjs` builds and serves it.
import { cpSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const site = path.join(root, 'site');
// The apps with a demo.
export const DEMOS = ['smartdoc', 'smartspec'];
export const BUILD = path.join(site, 'build');

export function buildSite() {
  rmSync(BUILD, { recursive: true, force: true });
  cpSync(path.join(site, 'src'), BUILD, { recursive: true });
  // The family's interface code the site's window and chat components use (window.html, chat.html):
  // @smartdesktop/ui's renderer and main/icons.js, as they are (plain modules, no build).
  cpSync(path.join(root, 'packages/ui/renderer'), path.join(BUILD, 'ui/renderer'), { recursive: true });
  cpSync(path.join(root, 'packages/ui/main/icons.js'), path.join(BUILD, 'ui/main/icons.js'));
  for (const app of DEMOS) {
    const demo = path.join(root, 'apps', app, 'site/demo');
    if (existsSync(demo)) cpSync(demo, path.join(BUILD, 'demos', app), { recursive: true });
    else console.warn(`No demo for ${app}: run npm run demo in apps/${app}`);
  }
  return BUILD;
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(`Built ${path.relative(process.cwd(), buildSite())}`);
