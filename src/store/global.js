// Global on the dev server (server/project.js, the project named global): read when a project opens, each write sent at
// once (the newest of a datablock's writes when several wait), and each change another window or script makes taken
// as it is made, from the project server's aya:block events.
import { GLOBAL, openGlobal, receivedGlobal, refreshGlobal } from '../core/global.js';
import { lazyPaths, types } from '../core/doc.js';
import { pathOf, projectOf, splitPath } from './store.js';
import { backend } from './backend.js';
import { devServerBackend } from './dev-server-backend.js';
import { createRevisions, libraryRevisions } from './revisions.js';
import { lockOf } from './locks.js';
import { uid } from '../core/uid.js';

const WINDOW = uid(), waiting = new Map();
let store = null, revisions = null, sent = Promise.resolve(), warn = () => {}, author = () => '';

// each write a revision of its datablock, as a project's saves are (saving.js)
const revise = (path, block) => (types.get(splitPath(path)[0])?.history === false ? null : revisions.append(path, block, { time: Date.now(), author: author() }));
function send(path) {
  sent = sent.then(async () => {
    if (!waiting.has(path)) return;
    const edited = waiting.get(path); waiting.delete(path);
    // (one read without its lazy fields takes them from the server's before it is written)
    const block = edited?.$lazy ? withLazy(edited, await store.whole(path)) : edited;
    await (block ? store.write(path, block) : store.remove(path));
    await revise(path, block);
  }).catch((e) => warn(`Global not written: ${e.message}`));
}
const withLazy = ({ $lazy, ...block }, whole) => { for (const path of $lazy) { const keys = path.split('.'), last = keys.pop(), at = keys.reduce((v, k) => (v[k] = { ...v[k] }), block); at[last] = keys.reduce((v, k) => v?.[k], whole)?.[last]; } return block; };
const keep = (collection, id, block) => { const path = pathOf(collection, id); if (!waiting.has(path)) send(path); waiting.set(path, block); };

function listen(hot) {
  hot?.on('aya:block', ({ project, collection, id, block, from }) => { if (project === GLOBAL && from !== WINDOW) receivedGlobal(collection, id, block); });
}

// Global read where the backend keeps it (backend.js; the dev server at base when given) as the library global, its
// revisions in its own revisions area; false when it cannot be read (reviews then stay in the project). author(): who
// its writes are by.
export async function loadGlobal({ hot, base, warn: onWarn, author: by } = {}) {
  warn = onWarn ?? warn; author = by ?? author;
  if (!store) listen(hot);
  try {
    store = await (base === undefined ? backend() : devServerBackend({ base, hot })).store(GLOBAL, { window: WINDOW, lazy: lazyPaths() });
    revisions = createRevisions(store.revisions);
    openGlobal(projectOf(await store.scan()), keep, { revisions: libraryRevisions(revisions, refreshGlobal), whole: (c, id) => store.whole(pathOf(c, id)) });
    return true;
  } catch (e) { warn(`Global not read: ${e.message}`); return false; }
}
// a project's links as a lock (locks.js), the content each names kept in Global's revisions, so the lock reads back
// wherever Global is
export function keepLock(data) {
  const { lock, values } = lockOf(data);
  if (revisions) for (const block of values.values()) sent = sent.then(() => revisions.blobs.put(block)).catch((e) => warn(`a lock's content not kept: ${e.message}`));
  return lock;
}
export const globalRevisions = () => revisions;
// when each of a Global collection's datablocks was last written ({ id: ms })
export const globalTimes = async (collection) => (await store?.times?.(collection)) ?? {};
// settles once every write so far has reached the dev server
export const globalWritten = () => sent;
