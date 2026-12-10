// Revisions, as Observable keeps a notebook's history: every saved change to a datablock adds a revision (its number,
// time, author and content hash), never changed by an edit after. They live in a store's revisions area (store.js), a
// small log per datablock (logs/<collection>/<id>.json, with its tags) and each content once as a blob (blobs.js), so
// every backend keeps history the same way. docs/revisions.md.
import { createBlobs, json, parsed } from './blobs.js';
import { canOpen, libraries, openLibrary } from '../core/library.js';

export const emptyLog = () => ({ revisions: [], tags: {} });
// a log's revision a version names: a number, a tag, or the latest when none
export function revisionAt(log, version) {
  if (version === undefined || version === null) return log.revisions.at(-1);
  const n = typeof version === 'number' ? version : log.tags[version];
  return log.revisions.find((r) => r.n === n);
}
// the version a revision is known by: its tags, else its number
export const tagsOf = (log, n) => Object.entries(log.tags).filter(([, at]) => at === n).map(([name]) => name);

// A store's revisions area ({ list, read, write, remove }) as datablock histories, each path collection/id
export function createRevisions(area) {
  const blobs = createBlobs(area), logs = new Map();
  // (each datablock's steps in turn, so its log is read and written in order; different datablocks at once)
  const queues = new Map();
  const serial = (path, step) => { const next = (queues.get(path) ?? Promise.resolve()).then(step, step); queues.set(path, next); return next; };
  const nameOf = (path) => `logs/${path}.json`;
  const read = async (path) => { const log = { ...emptyLog(), ...parsed(await area.read(nameOf(path))) }; logs.set(path, log); return log; };
  const write = async (path, log) => { await area.write(nameOf(path), json(log)); logs.set(path, log); };
  return {
    // a datablock's log: { revisions: [{ n, time, author, hash, from? }], tags: { name: n } }
    log: (path) => serial(path, () => read(path)),
    // the log as last read here, without waiting (undefined before it is)
    cached: (path) => logs.get(path),
    // a saved datablock (null: deleted) added as the next revision, unless the latest has its content: { revision, added }
    // or null. from: the revision it restores, when it does
    append: (path, block, { time, author = '', from }) => serial(path, async () => {
      const log = await read(path), kept = block ? await blobs.put(block) : { hash: null, added: 0 };
      if ((log.revisions.at(-1)?.hash ?? null) === kept.hash) return null;
      const revision = { n: (log.revisions.at(-1)?.n ?? 0) + 1, time, author, hash: kept.hash, ...(from && { from }) };
      await write(path, { ...log, revisions: [...log.revisions, revision] });
      return { revision, added: kept.added };
    }),
    // a revision and its datablock: { revision, block }, null when the log has no such version
    async at(path, version) {
      const revision = revisionAt(await serial(path, () => read(path)), version);
      return revision ? { revision, block: await blobs.get(revision.hash) } : null;
    },
    // a name for a revision (version null: the name let go)
    tag: (path, name, version) => serial(path, async () => {
      const log = await read(path), { [name]: _, ...tags } = log.tags, revision = version === null ? null : revisionAt(log, version);
      if (version !== null && !revision) throw new Error(`${path} has no revision ${version}`);
      await write(path, { ...log, tags: revision ? { ...tags, [name]: revision.n } : tags });
      return revision;
    }),
    // the changes offered to a datablock from its forks (data.suggest), oldest first: [{ id, from, version, base, time,
    // author, changes: [{ path, before, after }], merged: [path] }]
    suggestions: (path) => serial(path, async () => parsed(await area.read(suggestionsOf(path)))?.suggestions ?? []),
    // a suggestion added, or one changed by id (change(s) gives it anew)
    suggest: (path, id, change) => serial(path, async () => {
      const all = parsed(await area.read(suggestionsOf(path)))?.suggestions ?? [], was = all.find((x) => x.id === id);
      const next = change(was);
      await area.write(suggestionsOf(path), json({ suggestions: was ? all.map((x) => (x === was ? next : x)) : [...all, next] }));
      return next;
    }),
    blobs,
  };
}
const suggestionsOf = (path) => `suggestions/${path}.json`;

// A library's revisions as library.js reads them, synchronously from what is read already: revision(collection, id,
// version) and at(collection, id, version) give undefined until load() reads them (asking reads them, then changed()
// tells the library to resolve again)
export function libraryRevisions(revisions, changed) {
  const values = new Map(), reading = new Map();
  let told = null;
  const tell = () => { told ??= Promise.resolve().then(() => { told = null; changed(); }); };
  const once = (key, step) => { if (!reading.has(key)) reading.set(key, step().then(tell, () => reading.delete(key))); };
  const pathOf = (collection, id) => `${collection}/${id}`;
  const keep = async (revision) => { if (revision?.hash && !values.has(revision.hash)) values.set(revision.hash, await revisions.blobs.get(revision.hash)); return revision; };
  const revision = (collection, id, version) => {
    const path = pathOf(collection, id), log = revisions.cached(path);
    if (!log) once(path, () => revisions.log(path));
    return log && revisionAt(log, version);
  };
  return {
    revision,
    at(collection, id, version) {
      const r = revision(collection, id, version);
      if (r?.hash && !values.has(r.hash)) once(r.hash, () => keep(r));
      return r && values.get(r.hash);
    },
    load: async (collection, id, version) => keep(revisionAt(await revisions.log(pathOf(collection, id)), version)),
  };
}

// the libraries a project's links name opened (stored: { collection: { id: block } }) and every revision they lock read,
// so they resolve at once when the project loads; what cannot be is left to resolve as a problem
export async function loadLinks(stored) {
  const links = Object.entries(stored).flatMap(([collection, blocks]) => Object.values(blocks ?? {}).filter((b) => b?.link).map(({ link }) => [collection, link]));
  await Promise.all([...new Set(links.map(([, l]) => l.library))].filter((name) => !libraries.has(name) && canOpen(name)).map((name) => openLibrary(name).catch(() => null)));
  await Promise.all(links.filter(([, l]) => l.version !== undefined).map(([collection, l]) => libraries.get(l.library)?.revisions?.load(collection, l.id, l.version).catch(() => null)));
}

// Two logs of one datablock as one, by revision: those either has (the same hash at the same time are one), in time
// order, numbered again from 1 (so a log one side only added to keeps its numbers); tags follow their revisions
export function mergeLogs(a, b) {
  const keyOf = (r) => `${r.time}:${r.hash}`, all = new Map();
  for (const r of [...a.revisions, ...b.revisions]) if (!all.has(keyOf(r))) all.set(keyOf(r), r);
  const revisions = [...all.values()].sort((x, y) => x.time - y.time || String(x.hash).localeCompare(String(y.hash))).map((r, i) => ({ ...r, n: i + 1 }));
  const renumbered = (log) => new Map(log.revisions.map((r) => [r.n, revisions.find((m) => keyOf(m) === keyOf(r)).n]));
  const tagsOf = (log) => { const to = renumbered(log); return Object.fromEntries(Object.entries(log.tags).map(([name, n]) => [name, to.get(n)]).filter(([, n]) => n)); };
  return { ...a, ...b, revisions, tags: { ...tagsOf(b), ...tagsOf(a) } };
}
const mergeSuggestions = (a, b) => {
  const all = new Map(a.map((s) => [s.id, s]));
  for (const s of b) { const was = all.get(s.id); all.set(s.id, was ? { ...was, merged: [...new Set([...was.merged, ...s.merged])] } : s); }
  return [...all.values()].sort((x, y) => x.time - y.time);
};

// Two stores' revisions areas made alike, as sync targets are (sync.js): the blobs one lacks copied, logs and
// suggestions merged and written where they differ. The files it wrote.
export async function syncRevisions(a, b) {
  const [la, lb] = await Promise.all([a.list(), b.list()]), names = (l) => new Set(l.map((f) => f.name)), na = names(la), nb = names(lb);
  let wrote = 0;
  const copy = async (from, to, name) => { await to.write(name, await from.read(name)); wrote++; };
  for (const name of na) if (name.startsWith('blobs/') && !nb.has(name)) await copy(a, b, name);
  for (const name of nb) if (name.startsWith('blobs/') && !na.has(name)) await copy(b, a, name);
  for (const name of new Set([...na, ...nb])) {
    const kind = name.startsWith('logs/') ? 'log' : name.startsWith('suggestions/') ? 'suggestions' : null;
    if (!kind) continue;
    const [x, y] = await Promise.all([a.read(name), b.read(name)]).then((r) => r.map(parsed));
    const one = kind === 'log' ? mergeLogs({ ...emptyLog(), ...x }, { ...emptyLog(), ...y }) : { suggestions: mergeSuggestions(x?.suggestions ?? [], y?.suggestions ?? []) };
    const text = JSON.stringify(one);
    for (const [side, held] of [[a, x], [b, y]]) if (JSON.stringify(held) !== text) { await side.write(name, json(one)); wrote++; }
  }
  return wrote;
}
