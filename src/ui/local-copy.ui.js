// An edit that adds, removes or reorders a linked datablock's items asks for a local copy, as Blender's Make Local: a
// named copy the project owns takes the edit, and a Character playing the linked one plays the copy.
import { asks, run, state } from '@/aya.js';
import { copyIdOf } from '@/core/builtins.js';
import { libraries } from '@/core/library.js';
import { formatPath, parsePath } from '@/core/paths.js';
import { playing } from '@/playground/character.js';
import { openProps } from './dialog.js';

asks.localCopy = ({ block: [collection, id] }, command, input) => {
  const block = state.value[collection]?.[id], library = libraries.get(block?.link?.library)?.label ?? block?.link?.library;
  openProps('data.make_local_copy', { path: formatPath([collection, id]), id: copyIdOf(state.value, [collection, id]), then: { command, input } }, null, {
    describe: `${block?.name ?? id} is linked from ${library}: its values can be overridden, but adding, removing or reordering its items needs your own copy. The copy takes this edit; the linked one stays as it is.`,
    after: (path) => { const [, copy] = parsePath(path); if (collection === 'characters' && playing.character === id) run('character.play', { character: copy }).catch(() => {}); },
  });
};
