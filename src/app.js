import { reactive, shallowRef } from 'vue';

// The assistant's panel: open, and working on a reply.
export const app = reactive({ assistant: false, thinking: false });
// The clip open in the viewer, from any editor.
export const viewing = shallowRef(null);
