// A trial for the owner to sign off: a Recording's inputs played again from its start under the current code and some
// settings, kept beside what was recorded, in a project of its own (try-<name>) holding exactly those settings, with a
// thread asking whether it solves the case. Its link opens that project on the Recording with both tracks compared; a
// move takes it over there, the owner playing live under those settings, their own project untouched. Resolving the
// thread signs it off (and closes the window when done from the review menu); a reply says what is still wrong.
// Usage, AYA being Aya's dev server (http://localhost:5515 when left out):
//   node scripts/trial.mjs <recording id> "<question>" [--project name] [--name trial] [--set path=json ...] [--open]
//       path: a datablock path in the settings, collection.id.key..., e.g. characters.default.layers.0.weight=0.5
//   node scripts/trial.mjs remove <name>     the trial's project, Recording and thread gone
import { execFile } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { GLOBAL, USER_PROJECTS } from '../server/blocks.js';
import { setupOf, branchOf, settled, throughLock, unlinked } from './recordings.mjs';
import { AYA, readRecording, writeRecording, request, startOn, linkOf, gitVersion } from './review.mjs';

const args = process.argv.slice(2), options = (name) => args.flatMap((a, i) => (a === name ? [args[i + 1]] : []));
const [first, second] = args.filter((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--'));

// a project's datablocks written, each its own copy (no link), so it plays these settings whatever the presets do later
async function writeProject(name, data) {
  for (const [collection, blocks] of Object.entries(data)) for (const [id, { link, override, ...block }] of Object.entries(blocks))
    await request(AYA, `/${collection}/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify(block) }, name);
}

// opened in the owner's own browser
const open = (url) => execFile('powershell', ['-NoProfile', '-Command', `Start-Process '${url}'`]);

async function trial(id, question) {
  const project = options('--project')[0] ?? 'project', rec = readRecording(`${project}/${id}`) ?? (() => { throw new Error(`no recordings/${project}/${id} in Global`); })();
  await throughLock(rec);
  const name = `try-${options('--name')[0] ?? id.replace(/^rec-/, '')}`, sets = options('--set'), data = settled(rec.settings.data, sets);
  const setup = await setupOf({ ...rec.settings, data }, rec.runtime, rec.level), label = `after ${gitVersion()}${sets.length ? ` with ${sets.join(', ')}` : ''}`;
  await writeProject(name, unlinked(data));
  await writeRecording(`${name}/${id}`, { ...rec, note: `${rec.note} (trial: ${label})`.trim(), branches: [branchOf(setup, rec, label)] });
  const thread = await startOn(AYA, `${name}/${id}`, `${question}\n\nRecorded is what you reported; ${label} is the same start and inputs now. Move at any frame to take over from there and play it yourself under these settings. Resolve to sign off, or reply with what is still wrong.`);
  const link = linkOf(rec.level, { project: name, review: thread });
  console.log(`trial ${name}, thread ${thread}: ${link}`);
  if (args.includes('--open')) open(link);
}

// (by its name, or its project's: try-<name>)
function remove(given) {
  const name = given.startsWith('try-') ? given : `try-${given}`;
  if (!/^try-[\w-]+$/.test(name)) throw new Error('a trial is named try-<name>');
  for (const dir of [join(USER_PROJECTS, name), join(GLOBAL, 'recordings', name), join(GLOBAL, 'reviews', 'recordings', name)]) rmSync(dir, { recursive: true, force: true });
  console.log(`removed ${name}`);
}

if (first === 'remove' && second) remove(second);
else if (first && second) await trial(first, second);
else throw new Error('usage: node scripts/trial.mjs <recording id> "<question>" [--set path=json ...] [--open] | remove <name>');
