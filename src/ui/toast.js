// Short messages over the window for a few seconds, as games tell that a player joined or a pad disconnected
import { shallowReactive } from 'vue';

export const toasts = shallowReactive([]);
let made = 0;
export function toast(text, hint = '', ms = 5000) {
  const t = { id: ++made, text, hint };
  toasts.push(t);
  setTimeout(() => { const i = toasts.indexOf(t); if (i >= 0) toasts.splice(i, 1); }, ms).unref?.();
}
