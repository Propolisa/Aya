// The Timeline: the live scene's history tree under the 3D Viewport in the Play workspace, to scrub, play on from, and keep
// spans of as Recordings. It was the Played editor; saved layouts that show that still show this.
import { ChartGantt } from '@lucide/vue';
import { defineEditor, defineKeymap, defineMenu } from '@/ui/registry.js';
import { stageState } from '../viewport/view.js';
import TimelineEditor from './TimelineEditor.vue';
import TimelineHeader from './TimelineHeader.vue';
import { forks, timeline } from './live.js';

defineEditor({ id: 'timeline', was: ['played'], name: 'Timeline', icon: ChartGantt, group: 'Animation', main: TimelineEditor, header: TimelineHeader,
  keymaps: ['Timeline', 'Frames', 'View2D'], menus: ['TIMELINE_MT_view', 'TIMELINE_MT_playback', 'TIMELINE_MT_range'] });

defineMenu({ id: 'TIMELINE_MT_view', label: 'View', items: () => [
  { command: 'view2d.view_all', label: 'Frame All' },
  { command: 'view2d.view_selected', label: 'Frame Range' }, '-',
  { command: 'view2d.zoom', input: { delta: 1 }, label: 'Zoom In' },
  { command: 'view2d.zoom', input: { delta: -1 }, label: 'Zoom Out' }, '-',
  'timeline.history_set', 'timeline.clear', '-',
  { command: 'timeline.settings_mode', input: { mode: 'fork' }, label: 'Settings Changes Fork', checked: forks.mode === 'fork' },
  { command: 'timeline.settings_mode', input: { mode: 'recompute' }, label: 'Settings Changes Recompute', checked: forks.mode === 'recompute' }, '-',
  { command: 'timeline.compare', label: 'Compare All Tracks' }, { command: 'timeline.compare_stop', label: 'Stop Comparing' }, '-',
  { menu: 'SCREEN_MT_area' },
] });

defineMenu({ id: 'TIMELINE_MT_playback', label: 'Playback', items: () => [
  { command: 'screen.animation_play', label: timeline.replaying || (!timeline.recording && stageState.playing && !timeline.scrubbing) ? 'Pause' : 'Play' }, '-',
  { command: 'screen.frame_jump', input: { end: false }, label: 'Jump to Start' },
  { command: 'screen.frame_jump', input: { end: true }, label: 'Jump to Newest' },
  { command: 'screen.frame_offset', input: { delta: -1 }, label: 'Previous Frame' },
  { command: 'screen.frame_offset', input: { delta: 1 }, label: 'Next Frame' }, '-',
  { command: 'timeline.record', input: { on: !timeline.taking }, label: timeline.taking ? 'Stop and Save' : 'Record', checked: !!timeline.taking },
] });

const rangeItems = () => [
  'timeline.save_recording', 'timeline.submit_review', 'timeline.report_moment', '-',
  { command: 'timeline.range_set', input: { mark: 'in' }, label: 'Set In at Playhead' },
  { command: 'timeline.range_set', input: { mark: 'out' }, label: 'Set Out at Playhead' },
  'timeline.range_clear',
];
defineMenu({ id: 'TIMELINE_MT_range', label: 'Range', items: rangeItems });
defineMenu({ id: 'TIMELINE_MT_context_menu', label: 'Timeline', items: () => [...rangeItems(), '-', { command: 'screen.frame_jump', input: { end: true }, label: 'Jump to Newest' }, 'recording.close'] });

// Blender's Frames keymap, in the Timeline and the Graph Editor: the arrows step and jump, Space plays; I and O mark
// the range's ends as Blender's preview range is set, Alt P clears it.
defineKeymap('Frames', [
  ['LEFT_ARROW repeat', 'screen.frame_offset', { delta: -1 }],
  ['RIGHT_ARROW repeat', 'screen.frame_offset', { delta: 1 }],
  ['shift LEFT_ARROW', 'screen.frame_jump', { end: false }],
  ['shift RIGHT_ARROW', 'screen.frame_jump', { end: true }],
  ['SPACE', 'screen.animation_play'],
  ['I', 'timeline.range_set', { mark: 'in' }],
  ['O', 'timeline.range_set', { mark: 'out' }],
  ['alt P', 'timeline.range_clear'],
]);
defineKeymap('Timeline', [['RIGHTMOUSE', 'wm.call_menu', { name: 'TIMELINE_MT_context_menu' }]]);
// the ruler (Blender's scrubbing region) and the branches: a press scrubs, or with the Select tool chooses a range (along
// the chain joining its ends); Ctrl gives the other
const PRESS = [['ctrl LEFTMOUSE', 'timeline.press', { other: true }], ['LEFTMOUSE', 'timeline.press']];
defineKeymap('Time Scrub', PRESS);
defineKeymap('Playhead', [['LEFTMOUSE', 'anim.change_frame']]);
// the range's edges: a drag moves that end
defineKeymap('Range Edge', [['LEFTMOUSE', 'timeline.range_set']]);
defineKeymap('Time Branches', PRESS);
defineKeymap('Time Body', [['LEFTMOUSE double', 'timeline.open_clip'], ['LEFTMOUSE', 'anim.change_frame']]);
