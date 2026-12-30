// The Mocap workspace: the camera or a clip with its landmarks beside the 3D Viewport, whose playing Character a Mocap
// layer drives from the camera, the Face editor under it with As Played on, to see the face the capture plays.
import { markRaw, watch, watchEffect } from 'vue';
import { Camera } from '@lucide/vue';
import { defineEditor, definePanel, defineWorkspace, ui } from '@/ui/registry.js';
import { clipEditor, openClip } from '@/clips/editor.js';
import '@/ui/screen/workspaces.js';
import { local } from '@/data/data.js';
import { run, state } from '@/aya.js';
import MocapView from './MocapView.vue';
import MocapHeader from './MocapHeader.vue';
import MocapFooter from './MocapFooter.vue';
import CapturePanel from './CapturePanel.vue';
import CamerasSetup from './CamerasSetup.vue';
import MatchFigure from './MatchFigure.vue';
import TakeEngines from './TakeEngines.vue';
import MocapLayerPanel from './MocapLayerPanel.vue';
import { widgets } from '@/ui/props/schema.js';
import { takeRows, takesOf } from './takes.js';
import { importVideos } from './import.commands.js';
import { capture, latest } from './capture.js';
import { stats } from './feed.js';
import { mocapLayer, session, setMatch } from './session.js';
import { live } from './live-face.js';
import { several } from './views.js';
import './mocap.commands.js';
import './capture-paint.js';
import { faceCage } from '@/playground/face-cage.js';
import { defineDropBox } from '@/ui/input/index.js';

defineEditor({ id: 'mocap', name: 'Mocap', icon: Camera, group: 'Data', main: MocapView, header: MocapHeader, footer: MocapFooter, sidebar: { size: 340 }, single: true });
// (its sidebar, N: how the camera is read, several cameras, and the playing Character's Mocap layer, as Properties shows it)
definePanel({ id: 'MOCAP_PT_capture', editor: 'mocap', region: 'sidebar', category: 'Capture', label: 'Capture', component: CapturePanel });
definePanel({ id: 'MOCAP_PT_cameras', editor: 'mocap', region: 'sidebar', category: 'Cameras', label: 'Several Cameras', component: CamerasSetup });
definePanel({ id: 'MOCAP_PT_layer', editor: 'mocap', region: 'sidebar', category: 'Layer', label: 'Mocap Layer', component: MocapLayerPanel });
// (the Clip editor under the video, on a new Clip each time the workspace opens: kept once something is recorded or added;
// the Face editor's As Played on as it opens)
defineWorkspace({ id: 'mocap', name: 'Mocap', icon: Camera, devServer: true, layout: { dir: 'row', size: 50, children: [{ dir: 'column', size: 68, children: [{ editor: 'mocap' }, { editor: 'clip' }] }, { dir: 'column', size: 62, children: [{ editor: 'view3d' }, { editor: 'face_cage' }] }] } });
watch(() => ui.workspace, (id) => { if (id !== 'mocap') return; if (!clipEditor.recording) openClip(''); faceCage.result = true; }, { immediate: true });

widgets.set('mocap-match', markRaw(MatchFigure));
widgets.set('mocap-take-engines', markRaw(TakeEngines));
// (videos dropped from the system are imported as Open Video imports them)
const videos = (items) => items.filter((i) => i.mime?.startsWith('video/'));
defineDropBox({ id: 'mocap.read_video', type: 'file', editor: 'mocap', poll: (items) => videos(items).length > 0 && !session.busy,
  label: (items) => (videos(items).length > 1 ? `Import ${videos(items).length} videos as takes` : `Read ${videos(items)[0].label} into the Clip shown`), drop: (items) => importVideos(videos(items).map((i) => i.value)) });
watchEffect(() => { local.value = takeRows.value; });
// (for scripts: the live Mocap check drives the workspace through these)
globalThis.aya = { ...globalThis.aya, mocap: { capture, stats, session, layer: () => mocapLayer.value, importVideos, setMatch, run, takes: () => takesOf(state.value), several, get latest() { return latest.value; }, set latest(v) { latest.value = v; }, live } };
