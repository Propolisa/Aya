// Aya's input: Blender's events, keymaps, modal tools, menus and status hints. Start it once with the app and mount
// ui/Overlay.vue once, which draws the menus, dialogs and gestures.
import '../keymaps/default.js';
import '../menus/topbar.js';
import { listen } from './events.js';
import { listenSystemDrops } from './dnd.js';
import { startHints } from './hints.js';

let started = false;
export function startInput() {
  if (started) return;
  started = true; listen(); listenSystemDrops(); startHints();
}
export { addModal, pointer } from './events.js';
export { keyFor } from './keymap.js';
export { invoke } from './invoke.js';
export { dragValue } from './drag.js';
export { defineDropBox, startDrag, vDrag } from './dnd.js';
export { defineSelection } from './select.commands.js';
export { defineView2D } from './view2d.commands.js';
