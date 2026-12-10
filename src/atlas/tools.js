// The Atlas's tools, as Blender's toolbar: what a left-drag does, each a keymap that acts first while its tool is active.
// Shift adds to the selection and Ctrl takes from it, as with Blender's select tools.
import { BoxSelect, Crosshair, CircleDashed, LassoSelect } from '@lucide/vue';
import { defineKeymap } from '@/ui/registry.js';

export const TOOL_KEYMAPS = { select_box: 'Atlas Tool: Select Box', select_circle: 'Atlas Tool: Select Circle', select_lasso: 'Atlas Tool: Select Lasso', cursor: 'Atlas Tool: Cursor' };
export const TOOL_ICONS = { select_box: BoxSelect, select_circle: CircleDashed, select_lasso: LassoSelect, cursor: Crosshair };

const dragged = (command) => [['LEFTMOUSE drag', command, { mode: 'set' }], ['shift LEFTMOUSE drag', command, { mode: 'add' }], ['ctrl LEFTMOUSE drag', command, { mode: 'subtract' }]];
defineKeymap(TOOL_KEYMAPS.select_box, dragged('ui.select_box'));
defineKeymap(TOOL_KEYMAPS.select_circle, dragged('ui.select_circle'));
defineKeymap(TOOL_KEYMAPS.select_lasso, dragged('ui.select_lasso'));
defineKeymap(TOOL_KEYMAPS.cursor, [['LEFTMOUSE', 'atlas.cursor_set']]);
