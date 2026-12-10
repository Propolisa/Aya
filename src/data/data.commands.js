// The Data workspace's commands: the owner's decisions on clips (kept in each clip's Review, so undo covers them and
// training reads them), tags, stepping through the problems, and saved views. Ratings and threads are the Motion
// Browser's (motions.rate, review.comment), on the same selection.
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { defineTopic } from '@/core/help.js';
import { Clips, clipsOf } from '@/motions/clip-keys.js';
import { reviewOf, setField } from '@/motions/review.commands.js';
import { select } from '@/motions/selection.js';
import { data, rows, problems, rowOf, openProblem } from './data.js';
import { decisionFor, acceptFor } from './decisions.js';
import { stepProblem } from './table.js';
import { PRESET_VIEWS, DataView } from './views.js';
import { obstacleIndex, labelsOf, edited } from './obstacles.js';

defineTopic({ name: 'data', describe: 'The Data workspace: every clip\'s source checks in a table, its problems ranked, decisions and tags kept per clip',
  doc: 'data.decide trims, repairs, masks joints, excludes or includes clips (the selection by default); data.accept keeps a check\'s problems as a clip\'s style; training reads both from reviews["<clip key>"].' });

const review = reviewOf;
const Range = z.tuple([z.number().int().min(0), z.number().int().min(1)]).optional().meta({ description: 'Frames kept, from and to (exclusive); a trim of one clip only' });
const Mask = z.object({ from: z.number().int().min(0), to: z.number().int().min(0), weight: z.number().min(0).max(1), bones: z.array(z.string()).optional() }).optional()
  .meta({ description: 'A mask: frames from and to (inclusive) of some bones (all when none) count this much as real data in training, 0 to 1' });
defineCommand({ name: 'data.decide', label: 'Decide', effect: 'edit',
  describe: 'Decide what of clips training keeps: trim (to frames given, else the longest stretch clear of problems), repair short problems, exclude, include, or reset to the checks\' own decision',
  input: z.object({ clips: Clips, action: z.enum(['trim', 'repair', 'mask', 'exclude', 'include', 'reset']), keep: Range, mask: Mask }),
  run: (ctx, { clips, action, keep, mask }) => {
    const keys = clipsOf(ctx, clips);
    if (keep && keys.length > 1) throw new CommandError('a trim to frames takes one clip');
    if (action === 'mask' && !mask) throw new CommandError('a mask names its frames and weight');
    let changed = 0;
    for (const key of keys) {
      const row = rowOf(key); if (!row) continue;
      const decision = decisionFor(row, review(ctx.doc, key), action, { keep, mask }) ?? undefined;
      if (action === 'reset') setField(ctx.doc, key, 'accepted', []);
      if (JSON.stringify(decision) !== JSON.stringify(review(ctx.doc, key)?.decision)) { setField(ctx.doc, key, 'decision', decision); changed++; }
    }
    return changed;
  } });
defineCommand({ name: 'data.accept', label: 'Accept as Intended Style', effect: 'edit',
  describe: 'Keep checks\' problems on clips as their intended style (every check that flags them when none are named): no longer flagged, and not repaired',
  input: z.object({ clips: Clips, checks: z.array(z.string()).optional().meta({ description: 'Check ids, such as pop or covariance' }) }),
  run: (ctx, { clips, checks }) => clipsOf(ctx, clips).forEach((key) => {
    const row = rowOf(key); if (!row) return;
    const { accepted, decision } = acceptFor(row, review(ctx.doc, key), checks);
    setField(ctx.doc, key, 'accepted', accepted);
    if (decision) setField(ctx.doc, key, 'decision', decision);
  }) });
const Edit = z.object({ index: z.number().int().min(0), type: z.enum(['box', 'wall', 'edge']).optional(), top: z.number().optional(), depth: z.number().positive().optional(),
  shift: z.number().optional().meta({ description: 'm moved along the way' }), remove: z.boolean().optional() });
defineCommand({ name: 'data.obstacles', label: 'Label Obstacles', effect: 'edit',
  describe: "Check a clip's obstacle labels: accept them as they stand, edit one (its kind, top, depth, or move it along the way; or remove it), or reset to the inferred ones",
  input: z.object({ clip: z.string(), action: z.enum(['accept', 'edit', 'reset']), edit: Edit.optional() }),
  run: (ctx, { clip, action, edit }) => {
    const inferred = obstacleIndex.value?.clips[clip]; if (!inferred) throw new CommandError(`no obstacle labels for ${clip}`);
    if (action === 'reset') return setField(ctx.doc, clip, 'obstacles', undefined);
    const list = labelsOf(inferred, review(ctx.doc, clip)).obstacles.map((o) => ({ ...o }));
    if (action === 'edit') {
      if (!edit || !list[edit.index]) throw new CommandError('an edit names an obstacle of the clip');
      if (edit.remove) list.splice(edit.index, 1); else list[edit.index] = { ...edited(list[edit.index], edit), by: 'owner' };
    }
    setField(ctx.doc, clip, 'obstacles', { list, accepted: action === 'accept' });
  } });
defineCommand({ name: 'data.tag', label: 'Tag', effect: 'edit', describe: 'Add a tag to clips, or remove it',
  input: z.object({ clips: Clips, tag: z.string().min(1), remove: z.boolean().default(false) }),
  run: (ctx, { clips, tag, remove }) => clipsOf(ctx, clips).forEach((key) => {
    const now = review(ctx.doc, key)?.tags ?? [];
    setField(ctx.doc, key, 'tags', remove ? now.filter((t) => t !== tag) : [...new Set([...now, tag])]);
  }) });

defineCommand({ name: 'data.next_problem', label: 'Next Problem', effect: 'view', describe: 'Play the next problem of the list in the player',
  input: z.object({}), poll: () => problems.value.length > 0, run: () => openProblem(stepProblem(problems.value, data.problem, 1)) });
defineCommand({ name: 'data.previous_problem', label: 'Previous Problem', effect: 'view', describe: 'Play the previous problem of the list in the player',
  input: z.object({}), poll: () => problems.value.length > 0, run: () => openProblem(stepProblem(problems.value, data.problem, -1)) });
defineCommand({ name: 'data.select_all', label: 'Select All', effect: 'view', describe: 'Select every clip the table shows, none, or invert',
  input: z.object({ action: z.enum(['select', 'deselect', 'invert']).default('select') }),
  run: (ctx, { action }) => { const shown = rows.value.map((r) => r.key), now = new Set(ctx.selection); select(action === 'select' ? shown : action === 'deselect' ? [] : shown.filter((k) => !now.has(k))); } });

const copy = (v) => JSON.parse(JSON.stringify(v)), idOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'view';
defineCommand({ name: 'data.view_save', label: 'Save View...', effect: 'edit', describe: 'Keep the clip table\'s filters and sorting as a view in the project; one of the same name is replaced',
  input: z.object({ name: z.string().min(1).meta({ description: 'Its name' }) }),
  run: ({ doc }, { name }) => { const id = idOf(name); doc.set(['dataviews', id], DataView.schema.parse({ id, name, ...copy(data.view) })); return `dataviews["${id}"]`; } });
defineCommand({ name: 'data.view_open', label: 'Open View', effect: 'view', describe: 'Show a saved view, or one that comes ready (head-flips, far-poses, knees-past-range, flagged-unrated, rated-bad)',
  input: z.object({ view: z.string() }),
  run: ({ doc }, { view }) => {
    const v = doc.get(['dataviews', view]) ?? PRESET_VIEWS.find((p) => p.id === view) ?? (() => { throw new CommandError(`no view ${view}`); })();
    data.view = copy({ filters: v.filters, sort: v.sort });
  } });
