// The Gym's scenarios watched in the 3D Viewport (watch.js): one, a gym's (all of them, or those of a kind, a tag or a
// verdict), the selection or a playlist, one after another; the suite's transport; and the Gym list's selection, chosen
// by pointer and keys as Blender's File Browser does or by what the scenarios test, kept as playlists in the project.
import { z } from 'zod';
import { ref } from '@/core/refs.js';
import { defineCommand, CommandError } from '@/core/commands.js';
import { defineSelection, keyUnder } from '@/ui/input/select.commands.js';
import { run } from '@/aya.js';
import { ui } from '@/ui/registry.js';
import { Playlist, pick } from './gym.js';
import { gym as shownGym, gyms, selected, keyOf, splitKey, inListOrder, view, pair } from './gym.view.js';
import { watching, playSuite, step, reset, pause, stop, SPEEDS, viewportRuntime, watchable } from './watch.js';

const GymId = ref('gyms', 'The gym; the Gym editor\'s when left out').optional();
const Live = z.string().regex(/^(rig|character:[\w-]+)$/).meta({ description: 'rig, or character:<id>' });
const Playing = {
  runtime: Live.optional().meta({ description: 'What plays them: character:<id>; the Gym\'s Play On choice, else what the 3D Viewport plays' }),
  compare: z.boolean().optional().meta({ description: 'Each played on both runtimes the Gym compares, one after the other' }),
  speed: z.number().min(SPEEDS[0]).max(SPEEDS.at(-1)).optional().meta({ description: 'How fast the tapes play, 0.25 to 2' }),
};
const SUITE = 'Plays in the 3D Viewport, in the level of each scenario\'s gym (the page reloads into a level it does not show, and goes on): each scenario\'s tape drives the runtime from the scenario\'s start, the Timeline keeps it and the Graph Editor shows its checks, its verdict shows on the card as it plays and in full at its end, with each problem marked on the Timeline. Any key, stick or touch the player gives takes over from the tape; gym.watch_reset plays it again from its start.';

const gymOf = (id) => (id ? gyms.value.find((g) => g.id === id) : shownGym.value) ?? (() => { throw new CommandError(id ? `no gyms["${id}"]` : 'no gym shown'); })();
// the runtimes a suite plays on: both compared (those of the pair that play live), the one asked, the Gym's Play On
// choice, else the 3D Viewport's
function runtimesOf({ runtime, compare = view.playOn === 'both' }) {
  const asked = compare ? pair() : [runtime ?? (['viewport', 'both'].includes(view.playOn) ? viewportRuntime() : view.playOn)];
  const live = asked.filter(watchable);
  if (!live.length) throw new CommandError(`${asked.join(' and ')} play only on the dev server (gym.run); the 3D Viewport plays character:<id>`);
  return live;
}
const play = (list, input) => {
  if (!list.length) throw new CommandError('no scenarios to play');
  const runtimes = runtimesOf(input);
  return playSuite(list.flatMap((item) => runtimes.map((runtime) => ({ ...item, runtime }))), input.speed ? { speed: input.speed } : {});
};

defineCommand({
  name: 'gym.watch', label: 'Watch Scenario', effect: 'view',
  describe: 'Play one of a gym\'s scenarios in the 3D Viewport, from its start, on the runtime there or the one asked',
  doc: SUITE, input: z.object({ gym: GymId, scenario: z.string().meta({ description: 'A scenario\'s id in the gym' }), ...Playing }),
  run: (_, { gym, scenario, ...input }) => {
    const g = gymOf(gym);
    if (!g.scenarios.some((s) => s.id === scenario)) throw new CommandError(`no scenario ${scenario} in gyms["${g.id}"]`);
    return play([{ gym: g.id, scenario }], input);
  },
  invoke: (_, input, event) => { const key = input.scenario ? null : keyUnder(event); run('gym.watch', key ? { ...input, ...splitKey(key) } : input).catch(() => {}); },
});

defineCommand({
  name: 'gym.watch_suite', label: 'Watch Gym', effect: 'view',
  describe: 'Play a gym\'s scenarios one after another in the 3D Viewport: all of them, or those of a kind, a tag or a verdict',
  doc: `${SUITE} kind: what a scenario tests (its action, a move it wants, a check it adds); tag: what its tape does (freerun, sneak, jump, use, goal, standing, walk, run, sprint); verdict: failing or passing on the runtime it plays on, or worse there than on the other runtime the Gym compares.`,
  input: z.object({ gym: GymId, kind: z.string().optional(), tag: z.string().optional(), verdict: z.enum(['failing', 'passing', 'worse']).optional(), ...Playing }),
  run: (_, { gym, kind, tag, verdict, ...input }) => {
    const g = gymOf(gym), [runtime] = runtimesOf(input), than = pair().find((r) => r !== runtime);
    return play(pick(g, { kind, tag, verdict, runtime, than }).map((scenario) => ({ gym: g.id, scenario })), input);
  },
});

defineCommand({
  name: 'gym.watch_selected', label: 'Play Selected', effect: 'view',
  describe: 'Play the scenarios selected in the Gym list one after another in the 3D Viewport, in the list\'s order',
  doc: SUITE, input: z.object(Playing), poll: () => selected.value.size > 0,
  run: (_, input) => play(inListOrder(), input),
});

defineCommand({
  name: 'gym.watch_playlist', label: 'Play Playlist', effect: 'view',
  describe: 'Play a playlist\'s scenarios one after another in the 3D Viewport, in its order',
  doc: SUITE, input: z.object({ playlist: ref('playlists', 'The playlist to play'), ...Playing }),
  run: ({ doc }, { playlist, ...input }) => {
    const p = doc.get(['playlists', playlist]) ?? (() => { throw new CommandError(`no playlists["${playlist}"]`); })();
    return play(p.items, input);
  },
});

const suite = () => watching.items.length > 0;
defineCommand({ name: 'gym.watch_pause', label: 'Pause or Play', effect: 'view',
  describe: 'Pause the scenario playing, or play on; with no suite loaded, play the selection',
  doc: 'Played on from a moment scrubbed to on the Timeline, it plays live from there: the tape was handed back.',
  input: z.object({ pause: z.boolean().optional().meta({ description: 'true pauses, false plays on; toggles when left out' }) }),
  run: (_, { pause: on }) => (suite() ? pause(on) : run('gym.watch_selected')) });
defineCommand({ name: 'gym.watch_next', label: 'Next Scenario', effect: 'view', describe: 'Play the suite\'s next scenario from its start', input: z.object({}), poll: suite, run: () => step(1) });
defineCommand({ name: 'gym.watch_previous', label: 'Previous Scenario', effect: 'view', describe: 'Play the suite\'s previous scenario from its start', input: z.object({}), poll: suite, run: () => step(-1) });
defineCommand({ name: 'gym.watch_reset', label: 'Reset Scenario', effect: 'view', describe: 'Play the scenario again from its start, its tape driving again', input: z.object({}), poll: suite, run: reset });
defineCommand({ name: 'gym.watch_stop', label: 'Stop Watching', effect: 'view', describe: 'Stop the suite: the player drives, the checks and runtime shown before come back', input: z.object({}), poll: suite, run: stop });
defineCommand({ name: 'gym.watch_speed', label: 'Watch Speed', effect: 'view', describe: 'How fast watched tapes play: 0.25 to 2 times real time',
  input: z.object({ speed: z.number().min(SPEEDS[0]).max(SPEEDS.at(-1)) }), run: (_, { speed }) => { watching.speed = speed; } });

// The Gym list's selection: `gym/scenario` keys, any gyms', kept while another gym shows
const keysOf = (g, ids) => ids.map((id) => keyOf(g.id, id));
const shownKeys = () => keysOf(gymOf(), gymOf().scenarios.map((s) => s.id));
const setSelected = (keys) => { selected.value = new Set(keys); };
defineSelection('gym', { selected: () => [...selected.value], select: (keys) => run('gym.select', { keys }) });

defineCommand({ name: 'gym.select', label: 'Select Scenarios', effect: 'view', describe: 'Select scenarios in the Gym list by their gym/scenario keys',
  input: z.object({ keys: z.array(z.string()), extend: z.boolean().default(false) }),
  run: (_, { keys, extend }) => setSelected([...(extend ? selected.value : []), ...keys]) });

const ALL = { select: () => true, deselect: () => false, invert: (k) => !selected.value.has(k) };
defineCommand({ name: 'gym.select_all', label: 'Select All', effect: 'view', describe: 'Select every scenario of the gym shown, none, or the inverse; other gyms\' stay selected',
  input: z.object({ action: z.enum(['select', 'deselect', 'invert']).default('select') }),
  run: (_, { action }) => { const shown = new Set(shownKeys()); setSelected([...[...selected.value].filter((k) => !shown.has(k)), ...[...shown].filter(ALL[action])]); } });

defineCommand({ name: 'gym.select_by', label: 'Select By', effect: 'view',
  describe: 'Select the scenarios of a gym, or of the gym shown those of a kind, a tag or a verdict',
  doc: 'by gym: every scenario of the gym named. kind: what a scenario tests (its action, a move it wants, a check it adds). tag: what its tape does (freerun, sneak, jump, use, goal, standing, walk, run, sprint). verdict: failing, passing, or worse (more problems on the runtime than on the other the Gym compares), from gym.run\'s results.',
  input: z.object({ by: z.enum(['gym', 'kind', 'tag', 'verdict']), value: z.string(), runtime: z.string().optional().meta({ description: 'The runtime a verdict is read on; the first the Gym compares when left out' }), extend: z.boolean().default(false) }),
  run: (_, { by, value, runtime = pair()[0], extend }) => {
    const g = by === 'gym' ? gymOf(value) : gymOf(), than = pair().find((r) => r !== runtime);
    const ids = by === 'gym' ? g.scenarios.map((s) => s.id) : pick(g, { [by]: value, runtime, than });
    setSelected([...(extend ? selected.value : []), ...keysOf(g, ids)]);
    return ids.length;
  } });

const idOf = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'playlist';
defineCommand({ name: 'gym.playlist_save', label: 'Save Selection as Playlist', effect: 'edit',
  describe: 'Keep the scenarios selected, in the list\'s order, as a playlist in the project; one of the same name is replaced',
  input: z.object({ name: z.string().min(1).meta({ description: 'Its name' }) }), poll: () => selected.value.size > 0,
  run: ({ doc }, { name }) => { const id = idOf(name); doc.set(['playlists', id], Playlist.schema.parse({ id, name, items: inListOrder() })); return `playlists["${id}"]`; } });

defineCommand({ name: 'gym.playlist_open', label: 'Open Playlist', effect: 'view', describe: 'Select a playlist\'s scenarios in the Gym list, its first gym shown',
  input: z.object({ playlist: ref('playlists', 'The playlist to open') }),
  run: ({ doc }, { playlist }) => {
    const p = doc.get(['playlists', playlist]) ?? (() => { throw new CommandError(`no playlists["${playlist}"]`); })();
    setSelected(p.items.map((i) => keyOf(i.gym, i.scenario)));
    if (p.items[0]) ui.active = { ...ui.active, gyms: p.items[0].gym };
    return p.items.length;
  } });
