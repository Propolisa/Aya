// One selection for the Library, shared so commands read and set it. The pointer and keys select through the
// Library's keymap (click, Ctrl click, Shift click, drag, B, C, A), as Blender's File Browser does.
import { shallowRef } from 'vue';

export const picked = shallowRef(new Set());
export const select = (keys) => { picked.value = new Set(keys); };
