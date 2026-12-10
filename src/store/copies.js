// How a project is copied, the same on every backend (dev-server-backend.js answers it through server/project.js,
// local-backend.js in this browser): a copy is a project of its own, a copy of an example extends it unless a clone.
import { uid } from '../core/uid.js';

export const EXAMPLE = 'example:';
// (the collections a copy of an example keeps as its own: the rest are links to the example's datablocks)
const OWN = new Set(['settings', 'recordings']);

// a project's settings for a copy: never a template, and a uid of its own so no recovery snapshot of another reaches it
export const ownSettings = ({ template, ...settings } = {}) => ({ id: 'project', name: 'project', ...settings, uid: uid() });

// a copy of a project's datablocks ({ collection: { id: block } }): of an example, linked to it as a library (its
// changes reach the copy where it has not edited them) unless a clone; its settings its own either way
export function copiedProject(blocks, { example = null, clone = false } = {}) {
  const library = example && !clone ? `project:${EXAMPLE}${example}` : null, copy = {};
  for (const [collection, own] of Object.entries(blocks))
    copy[collection] = Object.fromEntries(Object.entries(own).map(([id, block]) => [id, library && !OWN.has(collection) ? { id, link: { library, id }, override: {} } : block]));
  copy.settings = { ...copy.settings, project: ownSettings(blocks.settings?.project) };
  return copy;
}

// a name not taken, as name, name-2, name-3...
export function freeName(name, taken) {
  let free = name, n = 1;
  while (taken(free)) free = `${name}-${++n}`;
  return free;
}
