// The 3D Viewport: the stage's Babylon scene, one instance kept alive while hidden, with Blender's header menus, toolbar
// and sidebar. Its properties are sidebar panels that the scene's own elements move into while shown (slots.js).
import { BoxSelect, CircleDashed, LassoSelect } from '@lucide/vue';
import { TOOL_KEYMAPS as POSE_TOOL_KEYMAPS } from '@/clips/pose-select.js';
import { TOOL_SETTING_KEYS } from '@/clips/tool-settings.commands.js';
import { defineAsyncComponent } from 'vue';
import { Box, BrickWall, MapPin, ScanFace, SquareDashedMousePointer, Target } from '@lucide/vue';
import { defineEditor, defineKeymap, defineMenu, definePanel, defineTool, ui } from '@/ui/registry.js';
import { layout, regionState, singleIn } from '@/ui/screen/screen.js';
import ToolShelf from '@/ui/panels/ToolShelf.vue';
import PoseCompositionPanel from './PoseCompositionPanel.vue';
import BackgroundImagesPanel from './BackgroundImagesPanel.vue';
import OnionSkinsPanel from './OnionSkinsPanel.vue';
import View3DHeader from './View3DHeader.vue';
import { PANELS, WORLDS } from './panels.js';
import { CAMERAS, stageState, valueOf } from '../viewport/view.js';
import { timeline } from '@/timeline/live.js';
import { viewMode } from './camera.js';
import { free } from './free-view.js';
import { state } from '@/aya.js';
import { playing } from './character.js';
import { panelSlot } from './slots.js';
import { showsIn } from './shows.js';
import './navigation-keys.js';
import { defineCard } from '@/ui/panels/cards.js';
import FaceCageView from './FaceCageView.vue';
import FaceCageHeader from './FaceCageHeader.vue';
import FacePanel from './FacePanel.vue';
import FaceIdentity from './FaceIdentity.vue';
import { faceCage } from './face-cage.js';
import WatchCard from '@/motion/WatchCard.vue';
import { current } from '@/motion/watch.js';

// (one area plays the scene; any number show a Clip, each an instance of its own: shows.js)
defineEditor({ id: 'view3d', name: '3D Viewport', icon: Box, main: defineAsyncComponent(() => import('@/views/View3D.vue')), header: View3DHeader,
  toolbar: { size: 40, min: 40 }, sidebar: { size: 300 }, single: (settings) => (settings.shows ?? 'play') === 'play', keymaps: ['3D View', '3D View Navigation'], menus: ['VIEW3D_MT_view', 'VIEW3D_MT_select_pose', 'VIEW3D_MT_play', 'VIEW3D_MT_scene'], instanceMenus: ['VIEW3D_MT_view', 'VIEW3D_MT_select_pose'] });

// (the Face editor: a view of its own on the followed Character's face, opened by face.edit)
defineEditor({ id: 'face_cage', name: 'Face', icon: ScanFace, group: 'Data', main: FaceCageView, header: FaceCageHeader, sidebar: { size: 240 }, menus: ['FACE_MT_view', 'FACE_MT_select', 'FACE_MT_cage'], single: true, keymaps: ['Face Cage', '3D View Navigation'] });
definePanel({ id: 'FACE_PT_face', editor: 'face_cage', region: 'sidebar', category: 'Face', label: 'Face', component: FacePanel });
definePanel({ id: 'FACE_PT_identity', editor: 'face_cage', region: 'sidebar', category: 'Identity', label: 'Identity', component: FaceIdentity });

definePanel({ id: 'VIEW3D_PT_tools', editor: 'view3d', region: 'toolbar', label: 'Tools', hideHeader: true, component: ToolShelf });
// (Play's own panels, whose rows the stage binds, show in the area that shows Play)
for (const p of PANELS) {
  definePanel({ id: `VIEW3D_PT_${p.title.toLowerCase().replaceAll(' ', '_')}`, editor: 'view3d', region: 'sidebar', category: p.category, label: p.title, closed: p.closed, order: p.order, poll: (ctx) => showsIn(ctx.area) === 'play' && (!p.poll || p.poll(ctx)), component: panelSlot(p.title) });
}
definePanel({ id: 'VIEW3D_PT_pose_composition', editor: 'view3d', region: 'sidebar', category: 'Joint', label: 'Pose Composition', component: PoseCompositionPanel });
defineCard({ id: 'scenario', label: 'Scenario', body: WatchCard, category: 'Gym', poll: () => !!current() });
definePanel({ id: 'VIEW3D_PT_onion_skins', editor: 'view3d', region: 'sidebar', category: 'View', label: 'Onion Skins', component: OnionSkinsPanel });
definePanel({ id: 'VIEW3D_PT_background_images', editor: 'view3d', region: 'sidebar', category: 'View', label: 'Background Images', closed: true, component: BackgroundImagesPanel });

defineTool({ id: 'builtin.select', editor: 'view3d', group: 'select', label: 'Select', icon: SquareDashedMousePointer, describe: 'Click the view to look around with the mouse (Esc frees it); drag a joint or bone to pose it.' });
defineTool({ id: 'builtin.select_box', editor: 'view3d', group: 'select', label: 'Select Box', icon: BoxSelect, describe: 'In pose mode, drag a box over the bones to select them: Shift adds, Ctrl takes away.' });
defineTool({ id: 'builtin.select_circle', editor: 'view3d', group: 'select', label: 'Select Circle', icon: CircleDashed, describe: 'In pose mode, drag a circle over the bones to select them: Shift adds, Ctrl takes away.' });
defineTool({ id: 'builtin.select_lasso', editor: 'view3d', group: 'select', label: 'Select Lasso', icon: LassoSelect, describe: 'In pose mode, draw a lasso round the bones to select them: Shift adds, Ctrl takes away.' });
defineTool({ id: 'builtin.go_to', editor: 'view3d', group: 'select', label: 'Go To', icon: MapPin, describe: 'Click a place and the character plans its way there; with freerun held it vaults and climbs on the way.' });
defineTool({ id: 'builtin.ik_target', editor: 'view3d', group: 'gizmos', label: 'IK Target', icon: Target, describe: "Click where the playing Character reaches to: its reach layer's target." });
defineTool({ id: 'builtin.ledge', editor: 'view3d', group: 'gizmos', label: 'Ledge', icon: BrickWall, describe: 'Mark a ledge for the character to grab, climb or drop from.', placeholder: true });

const shownRegion = (region) => { const area = layout.value?.areas[ui.area]; return !!area && regionState(area, region).shown; };
// (the scene's cameras and the face cage belong to the view that plays it; a Clip's view has the rest)
const playsHere = () => singleIn(layout.value.areas[ui.area]);
defineMenu({ id: 'VIEW3D_MT_view', label: 'View', items: () => [
  { command: 'screen.region_toggle', input: { region: 'toolbar' }, label: 'Toolbar', checked: shownRegion('toolbar') },
  { command: 'screen.region_toggle', input: { region: 'sidebar' }, label: 'Sidebar', checked: shownRegion('sidebar') }, '-',
  'view3d.view_selected', ...(playsHere() ? ['face.edit'] : []), '-',
  ...(playsHere() ? [{ menu: 'VIEW3D_MT_view_cameras' }] : []), { menu: 'VIEW3D_MT_view_viewpoint' }, 'view3d.view_persportho', '-',
  { menu: 'SCREEN_MT_area' },
] });

// (Blender's View > Viewpoint, also the views ` calls up on a keyboard without a numpad)
defineMenu({ id: 'VIEW3D_MT_view_viewpoint', label: 'Viewpoint', items: () => [
  ...['front', 'back', 'right', 'left', 'top', 'bottom'].map((type) => ({ command: 'view3d.view_axis', input: { type }, label: type[0].toUpperCase() + type.slice(1) })), '-',
  'view3d.view_selected', 'view3d.view_persportho',
] });
defineMenu({ id: 'VIEW3D_MT_view_cameras', label: 'Cameras', items: () => [
  ...CAMERAS.map(({ mode, label }) => ({ command: 'view3d.camera_set', input: { mode }, label, checked: viewMode() === mode })), '-',
  'view3d.camera_cycle', { command: 'view3d.view_lock', checked: free.lock }, '-',
  { menu: 'VIEW3D_MT_camera_presets' }, { menu: 'VIEW3D_MT_camera_players' },
] });

defineMenu({ id: 'VIEW3D_MT_play', label: 'Play', items: () => [
  { command: 'screen.animation_play', label: timeline.replaying || (!timeline.recording && stageState.playing && !timeline.scrubbing) ? 'Pause' : 'Play' }, '-',
  { menu: 'VIEW3D_MT_play_scenarios' }, '-',
  { command: 'character.crowd', label: 'Add Crowd...' }, 'character.crowd_clear',
] });

// The gyms' scenarios, each watched on what plays here (gym.watch), a gym's all at once, and the playlists
const gymMenu = (g) => defineMenu({ id: `VIEW3D_MT_play_gym_${g.id}`, label: g.name, items: () => [{ command: 'gym.watch_suite', input: { gym: g.id }, label: 'Play All' }, '-',
  ...g.scenarios.map((s) => ({ command: 'gym.watch', input: { gym: g.id, scenario: s.id }, label: s.name }))] }).id;
defineMenu({ id: 'VIEW3D_MT_play_scenarios', label: 'Scenarios', items: () => {
  const playlists = Object.values(state.value.playlists ?? {}).map((p) => ({ command: 'gym.watch_playlist', input: { playlist: p.id }, label: p.name }));
  return [...Object.values(state.value.gyms ?? {}).map((g) => ({ menu: gymMenu(g), label: g.name })), ...(playlists.length ? ['-', ...playlists] : [])];
} });

const choices = (command, key, options) => options.map(([id, label]) => ({ command, input: { [key]: id }, label, checked: valueOf(key) === id }));
defineMenu({ id: 'VIEW3D_MT_scene', label: 'Scene', items: () => [{ menu: 'VIEW3D_MT_scene_world' }] });
defineMenu({ id: 'VIEW3D_MT_scene_world', label: 'World', items: () => choices('scene.world_set', 'world', WORLDS) });

// The Face editor's menus: every one of its commands with its key, the header keeping the few used most
defineMenu({ id: 'FACE_MT_view', label: 'View', items: () => [
  { command: 'screen.region_toggle', input: { region: 'sidebar' }, label: 'Sidebar', checked: shownRegion('sidebar') }, '-', 'view3d.view_selected', '-',
  { command: 'face.result', checked: faceCage.result }, { command: 'face.wireframe', checked: faceCage.wire },
  { command: 'face.cage_shown', input: { side: 'editor' }, label: 'Cage', checked: faceCage.cage.editor }, { command: 'face.cage_shown', input: { side: 'result' }, label: 'Cage on As Played', checked: faceCage.cage.result }, '-',
  { menu: 'SCREEN_MT_area' },
] });
defineMenu({ id: 'FACE_MT_select', label: 'Select', items: () => [
  { command: 'face.select_all', input: { action: 'select' }, label: 'All' }, { command: 'face.select_all', input: { action: 'deselect' }, label: 'None' }, '-', 'ui.select_box', 'ui.select_circle',
] });
defineMenu({ id: 'FACE_MT_cage', label: 'Cage', items: () => [
  'face.fit', '-', 'face.grab', 'face.scale', '-',
  { command: 'face.mirror', checked: faceCage.mirror }, 'face.symmetrize', { command: 'face.proportional', checked: faceCage.proportional }, '-',
  { command: 'face.pinning', label: 'Pin by Click', checked: faceCage.pinning }, 'face.unpin', '-', 'face.mesh',
] });

// The Face editor's points, as Blender's Edit Mode selects and moves a mesh's
defineKeymap('Face Cage', [
  ['LEFTMOUSE click', 'face.pin_click'],
  ['LEFTMOUSE click', 'ui.select_pick'],
  ['shift LEFTMOUSE click', 'ui.select_pick', { mode: 'toggle' }],
  ['LEFTMOUSE drag', 'face.tweak'],
  ['LEFTMOUSE drag', 'ui.select_box'],
  ['shift LEFTMOUSE drag', 'ui.select_box', { mode: 'add' }],
  ['ctrl LEFTMOUSE drag', 'ui.select_box', { mode: 'subtract' }],
  ['B', 'ui.select_box'],
  ['C', 'ui.select_circle'],
  ['ctrl RIGHTMOUSE drag', 'ui.select_lasso'],
  ['RIGHTMOUSE drag', 'view3d.move'],
  ['G', 'face.grab'],
  ['S', 'face.scale'],
  ['A', 'face.select_all', { action: 'select' }],
  ['alt A', 'face.select_all', { action: 'deselect' }],
  ['shift X', 'face.mirror'],
  ['O', 'face.proportional'],
  ['shift O', 'face.falloff'],
  ['shift Z', 'face.wireframe'],
  ['ctrl LEFTMOUSE click', 'face.pin'],
  ['alt P', 'face.unpin'],
]);

// (the select tools' left drags in pose mode, each first while its tool is active, as Blender's)
const dragged = (command) => [['LEFTMOUSE drag', command, { mode: 'set' }], ['shift LEFTMOUSE drag', command, { mode: 'add' }], ['ctrl LEFTMOUSE drag', command, { mode: 'subtract' }]];
for (const [tool, keymap] of Object.entries(POSE_TOOL_KEYMAPS)) defineKeymap(keymap, dragged(`ui.${tool.slice('builtin.'.length)}`));

// Play's keys are the players' input maps (src/input); these are the view's own, its navigation the keymap preset's
// (navigation-keys.js).
defineKeymap('3D View', [
  ['V', 'view3d.camera_cycle'],
  ['shift alt Z', 'view3d.overlay_toggle', { overlay: 'show' }],
  ['ESC', 'node.viewer_clear'],
  // (pose mode's keys, each only while it is on: src/clips/pose-mode.commands.js)
  ['ctrl TAB', 'pose.mode_toggle'],
  ['LEFTMOUSE click', 'pose.select'], ['shift LEFTMOUSE click', 'pose.select', { extend: true }],
  ['A', 'pose.select_all', { action: 'select' }], ['alt A', 'pose.select_all', { action: 'deselect' }], ['ctrl I', 'pose.select_all', { action: 'invert' }],
  ['B', 'ui.select_box'], ['C', 'ui.select_circle'], ['ctrl RIGHTMOUSE drag', 'ui.select_lasso'], ['shift ctrl RIGHTMOUSE drag', 'ui.select_lasso', { mode: 'subtract' }],
  ['ctrl NUMPAD_PLUS', 'pose.select_relation', { relation: 'more' }], ['ctrl NUMPAD_MINUS', 'pose.select_relation', { relation: 'less' }],
  ['LEFT_BRACKET', 'pose.select_relation', { relation: 'parent' }], ['RIGHT_BRACKET', 'pose.select_relation', { relation: 'child' }],
  ['shift LEFT_BRACKET', 'pose.select_relation', { relation: 'extend_parent' }], ['shift RIGHT_BRACKET', 'pose.select_relation', { relation: 'extend_child' }],
  ['shift ctrl M', 'pose.select_relation', { relation: 'mirror' }], ['L', 'pose.select_relation', { relation: 'linked' }],
  // (the Colliders workspace's picked shape: src/geometry/collider-tool.commands.js)
  ['G', 'collider.transform', { mode: 'grab' }], ['R', 'collider.transform', { mode: 'rotate' }], ['S', 'collider.transform', { mode: 'scale' }],
  ['R', 'pose.rotate'], ['G', 'pose.translate'], ['S', 'pose.resize'], ['LEFTMOUSE drag', 'pose.tweak'], ['alt R', 'pose.rot_clear'], ['alt G', 'pose.loc_clear'],
  ['I', 'clip.key_insert'], ['alt I', 'clip.key_delete'], ['shift I', 'pose.ik_add'], ['ctrl alt I', 'pose.ik_clear'],
  ['RIGHTMOUSE', 'pose.context_menu'],
  ['ctrl C', 'pose.copy'], ['ctrl V', 'pose.paste'], ['shift ctrl V', 'pose.paste', { flipped: true }],
  ['ctrl E', 'pose.push'], ['alt E', 'pose.relax'], ['shift E', 'pose.breakdown'], ['shift alt E', 'pose.blend_to_neighbor'],
  ['UP_ARROW', 'clip.key_jump', { next: true }], ['DOWN_ARROW', 'clip.key_jump', { next: false }],
  // (Weight Paint's keys, each only while it is on: src/viewport/weight-paint.js)
  ['alt W', 'clip.influence_paint'],
  ['LEFTMOUSE', 'paint.weight_paint'], ['ctrl LEFTMOUSE', 'paint.weight_paint', { tool: 'subtract' }], ['shift LEFTMOUSE', 'paint.weight_paint', { tool: 'blur' }],
  ['F', 'wm.radial_control', { of: 'radius' }], ['shift F', 'wm.radial_control', { of: 'strength' }],
  ['G', 'clip.curve_transform', { mode: 'grab' }], ['S', 'clip.curve_transform', { mode: 'scale' }], ['R', 'clip.curve_transform', { mode: 'rotate' }],
  ['LEFTMOUSE drag', 'clip.curve_tweak'],
  ...TOOL_SETTING_KEYS,
]);
