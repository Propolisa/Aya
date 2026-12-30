// The runtimes the course and realism checks play the town's scenarios on, both through Aya's page in the town: the new
// framework, the default (a Character of the project: the one the 3D Viewport plays by default), or one named. Each plays a scenario of scenarios.mjs and returns its track and what
// it must do, as that runtime names its moves (the Gym's course does the same, gyms/course.js).
//   --runtime new (the default) or character:<id>; --project <name>: a named project's Characters;
//   --model <key>: the Characters drawn as a model's built-in Body (src/models/index.js), --models: each model in turn
import { realBrowser, playground } from './browser.mjs';
import { scenarioOfTape } from '../src/motion/gyms/course.js';
import { tapeOf } from '../src/motion/gym.js';
import { MODELS } from '../src/models/index.js';

// (READY: s the page may take to load; RELOADED: what a page the dev server reloaded, a source edited, answers)
const READY = 180, RELOADED = /context was destroyed|navigation|reading 'gymTracks'/;
export const RUNTIMES = { new: ['new'] };

// the runtimes, project and models (undefined: each Character's own) the arguments ask for, the flags taken out of `args`
export function runtimeArgs(args) {
  const flag = (name) => { const i = args.indexOf(name); return i < 0 ? undefined : args.splice(i, 2)[1]; };
  const runtime = flag('--runtime') ?? 'new', project = flag('--project'), model = flag('--model'), all = args.includes('--models') && !!args.splice(args.indexOf('--models'), 1);
  if (model && !MODELS[model]) throw new Error(`--model is one of ${Object.keys(MODELS).join(', ')}, not ${model}`);
  if (!RUNTIMES[runtime] && !/^character:[\w-]+$/.test(runtime)) throw new Error(`--runtime is new or character:<id>, not ${runtime}`);
  return { runtimes: RUNTIMES[runtime] ?? [runtime], project, models: all ? Object.keys(MODELS) : [model] };
}

// Aya's page in the town, each runtime asked for by name (new:
// the project's default Character), about: what each Character runtime is (its project, Character, model and skeleton),
// and play(runtime, name, [tape, want], model): a course scenario played on a runtime (a Character drawn as `model` when
// given), its track and what it must do (played again once the page is back, should the dev server reload it)
export async function townPage({ runtimes, project, headless = false, viewport = { width: 900, height: 600 } }) {
  const { browser, page } = await realBrowser({ headless, viewport });
  page.on('pageerror', (e) => console.log('page error:', e.stack ?? e.message));
  await page.goto(playground(`world=town&quality=medium${project ? `&project=${project}` : ''}`));
  const ready = () => page.waitForFunction(() => globalThis.aya?.gymTracks && globalThis.aya.defaultCharacter?.(), null, { timeout: READY * 1000, polling: 500 });
  await ready();
  const named = await Promise.all(runtimes.map(async (r) => (r === 'new' ? `character:${await page.evaluate(() => globalThis.aya.defaultCharacter())}` : r)));
  // (each Character's model loaded once ahead, built on the dev server if it has none yet)
  const characters = named.filter((n) => n.startsWith('character:')), about = {};
  for (const r of characters) {
    await page.evaluate((id) => globalThis.aya.gymTracks('character', id, { world: 'town' }, []), r.slice(10));
    about[r] = describe(await page.evaluate((id) => globalThis.aya.characterInfo(id), r.slice(10)));
  }
  const play = (runtime, name, scenario, model) => playOn(page, runtime, name, scenario, model).catch(async (e) => {
    if (!RELOADED.test(e.message)) throw e;
    console.log(`(the page reloaded: ${name} again)`); await ready(); return playOn(page, runtime, name, scenario, model);
  });
  return { browser, page, runtimes: named, about, play };
}

// a Character as a summary names what it ran on
const describe = ({ project, name, model, skeleton }) => `project ${project}, Character ${name}, model ${model}, skeleton ${skeleton}`;

async function playOn(page, runtime, name, [tape, want], model) {
  const scenario = scenarioOfTape(name, name, tape, want);
  const as = model ? { body: { id: model } } : {};
  const [track] = await page.evaluate(([id, t, a]) => globalThis.aya.gymTracks('character', id, { world: 'town' }, [t], a), [runtime.slice(10), tapeOf(scenario), as]);
  return { track, want: scenario.want };
}
