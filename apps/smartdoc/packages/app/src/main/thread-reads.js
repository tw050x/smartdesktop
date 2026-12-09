// How many of each card's AI replies the user has read, kept on this Mac (`thread-reads.json` in the
// app's data), so a card says Unread across restarts (the user's choice, 2026-12-09: a good
// experience starts with knowing what's new). Keyed by the card's thread key
// (`<document id>/<thread>`), the count of the AI's messages seen. Not in the page's own storage:
// in SmartDesktop's windows its address, and so its storage, changes each launch.
//
// A card never opened that has a reply has it unread. The first time this file is made, every
// thread already there counts as read (`fresh`), so replies from before it was kept aren't all news.

import fs from 'node:fs';
import path from 'node:path';

export function createThreadReads(folder, { delay = 300 } = {}) {
  const file = path.join(folder, 'thread-reads.json');
  let counts = null;
  let fresh = false;
  let timer = null;

  function load() {
    if (counts) return counts;
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      counts = saved && typeof saved === 'object' && !Array.isArray(saved) ? saved : {};
    } catch {
      counts = {};
      fresh = !fs.existsSync(file);
    }
    return counts;
  }

  function save() {
    clearTimeout(timer);
    timer = setTimeout(flush, delay);
  }

  function flush() {
    clearTimeout(timer);
    timer = null;
    if (!counts) return;
    fs.mkdirSync(folder, { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(counts));
    fs.renameSync(temp, file);
  }

  return {
    // What's been read of these threads, by key; `counts` the AI messages each has now, for a
    // file made only now to take as read.
    get(keys = [], now = {}) {
      load();
      if (fresh) {
        for (const [key, count] of Object.entries(now)) if (Number.isInteger(count) && count > 0) counts[key] = count;
        fresh = false;
        save();
      }
      return Object.fromEntries(keys.filter((key) => key in counts).map((key) => [key, counts[key]]));
    },
    // The user has read this thread up to `count` AI messages (never fewer than before).
    set(key, count) {
      if (typeof key !== 'string' || !Number.isInteger(count) || count < 0) return;
      load();
      if ((counts[key] ?? -1) >= count) return;
      counts[key] = count;
      save();
    },
    flush,
  };
}
