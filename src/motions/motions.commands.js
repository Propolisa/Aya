import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { defineType } from '@/core/doc.js';
import { defineTopic } from '@/core/help.js';
import { KIMODO, SETS, keyOf } from './clips.js';
import { ClipKey, Clips, clipsOf } from './clip-keys.js';
import { reviewOf } from './review.commands.js';
import { library, filters, shownKeys, showSet, SORTS, GROUPS } from './library.js';
import { picked, select } from './selection.js';
import { viewing } from '@/app.js';
import { run, state } from '@/aya.js';
import { defineMenu } from '@/ui/registry.js';
import { defineSelection, keyUnder } from '@/ui/input/select.commands.js';
import { openProps } from '@/ui/dialog.js';
import { ASSET_SETS, assets, libraryPreview } from './assets.js';
import { clipEditor } from '@/clips/editor.js';
import { rereadOf } from '@/mocap/takes.js';

defineTopic({ name: 'clip', describe: 'A recorded or generated motion on the game skeleton, named by its key',
  doc: 'A clip key is set/file.bvh (generated clips are keyed by file alone); motions.find returns keys. Each clip has a category, a text prompt when generated, an analysis verdict when analysed, and a rating.' });
defineTopic({ name: 'set', describe: 'A source of clips such as 100STYLE, CMU or Dorn; motions.show opens one, motions.find searches them',
  doc: 'The sidebar lists the sets. Showing a set does not select its clips: find their keys with motions.find, then select them with motions.select.' });
defineTopic({ name: 'selection', describe: 'The clips picked in the Motions view; commands whose clips are left out act on it' });

defineType({ name: 'Action', collection: 'actions', describe: 'A named set of clips: a region of the motion space',
  doc: 'atlas.label creates one from clips or the selection. Its axes map each action axis to a quantity the analysis measures.',
  schema: z.object({ clips: z.array(z.string()).min(1), axes: z.record(z.string(), z.string()).default({}) }) });

const clipByKey = (key) => Object.values(library.value).flat().find((c) => keyOf(c) === key) ?? (() => { throw new CommandError(`no clip ${key}`); })();
const MotionSet = z.enum(['all', 'overview', ...Object.keys(ASSET_SETS), KIMODO, ...SETS]).meta({ description: "A corpus set, or all of them (the generated sets only when the filter asks for them); overview, the project's and Global's own poses and motions, or one of their sets" });

defineCommand({ name: 'motions.show', describe: 'Show a set in the Library', effect: 'view', input: z.object({ set: MotionSet }), run: (_, { set }) => showSet(set === 'all' ? '' : set) });
defineCommand({ name: 'motions.filter', describe: 'Filter, sort and group the shown clips: text, category, verdict or review state, the sort and heading, and whether All sets takes in the generated sets', effect: 'view',
  input: z.object({ q: z.string().optional(), category: z.array(z.string()).optional(), verdict: z.array(z.string()).optional(), review: z.array(z.enum(['thumbs up', 'thumbs down', 'commented', 'unrated'])).optional(),
    sort: z.enum(Object.keys(SORTS)).optional(), group: z.enum(Object.keys(GROUPS)).optional(), generated: z.boolean().optional() }),
  run: (_, f) => Object.assign(filters, f) });
const SELECT = { set: (_, keys) => keys, add: (now, keys) => [...now, ...keys], subtract: (now, keys) => now.filter((k) => !keys.includes(k)) };
defineCommand({ name: 'motions.select', describe: 'Select clips; add or subtract changes the selection instead of replacing it', effect: 'view',
  input: z.object({ clips: z.array(ClipKey), mode: z.enum(['set', 'add', 'subtract']).default('set') }), run: (ctx, { clips, mode }) => select(SELECT[mode](ctx.selection, clips)) });
const ALL = { select: shownKeys, deselect: () => [], invert: () => shownKeys().filter((k) => !picked.value.has(k)) };
defineCommand({ name: 'motions.select_all', label: 'Select All', describe: 'Select every clip shown, none, or invert the selection', effect: 'view',
  input: z.object({ action: z.enum(['select', 'deselect', 'invert']).default('select') }), run: (_, { action }) => select(ALL[action]()) });
defineSelection('motions', { selected: () => [...picked.value], select: (clips) => run('motions.select', { clips }),
  drag: (keys) => keys.map((key) => ({ type: 'clip', value: key, label: key })) });
// From the pointer (a double click) it opens the clip under it; with nothing there, it asks which.
const openUnder = (_, input, event) => { const clip = input.clip ?? keyUnder(event); return clip ? run('motions.open', { ...input, clip }).catch(() => {}) : openProps('motions.open', input, event); };
// (a project's or Global's own Clip opens to edit: in the Clip editor on screen, else in the Clips workspace)
function openAsset(clip) { libraryPreview.key = clip; return run(clipEditor.shown ? 'clip.open' : 'clip.edit', { clip }); }
defineCommand({ name: 'motions.open', describe: "Open a clip: a project's or Global's own Clip to edit in the Clip editor on screen (else in the Clips workspace), a corpus clip in the viewer at a time in seconds", effect: 'view',
  input: z.object({ clip: ClipKey, at: z.number().min(0).optional() }), run: (_, { clip, at }) => (assets.value.some((a) => a.key === clip) ? openAsset(clip) : void (viewing.value = { ...clipByKey(clip), at })), invoke: openUnder });

defineCommand({ name: 'motions.find', describe: 'Find clips by text, with their set, category, verdict and rating', effect: 'read',
  input: z.object({ q: z.string().default(''), set: MotionSet.optional(), limit: z.number().int().min(1).max(200).default(20) }),
  run: ({ doc }, { q, set, limit }) => Object.entries(library.value).filter(([s]) => !set || s === set).flatMap(([, clips]) => clips)
    .filter((c) => `${c.name} ${c.prompt ?? ''}`.toLowerCase().includes(q.toLowerCase())).slice(0, limit)
    .map((c) => ({ key: keyOf(c), name: c.name, set: c.set, category: c.category, verdict: c.verdict, rating: reviewOf(doc, keyOf(c))?.rating ?? 0 })) });

defineMenu({ id: 'MOTIONS_MT_select', label: 'Select', items: () => [
  { command: 'motions.select_all', input: { action: 'select' }, label: 'All' }, { command: 'motions.select_all', input: { action: 'deselect' }, label: 'None' },
  { command: 'motions.select_all', input: { action: 'invert' }, label: 'Invert' }, '-', 'ui.select_box', 'ui.select_circle',
] });
// (one of the project's own Clips: renamed, duplicated, forked, made local when linked, or deleted, as any datablock)
function projectClipItems([key]) {
  if (!assets.value.some((a) => a.key === key && a.scope === 'project')) return [];
  const path = `clips["${key}"]`;
  return [{ command: 'clip.name_set', input: { path }, label: 'Rename...' }, { command: 'data.duplicate', input: { path }, label: 'Duplicate' },
    { command: 'data.fork', input: { path }, label: 'Fork' }, ...(state.value.clips?.[key]?.link ? [{ command: 'data.make_local', input: { path }, label: 'Make Local' }] : []),
    { command: 'data.remove', input: { path }, label: 'Delete' }, '-'];
}
defineMenu({ id: 'MOTIONS_MT_context_menu', label: 'Clip Context Menu', items: (ctx) => [
  ...(ctx.selection.length === 1 ? [{ command: 'motions.open', input: { clip: ctx.selection[0] }, label: 'Open' }, { command: 'clip.edit', input: { clip: ctx.selection[0] } },
    ...rereadOf(ctx.selection[0]), '-', ...projectClipItems(ctx.selection)] : []),
  { menu: 'MOTIONS_MT_rate' }, { command: 'review.comment', label: 'Comment...' }, { command: 'atlas.label', label: 'Label as Action...' }, '-',
  { command: 'motions.select_all', input: { action: 'select' }, label: 'Select All' }, { command: 'motions.select_all', input: { action: 'deselect' }, label: 'Deselect All' },
  { command: 'motions.select_all', input: { action: 'invert' }, label: 'Invert' },
] });
const RATINGS = [[3, 'Great'], [2, 'Good'], [1, 'OK'], [0, 'Unrated'], [-1, 'Minor Issue'], [-2, 'Bad'], [-3, 'Unusable']];
defineMenu({ id: 'MOTIONS_MT_rate', label: 'Rate', items: () => RATINGS.map(([rating, label]) => ({ command: 'motions.rate', input: { rating }, label: `${label} (${rating})` })) });
