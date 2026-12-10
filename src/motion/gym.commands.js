// The Gym's commands: make a gym, regenerate it, run two runtimes on its tapes and compare them.
import { z } from 'zod';
import { defineRefs, newId, ref, settingsOf } from '@/core/refs.js';
import { defineCommand, CommandError, call } from '@/core/commands.js';
import { defineTopic } from '@/core/help.js';
import { Gym, generate, compare, generators } from './gym.js';
import './gyms/course.js';
import './gyms/control.js';
import './gyms/walls.js';
import './gyms/climbs.js';
import './gyms/feel.js';
import './interact/gym.js';
import { presetLink, STANDARD_GYMS } from './preset-library.js';

defineTopic({ name: 'runtime', describe: 'What plays: the new framework by default, as character:<id> (a Character: its pipeline, layers and rules) or pipeline:<id> (a Pipeline alone), or the rig, today\'s motion matching kept to compare (rig: its medium export; rig:low, rig:high)',
  doc: 'The 3D Viewport plays the project\'s default Character (character.play chooses another, or the rig), and so do the course and realism checks (scripts/course.mjs, realism.mjs; --runtime rig or both to compare). gym.run plays every scenario of a gym on each runtime given and keeps its results under gyms["<id>"].results["<runtime>"]; gym.report compares two of them side by side, marking the better value.' });

const GymId = ref('gyms', 'The gym');
const Runtime = ref('runtimes', 'What plays: a Character or a Pipeline');
defineRefs('runtimes', (data) => [
  ...Object.values(data?.characters ?? {}).map((c) => ({ id: `character:${c.id}`, name: c.name, describe: 'A Character: its pipeline, layers and rules', block: c })),
  ...Object.values(data?.pipelines ?? {}).map((p) => ({ id: `pipeline:${p.id}`, name: `${p.name} (pipeline)`, describe: 'A Pipeline alone' }))]);
const gymOf = (ctx, id) => ctx.doc.get(['gyms', id]) ?? (() => { throw new CommandError(`no gyms["${id}"]`); })();
const made = (gym) => { try { const { settings, ...rest } = generate(gym); return { ...gym, settings, ...rest, results: {} }; } catch (e) { throw new CommandError(e.message); } };

defineCommand({
  name: 'gym.new', label: 'New Gym', effect: 'edit',
  describe: 'Make a gym from a generator: its level, scenarios and expected metrics',
  doc: `Generators: ${[...generators.values()].map((g) => `${g.name} (${g.describe})`).join('; ')}. Settings left out take the generator's defaults.`,
  input: z.object({ id: newId('gyms', 'gym'), generator: ref('generators', 'What it makes: the kind of level and scenarios').default('ledges'), settings: settingsOf('generator') }),
  preview: (_, { generator, settings }) => { const { level, scenarios } = generate({ generator, settings }); return `Makes ${scenarios.length} scenarios on ${level.boxes.length} boxes`; },
  run: ({ doc }, { id, generator, settings }) => {
    doc.set(['gyms', id], made(Gym.schema.parse({ id, name: id, generator, settings })));
    return `gyms["${id}"]`;
  },
});

defineCommand({
  name: 'gym.add_standard', label: 'Add Standard Gyms', effect: 'edit',
  describe: 'Link the standard gyms into the project from the presets: all of them, or those named; those it has already are left as they are',
  doc: `The standard gyms: ${STANDARD_GYMS.join(', ')}. A linked gym plays on the project's own Characters, picks up fixes to its shared definition, and keeps the project's edits as overrides (data.make_local makes it a plain copy); its results stay with the project.`,
  input: z.object({ gyms: z.array(z.enum(STANDARD_GYMS)).default(STANDARD_GYMS) }),
  run: ({ doc }, { gyms }) => {
    const added = gyms.filter((id) => !doc.get(['gyms', id]));
    for (const id of added) doc.set(['gyms', id], presetLink(Gym, id));
    return added.length ? added.map((id) => `gyms["${id}"]`).join(', ') : 'the project has them all';
  },
});

defineCommand({
  name: 'gym.generate', label: 'Regenerate Gym', effect: 'edit',
  describe: 'Remake a gym\'s level and scenarios from its generator and settings; its results are cleared',
  input: z.object({ gym: GymId }),
  run: (ctx, { gym }) => { const g = made(gymOf(ctx, gym)); ctx.doc.set(['gyms', gym], g); return { boxes: g.level.boxes.length, scenarios: g.scenarios.length }; },
});

// a run on the dev server (server/gym.js runs scripts/gym.mjs), its results kept as one step when it finishes
async function runOnServer(ctx, gym, runtimes, only) {
  const project = new URLSearchParams(globalThis.location?.search).get('project');
  const res = await fetch('/api/gym/run', { method: 'POST', body: JSON.stringify({ gym, runtimes, only, project }) });
  if (!res.ok) throw new CommandError(`gym run failed: ${await res.text()}`);
  const { runs } = await res.json(), results = { ...gymOf(ctx, gym.id).results };
  for (const [runtime, r] of Object.entries(runs)) results[runtime] = { ...r, scenarios: { ...(only ? results[runtime]?.scenarios : {}), ...r.scenarios } };
  call(ctx, 'data.set', { path: `gyms["${gym.id}"].results`, value: results });
  return compare(gymOf(ctx, gym.id), runtimes).passed.map((n, i) => `${runtimes[i]}: ${n} of ${gym.scenarios.length} passed`).join('; ');
}

defineCommand({
  name: 'gym.run', label: 'Run Gym', effect: 'edit',
  describe: 'Play every scenario of a gym on one or two runtimes and keep their results',
  doc: 'Runs in the background on the dev server, a few seconds a scenario; the results land in gyms["<id>"].results when done. only: a pattern of scenario ids to run, the rest keep their results.',
  input: z.object({ gym: GymId, runtimes: z.array(Runtime).min(1).max(2), only: z.string().optional() }),
  run: (ctx, { gym, runtimes, only }) => runOnServer(ctx, gymOf(ctx, gym), runtimes, only),
});

defineCommand({
  name: 'gym.report', effect: 'read',
  describe: 'Compare two runtimes\' results on a gym: per scenario, each number side by side with the better one marked',
  input: z.object({ gym: GymId, runtimes: z.array(z.string()).length(2).optional() }),
  run: (ctx, { gym, runtimes }) => {
    const g = gymOf(ctx, gym), pair = runtimes ?? Object.keys(g.results).slice(0, 2);
    if (!pair.length) throw new CommandError(`gyms["${gym}"] has no results yet: gym.run first`);
    const { rows, passed, wins, errors } = compare(g, pair);
    return { runtimes: pair, passed, wins, errors, rows: rows.map(({ id, passed: p, problems, metrics }) => ({ id, passed: p, problems, ...Object.fromEntries(Object.entries(metrics).map(([k, m]) => [k, m.better === null ? m.values : m.values.map((v, i) => (i === m.better ? `${v} *` : v))])) })) };
  },
});
