// Blender's tooltips: after a short rest over a field or button, its label, description, data path or command, and key.
// v-tip="{ command: 'ed.undo' }" or v-tip="() => ({ label, description, path })".
import { shallowRef, watch } from 'vue';
import { commands } from '@/core/commands.js';
import { keyFor } from '@/ui/input/keymap.js';
import { sourceAt } from '@/core/library.js';
import { parsePath } from '@/core/paths.js';
import { state } from '@/aya.js';
import { used } from '@/input/devices.js';

export const tip = shallowRef(null);
const DELAY = 500;
let timer = 0;

const resolve = (value) => {
  const info = typeof value === 'function' ? value() : value, c = info?.command && commands.get(info.command);
  return c ? { label: c.label ?? c.name, description: c.describe, keys: keyFor(c.name, info.input), ...info } : info && { ...info, ...libraryOf(info.path) };
};
// where a linked value comes from, and the library's value when the project changed it, as Blender's tooltip names it
function libraryOf(path) {
  const source = path && sourceAt(state.value, parsePath(path));
  if (!source) return {};
  const text = source.local ? `Added here; ${source.from} has none` : source.custom ? `Changed here; ${source.from} has ${JSON.stringify(source.theirs) ?? 'none'}` : `From ${source.from}`;
  return { source: text, custom: source.local || source.custom };
}
const hideTip = () => { clearTimeout(timer); tip.value = null; };
function enter(e) {
  hideTip();
  if (e.buttons || e.pointerType === 'touch' || used.kind === 'gamepad') return;
  const el = e.currentTarget;
  timer = setTimeout(() => { const info = resolve(el.tipValue); if (info) tip.value = { ...info, rect: el.getBoundingClientRect() }; }, DELAY);
}

export const vTip = {
  mounted(el, { value }) {
    el.tipValue = value;
    el.addEventListener('pointerenter', enter);
    for (const type of ['pointerleave', 'pointerdown', 'wheel']) el.addEventListener(type, hideTip);
  },
  updated(el, { value }) { el.tipValue = value; },
  beforeUnmount: hideTip,
};
addEventListener('keydown', hideTip, true);
// (a tip is the pointer's: it goes when the pad or a touch takes over)
watch(() => used.kind, hideTip);
