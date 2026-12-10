// The Camera in the Outliner and the Properties editor: how far it follows and where it pivots, how it keeps out of
// solids and handles what stands between, and how that is drawn. The 3D Viewport's View > Cameras menu applies presets.
import { h } from 'vue';
import { Video } from '@lucide/vue';
import { defineMenu, definePanel, defineTypeUI } from '@/ui/registry.js';
import { activePath } from '@/ui/props/active.js';
import Prop from '@/ui/props/Prop.vue';
import { state } from '@/aya.js';
import { CAMERA_PRESETS, PLAYER_VIEWS, playCamera, playCameraId } from '@/motion/camera.js';

defineTypeUI('cameras', { context: 'scene', icon: Video, detail: (c) => `${c.occlusion}, ${c.distance} m` });
const props = (fields) => () => h('div', { class: 'flex flex-col gap-1' }, fields.map((f) => h(Prop, { path: `${activePath('cameras')}.${f}` })));
const panel = (id, label, fields, closed) => definePanel({ id, label, closed, editor: 'properties', region: 'main', category: 'cameras', poll: () => !!activePath('cameras'), component: { render: props(fields) } });
panel('CAMERA_PT_follow', 'Follow', ['distance', 'nearest', 'farthest', 'pivot', 'height', 'shoulder', 'lag']);
panel('CAMERA_PT_occlusion', 'Occlusion', ['occlusion', 'probe', 'closest', 'closestMetres', 'minOcclusion', 'thin', 'dampIn', 'dampOut']);
panel('CAMERA_PT_occluders', 'Occluders', ['look', 'fade', 'opacity']);
panel('CAMERA_PT_players', 'Players', ['players']);

// the preset the project's Camera links, Default when it has none
export const cameraPresetOf = (data) => { const c = data.cameras?.[playCameraId(data)]; return c ? c.link?.id ?? null : 'default'; };
defineMenu({ id: 'VIEW3D_MT_camera_presets', label: 'Camera Presets', items: () => Object.entries(CAMERA_PRESETS).map(([preset, p]) => ({
  command: 'camera.preset_apply', input: { preset }, label: p.name, checked: cameraPresetOf(state.value) === preset })) });
const VIEW_LABELS = { shared: 'Shared Camera', vertical: 'Split Side by Side', horizontal: 'Split One over the Other' };
defineMenu({ id: 'VIEW3D_MT_camera_players', label: 'Players View', items: () => Object.keys(PLAYER_VIEWS).map((view) => ({
  command: 'camera.players_view', input: { view }, label: VIEW_LABELS[view], checked: playCamera(state.value).players === view })) });
