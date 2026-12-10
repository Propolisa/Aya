// The checks the Timeline's graph shows, chosen per device: every registered check (src/checks) on or off with its
// settings. Each frame kept is evaluated as it comes; a check turned on is evaluated over the whole history at once.
import { reactive, watch } from 'vue';
import { checks, evaluator } from '@/checks/registry.js';
import { metricFrame } from './frame.js';
import { prefJson, setPref } from '../store/device.js';

import.meta.glob('@/checks/**/*.js', { eager: true });

const STORE = 'aya:timeline:checks';
// { [check id]: { on, settings } }
export const chosen = reactive(prefJson(STORE));
let changes = 0;
watch(chosen, () => { changes++; setPref(STORE, chosen); }, { deep: true, flush: 'sync' });

export const settingsOf = (id) => checks.get(id)?.settings.safeParse(chosen[id]?.settings ?? {}).data ?? {};
// the checks on, in the registry's order, as evaluator() and Recordings take them
export const enabled = () => [...checks.values()].filter((c) => chosen[c.id]?.on).map((c) => ({ id: c.id, settings: settingsOf(c.id), label: c.label, unit: c.unit, limit: limitOf(c.id) }));
// a check's limit: its settings' own when they have one, else its default
export const limitOf = (id) => settingsOf(id).limit ?? checks.get(id)?.limit ?? null;

export function setCheck(id, { on, settings }) {
  if (!checks.has(id)) return false;
  chosen[id] = { on: on ?? chosen[id]?.on ?? false, settings: { ...chosen[id]?.settings, ...settings } };
  return true;
}

// Evaluates the checks on over a history tree's frames, each a Gym recorder's frame with its skeleton ({ names, parents });
// `world` is the live World (motion/contracts.js: ground, ray, sweep, markup). each(s, h) evaluates frame s of a chain (the
// branch played into) as it is kept, with what only the live frame has (`live`: its profile); fill(ids) evaluates those checks over every frame of every branch; both write the series.
export function checker(tree, layout, skeleton, world) {
  let made = null, madeAt = -1, prev = null, prevAt = -1, prevOn = null;
  const frameOf = (h, s) => metricFrame(layout, h.pose(s), { dt: h.step(s), note: h.note(s), skeleton, ground: world.ground });
  const write = (h, s, values) => { for (const [id, v] of Object.entries(values)) h.setValue(id, s, Number.isFinite(v) ? v : NaN); };
  function current() {
    if (madeAt !== changes) { const on = enabled(); made = on.length ? evaluator(on) : null; madeAt = changes; }
    return made;
  }
  return {
    each(s, h = tree.path(tree.tip), live = null) {
      const evaluate = current(); if (!evaluate) return;
      const frame = Object.assign(frameOf(h, s), live), before = prevAt === s - 1 && prevOn === h ? prev : h.live(s - 1) ? frameOf(h, s - 1) : null;
      write(h, s, evaluate(frame, before, world)); prev = frame; prevAt = s; prevOn = h;
    },
    fill(ids) {
      const evaluate = evaluator(enabled().filter((c) => ids.includes(c.id)));
      for (const { view: h, s0, s1 } of tree.spans()) {
        let before = h.live(s0 - 1) ? frameOf(h, s0 - 1) : null;
        for (let s = s0; s <= s1; s++) { const frame = frameOf(h, s); write(h, s, evaluate(frame, before, world)); before = frame; }
      }
    },
  };
}
