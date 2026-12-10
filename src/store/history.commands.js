// Revisions (docs/revisions.md) for a person, a script and the assistant: a datablock's history listed, two revisions
// compared, one restored or named; a link's lock moved; a fork made from any revision.
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { defineTopic } from '@/core/help.js';
import { types } from '@/core/doc.js';
import { Version, changesOf, conflictsAt, libraries, resolve, unusedAt } from '@/core/library.js';
import { cycleText, cycleThrough, usesOf } from '@/core/cycles.js';
import { formatPath, freeName, parsePath } from '@/core/paths.js';
import { graphChanges } from '@/nodes/graph-diff.js';
import { saving } from '@/aya.js';
import { globalRevisions } from './global.js';
import { revisionAt, tagsOf } from './revisions.js';
import { applyChanges } from '@/core/library.js';

defineTopic({ name: 'revisions', describe: 'Every saved change to a datablock is a revision; links follow the latest or lock one; forks remember their parent',
  doc: 'history.list lists a datablock\'s revisions (number, time, author, tags), history.compare compares two (values, and for a Character or Group its nodes and wires), history.restore brings one back as a new revision, history.tag names one. A link ({ link: { library, id, version } }) without a version follows its library\'s latest; one linked from another author\'s library locks to the revision it was linked at, and data.link_update moves it (to the latest, a version, or null to follow). data.fork makes a new datablock from any revision, its forkedFrom naming its parent; history.compare with from "parent" compares them. A datablock linked to Global has Global\'s history.' });

const Path = z.string().meta({ description: 'The datablock, e.g. groups["arm"]' });
const Side = z.union([Version, z.enum(['current', 'parent'])]);
const fail = (message) => { throw new CommandError(message); };
const keysOf = (path) => parsePath(path).slice(0, 2);
const blockAt = (doc, [collection, id]) => doc.get([collection, id]) ?? fail(`no ${formatPath([collection, id])}`);

// where a datablock's history is kept: one linked to a writable library (Global) has its library's, else its own
function historyOf(doc, [collection, id]) {
  const link = doc.stored[collection]?.[id]?.link;
  const { revisions, path } = libraries.get(link?.library)?.write ? { revisions: globalRevisions(), path: `${collection}/${link.id}` } : { revisions: saving.revisions(), path: `${collection}/${id}` };
  return { revisions: revisions ?? fail('the project is kept nowhere that keeps revisions'), path };
}
// a revision's content as readers see it: a link resolved, defaults filled
const readable = (collection, id, block) => block && (block.link ? resolve(types.get(collection), { id, ...block }) : types.get(collection)?.schema.safeParse({ id, name: id, ...block }).data ?? block);
const latestOf = async (doc, keys) => { const { revisions, path } = historyOf(doc, keys); return (await revisions.log(path)).revisions.at(-1); };
async function revisionOf(doc, keys, version) {
  const { revisions, path } = historyOf(doc, keys), found = await revisions.at(path, version);
  return found ?? fail(`${formatPath(keys)} has no revision ${version ?? 'saved yet'}`);
}
// one side of a comparison: a revision's values, the current ones, or the parent's it was forked from
async function sideOf(doc, keys, side) {
  if (side === 'current') return { label: 'current', block: blockAt(doc, keys) };
  if (side === 'parent') {
    const from = blockAt(doc, keys).forkedFrom ?? fail(`${formatPath(keys)} is no fork`), parent = from.id.split('/');
    const { revision, block } = await revisionOf(doc, parent, from.version);
    return { label: `${from.id} revision ${revision.n}`, block: readable(...parent, block) };
  }
  const { revision, block } = await revisionOf(doc, keys, side);
  return { label: `revision ${revision.n}`, block: readable(...keys, block), revision };
}

defineCommand({ name: 'history.list', label: 'History', describe: 'List a datablock\'s revisions, newest first: number, time, author, tags', effect: 'read',
  input: z.object({ path: Path }),
  run: async ({ doc }, { path }) => {
    const keys = keysOf(path), { revisions, path: at } = historyOf(doc, keys), log = await revisions.log(at);
    return { forkedFrom: blockAt(doc, keys).forkedFrom, revisions: [...log.revisions].reverse().map((r) => ({ ...r, tags: tagsOf(log, r.n) })) };
  } });

defineCommand({ name: 'history.compare', label: 'Compare Revisions', describe: 'What differs between two revisions of a datablock: values, and for a Character or Group its nodes and wires', effect: 'read',
  doc: 'from and to: a revision number, a tag, current (as it is now) or parent (the revision it was forked from). From the latest revision to current when left out.',
  input: z.object({ path: Path, from: Side.optional(), to: Side.default('current') }),
  run: async ({ doc }, { path, from, to }) => {
    const keys = keysOf(path), a = await sideOf(doc, keys, from ?? (await latestOf(doc, keys) ? undefined : 'parent')), b = await sideOf(doc, keys, to);
    const plain = ({ id, name, link, forkedFrom, ...values } = {}) => values;
    return { from: a.label, to: b.label, values: changesOf(plain(a.block), plain(b.block)), graph: graphChanges(...keys, a.block, b.block, doc.data) };
  } });

defineCommand({ name: 'history.restore', label: 'Restore Revision', describe: 'Bring back a revision of a datablock: saved at once as a new revision, so it can be undone too', effect: 'edit',
  input: z.object({ path: Path, version: Version }),
  run: async ({ doc }, { path, version }) => {
    const keys = keysOf(path), [collection, id] = keys, { revision, block } = await revisionOf(doc, keys, version), link = doc.stored[collection]?.[id]?.link;
    if (!block) fail(`revision ${revision.n} of ${path} is its deletion`);
    if (libraries.get(link?.library)?.write) doc.setIn(link.library, [collection, link.id], block);
    else doc.set(keys, block.link ? { id, link: block.link, override: block.override ?? {} } : readable(collection, id, block));
    doc.commit(`history.restore ${JSON.stringify({ path, version })}`);
    await saving.saveOnly([`${collection}/${id}`], { [`${collection}/${id}`]: revision.n });
    return `${path} is revision ${revision.n} again`;
  } });

defineCommand({ name: 'history.tag', label: 'Name Revision', describe: 'Name a revision of a datablock, such as v2 or shipped; a name points at one revision', effect: 'edit',
  doc: 'One undoable step. version null lets the name go. A link may lock to the name (data.link_update version).',
  input: z.object({ path: Path, name: z.string().min(1).regex(/^\D/, 'a name starts with no digit'), version: Version.nullable().optional().meta({ description: 'The revision; the latest when left out, null to let the name go' }) }),
  run: async ({ doc }, { path, name, version }) => {
    const keys = keysOf(path), { revisions, path: at } = historyOf(doc, keys), log = await revisions.log(at);
    const r = version === null ? null : revisionAt(log, version) ?? fail(version === undefined ? `${path} has no revision yet: save it first` : `${path} has no revision ${version}`);
    const set = (n) => revisions.tag(at, name, n).catch((e) => console.warn(`${path} ${name}: ${e.message}`));
    doc.setOutside(log.tags[name] ?? null, r?.n ?? null, set);
    doc.commit(`history.tag ${JSON.stringify({ path, name, version })}`);
    await revisions.log(at);
    return r ? `${name} is revision ${r.n}` : `${name} let go`;
  } });

// A link locked to a revision (or following: version undefined), checked first: it must not close a cycle
function relink(doc, keys, link, values) {
  const [collection, id] = keys, at = `${collection}/${id}`, data = { ...doc.data, [collection]: { ...doc.data[collection], [id]: values } };
  const cycle = cycleThrough(at, (p) => usesOf(data, p));
  if (cycle) fail(`${cycleText(cycle)}: that revision would use itself`);
  const { override = {} } = doc.stored[collection][id];
  doc.set(keys, { id, link, override });
}

defineCommand({ name: 'data.link_update', label: 'Update Link', describe: 'Move a linked datablock\'s lock to its library\'s latest revision, to another, or let it follow the latest', effect: 'edit',
  doc: 'One undoable step. version: a number or tag; the latest when left out; null to follow. Its overrides stay: one that no longer applies is kept and reported as a conflict.',
  input: z.object({ path: Path, version: Version.nullable().optional() }),
  run: async ({ doc }, { path, version }) => {
    const keys = keysOf(path), [collection] = keys, { link } = doc.stored[collection]?.[keys[1]] ?? {};
    if (!link) fail(`${path} is not linked`);
    const library = libraries.get(link.library), revision = await library?.revisions?.load(collection, link.id, version ?? undefined);
    if (!revision) fail(`${link.library} keeps no revision${version ? ` ${version}` : 's'} of ${collection}["${link.id}"]`);
    const { version: _, ...follow } = link, next = version === null ? follow : { ...link, version: revision.n };
    relink(doc, keys, next, library.revisions.at(collection, link.id, next.version) ?? library.block(collection, link.id));
    doc.commit(`data.link_update ${JSON.stringify({ path, version })}`);
    const conflicts = [...conflictsAt(doc.data, keys), ...Object.keys(unusedAt(doc.data, keys)).map((p) => `${p} is kept unused`)];
    return `${path} ${next.version ? `locked to revision ${next.version}` : 'follows the latest'}${conflicts.length ? `; conflicts: ${conflicts.join('; ')}` : ''}`;
  } });

defineCommand({ name: 'data.fork', label: 'Fork', describe: 'A new datablock from any revision of one, remembering its parent (forkedFrom) to compare with', effect: 'edit',
  input: z.object({ path: Path, version: Version.optional().meta({ description: 'The revision; as it is now when left out' }),
    id: z.string().regex(/^[\w-][\w.-]*$/).optional().meta({ description: 'The fork\'s id; the parent\'s with -fork when left out' }) }),
  run: async ({ doc }, { path, version, id }) => {
    const keys = keysOf(path), [collection, from] = keys;
    const source = version === undefined ? { revision: await latestOf(doc, keys), block: blockAt(doc, keys) } : await sideOf(doc, keys, version);
    const to = id ?? freeName(Object.keys(doc.data[collection] ?? {}), `${from}-fork`);
    if (doc.get([collection, to])) fail(`${collection}["${to}"] exists`);
    const { link, forkedFrom, ...values } = source.block;
    doc.set([collection, to], { ...values, id: to, name: to, forkedFrom: { id: `${collection}/${from}`, ...(source.revision && { version: source.revision.n }) } });
    doc.commit(`data.fork ${JSON.stringify({ path, version, id })}`);
    return formatPath([collection, to]);
  } });

// ---- suggest and merge: a fork offers its changes to its parent, whose owner merges them whole or change by change
const plain = ({ id, name, link, forkedFrom, ...values } = {}) => values;

defineCommand({ name: 'data.suggest', label: 'Suggest Changes', describe: "Offer a fork's changes to the datablock it was forked from, for its owner to merge whole or change by change", effect: 'edit',
  doc: "The changes are those from the parent's revision it was forked at to the fork as it is now; history.suggestions lists them on the parent, history.merge takes them in.",
  input: z.object({ path: Path, note: z.string().default('').meta({ description: 'What the changes are for' }) }),
  run: async ({ doc }, { path, note }) => {
    const keys = keysOf(path), fork = blockAt(doc, keys), from = fork.forkedFrom ?? fail(`${path} is no fork: data.fork makes one`);
    const parent = from.id.split('/'), base = await sideOf(doc, keys, 'parent'), changes = changesOf(plain(base.block), plain(fork));
    if (!changes.length) fail(`${path} has no changes from ${base.label}`);
    const { revisions, path: at } = historyOf(doc, parent), version = (await latestOf(doc, keys))?.n, id = `${keys.join('/')}@${Date.now()}`;
    await revisions.suggest(at, id, () => ({ id, from: keys.join('/'), version, base: from.version, time: Date.now(), author: doc.data.settings?.project?.author ?? '', note, changes, merged: [] }));
    return `${changes.length} changes suggested to ${formatPath(parent)}`;
  } });

defineCommand({ name: 'history.suggestions', label: 'Suggestions', describe: "The changes a datablock's forks suggest to it, newest first, each with what it does to its nodes and wires", effect: 'read',
  input: z.object({ path: Path }),
  run: async ({ doc }, { path }) => {
    const keys = keysOf(path), { revisions, path: at } = historyOf(doc, keys), now = blockAt(doc, keys);
    return (await revisions.suggestions(at)).reverse().map((s) => ({ ...s, graph: graphChanges(...keys, now, applyChanges(now, s.changes.filter((c) => !s.merged.includes(c.path)), () => {}), doc.data) }));
  } });

defineCommand({ name: 'history.merge', label: 'Merge Suggestion', describe: "Take in a suggestion's changes, all or some, as one undoable step", effect: 'edit',
  doc: 'changes: their paths, as history.suggestions lists them; all not merged yet when left out. A change whose value was changed here too since, or whose item is gone, is kept out and reported as a conflict. On a linked datablock the changes are overrides; adding or removing its items needs a local copy.',
  input: z.object({ path: Path, suggestion: z.string(), changes: z.array(z.string()).optional() }),
  run: async ({ doc }, { path, suggestion, changes }) => {
    const keys = keysOf(path), { revisions, path: at } = historyOf(doc, keys), s = (await revisions.suggestions(at)).find((x) => x.id === suggestion) ?? fail(`no suggestion ${suggestion} on ${path}`);
    const chosen = s.changes.filter((c) => !s.merged.includes(c.path) && (!changes || changes.includes(c.path)));
    if (!chosen.length) fail('nothing left to merge');
    const conflicts = [], merged = applyChanges(blockAt(doc, keys), chosen, (c) => conflicts.push(c));
    const taken = chosen.filter((c) => !conflicts.some((x) => x.startsWith(c.path)));
    doc.set(keys, merged);
    const set = (paths) => revisions.suggest(at, suggestion, (was) => ({ ...was, merged: paths })).catch((e) => console.warn(`${path}: ${e.message}`));
    doc.setOutside(s.merged, [...s.merged, ...taken.map((c) => c.path)], set);
    doc.commit(`history.merge ${JSON.stringify({ path, suggestion, changes })}`);
    await revisions.suggestions(at);
    return `${taken.length} changes merged${conflicts.length ? `; conflicts: ${conflicts.join('; ')}` : ''}`;
  } });
