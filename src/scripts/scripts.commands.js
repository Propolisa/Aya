// The scripts' commands: a new Script from its contract's template, a source applied and loaded at once, and the
// scripts' statuses for the assistant.
import { z } from 'zod';
import { newId, ref } from '../core/refs.js';
import { defineCommand, CommandError } from '../core/commands.js';
import { defineTopic } from '../core/help.js';
import { setPath } from '../core/builtins.js';
import { CONTRACTS, Script, sourceOf } from './script.js';
import { TEMPLATES } from './templates.js';
import { syncScripts, scriptStatus } from './run.js';

defineTopic({ name: 'scripts', describe: 'Your own code for a contract (a layer kind, a stage method, a quality check, a rule situation), registered under the Script\'s id as a built-in one is',
  doc: 'A layer script exports make(inputs, ctx) returning run(f); a check make(inputs, ctx) returning (frame, prev, world) => number|null; a method make(inputs, ctx) returning what its stage\'s methods return; a situation find(s, rule, ctx) and cost(move, s, found, ctx). '
    + 'ctx: inputs (its declared inputs\' values, as drivers set them), time and dt (s), world (ground, ray, sweep, markup), character (position, heading, base), axes (right, up, ahead), checks (the latest value of every check), bone(name), joint(name), turn(name, axis, angle). '
    + 'An edit loads at once; a version that fails keeps the last good one running and script.status gives its error and line.' });

const NAMES = { node: 'hover-point', layer: 'bend-spine', check: 'hand-height', situation: 'low-wall', method: 'soft-balance', module: 'helpers' };
const freeId = (doc, base) => { for (let n = 1; ; n++) { const id = n > 1 ? `${base}-${n}` : base; if (!doc.get(['scripts', id])) return id; } };
const ScriptId = ref('scripts', 'The Script');
const scriptOf = (doc, id) => doc.get(['scripts', id]) ?? (() => { throw new CommandError(`no scripts["${id}"]`); })();

defineCommand({
  name: 'script.new', label: 'New Script', effect: 'edit',
  describe: 'Make a Script from its contract\'s template: a working placeholder showing the function shape, its inputs and a context query',
  input: z.object({ contract: z.enum(Object.keys(CONTRACTS)).default('node').meta({ descriptions: CONTRACTS }), id: newId('scripts', 'script', 'Its id; named for its contract when left out').optional() }),
  run: ({ doc }, { contract, id = freeId(doc, NAMES[contract]) }) => {
    if (doc.get(['scripts', id])) throw new CommandError(`scripts["${id}"] exists`);
    doc.set(['scripts', id], Script.schema.parse({ id, name: id, contract, ...TEMPLATES[contract] }));
    return `scripts["${id}"]`;
  },
});

defineCommand({
  name: 'script.run', label: 'Run Script', effect: 'edit',
  describe: 'Load a Script now, with a new source when given: compiled, checked against its contract and registered; answers its status',
  input: z.object({ script: ScriptId, source: z.string().optional() }),
  run: (ctx, { script, source }) => {
    if (source !== undefined && source !== sourceOf(scriptOf(ctx.doc, script))) setPath(ctx, { path: `scripts["${script}"].sources.js`, value: source });
    syncScripts(ctx.doc.data.scripts);
    return scriptStatus(script);
  },
});

defineCommand({
  name: 'script.status', effect: 'read',
  describe: 'Each Script\'s status, or one\'s: ok, its error with its line, and which version runs',
  input: z.object({ script: ScriptId.optional() }),
  run: ({ doc }, { script }) => (script ? (scriptOf(doc, script), scriptStatus(script)) : Object.fromEntries(Object.keys(doc.get(['scripts']) ?? {}).map((id) => [id, scriptStatus(id)]))),
});
