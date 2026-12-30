// Ayascript as commands: a script run as one step, checked without running, and what a script can say.
import { z } from 'zod';
import { defineCommand } from '../core/commands.js';
import { defineTopic } from '../core/help.js';
import { compile } from './compile.js';
import { runAyascript } from './runtime.js';
import { vocabulary } from './vocabulary.js';
import { appHost } from './host.js';

defineTopic({ name: 'ayascript', describe: 'Anything a person can do in Aya, written as short command lines or as JavaScript, checked before it runs and undone whole if it fails',
  doc: 'A command line is a name and its values: fps 30, open rec-1, lock around=90deg tilt=78deg. Names are full command names, shorthands or any unique part of a name. Values: numbers with units (m, cm, s, ms, deg, f), "strings" ($vars inside), lists [0, 0, 2], $variables, @ids, { expressions }. Other lines are JavaScript calling the same commands: view3d.view_lock({ view: { around: 90 } }). repeat 4 as $k { } repeats. getScene(), getCharacter(), getTimeline(), getData(), getSelection() read the live state; native(x) changes an engine object, put back if the script fails. log, wait, exit, fail, budget are words of the language. The manual: Ayascript.' });

defineCommand({
  name: 'ayascript.run', label: 'Run Ayascript', effect: 'edit',
  describe: 'Run an Ayascript as one undo step: all of it, or, if any line fails, none of it',
  doc: 'Ephemeral, it is a test drive: undone when it ends, however it ends, so the project is left as it was and nothing of it is saved; the Recordings it keeps go to Global and its videos to media, and what cannot be undone (Save, deletes) is refused.',
  input: z.object({ source: z.string().meta({ description: 'The script' }), label: z.string().optional().meta({ description: 'Its undo step\'s name' }),
    ephemeral: z.boolean().default(false).meta({ description: 'Undo it when it ends, keeping only the Recordings and videos it made' }) }),
  run: async (ctx, { source, label, ephemeral }) => runAyascript(source, await appHost(ctx), { label: label ?? 'Ayascript', ephemeral }),
});
defineCommand({
  name: 'ayascript.check', label: 'Check Ayascript', effect: 'read',
  describe: 'Check an Ayascript without running it: each error with its line and column',
  input: z.object({ source: z.string() }),
  run: (_, { source }) => compile(source).errors,
});
defineCommand({
  name: 'ayascript.vocabulary', label: 'Ayascript Vocabulary', effect: 'read',
  describe: 'Every command, shorthand and word a script can use, with its fields, as editors read it',
  input: z.object({}),
  run: () => vocabulary(),
});
