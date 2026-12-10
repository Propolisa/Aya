// The field under the pointer, as Blender's active button: its User Interface keys (data-keymap) and its right-click
// menu act on it through ui.button in the context.
import { markRaw } from 'vue';
import { ui } from '@/ui/registry.js';
import { openMenu } from '@/ui/menu.js';

/** @param {{ path?: string, schema: object, label: string, value: unknown, commit: (value) => void, edit?: () => void }} button
 *  with getters for what changes; returns the attributes and handlers a field's root element takes */
export function useButton(button) {
  const raw = markRaw(button);
  return {
    'data-keymap': 'User Interface',
    onPointerenter: () => { ui.button = raw; },
    onContextmenu: (e) => { e.preventDefault(); ui.button = raw; openMenu('UI_MT_button_context', { x: e.clientX, y: e.clientY }); },
  };
}
