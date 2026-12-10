// Clip keys as commands take them: one key, or several that default to the selection.
import { z } from 'zod';
import { CommandError } from '../core/commands.js';

export const ClipKey = z.string().meta({ description: 'A clip key, as motions.find returns it' });
// (hidden: a dialog leaves it to the selection, as Blender's dialogs leave out an operator's hidden properties)
export const Clips = z.array(ClipKey).optional().meta({ description: 'Clip keys; the selection when left out', hidden: true });
// A clip's library key from what an export keeps of it: set/file where it kept the file, and 100STYLE's, whose files
// are named after their clips; null where only the name is known.
export const libraryKey = ({ name, set, file }) => (file ? `${set ?? '100style'}/${file}` : !set || set === '100style' ? `100style/${name}.bvh` : null);
export const clipsOf = (ctx, clips) => { const keys = clips ?? ctx.selection; if (!keys.length) throw new CommandError('no clips given or selected'); return keys; };
