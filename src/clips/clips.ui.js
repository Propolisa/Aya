// The Clip editor, as Blender's NLA editor and Sequencer in one: a Clip's tracks of strips over a ruler, composite strips
// unfolded in place or entered as groups are, the selected strip's properties in the sidebar, with how the Character
// previews the Clip and its raw data drawn on no Character; Record records from the playhead; and the Clips workspace,
// the 3D Viewport over it with the Properties editor beside.
import { h } from 'vue';
import { Film } from '@lucide/vue';
import { defineEditor, defineKeymap, defineMenu, definePanel, defineTypeUI, defineWorkspace, ui } from '@/ui/registry.js';
import '@/ui/screen/workspaces.js';
import { run, state } from '@/aya.js';
import { defineDropBox } from '@/ui/input/index.js';
import { clock } from '@/timeline/ruler.js';
import { followed, playing } from '@/playground/character.js';
import { posePreview } from './preview-pose.js';
import { clipAtPointer } from './hits.js';
import { libraries } from '@/core/library.js';
import { layout, regionState, showEditor } from '@/ui/screen/screen.js';
import { clipEditor, rows, shownClip } from './editor.js';
import { rereadItems, takesOf } from '@/mocap/takes.js';
import { shapeOf } from './graph.js';
import { isPose } from './poses.js';
import { isGameClip } from './game-clips.commands.js';
import { clipKeys, keptResolver, resolver } from './library.js';
import { compileClip } from './program.js';
import { preview } from './preview.js';
import { keyedBody } from './pose-mode.js';
import { editable } from './curves.commands.js';
import ClipEditor from './ClipEditor.vue';
import ClipHeader from './ClipHeader.vue';
import StripPanel from './StripPanel.vue';
import ClipPanel from './ClipPanel.vue';
import LayerStack from '@/motion/LayerStack.vue';
import PreviewPanel from './PreviewPanel.vue';
import BlueprintPanel from './BlueprintPanel.vue';
import './corpus.js';
import './record.js';
import './tags.js';
import './clock.js';
import './influence.commands.js';
import './loop.commands.js';
import './influence-paint.js';
import './pose-mode.ui.js';
import './markers.ui.js';
import { markerEdit } from './marker-band.js';
import './span.js';
import './time-warp.ui.js';

defineEditor({ id: 'clip', name: 'Clip Editor', icon: Film, group: 'Animation', main: ClipEditor, header: ClipHeader, sidebar: { shown: true, size: 240 },
  keymaps: ['Clip Editor', 'Clip Time', 'View2D'], menus: ['CLIP_MT_view', 'CLIP_MT_clip', 'CLIP_MT_add', 'CLIP_MT_strip', 'CLIP_MT_marker'] });
definePanel({ id: 'CLIP_PT_clip', editor: 'clip', region: 'sidebar', category: 'Clip', label: 'Clip', component: ClipPanel });
// (the Clip's own nodes, as a Character's Layers: a Mirror or an IK fix-up plays wherever a strip plays it)
definePanel({ id: 'CLIP_PT_layers', editor: 'clip', region: 'sidebar', category: 'Clip', label: 'Layers', poll: () => clipEditor.path?.startsWith('clips['), component: { render: () => h(LayerStack, { path: `${clipEditor.path}.layers` }) } });
definePanel({ id: 'CLIP_PT_strip', editor: 'clip', region: 'sidebar', category: 'Strip', label: 'Strip', component: StripPanel });
definePanel({ id: 'CLIP_PT_preview', editor: 'clip', region: 'sidebar', category: 'View', label: 'Preview', component: PreviewPanel });
definePanel({ id: 'CLIP_PT_blueprint', editor: 'clip', region: 'sidebar', category: 'View', label: 'Blueprint', component: BlueprintPanel });
// (the owner's layout: the Library beside the Clip viewport and its sidebar; the Clip editor beside the Graph Editor)
defineWorkspace({ id: 'clips', name: 'Clips', icon: Film, layout: { dir: 'column', size: 68, children: [
  { dir: 'row', size: 23, children: [{ editor: 'motion_browser', toolbar: false }, { editor: 'view3d', sidebar: true, settings: { shows: 'clip' } }] },
  { dir: 'row', size: 53, children: [{ editor: 'clip' }, { editor: 'graph' }] }] } });

const describe = (c) => { if (!c?.tracks) return ''; const s = shapeOf(c); return [s.kind === 'composite' ? 'Composite' : 'Basic', s.references.length && `follows ${s.references.length}`, s.baked && 'baked'].filter(Boolean).join(', '); };
// (its preview: Clips by weight posed at a share of their length, on the skeleton of the Character followed)
defineTypeUI('clips', { icon: Film, preview: (data, refs, at = 0.5) => posePreview(data, refs, at, followed()?.model?.skeleton), open: (id) => { showEditor('clip'); run('clip.open', { clip: id }).catch(() => {}); }, detail: describe });

const selected = () => clipEditor.selected;
const shownSidebar = () => { const area = layout.value?.areas[ui.area]; return !!area && regionState(area, 'sidebar').shown; };
defineMenu({ id: 'CLIP_MT_view', label: 'View', items: () => [
  { command: 'screen.region_toggle', input: { region: 'sidebar' }, label: 'Sidebar', checked: shownSidebar() }, '-',
  { command: 'view2d.view_all', label: 'Frame All' }, { command: 'marker.lines_toggle', checked: markerEdit.lines },
  { command: 'clip.warped_toggle', checked: clipEditor.warped }, '-',
  { command: 'clip.play', label: clipEditor.playing ? 'Pause' : 'Play' },
  { command: 'clip.change_frame', input: { time: 0 }, label: 'Jump to Start' }, '-', { menu: 'SCREEN_MT_area' },
] });
// the Clip shown: kept as another format, its edits folded in, or restored to what it was before
const shownPath = () => clipEditor.path || undefined;
defineMenu({ id: 'CLIP_MT_clip', label: 'Clip', items: () => [
  'clip.record', { command: 'clip.game_clip', checked: isGameClip() }, '-',
  { menu: 'CLIP_MT_loop' }, { menu: 'CLIP_MT_auto_keying' }, '-',
  ...['samples', 'components', 'keys'].map((to) => ({ command: 'clip.convert', input: { path: shownPath(), to }, label: to === 'keys' && keyedBody.value ? 'Reduce Keys' : `Convert to ${to[0].toUpperCase()}${to.slice(1)}` })),
  { command: 'clip.fold_edits', input: { path: shownPath() } }, '-', { command: 'clip.unbake', input: { path: shownPath() } }, 'clip.warp_apply_shown', '-',
  ...rereadItems(shownTake(), shownRecorded()), '-', 'clip.revert', 'clip.close',
] });
// (the take the Clip shown is, else the selected strip's, else its newest strip's that is one)
function shownTake() {
  const tracks = shownClip.value?.tracks ?? [], [, track, strip] = /tracks\[(\d+)\]\.strips\[(\d+)\]$/.exec(clipEditor.selected) ?? [];
  const keys = [clipEditor.path.match(/^clips\["(.+)"\]$/)?.[1], tracks[track]?.strips[strip]?.clip, ...tracks.flatMap((t) => t.strips ?? []).map((s) => s.clip).reverse()];
  const takes = takesOf(state.value), resolve = resolver(state.value);
  return keys.map((k) => k && (resolve(k)?.take?.id ?? k.split('/')[1])).find((id) => takes[id]);
}
// (a recorded or mocap Clip shown that keeps no take, by its id)
function shownRecorded() {
  const key = clipEditor.path.match(/^clips\["((?:recorded|mocap)\/[\w-]+)"\]$/)?.[1];
  return key && !resolver(state.value)(key)?.take ? key.split('/')[1] : undefined;
}
const stripItems = () => [
  { command: 'clip.enter', input: { path: selected() } }, 'clip.leave', { command: 'clip.fold', input: { path: selected() } }, '-',
  { command: 'clip.make_local', input: { path: selected() } }, { command: 'clip.bake', input: { path: selected() } }, { command: 'clip.unbake', input: { path: selected() } }, '-',
  { command: 'clip.strip_remove', input: { path: selected() } },
];
defineMenu({ id: 'CLIP_MT_strip', label: 'Strip', items: stripItems });
// Shift A: a pose as a strip at the playhead, held for a second
const poseKeys = () => { const resolve = keptResolver(state.value); return clipKeys(state.value).filter((k) => isPose(resolve(k), resolve)); };
defineMenu({ id: 'CLIP_MT_add', label: 'Add', items: () => [{ menu: 'CLIP_MT_add_pose', label: 'Pose' }] });
defineMenu({ id: 'CLIP_MT_add_pose', label: 'Pose', items: () => (poseKeys().length ? poseKeys().map((k) => ({ command: 'clip.strip_add', input: { path: shownPath(), clip: k, start: clipEditor.time }, label: k.split('/').pop() })) : [{ label: 'No poses yet', run: () => {}, disabled: true }]) });
defineMenu({ id: 'CLIP_MT_context_menu', label: 'Strip', items: stripItems });

defineKeymap('Clip Editor', [
  ['TAB', 'clip.enter'], ['shift TAB', 'clip.leave'], ['ctrl TAB', 'clip.leave'],
  ['SPACE', 'clip.play'], ['F2', 'clip.name_set'], ['shift R', 'clip.record'], ['HOME', 'view2d.view_all'],
  ['G', 'clip.strip_move'], ['ctrl B', 'clip.bake'], ['shift A', 'wm.call_menu', { name: 'CLIP_MT_add' }], ['X', 'clip.strip_remove'], ['DEL', 'clip.strip_remove'],
  ['RIGHTMOUSE', 'wm.call_menu', { name: 'CLIP_MT_context_menu' }],
]);
// the strips: a click selects (on nothing, it moves the playhead), a drag moves a strip, a double click folds it
defineKeymap('Clip Body', [['LEFTMOUSE double', 'clip.fold'], ['LEFTMOUSE click', 'clip.select'], ['LEFTMOUSE drag', 'clip.strip_move']]);
// the ruler: a click or drag scrubs, as Blender's does, over keys too; a Ctrl drag selects a span of time
defineKeymap('Clip Scrub', [['LEFTMOUSE', 'clip.change_frame'], ['ctrl LEFTMOUSE', 'clip.span_set']]);
// a time selection's ends
defineKeymap('Clip Span', [['LEFTMOUSE', 'clip.span_resize']]);

// Clips dropped (from the Library, the Outliner), each a read-only one as its editable copy (editable): on the
// Clip editor, strips where they fall, the first on the track under the pointer, the rest on new tracks; on the 3D
// Viewport, a Clip layer on the playing Character; on the Graph Editor, opened to edit
function dropPlace(at) {
  const hit = clipAtPointer(at.el, at.x, at.y), track = hit?.row?.path?.match(/^(.*)\.tracks\[(\d+)\]$/);
  return { start: Math.max(0, +(hit?.time ?? clipEditor.time).toFixed(3)), track: track?.[1] === clipEditor.path ? +track[2] : undefined };
}
const several = (items) => (items.length === 1 ? items[0].value : `${items.length} clips`);
defineDropBox({ id: 'clip.strips', type: 'clip', editor: 'clip',
  label: (items, at) => { if (!clipEditor.path && items.length === 1) return `Edit ${items[0].value}`; const { start, track } = dropPlace(at); return `Add ${several(items)} at ${clock(start)}${track === undefined ? ', on a new track' : ` on Track ${track + 1}`}`; },
  drop: async (items, at) => {
    // (one Clip dropped on an empty Clip editor is opened to edit, not wrapped in a new one)
    if (!clipEditor.path && items.length === 1) return run('clip.open', { clip: await editable(items[0].value) });
    const { start, track } = dropPlace(at);
    for (const [k, i] of items.entries()) await run('clip.strip_add', { path: clipEditor.path || undefined, clip: await editable(i.value), start, ...(k === 0 && track !== undefined && { track }) });
  } });
const character = () => state.value.characters?.[playing.character];
defineDropBox({ id: 'clip.play_on_character', type: 'clip', editor: 'view3d', poll: (items) => items.length === 1 && !!character(),
  label: (items) => `Play ${items[0].value} on ${character().name}`,
  drop: async (items) => run('layer.add', { path: `characters["${playing.character}"].layers`, kind: 'clip', settings: { clip: await editable(items[0].value) } }) });
defineDropBox({ id: 'clip.edit', type: 'clip', editor: 'graph', poll: (items) => items.length === 1,
  label: (items) => `Edit ${items[0].value}`, command: 'clip.edit', input: (items) => ({ clip: items[0].value }) });

// (for scripts: the editor's state and what it shows)
globalThis.aya = { ...globalThis.aya, clips: { run, editor: clipEditor, shown: () => shownClip.value, rows: () => rows.value, global: () => libraries.has('global'), preview,
  program: (clip = shownClip.value) => compileClip(clip, resolver(state.value)) } };
