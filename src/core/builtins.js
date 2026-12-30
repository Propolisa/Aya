// What every datablock type gets: create, link, make local, rename, remove, set and read any property by data path.
import { z } from 'zod';
import { commands, defineCommand, CommandError } from './commands.js';
import { builtIn, types, unwrap } from './doc.js';
import { Version, canOpen, libraries, linked, sameValues, valuesOf, localWithin, openLibrary, overrideReset, overrideRestore, reconciled, unusedReset, upstreamOf } from './library.js';
import { defineTopic } from './help.js';
import { formatPath, freeName, getAt, parsePath, setAt } from './paths.js';
import { freeId, refOf, usersOf } from './refs.js';
import { needsOf } from './cycles.js';
import { rewired } from './wires.js';

const typeOf = (collection) => types.get(collection) ?? (() => { throw new CommandError(`no datablock type ${collection}`); })();
// a datablock with a change applied, checked against its type's schema before anything is kept
const checked = (collection, block) => {
  const parsed = typeOf(collection).schema.safeParse(block);
  if (!parsed.success) throw new CommandError(`${collection}["${block.id}"]: ${z.prettifyError(parsed.error)}`);
  return parsed.data;
};
// the command that makes a datablock of a type: its own (pipeline.new) when it has one, else data.new
export const newCommandFor = (type) => { const own = `${type.name.toLowerCase()}.new`; return commands.has(own) ? { command: own, input: {} } : { command: 'data.new', input: { collection: type.collection } }; };
const Path = z.string().meta({ description: 'A data path, e.g. actions["mantle"].axes.height' });
// as the project names its files: letters, digits, _ and -, with dots inside and slashes between (a review's clip key)
const Id = z.string().regex(/^[\w-][\w.-]*(\/[\w-][\w.-]*)*$/).meta({ description: 'The new datablock\'s id, e.g. mantle or 100style/Aeroplane_FW.bvh' });

defineCommand({
  name: 'data.new', label: 'New Datablock', describe: 'Create a datablock in a collection', effect: 'edit',
  input: z.object({ collection: z.string(), id: Id, name: z.string().optional(), values: z.record(z.string(), z.unknown()).default({}) }),
  run: ({ doc }, { collection, id, name, values }) => {
    if (doc.get([collection, id])) throw new CommandError(`${collection}["${id}"] exists`);
    doc.set([collection, id], checked(collection, { ...values, id, name: name ?? id }));
    return `${collection}["${id}"]`;
  },
});

defineTopic({ name: 'links', describe: 'A datablock linked from a library (the presets) reads as the library has it now, but for the fields the project overrides',
  doc: "It is kept as { link: { library, id }, override: { path: value } }. data.set on it records an override; setting a field back to the library's value removes it. Overrides are values only: adding, removing or reordering items of its lists (stages, layers, rules, links in the Node Editor) fails with NeedsLocalCopy, and data.make_local_copy makes a named copy the project owns, its users pointed at it, then runs the edit on it. List changes stored by older projects still apply and reset. data.link links one, data.make_local makes it a plain copy in place. data.override_reset resets a list, a field or an unused override to its library, data.override_restore brings back a library item a list removed, data.override_clear_unused clears the overrides on what the library removed." });

// a library's datablock linked, then what it names that the project lacks and the library has, as Blender's link brings
// what a datablock uses; each as `done` lists it, a promise while a revision to lock to is read. One from another
// author's library locks to its latest revision, `version` (a number or tag) to that one, null following the latest.
function linkWith(doc, library, collection, from, id, version, done) {
  const lib = libraries.get(library), values = lib?.block(collection, from);
  if (!values) throw new CommandError(`${library} has no ${collection}["${from}"]`);
  const places = placesOf(doc, library, collection, values), names = namesOf(places);
  const place = (n) => {
    doc.set([collection, id], linked(typeOf(collection), id, { library, id: from, ...(n && { version: n }), ...(names && { names }) }));
    done.push(`${collection}["${id}"]${n ? ` locked to revision ${n}` : ''}`);
    return settled(linkPlaces(doc, library, places, done));
  };
  const own = doc.data.settings?.project?.author ?? '', locks = version !== null && lib.revisions && (version !== undefined || (lib.author && lib.author !== own));
  if (!locks) return place();
  return lib.revisions.load(collection, from, version).then((r) => {
    if (!r) throw new CommandError(`${library} keeps no revision ${version ?? ''} of ${collection}["${from}"]`);
    return place(r.n);
  });
}
// What a library's datablock names that the library has, each as [collection, id, local]: the id it reads in the project,
// its own where the project has nothing there, has it from that library already (linked, or indirectly) or holds the same
// values, as Blender keeps one library's datablocks apart from the file's own; else the id it was linked under before,
// or a free one (fire.001)
function placesOf(doc, library, collection, values) {
  const lib = libraries.get(library), from = (i) => (b) => b?.link?.library === library && b.link.id === i;
  const needed = [...new Map(needsOf(collection, values).filter(([c, i]) => lib?.block(c, i)).map(([c, i]) => [`${c}/${i}`, [c, i]])).values()];
  return needed.map(([c, i]) => {
    const at = doc.get([c, i]);
    if (!at || from(i)(at) || sameValues(types.get(c), at, lib.block(c, i))) return [c, i, i];
    return [c, i, Object.entries(doc.data[c] ?? {}).find(([, b]) => from(i)(b))?.[0] ?? freeId(doc.data, c, i)];
  });
}
// (a link's names: those its library's ids do not give, or none)
const namesOf = (places) => { const moved = places.filter(([, i, local]) => local !== i); return moved.length ? Object.fromEntries(moved.map(([c, i, local]) => [`${c}/${i}`, local])) : undefined; };
// (each the project does not hold, linked: one it reads indirectly becomes its own link, so the project lists it)
const missing = (doc, places) => places.filter(([c, , local]) => !doc.stored[c]?.[local]);
const linkPlaces = (doc, library, places, done) => missing(doc, places).map(([c, i, local]) => (doc.stored[c]?.[local] ? null : linkWith(doc, library, c, i, local, undefined, done)));
const settled = (outs) => (outs.some((o) => o?.then) ? Promise.all(outs) : null);

defineCommand({
  name: 'data.link', label: 'Link', effect: 'edit',
  describe: "Link a library's datablock into the project, as Blender links from another file: it reads as the library's, so the library's changes reach it, and edits of it are kept as overrides. What it names that the project lacks (its Clips, Groups, the scripts its layers play) is linked with it",
  doc: "One from another author's library (another project, project:<name>) locks to its latest revision, as Observable locks an import; your own follow the latest. version: a revision to lock to (a number or tag), or null to follow.",
  input: z.object({ collection: z.string(), from: z.string().meta({ description: 'Its id in the library' }), id: Id.optional().meta({ description: "Its id in the project; the library's when left out" }),
    library: z.string().default('presets').meta({ description: 'The library, e.g. presets or project:<name>' }), version: Version.nullable().optional() }),
  run: ({ doc }, input) => {
    const { collection, from, id = from, library, version } = input, done = [], commit = () => doc.commit(`data.link ${JSON.stringify(input)}`);
    if (doc.get([collection, id])) throw new CommandError(`${collection}["${id}"] exists`);
    const link = () => { const out = linkWith(doc, library, collection, from, id, version, done); return out ? out.then(() => (commit(), done.join(', '))) : done.join(', '); };
    if (libraries.has(library) || !canOpen(library)) return link();
    return openLibrary(library).then(() => { const out = link(); return typeof out === 'string' ? (commit(), out) : out; });
  },
});

defineCommand({
  name: 'data.upstream', label: 'Upstream Changes', effect: 'read',
  describe: "What a linked datablock's library changed since the link took its values in, offered as a reconciliation: the library's changes, the conflicts where they meet the link's edits, whether it reconciles on its own, and the datablocks its changes name that the project lacks, which taking them links (links)",
  input: z.object({ path: z.string().meta({ description: 'A data path in the datablock, e.g. characters["default"]' }) }),
  run: ({ doc }, { path }) => {
    const [collection, id] = parsePath(path), up = upstreamOf(typeOf(collection), doc.stored[collection]?.[id] ?? {});
    const links = up && missing(doc, placesOf(doc, doc.stored[collection][id].link.library, collection, up.next)).map(([c, , local]) => `${c}["${local}"]`);
    return up && { changes: up.changes, conflicts: up.conflicts, clean: !up.conflicts.length, links };
  },
});

defineCommand({
  name: 'data.reconcile', label: 'Take Upstream Changes', effect: 'edit',
  describe: "Take a linked datablock's library changes in, keeping the link's own edits: those the library changed too are kept unless named in theirs, which takes the library's",
  input: z.object({ path: z.string().meta({ description: 'A data path in the datablock' }),
    theirs: z.array(z.string()).default([]).meta({ description: "The conflicts' paths (data.upstream's) to resolve as the library has them" }) }),
  run: ({ doc }, { path, theirs }) => {
    const [collection, id] = parsePath(path), type = typeOf(collection), stored = doc.stored[collection]?.[id];
    if (!upstreamOf(type, stored ?? {})) throw new CommandError(`${path} has no upstream changes to take`);
    const { link, override } = reconciled(type, stored, theirs), places = placesOf(doc, link.library, collection, valuesOf(collection, { link }) ?? {}), names = namesOf(places);
    doc.set([collection, id, 'link'], names ? { ...link, names } : link); doc.set([collection, id, 'override'], override);
    // (and what its library's changes name that the project lacks, linked with them)
    settled(linkPlaces(doc, link.library, places, []))?.then(() => doc.commit(`data.reconcile ${path}`));
  },
});

defineCommand({
  name: 'data.make_local', label: 'Make Local', effect: 'edit',
  describe: "Make a linked datablock the project's own: a plain copy of what it reads now, which its library's changes no longer reach",
  input: z.object({ path: z.string().meta({ description: 'A data path in the datablock, e.g. characters["default"]' }) }),
  run: ({ doc }, { path }) => {
    const keys = parsePath(path).slice(0, 2), { link, ...block } = doc.get(keys) ?? {};
    if (!link) throw new CommandError(`${path} is not linked`);
    doc.set(keys, block);
  },
});

// a command's input with a datablock's data paths and the fields naming it renamed, as Blender remaps an ID's users
const renamed = (value, [collection, from], to) => {
  const at = formatPath([collection, from]);
  if (typeof value === 'string') return value.startsWith(at) ? formatPath([collection, to]) + value.slice(at.length) : value;
  if (Array.isArray(value)) return value.map((v) => renamed(v, [collection, from], to));
  return value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, renamed(v, [collection, from], to)])) : value;
};
const remapped = (c, input, [collection, from], to) => Object.fromEntries(Object.entries(renamed(input, [collection, from], to))
  .map(([k, v]) => [k, v === from && refOf(unwrap(c.input).shape[k]) === collection ? to : v]));
export const copyIdOf = (data, [collection, id]) => freeName(Object.keys(data[collection] ?? {}), `${id}-copy`);

defineCommand({
  name: 'data.duplicate', label: 'Duplicate', effect: 'edit',
  describe: "A copy of a datablock, the project's own (a linked one's values as it reads them); what used the original still does",
  input: z.object({ path: Path, id: Id.optional().meta({ description: "The copy's id; the original's with -copy when left out" }) }),
  run: ({ doc }, { path, id }) => {
    const [collection, from] = parsePath(path), block = doc.get([collection, from]);
    if (!block) throw new CommandError(`no ${path}`);
    const to = id ?? copyIdOf(doc.data, [collection, from]);
    if (doc.get([collection, to])) throw new CommandError(`${collection}["${to}"] exists`);
    const { link, forkedFrom, ...own } = block;
    doc.set([collection, to], { ...own, id: to, name: to });
    return formatPath([collection, to]);
  },
});
defineCommand({
  name: 'data.make_local_copy', label: 'Make Local Copy', effect: 'edit', dialog: true,
  describe: "Make a linked datablock the project's own as a named copy, as Blender's Make Local: what used it uses the copy, and the linked one stays as its library has it",
  doc: 'Adding, removing or reordering items of a linked datablock (stages, layers, rules, links in the Node Editor) needs one. then: a command to run on the copy afterwards, as one step; its input naming the linked one names the copy.',
  input: z.object({ path: z.string().meta({ description: 'A data path in the linked datablock, e.g. characters["default"]', hidden: true }),
    id: Id.optional().meta({ description: "The copy's id; the linked one's with -copy when left out" }),
    then: z.object({ command: z.string(), input: z.record(z.string(), z.unknown()).default({}) }).optional().meta({ hidden: true }) }),
  run: (ctx, { path, id, then }) => {
    const { doc, ui } = ctx, [collection, from] = parsePath(path), block = doc.get([collection, from]);
    if (!block?.link) throw new CommandError(`${formatPath([collection, from])} is not linked`);
    const to = id ?? copyIdOf(doc.data, [collection, from]);
    if (doc.get([collection, to])) throw new CommandError(`${collection}["${to}"] exists`);
    const { link, ...own } = block;
    doc.set([collection, to], { ...own, id: to, name: to });
    for (const keys of usersOf(doc.data, types, collection, from)) if (keys[1] !== to || keys[0] !== collection) doc.set(keys, to);
    if (ui?.active?.[collection] === from) ui.active[collection] = to;
    if (then) { const c = commands.get(then.command) ?? (() => { throw new CommandError(`no command ${then.command}`); })(); c.run(ctx, c.input.parse(remapped(c, then.input, [collection, from], to))); }
    return formatPath([collection, to]);
  },
});

// a command that sets a linked datablock's override as one of library.js's edits of it gives
const overrideCommand = ({ edit, nothing, ...c }) => defineCommand({ effect: 'edit', input: z.object({ path: Path }), ...c,
  run: ({ doc }, { path }) => { const e = edit(doc.data, parsePath(path)); if (!e) throw new CommandError(`${path}: ${nothing}`); doc.set(e.keys, e.value); } });

overrideCommand({ name: 'data.override_reset', label: 'Reset to Library', edit: overrideReset, nothing: 'nothing here differs from its library',
  describe: "Reset to Library everything at a data path in a linked datablock: a list's added, removed and reordered items and its items' overrides, a field, or an unused override",
  doc: 'path: a list (characters["default"].layers), a field, an unused override by its path (characters["default"].layers["Lean"].weight) or the datablock for all of it. Items the project added there are removed.',
  confirm: ({ doc }, { path }) => { const local = localWithin(doc.data, parsePath(path)); return local.length ? `Reset to Library? It removes ${local.join(', ')}, added in this project` : ''; } });
overrideCommand({ name: 'data.override_restore', label: 'Restore', edit: overrideRestore, nothing: 'its list keeps that library item',
  describe: 'Bring back a library item a linked list removed, in its library place',
  doc: 'path: the list and the item by name, e.g. characters["default"].layers["Look At"]' });
overrideCommand({ name: 'data.override_clear_unused', label: 'Clear Unused Overrides', edit: unusedReset, nothing: 'it has no unused overrides',
  describe: "Clear a linked datablock's unused overrides: those on items its library no longer has",
  doc: 'path: the datablock, e.g. characters["default"]. data.override_reset clears one by its path.' });

// a property set at its data path, the datablock checked against its type's schema
// a datablock's wires to a list item renamed `from`, renamed `to`: an `input` or `by` naming it, or one of its sockets
// ("<name>.<socket>"), as Blender remaps an ID's users
export const setPath = ({ doc }, { path, value }) => {
  const [collection, id, ...rest] = parsePath(path), block = doc.get([collection, id]) ?? builtIn(collection, id);
  if (!block) throw new CommandError(`no ${collection}["${id}"]`);
  if (!rest.length || rest[0] === 'id') throw new CommandError('set a property of the datablock, not the datablock or its id');
  const was = rest.at(-1) === 'name' && Array.isArray(getAt(block, rest.slice(0, -2))) ? getAt(block, rest) : undefined, renames = typeof was === 'string' && !!was && was !== value;
  const whole = checked(collection, renames ? rewired(setAt(block, rest, value), was, value) : setAt(block, rest, value)), link = doc.stored[collection]?.[id]?.link;
  // (within a datablock linked to a writable library, the edit is made in the library: core/doc.js)
  if (link && libraries.get(link.library)?.write && !renames) doc.set([collection, id, ...rest], getAt(whole, rest)); else doc.set([collection, id], whole);
};
const Edit = z.object({ path: Path, value: z.unknown() });

defineCommand({ name: 'data.set', label: 'Set Property', describe: 'Set any property of a datablock by its data path', effect: 'edit', input: Edit, run: setPath });

defineCommand({ name: 'data.toggle', label: 'Toggle Property', describe: "Flip a boolean property of a datablock by its data path, as Blender's wm.context_toggle", effect: 'edit',
  input: z.object({ path: Path }),
  run: (ctx, { path }) => {
    const [collection, id, ...rest] = parsePath(path), value = getAt(ctx.doc.get([collection, id]) ?? {}, rest);
    if (typeof value !== 'boolean') throw new CommandError(`${path} is not a boolean`);
    setPath(ctx, { path, value: !value });
  } });

defineCommand({ name: 'data.set_many', label: 'Set Properties', describe: 'Set several properties by their data paths, as one step', effect: 'edit',
  input: z.object({ edits: z.array(Edit).min(1) }), run: (ctx, { edits }) => edits.forEach((e) => setPath(ctx, e)) });

defineCommand({
  name: 'data.remove', label: 'Delete', describe: 'Delete a datablock', effect: 'destructive',
  input: z.object({ path: Path }),
  run: ({ doc }, { path }) => {
    const [collection, id] = parsePath(path); if (!doc.get([collection, id])) throw new CommandError(`no ${path}`);
    const { [id]: gone, ...rest } = doc.get([collection]); doc.set([collection], rest);
  },
});

defineCommand({
  name: 'data.get', describe: 'Read any value by its data path', effect: 'read',
  input: z.object({ path: Path }),
  run: ({ doc }, { path }) => doc.get(parsePath(path)),
});

defineCommand({
  name: 'data.list', describe: 'List the datablock types, or the datablocks of one collection', effect: 'read',
  input: z.object({ collection: z.string().optional() }),
  run: ({ doc }, { collection }) => (collection ? Object.values(doc.get([collection]) ?? {}).map(({ id, name }) => ({ id, name }))
    : [...types.values()].map(({ name, collection: c, describe }) => ({ type: name, collection: c, describe, schema: z.toJSONSchema(typeOf(c).schema) }))),
});

defineCommand({ name: 'ed.undo', label: 'Undo', describe: 'Undo the last change', effect: 'edit', input: z.object({}),
  poll: ({ doc }) => doc.history.length > 0, run: ({ doc }) => doc.undo() });
defineCommand({ name: 'ed.redo', label: 'Redo', describe: 'Redo the last undone change', effect: 'edit', input: z.object({}),
  poll: ({ doc }) => doc.future.length > 0, run: ({ doc }) => doc.redo() });
