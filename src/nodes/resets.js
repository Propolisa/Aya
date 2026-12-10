// A node whose state reset flashes orange for FLASH ms where it shows (the Node Editor, Pose Watch, the layer stack), from
// the runtime's reset counts (inspect().resets) in the frames the Timeline shows: a count risen since the frame before
import { reactive, watch } from 'vue';
import { shownFrame } from '@/timeline/live.js';

const FLASH = 400, counts = new Map(), lit = reactive(new Set()), timers = new Map();
watch(shownFrame, (f) => {
  for (const [key, n] of Object.entries(f?.readout?.resets ?? {})) {
    const at = `${f.runtime} ${key}`, was = counts.get(at); counts.set(at, n);
    if (was === undefined || n <= was) continue;
    lit.add(at); clearTimeout(timers.get(at)); timers.set(at, setTimeout(() => lit.delete(at), FLASH));
  }
});
// whether Character `character`'s node of runtime key `key` (a Group's: any of its layers) flashes now
export const flashing = (character, key) => !!key && [...lit].some((at) => at === `character:${character} ${key}` || at.startsWith(`character:${character} ${key}/`));
