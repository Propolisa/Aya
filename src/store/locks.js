// Lockfiles, as a package lock (docs/revisions.md): a process that must not change under it (a Recording, an export, a
// trial) keeps every linked datablock it resolved, by library:collection/id, with the revision and content hash it used.
// Running it again resolves through the lock, so it plays the same whatever its libraries did since.
import { z } from 'zod';
import { defineLibrary, linkRevisions, openLibrary, valuesOf } from '../core/library.js';
import { hashOf } from './store.js';

export const Lock = z.record(z.string(), z.object({ version: z.number().int().positive().optional(), hash: z.string() }))
  .meta({ description: 'Each linked datablock it resolved (library:collection/id), with the revision and content hash it used' });

const keyOf = (library, collection, id) => `${library}:${collection}/${id}`;
// (a library's name may hold colons, as project:<name> does: it ends at the last one before the collection)
const split = (key) => { const at = key.lastIndexOf(':', key.indexOf('/')), path = key.slice(at + 1), slash = path.indexOf('/'); return [key.slice(0, at), path.slice(0, slash), path.slice(slash + 1)]; };

// a project's links (stored, or resolved with their link) as a lock: { lock, values }, values the content of each
// hash, to keep where the lock is read back
export function lockOf(data) {
  const lock = {}, values = new Map();
  for (const [collection, blocks] of Object.entries(data)) for (const block of Object.values(blocks ?? {})) {
    const link = block?.link, key = link && keyOf(link.library, collection, link.id), held = key && !lock[key] && valuesOf(collection, block);
    if (!held) continue;
    const hash = hashOf(held), version = linkRevisions(collection, link)?.current?.n;
    lock[key] = { ...(version && { version }), hash };
    values.set(hash, held);
  }
  return { lock, values };
}

// The libraries a lock names, each giving the datablocks it locks as it locked them: read(hash) gives a content (null
// when none is kept). The keys whose content was not found, which resolve as their library has them now.
export async function resolveThrough(lock, read) {
  const held = new Map(), missing = [];
  for (const [key, { hash }] of Object.entries(lock)) {
    const [library, collection, id] = split(key), values = await read(hash);
    if (values) (held.get(library) ?? held.set(library, new Map()).get(library)).set(`${collection}/${id}`, values); else missing.push(key);
  }
  for (const [name, blocks] of held) {
    const library = await openLibrary(name).catch((e) => { console.warn(`Recording's lock on ${name} could not open (${e.message}): replaying with today's`); missing.push(...[...blocks.keys()].map((path) => `${name}:${path}`)); return null; }), locked = (collection, id) => blocks.get(`${collection}/${id}`);
    if (library) defineLibrary({ ...library, block: (c, id) => locked(c, id) ?? library.block(c, id), revisions: library.revisions && { ...library.revisions, at: (c, id, v) => locked(c, id) ?? library.revisions.at(c, id, v) } });
  }
  return missing;
}
