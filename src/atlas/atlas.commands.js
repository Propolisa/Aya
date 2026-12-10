// The Atlas's commands: select every clip on the map, label clips as an action and choose what the map shows (the
// cursor, placed with the pointer, is view.js's).
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { types } from '@/core/doc.js';
import { defineTopic } from '@/core/help.js';
import { picked, select } from '@/motions/selection.js';
import { Clips, clipsOf } from '@/motions/clip-keys.js';
import { ui } from '@/ui/registry.js';
import { atlas, display, clipKeys, loadMap, loadModelMap } from './atlas.js';

defineTopic({ name: 'atlas', describe: 'The Atlas editor: every clip as points in the latent space of actions, actions drawn as regions, coverage of an action over its measured axes',
  doc: "It shows the PCA map of the export or a pipeline's model (atlas.map), three latent components on its axes (atlas.display), navigated as Blender's 3D View (atlas.view_*). Selecting in it selects the same clips as the Library, with the toolbar's tools (atlas.tool) or B, C and Ctrl right-drag. atlas.label names the selection as an action. The cursor (Shift right-click, or the Cursor tool) blends the sequences nearest it in the 3D Viewport." });

const ALL = { select: clipKeys, deselect: () => [], invert: () => clipKeys().filter((k) => !picked.value.has(k)) };
defineCommand({ name: 'atlas.select_all', label: 'Select All', describe: 'Select every clip on the Atlas, none, or invert the selection', effect: 'view',
  input: z.object({ action: z.enum(['select', 'deselect', 'invert']).default('select') }), run: (_, { action }) => select(ALL[action]()) });

defineCommand({ name: 'atlas.label', label: 'Label as Action', describe: 'Name clips as an action, which becomes the active one', effect: 'edit',
  input: z.object({ name: z.string().regex(/^[\w-]+$/).meta({ description: 'The action\'s id, letters, digits, _ and -' }), clips: Clips }),
  run: (ctx, { name, clips }) => {
    const keys = clipsOf(ctx, clips);
    ctx.doc.set(['actions', name], types.get('actions').schema.parse({ id: name, name, clips: keys }));
    ui.active.actions = name;
    return `actions["${name}"]`;
  } });

const Component = z.number().int().min(-1).meta({ description: 'A latent component, from 0; -1 for none' });
defineCommand({ name: 'atlas.display', label: 'Atlas Display', describe: 'Choose how the Atlas shows clips: coloured by source or style, as atoms or one point per clip, every atom or only the gait cycles or moves, with or without the actions, and the latent component on each axis', effect: 'view',
  input: z.object({ colour: z.enum(['source', 'style']).optional(), points: z.enum(['atoms', 'clips']).optional(), atoms: z.enum(['all', 'cycles', 'moves']).optional(), actions: z.boolean().optional(),
    axes: z.tuple([Component, Component, Component]).optional().meta({ description: 'The components on the x, y and z axes; z -1 shows a flat map' }) }),
  run: (_, input) => {
    const dims = atlas.value?.dims ?? 0;
    if (input.axes?.some((c, k) => c >= dims || (k < 2 && c < 0))) throw new CommandError(`the map's components are 0 to ${dims - 1}; x and y each need one`);
    Object.assign(display, Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined)));
  } });

defineCommand({ name: 'atlas.map', label: 'Show Map', describe: "Show the PCA map of today's export, or a pipeline's model: its atoms at their latent points", effect: 'view',
  input: z.object({ source: z.string().default('pca').meta({ description: 'pca, or the id of a pipeline whose model is built' }) }),
  run: async (_, { source }) => { try { await (source === 'pca' ? loadMap() : loadModelMap(source)); } catch (e) { throw new CommandError(e.message); } } });
