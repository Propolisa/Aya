// The Graph Editor's own commands: what it shows, its layout, and moving the playhead onto a series' peak.
import { z } from 'zod';
import { ref } from '@/core/refs.js';
import { defineCommand } from '@/core/commands.js';
import { pointer } from '@/ui/input/events.js';
import { graph } from './graph.js';
import { curves } from '@/clips/curves.js';
import { enabled, limitOf } from './checks.js';
import { scrubTo, shownHistory } from './live.js';
import { timeAtPx } from './view.js';

// px either side of the pointer a click looks for a peak in
const REACH = 12;

defineCommand({
  name: 'graph.mode_set', label: 'Graph Mode', effect: 'view',
  describe: "Show the quality checks over the Timeline, or the Clip editor's Clip as its principal components' curves to edit",
  input: z.object({ mode: z.enum(['checks', 'clip']), kind: z.string().optional().meta({ description: 'The channel kind of the Clip shown: body, face or shapes' }) }),
  run: (_, { mode, kind }) => { graph.mode = mode; if (kind) curves.kind = kind; },
});

defineCommand({
  name: 'graph.layout_set', label: 'Graph Layout', effect: 'view',
  describe: 'Draw the checks in lanes of their own, or overlaid in one, each scaled so their limits meet',
  input: z.object({ layout: z.enum(['lanes', 'overlay']) }), run: (_, { layout }) => { graph.layout = layout; },
});

// the frame of the largest value of a lane's series within REACH px of client x
function peakNear(h, lane, x) {
  const s0 = Math.max(h.first, h.frameAt(timeAtPx(x - REACH))), s1 = Math.min(h.end - 1, h.frameAt(timeAtPx(x + REACH)));
  let best = -1, most = -Infinity;
  for (const c of lane.series) for (let s = s0; s <= s1; s++) { const v = h.value(c.id, s) / lane.scale(c); if (v > most) { most = v; best = s; } }
  return best;
}

defineCommand({
  name: 'graph.peak_select', label: 'Go to Peak', effect: 'view', poll: () => !!shownHistory()?.count,
  describe: 'Move the playhead onto a peak: the highest value near the pointer in the Graph Editor, or the highest of a check over the Timeline',
  input: z.object({ check: ref('checks', 'The check; every check on when left out').optional() }),
  run: (_, { check }) => {
    const h = shownHistory(), ids = check ? [check] : enabled().map((c) => c.id);
    let best = -1, most = -Infinity;
    for (const id of ids) for (let s = h.first; s < h.end; s++) { const v = h.value(id, s) / (limitOf(id) || 1); if (v > most) { most = v; best = s; } }
    if (best >= 0) scrubTo(h.time(best));
  },
  invoke: (_, __, event) => {
    const el = event?.target?.closest?.('[data-graph]'); if (!el) return false;
    const r = el.getBoundingClientRect(), x = pointer.x - r.left, y = pointer.y - r.top, h = shownHistory();
    const lane = el.lanes().find((l) => y >= l.top && y < l.top + l.height), s = lane ? peakNear(h, lane, x) : -1;
    scrubTo(s >= 0 ? h.time(s) : timeAtPx(x));
    return true;
  },
});
