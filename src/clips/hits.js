// What lies under the pointer in the Clip editor: the row, the strip and the time, by the hit test of the canvas that
// draws them (an element with data-clip-strips)
import { pointer } from '@/ui/input/events.js';

const hits = new WeakMap();
export const clipHits = (el, at) => hits.set(el, at);
export const clipAtPointer = (target, x = pointer.x, y = pointer.y) => { const el = target?.closest?.('[data-editor], [data-area]')?.querySelector('[data-clip-strips]') ?? target?.closest?.('[data-clip-strips]'); return el && hits.get(el)?.(x, y); };
