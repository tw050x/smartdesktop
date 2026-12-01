// Writes every app's icon source, apps/<app>/packages/app/resources/icon.svg, on the family's one
// rule (the user's choice, 2026-12-01: one card for every app): a tile in the app's own colour
// holding the same cream card, turned the same way with its side showing, and on it the app's
// symbol in the tile's darker colour; one shadow, one gradient. Then run each app's
// `node scripts/make-icons.mjs` for its icon.png and icon.icns. A new app's icon is a new entry in
// `symbols`: its tile's two colours and what's drawn on the card.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const apps = fileURLToPath(new URL('../apps/', import.meta.url));
const CREAM = '#fffaf0';

const icon = (name, top, bottom, art) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">
  <!-- ${name}'s icon, written by scripts/make-family-icons.mjs: change it there. -->
  <defs>
    <filter id="lift" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="10" stdDeviation="14" flood-color="#000" flood-opacity="0.25"/></filter>
    <filter id="obj" x="-30%" y="-30%" width="160%" height="160%"><feDropShadow dx="0" dy="14" stdDeviation="16" flood-color="#000" flood-opacity="0.28"/></filter>
    <linearGradient id="tile" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${bottom}"/></linearGradient>
  </defs>
  <rect x="100" y="100" width="824" height="824" rx="185" fill="url(#tile)" filter="url(#lift)"/>
  <g filter="url(#obj)">
${art(bottom)}
  </g>
</svg>
`;

// The card's side: its own shape stepped back along DEPTH, the cream shaded with the tile's dark
// colour at 30% (in steps, so the side is solid from front to back).
const fillOf = (colour, opacity = 1) => `fill="${colour}"${opacity < 1 ? ` opacity="${opacity}"` : ''}`;
const shaded = (shape, d) => `${shape(CREAM)}${shape(d, 0.3)}`;
const DEPTH = [30, 6];
const STEPS = 6;
const thickness = (shape, d) => Array.from({ length: STEPS }, (_, i) => STEPS - i)
  .map((k) => `<g transform="translate(${(DEPTH[0] * k) / STEPS} ${(DEPTH[1] * k) / STEPS})">${shaded(shape, d)}</g>`).join('');
// The card turned about its upright axis (the user's choice: turned in depth, showing its side, not
// tilted in the picture's plane): an oblique view, its face narrowed and its right edge rising,
// turned about the tile's centre.
const TURN = -0.16;
const turn = (markup) => `<g transform="matrix(0.84 ${TURN} 0 1 ${(512 * 0.16).toFixed(2)} ${(-512 * TURN).toFixed(2)})">${markup}</g>`;
const turned = (shape) => (c, o) => turn(shape(c, o));

const card = (c, o) => `<rect x="292" y="252" width="440" height="520" rx="40" ${fillOf(c, o)}/>`;
const line = (d, x, y, w) => `<rect x="${x}" y="${y}" width="${w}" height="40" rx="20" fill="${d}"/>`;

// Each app's tile (top and bottom of its gradient, the bottom also its symbol's colour) and symbol,
// drawn on the card as it faces us (x 292–732, y 252–772).
const symbols = {
  // A window holding tabs.
  smartdesktop: ['#4a4e69', '#2b2d42', (d) => `
    <rect x="352" y="362" width="320" height="300" rx="28" fill="none" stroke="${d}" stroke-width="24"/>
    <path d="M352 436 H672" stroke="${d}" stroke-width="24"/>
    <circle cx="392" cy="400" r="12" fill="${d}"/><circle cx="428" cy="400" r="12" fill="${d}"/>
    <rect x="470" y="386" width="100" height="28" rx="14" fill="${d}"/>
    ${line(d, 392, 488, 200)}${line(d, 392, 560, 140)}`],
  // Lines of text.
  smartdoc: ['#4f8cf7', '#2a62d6', (d) => `${line(d, 362, 382, 300)}${line(d, 362, 462, 230)}${line(d, 362, 542, 300)}${line(d, 362, 622, 170)}`],
  // Three linked parts.
  smartspec: ['#26b5c9', '#0e7c96', (d) => `
    <g fill="none" stroke="${d}" stroke-width="22" stroke-linejoin="round">
      <rect x="352" y="362" width="120" height="90" rx="18"/>
      <rect x="552" y="362" width="120" height="90" rx="18"/>
      <rect x="452" y="572" width="120" height="90" rx="18"/>
      <path d="M472 407 H552"/>
      <path d="M412 452 V617 H452"/>
    </g>`],
  // Columns of cards.
  smartplan: ['#40c472', '#1a8f45', (d) => `
    <rect x="352" y="352" width="92" height="320" rx="20" fill="${d}" opacity="0.3"/>
    <rect x="466" y="352" width="92" height="240" rx="20" fill="${d}" opacity="0.3"/>
    <rect x="580" y="352" width="92" height="160" rx="20" fill="${d}" opacity="0.3"/>
    <g fill="${d}">
      <rect x="364" y="366" width="68" height="56" rx="12"/><rect x="364" y="434" width="68" height="56" rx="12"/><rect x="364" y="502" width="68" height="56" rx="12"/>
      <rect x="478" y="366" width="68" height="56" rx="12"/><rect x="478" y="434" width="68" height="56" rx="12"/>
      <rect x="592" y="366" width="68" height="56" rx="12"/>
    </g>`],
  // A question.
  smartprep: ['#9b72f6', '#6b3fd9', (d) => `
    <path d="M444 440 Q444 360 512 360 Q580 360 580 428 Q580 474 540 494 Q512 508 512 552 V566" fill="none" stroke="${d}" stroke-width="48" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="512" cy="652" r="30" fill="${d}"/>`],
  // A waveform.
  smartstudio: ['#f6735f', '#d63c2a', (d) => `
    <g fill="${d}">${[80, 150, 230, 300, 190, 260, 120, 70].map((h, i) => `<rect x="${350 + i * 42}" y="${512 - h / 2}" width="24" height="${h}" rx="12"/>`).join('')}</g>`],
  // Play, with a spark: its ads move.
  smartad: ['#f9b233', '#de7800', (d) => `
    <path d="M440 400 L600 512 L440 624 Z" fill="${d}" stroke="${d}" stroke-width="40" stroke-linejoin="round"/>
    <path d="M640 330 Q646 366 676 372 Q646 378 640 414 Q634 378 604 372 Q634 366 640 330 Z" fill="${d}"/>`],
};

for (const [name, [top, bottom, art]] of Object.entries(symbols)) {
  const file = path.join(apps, name, 'packages/app/resources/icon.svg');
  writeFileSync(file, icon(name, top, bottom, (d) => `
    ${thickness(turned(card), d)}
    ${turn(`${card(CREAM)}${art(d)}`)}`));
  console.log(`Wrote ${path.relative(process.cwd(), file)}`);
}
