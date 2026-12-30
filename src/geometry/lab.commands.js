// The Cloth Lab's commands: a scene chosen (linked from the built-in ones when the project has none of it yet), and its
// clock played, paused or restarted where a 3D Viewport shows the Lab.
import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { run, state, projectLoaded } from '@/aya.js';
import { ui } from '@/ui/registry.js';
import { SCENES } from './cloth/scenes.js';
import { lab, labViews } from './lab-view.js';
import './lab.js';

defineCommand({ name: 'lab.scene_set', label: 'Lab Scene', effect: 'view', describe: 'Show a Cloth Lab scene: a fabric test or an edge case of cloth',
  doc: 'The project links the built-in scene the first time it is chosen; its parameters and Fabric edited are kept as overrides of it.',
  input: z.object({ scene: z.enum(SCENES.map((s) => s.name)).meta({ description: 'The scene, e.g. cantilever or banner' }) }),
  run: async (_, { scene }) => {
    if (!state.value.labs?.[scene]) await run('data.link', { collection: 'labs', from: scene, library: 'builtin' });
    ui.active.labs = scene;
  } });

const lead = () => labViews.values().next().value;
defineCommand({ name: 'lab.play', label: 'Play Lab', effect: 'view', describe: 'Play or pause the Cloth Lab, or play it from the start',
  input: z.object({ on: z.boolean().optional().meta({ description: 'Play (true) or pause (false); toggles when left out' }), restart: z.boolean().default(false).meta({ description: 'From its start' }) }),
  poll: () => labViews.size > 0,
  run: (_, { on, restart }) => { if (restart) lead().scrubTo(0); lead().play(on ?? (restart || !lab.playing)); } });

// a link opens a Lab scene with its parameters and plays it: #lab=curtain-chase&mesh=0.12
const linked = new URLSearchParams(location.hash.slice(1));
const scene = linked.get('lab');
// (after the module graph loads: aya.js imports this module)
if (SCENES.some((s) => s.name === scene)) setTimeout(() => projectLoaded.then(async (ok) => {
  if (!ok) return;
  await run('lab.scene_set', { scene });
  const known = SCENES.find((s) => s.name === scene).params ?? {};
  for (const [key, text] of linked) if (key in known) await run('data.set', { path: `labs["${scene}"].params.${key}`, value: Number.isNaN(+text) ? text : +text });
  while (!labViews.size) await new Promise((r) => setTimeout(r, 200));
  await run('lab.play', { restart: true });
}));
