import { randomUUID } from 'node:crypto';
import { copyFile, mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

// Resources (the user's choice, 2026-11-30): files the user gives an app (dropped on a SmartDesktop
// window, say) to steer what's made, never what's made itself: a song to sound like, a picture to
// start a clip from, a logo for an ad. Each is copied into the app's data (the user's choice: the
// original can move or go), in a folder of what it belongs to (a project's, an ad's):
//
//   <folder>/resources.json        [{ id, name, type, size, file, addedAt }], oldest first
//   <folder>/<id>.<ext>            the copy
//
// `name` is the file's own name, `type` its MIME type, from its extension (TYPES), `size` bytes.
// Ids are `r-…`, made here.

// The files a resource can be, by extension.
export const TYPES = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.flac': 'audio/flac', '.ogg': 'audio/ogg', '.opus': 'audio/opus',
  '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.aif': 'audio/aiff', '.aiff': 'audio/aiff',
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.svg': 'image/svg+xml',
};
const RESOURCE_FILE = /^r-[a-z0-9]+\.[a-z0-9]+$/;
const RESOURCE_ID = /^r-[a-z0-9]+$/;
// A file bigger than this isn't copied (a long film): 2 GB.
export const MOST = 2 * 1024 ** 3;

export const typeOf = (file) => TYPES[path.extname(String(file)).toLowerCase()] ?? null;
// Whether a resource of type `type` is one of `mimes` (`audio/*` any audio).
export const isOf = (type, mimes) => mimes.some((one) => one === type || (one.endsWith('/*') && String(type).startsWith(one.slice(0, -1))));

export function createResources(folder) {
  const listFile = path.join(folder, 'resources.json');
  async function read() {
    try {
      const list = JSON.parse(await readFile(listFile, 'utf8'));
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }
  async function write(list) {
    await mkdir(folder, { recursive: true });
    const temporary = `${listFile}.${process.pid}.tmp`;
    await writeFile(temporary, JSON.stringify(list, null, 2));
    await rename(temporary, listFile);
  }

  return {
    list: read,

    // Copies each file in (`paths`, places on this Mac), in turn; `accepts` the types allowed
    // (MIME, `audio/*`). Gives { added, refused: [{ name, why }] }.
    async add(paths, { accepts = Object.values(TYPES) } = {}) {
      const list = await read();
      const added = [];
      const refused = [];
      await mkdir(folder, { recursive: true });
      for (const place of paths) {
        const name = path.basename(String(place));
        const type = typeOf(place);
        if (!type || !isOf(type, accepts)) {
          refused.push({ name, why: 'This kind of file can’t be used here.' });
          continue;
        }
        let info;
        try {
          info = await stat(place);
        } catch {
          refused.push({ name, why: 'The file couldn’t be read.' });
          continue;
        }
        if (!info.isFile()) {
          refused.push({ name, why: 'It isn’t a file.' });
          continue;
        }
        if (info.size > MOST) {
          refused.push({ name, why: 'It’s bigger than 2 GB.' });
          continue;
        }
        const taken = new Set(list.map((one) => one.id));
        let id;
        do id = `r-${randomUUID().replace(/-/g, '').slice(0, 8)}`; while (taken.has(id));
        const file = `${id}${path.extname(name).toLowerCase()}`;
        try {
          await copyFile(place, path.join(folder, file));
        } catch {
          refused.push({ name, why: 'The file couldn’t be copied.' });
          continue;
        }
        const resource = { id, name, type, size: info.size, file, addedAt: new Date().toISOString() };
        list.push(resource);
        added.push(resource);
      }
      if (added.length) await write(list);
      return { added, refused };
    },

    async remove(id) {
      if (!RESOURCE_ID.test(String(id))) throw new Error(`No resource ${id}.`);
      const list = await read();
      const found = list.find((one) => one.id === id);
      if (!found) throw new Error(`No resource ${id}.`);
      await rm(path.join(folder, found.file), { force: true });
      await write(list.filter((one) => one.id !== id));
      return { removed: id };
    },

    // Where a resource's copy is. Only resources' file names are taken, so nothing outside the
    // folder can be asked for.
    pathOf(file) {
      if (!RESOURCE_FILE.test(String(file))) throw new Error(`Not a resource's file: ${file}`);
      return path.join(folder, file);
    },
  };
}
