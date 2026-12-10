// The Gym editor, where two runtimes are compared on a gym's tapes and its scenarios are watched in the 3D Viewport, and
// the Gym workspace: the editor beside the 3D Viewport (which plays a gym's level with ?world=level&gym=<id>), the
// Timeline and the Graph Editor under it. A gym's generator, limits and results show in the Properties editor.
import { h } from 'vue';
import { Dumbbell, ListVideo } from '@lucide/vue';
import { defineEditor, defineKeymap, defineMenu, definePanel, defineTypeUI, defineWorkspace } from '@/ui/registry.js';
import { selectAll } from '@/ui/keymaps/default.js';
import { run, state } from '@/aya.js';
import { showEditor } from '@/ui/screen/screen.js';
import { stageState } from '../viewport/view.js';
import { gyms, kinds, tags, pair } from './gym.view.js';
import { watching, SPEEDS } from './watch.js';
import { STANDARD_GYMS } from './preset-library.js';
import { activePath } from '@/ui/props/active.js';
import Props from '@/ui/props/Props.vue';
// the shell's workspaces first, so the Gym's tab comes after them
import '@/ui/screen/workspaces.js';
import GymView from './GymView.vue';
import GymHeader from './GymHeader.vue';
import GymPanels from './GymPanels.vue';
import { doc } from '@/aya.js';
import { levelWorld } from '../engines/babylon/index.js';
import { recordPipeline, recordCharacterBlock } from './runtimes/pipeline.js';

defineTypeUI('gyms', { icon: Dumbbell, open: () => showEditor('gym'), detail: (g) => `${g.scenarios.length} scenarios` });
const panel = (id, label, render) => definePanel({ id, label, editor: 'properties', region: 'main', category: 'gyms', poll: () => !!activePath('gyms'), component: { render } });
panel('GYM_PT_generator', 'Generator', () => h(GymPanels, { part: 'generator' }));
panel('GYM_PT_limits', 'Limits', () => h(Props, { path: `${activePath('gyms')}.limits` }));
panel('GYM_PT_results', 'Results', () => h(GymPanels, { part: 'results' }));

defineTypeUI('playlists', { icon: ListVideo, open: (id) => { showEditor('gym'); run('gym.playlist_open', { playlist: id }).catch(() => {}); }, detail: (p) => `${p.items.length} scenarios` });
defineEditor({ id: 'gym', name: 'Gym', icon: Dumbbell, main: GymView, header: GymHeader, single: true, keymaps: ['Gym', 'File Select'], menus: ['GYM_MT_select', 'GYM_MT_add', 'GYM_MT_playback'] });

// Add: the standard gyms linked from the presets (one, or all it lacks), or a gym of its own from a generator
defineMenu({ id: 'GYM_MT_add', label: 'Add', items: () => [
  { command: 'gym.add_standard', label: 'All Standard Gyms' }, '-',
  ...STANDARD_GYMS.map((id) => ({ command: 'gym.add_standard', input: { gyms: [id] }, label: id[0].toUpperCase() + id.slice(1), checked: !!state.value.gyms?.[id], disabled: !!state.value.gyms?.[id] })), '-',
  { command: 'gym.new', label: 'New Gym...' },
] });

const selectBy = (by, value, label, extra = {}) => ({ command: 'gym.select_by', input: { by, value, ...extra }, label });
defineMenu({ id: 'GYM_MT_select', label: 'Select', items: () => [
  { command: 'gym.select_all', input: { action: 'select' }, label: 'All' }, { command: 'gym.select_all', input: { action: 'deselect' }, label: 'None' },
  { command: 'gym.select_all', input: { action: 'invert' }, label: 'Invert' }, '-',
  { menu: 'GYM_MT_select_gym' }, { menu: 'GYM_MT_select_kind' }, { menu: 'GYM_MT_select_tag' }, { menu: 'GYM_MT_select_verdict' }, '-',
  'ui.select_box', '-', 'gym.playlist_save', { menu: 'GYM_MT_playlists' },
] });
defineMenu({ id: 'GYM_MT_select_gym', label: 'By Gym', items: () => gyms.value.map((g) => selectBy('gym', g.id, g.name, { extend: true })) });
defineMenu({ id: 'GYM_MT_select_kind', label: 'By Kind', items: () => kinds().map((k) => selectBy('kind', k, k)) });
defineMenu({ id: 'GYM_MT_select_tag', label: 'By Tag', items: () => tags().map((t) => selectBy('tag', t, t)) });
defineMenu({ id: 'GYM_MT_select_verdict', label: 'By Verdict', items: () => pair().flatMap((runtime, side, runtimes) => [
  ...(side ? ['-'] : []), selectBy('verdict', 'failing', `Failing on ${runtime}`, { runtime }), selectBy('verdict', 'passing', `Passing on ${runtime}`, { runtime }),
  ...(runtimes.length > 1 ? [selectBy('verdict', 'worse', `Worse on ${runtime} than ${runtimes[1 - side]}`, { runtime })] : []),
]) });
const playlists = () => Object.values(state.value.playlists ?? {});
defineMenu({ id: 'GYM_MT_playlists', label: 'Open Playlist', items: () => playlists().map((p) => ({ command: 'gym.playlist_open', input: { playlist: p.id }, label: p.name })) });

defineMenu({ id: 'GYM_MT_playback', label: 'Playback', items: () => [
  'gym.watch_selected', { command: 'gym.watch_suite', label: 'Play Gym' }, { command: 'gym.watch_suite', input: { verdict: 'failing' }, label: 'Play Failing' },
  { menu: 'GYM_MT_play_playlist' }, '-',
  { command: 'gym.watch_pause', label: stageState.playing ? 'Pause' : 'Play' }, 'gym.watch_previous', 'gym.watch_next', 'gym.watch_reset', 'gym.watch_stop', '-',
  { menu: 'GYM_MT_watch_speed' },
] });
defineMenu({ id: 'GYM_MT_play_playlist', label: 'Play Playlist', items: () => playlists().map((p) => ({ command: 'gym.watch_playlist', input: { playlist: p.id }, label: p.name })) });
defineMenu({ id: 'GYM_MT_watch_speed', label: 'Speed', items: () => SPEEDS.map((speed) => ({ command: 'gym.watch_speed', input: { speed }, label: `${speed}x`, checked: watching.speed === speed })) });
defineMenu({ id: 'GYM_MT_context_menu', label: 'Scenario', items: () => [
  'gym.watch', 'gym.watch_selected', '-', { command: 'gym.select_all', input: { action: 'select' }, label: 'Select All' }, { command: 'gym.select_all', input: { action: 'deselect' }, label: 'Deselect All' },
  { menu: 'GYM_MT_select_kind' }, { menu: 'GYM_MT_select_verdict' }, '-', 'gym.playlist_save',
] });

// The Gym list: Blender's File Browser selection (its File Select keymap), A and Alt A, a double click watches the
// scenario under the pointer and Space plays the selection or pauses; selecting by touch, a tap adds or removes
defineKeymap('Gym', [
  ...selectAll('gym.select_all'),
  ['LEFTMOUSE double', 'gym.watch'],
  ['SPACE', 'gym.watch_pause'],
  ['RIGHTMOUSE', 'wm.call_menu', { name: 'GYM_MT_context_menu' }],
]);
defineKeymap('Gym Touch', [['LEFTMOUSE click', 'ui.select_pick', { mode: 'toggle' }]]);

// the level the Gym runner last asked for, laid in a scene of its own (made again for another level)
let laid = null;
const worldFor = (level) => {
  const key = JSON.stringify(level);
  if (laid?.key !== key) { laid?.world.then((w) => w.dispose()); laid = { key, world: levelWorld(level) }; }
  return laid.world;
};
// the Gym runner's way in (scripts/gym.mjs): a Pipeline's or a Character's tracks on a level (a gym level, or the
// town) laid in a scene through the engine adapter, played by this page's own modules on the project as it has it; `as`
// overrides a Character's fields (another model and skeleton)
async function gymTracks(kind, id, level, tapes, as = {}) {
  const world = await worldFor(level);
  const block = doc.get([`${kind}s`, id]); if (!block) throw new Error(`no ${kind}s["${id}"]`);
  return kind === 'pipeline' ? recordPipeline({ ...block, id }, tapes, world) : recordCharacterBlock({ ...block, ...as }, doc.data, tapes, world);
}
globalThis.aya = { ...globalThis.aya, gymTracks };
defineWorkspace({ id: 'gym', name: 'Gym', icon: Dumbbell, devServer: true, layout: { dir: 'row', size: 46, children: [{ editor: 'gym' },
  { dir: 'column', size: 62, children: [{ editor: 'view3d' }, { dir: 'column', size: 45, children: [{ editor: 'timeline' }, { editor: 'graph' }] }] }] } });
