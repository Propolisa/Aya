// node src/ayascript/ayascript.test.mjs
import assert from 'node:assert/strict';
import { z } from 'zod';
import { defineType, createDoc } from '../core/doc.js';
import { defineCommand, call } from '../core/commands.js';
import { compile, runAyascript, defineShorthand, resolve } from './index.js';

defineType({ name: 'Note', collection: 'notes', describe: 'A note', schema: z.object({ text: z.string().default(''), size: z.number().default(1) }) });
defineCommand({ name: 'note.add', describe: 'Add a note', effect: 'edit', input: z.object({ id: z.string(), text: z.string().default(''), size: z.number().min(0).default(1).meta({ unit: 'm' }) }),
  run: ({ doc }, { id, text, size }) => { doc.set(['notes', id], { id, text, size }); return id; } });
defineCommand({ name: 'note.remove', describe: 'Remove a note', effect: 'destructive', input: z.object({ id: z.string() }), run: ({ doc }, { id }) => doc.set(['notes', id], undefined) });
defineCommand({ name: 'view3d.view_lock', describe: 'Lock the view', effect: 'view', input: z.object({ view: z.object({ around: z.number().meta({ unit: 'deg' }), tilt: z.number().default(78).meta({ unit: 'deg' }), distance: z.number().default(2.4).meta({ unit: 'm' }) }).optional() }), run: (_, input) => input });
defineCommand({ name: 'time.fps_set', describe: 'Frame rate', effect: 'view', input: z.object({ fps: z.number().int().min(0) }), run: (_, { fps }) => fps });
defineCommand({ name: 'clip.select', describe: 'a', effect: 'view', input: z.object({}), run: () => 0 });
defineCommand({ name: 'node.select', describe: 'b', effect: 'view', input: z.object({}), run: () => 0 });
defineShorthand('note', { to: 'note.add', positional: ['id', 'text'] });
defineCommand({ name: 'note.keep', describe: 'Keep a note past a test drive', effect: 'edit', input: z.object({ id: z.string() }), run: ({ doc }, { id }) => doc.lasting('Keep Note', () => doc.set(['notes', `kept-${id}`], { id: `kept-${id}` })) });

const doc = createDoc(), ctx = { doc, selection: [] }, calls = [];
const host = { doc, call: (name, input) => (calls.push([name, input]), call(ctx, name, input)), state: { getNotes: () => doc.data.notes ?? {} } };
const go = (source) => runAyascript(source, host);
const notes = () => Object.keys(doc.data.notes ?? {}).sort();

// names: full, part, words in either order, shorthands; ambiguity and typos are errors
assert.equal(resolve('time.fps_set').name, 'time.fps_set');
assert.equal(resolve('setFps').name, 'time.fps_set');
assert.equal(resolve('fps_set').name, 'time.fps_set');
assert.equal(resolve('view_lock').name, 'view3d.view_lock');
assert.equal(resolve('note').kind, 'shorthand');
assert.match(resolve('select').error, /could be clip.select, node.select/);
assert.match(resolve('note.ad').error, /did you mean note.add/);

// command lines: positional, named, units converted to the field's, dotted keys, a word naming a field
let r = await go('note a "first note" size=30cm\nnote.add b size 2m\nlock around=90deg distance=240cm\nview_lock view.around=1rad');
assert.ok(r.ok, JSON.stringify(r.error));
assert.deepEqual(notes(), ['a', 'b']);
assert.equal(doc.data.notes.a.size, 0.3);
assert.equal(doc.data.notes.a.text, 'first note');
assert.deepEqual(calls.at(-2), ['view3d.view_lock', { view: { around: 90, distance: 2.4 } }]);
assert.ok(Math.abs(calls.at(-1)[1].view.around - 57.29577951308232) < 1e-9);
assert.equal(doc.history.length, 1, 'a script is one undo step');
doc.undo(); assert.deepEqual(notes(), []);

// checked before anything runs, each error at its line
r = await go('note a\nfps "fast"\nnote b size=3deg\nlock aroud=4\nnote.ad c\nnote d x y z');
assert.equal(r.ok, false);
assert.deepEqual(r.errors.map((e) => e.line), [2, 3, 4, 5, 6]);
assert.match(r.errors[0].message, /fps/);
assert.match(r.errors[1].message, /takes m, not deg/);
assert.match(r.errors[2].message, /did you mean around/);
assert.match(r.errors[3].message, /did you mean note.add/);
assert.deepEqual(notes(), [], 'nothing ran');

// variables, expressions with units, repeat, JavaScript between, results kept
r = await go('$n = 3\nrepeat $n as $k {\n  note "n$k" size={$k / 2}m\n}\n$id = note last\nlog "made" $id {notes().length}\nconst more = [4, 5]\nfor (const k of more) note.add({ id: `m${k}` })\nreturn getNotes().m5.id'.replace('notes()', 'Object.keys(getNotes())'));
assert.ok(r.ok, JSON.stringify(r.error ?? r.errors));
assert.deepEqual(notes(), ['last', 'm4', 'm5', 'n0', 'n1', 'n2']);
assert.equal(r.result, 'm5');
assert.deepEqual(r.log, ['made last 4']);
doc.undo();

// the JavaScript form: calls in order, shorthands and words as functions, positional or an input object
r = await go('note("x"); fps(30); await wait(0); const v = view3d.view_lock({ view: { around: 10 } }); log(v.view.around)');
assert.ok(r.ok, JSON.stringify(r.error ?? r.errors));
assert.deepEqual(r.log, ['10']);
doc.undo();
assert.match(compile('view3d.view_lok({})').errors[0].message, /did you mean view3d.view_lock/);
assert.match(compile('if (1 > 4) fail "too far"').errors[0].message, /fail is a command line/);
assert.match(compile('log getCamera().alpha').errors[0].message, /write \{getCamera\(\)\.alpha\}/);
assert.match(compile('return note').errors[0]?.message ?? '', /note is a command: call it/);
// a command call as a control statement's body stays its body
assert.doesNotMatch(compile('if (1 > 4) fail("too far")').code, /\)\s*;/);
{ const r = await runAyascript('let n = 0\nif (n > 4) fail("too far")\nlog n', host); assert.ok(r.ok, r.error?.message); }
assert.match(compile('views3d.view_lock({})').errors[0].message, /did you mean view3d/);
assert.deepEqual(compile('const Math2 = Math; log(Math2.max(1, 2), JSON.stringify({}))').errors, []);
assert.match(compile('[1, 2].forEach((k) => note.add({ id: `${k}` }))').errors[0].message, /for…of/);

// all or nothing: a failure undoes every edit; destructive commands wait for the rest
doc.set(['notes', 'kept'], { id: 'kept', text: '', size: 1 }); doc.commit('kept');
r = await go('note gone\nnote.remove kept\nfail "no"');
assert.equal(r.ok, false); assert.equal(r.error.message, 'no'); assert.equal(r.error.line, 3);
assert.deepEqual(notes(), ['kept'], 'its edits undone, the removal never ran');
r = await go('note a\nnote a size=-1');
assert.equal(r.ok, false); assert.equal(r.error.line, 2); assert.deepEqual(notes(), ['kept']);
r = await go('note b\nthrow new Error("broken")');
assert.equal(r.ok, false); assert.equal(r.error.line, 2); assert.deepEqual(notes(), ['kept']);
r = await go('note c\nexit\nnote d');
assert.ok(r.ok); assert.deepEqual(notes(), ['c', 'kept']); doc.undo();

// budgets: an endless loop stops and undoes; engine writes through native are put back
r = await go('note e\nbudget steps=1000\nwhile (true) {}');
assert.equal(r.ok, false); assert.match(r.error.message, /1000 loop steps/); assert.deepEqual(notes(), ['kept']);
const engine = { mesh: { position: { x: 1 } }, flag: true };
r = await runAyascript('const m = native(getEngine()).mesh\nm.position.x = 5\ndelete m.flag\nfail "undo it"', { ...host, state: { getEngine: () => engine } });
assert.equal(r.ok, false); assert.equal(engine.mesh.position.x, 1);
// a method called on what a call returns, starting a line, compiles to one awaited statement
{ const { code, errors } = compile('const a = 1\ngetEngine().url.toString()'); assert.equal(errors.length, 0); assert.doesNotThrow(() => new Function(`return (async () => { ${code} })`), code); }
// (a browser's own method, as WebGL's finish, runs on its own object through the wrapper)
r = await runAyascript('return native(getEngine()).url.toString()', { ...host, state: { getEngine: () => ({ url: new URL('https://aya.test/') }) } });
assert.ok(r.ok, r.error?.message); assert.equal(r.result, 'https://aya.test/');
r = await runAyascript('native(getEngine()).mesh.position.x = 5', { ...host, state: { getEngine: () => engine } });
assert.ok(r.ok); assert.equal(engine.mesh.position.x, 5);
// ephemeral: undone however it ends, but for what it made to last; nothing that cannot be undone
{
  const before = notes(), steps = doc.history.length;
  let r = await runAyascript('note eph1\nnote.keep eph1', host, { ephemeral: true });
  assert.ok(r.ok, r.error?.message);
  assert.deepEqual(notes(), [...before, 'kept-eph1'].sort());
  assert.equal(doc.history.length, steps + 1);
  r = await runAyascript('note eph2\nnote.remove eph2', host, { ephemeral: true });
  assert.ok(!r.ok); assert.match(r.error.message, /cannot be undone/);
  assert.ok(!notes().includes('eph2'));
  r = await runAyascript('note eph3\nnote.keep eph3\nexit', host);
  assert.ok(notes().includes('eph3') && !notes().includes('kept-eph3'));
}
// a wait counts play time frame by frame
{
  let frames = 0;
  const r = await runAyascript('wait 1s', { ...host, frame: async () => { frames++; return 0.25; } });
  assert.ok(r.ok); assert.equal(frames, 4);
}

// help while writing: completion, units by the field's kind, and hovers
{
  const { completionsAt, meaningAt } = await import('./assist.js');
  assert.deepEqual(completionsAt('wait 2', 6).options.map((o) => o.label), ['ms', 's', 'min', 'f', 'frames']);
  assert.ok(completionsAt('wa', 2).options.some((o) => o.label === 'wait'));
  assert.equal(completionsAt('const x = 1', 11), null);
  assert.match(meaningAt('wait 2s', 1).title, /^wait \[<time:s>\]/);
}

console.log('ayascript ok');
