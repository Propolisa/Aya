// The Graph Editor's box of selected keys: a drag on either end scales the keys in time about the other (graph-keys.js
// stretchKeys), R rippling the keys beyond it.
import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { defineKeymap } from '@/ui/registry.js';
import { keyBox, stretchKeys } from './graph-keys.js';

defineCommand({
  name: 'graph.keys_stretch', label: 'Stretch Keys', effect: 'view', poll: () => !!keyBox.value,
  describe: 'Drag an end of the box of selected keys to scale them in time about its other end; R ripples the keys beyond it',
  input: z.object({ side: z.enum(['from', 'to']).optional() }),
  run: () => {},
  invoke: (_, input, event) => stretchKeys(input.side ?? event?.target?.closest?.('[data-key-box-edge]')?.dataset.keyBoxEdge, event),
});
defineKeymap('Graph Key Box', [['LEFTMOUSE', 'graph.keys_stretch']]);
