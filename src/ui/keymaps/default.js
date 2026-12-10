// Aya's keymaps, following Blender's default keymap with left-click select. An editor lists the ones it uses (its own
// first), which act in its main region; a field takes 'User Interface' first; 'Screen' and 'Window' apply everywhere.
import { defineKeymap } from '../registry.js';

defineKeymap('Window', [
  ['F3', 'wm.search_menu'],
  ['ctrl K', 'wm.search_menu'],
  ['ctrl Z repeat', 'ed.undo'],
  ['shift ctrl Z repeat', 'ed.redo'],
  ['ctrl alt Z', 'ed.undo_history'],
  ['F9', 'screen.redo_last'],
  // (Aya's own key, not one of Blender's)
  ['F8', 'timeline.report_moment'],
  ['ctrl ,', 'screen.userpref_show'],
  ['ctrl S', 'wm.save_mainfile'],
  ['F1', 'wm.doc_view_manual_ui_context'],
]);

defineKeymap('Screen', [
  ['ctrl SPACE', 'screen.screen_full_area'],
  ['ctrl alt SPACE', 'screen.screen_full_area', { use_hide_panels: true }],
  // Chrome keeps Blender's Ctrl Page Up and Page Down for its tabs, so Alt comes first and menus show it.
  ['alt PAGE_UP', 'screen.workspace_cycle', { direction: 'prev' }],
  ['alt PAGE_DOWN', 'screen.workspace_cycle', { direction: 'next' }],
  ['ctrl PAGE_UP', 'screen.workspace_cycle', { direction: 'prev' }],
  ['ctrl PAGE_DOWN', 'screen.workspace_cycle', { direction: 'next' }],
  ['T', 'screen.region_toggle', { region: 'toolbar' }],
  ['N', 'screen.region_toggle', { region: 'sidebar' }],
]);

const GESTURES = [
  ['LEFTMOUSE drag', 'ui.select_box'],
  ['shift LEFTMOUSE drag', 'ui.select_box', { mode: 'add' }],
  ['ctrl LEFTMOUSE drag', 'ui.select_box', { mode: 'subtract' }],
  ['B', 'ui.select_box'],
  ['C', 'ui.select_circle'],
  ['ctrl RIGHTMOUSE drag', 'ui.select_lasso'],
  ['shift ctrl RIGHTMOUSE drag', 'ui.select_lasso', { mode: 'subtract' }],
];

// Selecting items as the 3D View does: Shift click toggles.
defineKeymap('Select', [
  ['LEFTMOUSE click', 'ui.select_pick'],
  ['shift LEFTMOUSE click', 'ui.select_pick', { mode: 'toggle' }],
  ...GESTURES,
]);

// Selecting files as the File Browser does: Ctrl click toggles, Shift click selects up to the item.
defineKeymap('File Select', [
  ['LEFTMOUSE click', 'ui.select_pick'],
  ['ctrl LEFTMOUSE click', 'ui.select_pick', { mode: 'toggle' }],
  ['shift LEFTMOUSE click', 'ui.select_pick', { mode: 'range' }],
  ...GESTURES,
]);

// Select all, none and the inverse through an editor's own select_all command.
export const selectAll = (command) => [
  ['A', command, { action: 'select' }],
  ['alt A', command, { action: 'deselect' }],
  ['ctrl I', command, { action: 'invert' }],
];

defineKeymap('View2D', [
  ['MIDDLEMOUSE', 'view2d.pan'],
  ['TRACKPADPAN any', 'view2d.pan'],
  ['WHEELUPMOUSE', 'view2d.zoom', { delta: 1 }],
  ['WHEELDOWNMOUSE', 'view2d.zoom', { delta: -1 }],
  ['NUMPAD_PLUS repeat', 'view2d.zoom', { delta: 1 }],
  ['NUMPAD_MINUS repeat', 'view2d.zoom', { delta: -1 }],
  ['TRACKPADZOOM any', 'view2d.zoom'],
  ['HOME', 'view2d.view_all'],
  ['NUMPAD_PERIOD', 'view2d.view_selected'],
]);

// The field under the pointer, as Blender's button handlers: copy, paste, reset and start typing.
defineKeymap('User Interface', [
  ['ctrl C', 'ui.copy_value'],
  ['ctrl V', 'ui.paste_value'],
  ['shift ctrl C', 'ui.copy_data_path'],
  ['BACK_SPACE', 'ui.reset_default'],
  ['RET', 'ui.edit_value'],
]);

defineKeymap('Info', [
  ['A', 'info.select_all', { action: 'select' }],
  ['alt A', 'info.select_all', { action: 'deselect' }],
  ['ctrl C', 'info.copy'],
  ['X', 'info.delete'],
  ['DEL', 'info.delete'],
]);

// Blender's Outliner: click activates, Ctrl click extends, Shift click selects a range; arrows walk the rows.
defineKeymap('Outliner', [
  ['LEFTMOUSE click', 'outliner.item_activate'],
  ['ctrl LEFTMOUSE click', 'outliner.item_activate', { mode: 'extend' }],
  ['shift LEFTMOUSE click', 'outliner.item_activate', { mode: 'range' }],
  ['LEFTMOUSE double', 'outliner.item_rename'],
  ['F2', 'outliner.item_rename'],
  ['X', 'outliner.delete'],
  ['DEL', 'outliner.delete'],
  ['ctrl C', 'outliner.copy_path'],
  ['ctrl V', 'outliner.paste_path'],
  ['RIGHTMOUSE', 'outliner.operation'],
  ['UP_ARROW repeat', 'outliner.select_walk', { direction: 'UP' }],
  ['DOWN_ARROW repeat', 'outliner.select_walk', { direction: 'DOWN' }],
  ['LEFT_ARROW', 'outliner.select_walk', { direction: 'LEFT' }],
  ['RIGHT_ARROW', 'outliner.select_walk', { direction: 'RIGHT' }],
  ['ctrl F', 'outliner.start_filter'],
  ['NUMPAD_PERIOD', 'outliner.show_active'],
  ['PERIOD', 'outliner.show_active'],
  ...selectAll('outliner.select_all'),
  ['B', 'ui.select_box'],
  ['LEFTMOUSE drag', 'ui.select_box'],
  ['shift LEFTMOUSE drag', 'ui.select_box', { mode: 'add' }],
  ['ctrl LEFTMOUSE drag', 'ui.select_box', { mode: 'subtract' }],
]);

defineKeymap('Motion Browser', [
  ...selectAll('motions.select_all'),
  ['ctrl A', 'motions.select_all', { action: 'select' }],
  ['ESC', 'motions.select_all', { action: 'deselect' }],
  ['LEFTMOUSE double', 'motions.open'],
  ['RIGHTMOUSE', 'wm.call_menu', { name: 'MOTIONS_MT_context_menu' }],
]);

// The Atlas: picking as the owner asked (Shift click extends, Ctrl click toggles), Blender's keyed gestures, Shift
// right-click for the cursor; a left-drag is the active tool's (atlas/tools.js).
defineKeymap('Atlas', [
  ...selectAll('atlas.select_all'),
  ['LEFTMOUSE click', 'ui.select_pick'],
  ['shift LEFTMOUSE click', 'ui.select_pick', { mode: 'extend' }],
  ['ctrl LEFTMOUSE click', 'ui.select_pick', { mode: 'toggle' }],
  ['LEFTMOUSE double', 'motions.open'],
  ['B', 'ui.select_box'],
  ['C', 'ui.select_circle'],
  ['ctrl RIGHTMOUSE drag', 'ui.select_lasso'],
  ['shift ctrl RIGHTMOUSE drag', 'ui.select_lasso', { mode: 'subtract' }],
  ['shift RIGHTMOUSE', 'atlas.cursor_set'],
  ['RIGHTMOUSE', 'wm.call_menu', { name: 'ATLAS_MT_context_menu' }],
]);

// The Atlas's view, navigated as Blender's 3D View: orbit, pan and zoom by the middle button, wheel or trackpad, the
// numpad's axis views and perspective switch, framing.
defineKeymap('Atlas View', [
  ['MIDDLEMOUSE', 'atlas.view_rotate'],
  ['shift MIDDLEMOUSE', 'atlas.view_move'],
  ['ctrl MIDDLEMOUSE', 'atlas.view_zoom'],
  ['WHEELUPMOUSE', 'atlas.view_zoom', { delta: 1 }],
  ['WHEELDOWNMOUSE', 'atlas.view_zoom', { delta: -1 }],
  ['NUMPAD_PLUS repeat', 'atlas.view_zoom', { delta: 1 }],
  ['NUMPAD_MINUS repeat', 'atlas.view_zoom', { delta: -1 }],
  ['TRACKPADPAN any', 'atlas.view_rotate'],
  ['shift TRACKPADPAN any', 'atlas.view_move'],
  ['ctrl TRACKPADPAN any', 'atlas.view_zoom'],
  ['TRACKPADZOOM any', 'atlas.view_zoom'],
  ['NUMPAD_1', 'atlas.view_axis', { type: 'front' }],
  ['ctrl NUMPAD_1', 'atlas.view_axis', { type: 'back' }],
  ['NUMPAD_3', 'atlas.view_axis', { type: 'right' }],
  ['ctrl NUMPAD_3', 'atlas.view_axis', { type: 'left' }],
  ['NUMPAD_7', 'atlas.view_axis', { type: 'top' }],
  ['ctrl NUMPAD_7', 'atlas.view_axis', { type: 'bottom' }],
  ['NUMPAD_5', 'atlas.view_persportho'],
  ['HOME', 'atlas.view_all'],
  ['NUMPAD_PERIOD', 'atlas.view_selected'],
]);
