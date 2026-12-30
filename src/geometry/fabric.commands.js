// A Fabric set from a measured preset, as Blender's preset menus set a panel's values: its measured terms and their
// source, as one step. What the measurement has no term for stays as it is.
import { z } from 'zod';
import { defineCommand } from '../core/commands.js';
import { setPath } from '../core/builtins.js';
import { KES_FABRICS, KES_NAMES } from './cloth/fabrics.js';
import { kes } from './cloth/fabric-sources.js';

export const FabricPreset = z.enum(Object.keys(KES_FABRICS)).meta({ title: 'Preset', names: KES_NAMES, descriptions: Object.fromEntries(Object.entries(KES_FABRICS).map(([id, f]) => [id, f.source.reference])) });

defineCommand({
  name: 'fabric.preset', label: 'Fabric Preset', effect: 'edit',
  describe: 'Set a Fabric to a measured fabric: its stretch, bending, density, friction and thickness from published KES-F data, and the source',
  input: z.object({ fabric: z.string().meta({ ref: 'fabrics', description: 'The Fabric to set' }), preset: FabricPreset }),
  run: (ctx, { fabric, preset }) => {
    const f = KES_FABRICS[preset];
    for (const key of [...Object.keys(kes.toFabric(f.source.values)), 'source']) setPath(ctx, { path: `fabrics["${fabric}"].${key}`, value: f[key] });
  },
});
