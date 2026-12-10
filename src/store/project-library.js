// Another project as a library (core/library.js), named project:<name>: its datablocks linked as presets are, its
// author its settings', its revisions read from its store, so a link to it locks by default (docs/revisions.md).
import { defineLibrary, defineLibrarySource, resolve } from '../core/library.js';
import { types } from '../core/doc.js';
import { projectOf } from './store.js';
import { backend } from './backend.js';
import { createRevisions, libraryRevisions } from './revisions.js';

export const PREFIX = 'project:';
export async function openProjectLibrary(name) {
  const store = await backend().store(name.slice(PREFIX.length)), blocks = projectOf(await store.scan()), settings = blocks.settings?.project ?? {};
  // (a datablock it links itself reads as its own library gives it)
  const block = (c, id) => { const b = blocks[c]?.[id]; if (!b?.link) return b; const { link, id: _, ...values } = resolve(types.get(c), { id, ...b }) ?? {}; return values; };
  const library = { name, label: settings.title || name.slice(PREFIX.length), author: settings.author ?? '', block, ids: (c) => Object.keys(blocks[c] ?? {}) };
  library.revisions = libraryRevisions(createRevisions(store.revisions), () => defineLibrary(library));
  return defineLibrary(library);
}
defineLibrarySource(PREFIX, (name) => openProjectLibrary(name));
