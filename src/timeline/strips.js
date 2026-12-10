// The clips played, as strips along the Timeline: one each time what plays changes (a gait row or a move), with what
// the match saw when it chose it, at the history's time, along the branch shown.
import { computed, shallowRef, triggerRef } from 'vue';
import { library } from '@/motions/library.js';
import { pointer } from '@/ui/input/events.js';

const KEEP = 2000;
export const strips = shallowRef([]);

// a kept frame's note at time t: a new strip when it differs from the last
export function noteStrip(t, note) {
  const list = strips.value;
  if (!note || note === list.at(-1)?.note) return;
  list.push({ ...note, note, start: t });
  list.splice(0, list.length - KEEP);
  triggerRef(strips);
}
export const clearStrips = () => { strips.value = []; };
// the strips of a branch's whole chain
export function stripsOf(history) {
  strips.value = [];
  for (let s = history.first; s < history.end; s++) noteStrip(history.time(s), history.note(s));
}

// The runtime knows clips by name; the library has their files.
const byName = computed(() => new Map(Object.values(library.value).flat().map((c) => [c.name, c])));
export const clipOf = (strip) => byName.value.get(strip.name);

// the strip under the pointer, by the hit test of the editor drawing strips there (an element with data-strips)
const hits = new WeakMap();
export const stripHits = (el, at) => hits.set(el, at);
export const stripAtPointer = (target) => { const el = target?.closest?.('[data-strips]'); return el && hits.get(el)?.(pointer.x, pointer.y); };
