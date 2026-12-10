// Clip > Loop (loop.js): Find Loop Points marks the trim pair that loops best, so the Clip's ends snap to them; Match Loop
// spreads what is left of the seam across the Clip as an edit, which Unbake takes off again.
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { parsePath } from '@/core/paths.js';
import { uid } from '@/core/uid.js';
import { defineMenu } from '@/ui/registry.js';
import { chosen, setIn } from './clips.commands.js';
import { rebaked } from './curves.commands.js';
import { ClipBody } from './clip.js';
import { valueAt } from './library.js';
import { bake, formatOf, played } from './formats.js';
import { compared } from './reduce.js';
import { Marker } from './markers.js';
import { FALLOFFS, fall, keyTolerance } from './tool-settings.js';
import { bestLoop, loopGap, loopMatched, trimmed } from './loop.js';
import { toast } from '@/ui/toast.js';

export const LOOPER = 'loop';
const Path = z.string().optional().meta({ description: "The Clip's data path; the Clip editor's Clip when left out" });
const rounded = (t) => +t.toFixed(4), clipTime = (f, fps) => `${(f / fps).toFixed(2)} s`;
const gapLine = (g) => `${g.cm.toFixed(2)} cm, ${g.deg.toFixed(2)} deg and ${g.speed.toFixed(0)} cm/s at the ${g.joint}`;
// the Clip a loop command acts on and its own body
function bodyOf(ctx, path = chosen.clip()) {
  const keys = parsePath(path || ''), value = keys[0] === 'clips' && valueAt(ctx.doc.data, keys);
  if (!value) throw new CommandError('no Clip given or shown');
  const clip = ClipBody.parse(value), body = clip.data.body;
  if (!body || !formatOf(body)) throw new CommandError('the Clip keeps no body of its own to loop');
  return { path, keys, clip, body };
}

// (the Clip's footfalls as Label Motion marks them, in its body's frames)
const footfallsOf = (clip, fps) => clip.markers.filter((m) => m.event.kind === 'footfall' && m.event.part).map((m) => ({ part: m.event.part, at: Math.round(m.at * fps) }));
let found = '';
defineCommand({
  name: 'clip.loop_find', label: 'Find Loop Points', effect: 'edit',
  describe: "Mark the trim pair that loops best, at least one cycle apart (at the same foot's footfalls where Label Motion marked them) with the least jump in pose and speed at its seam, as computed markers 'loop in' and 'loop out' that the Clip's ends snap to; those from before are replaced",
  input: z.object({ path: Path }),
  run: (ctx, { path }) => {
    const { keys, clip, body } = bodyOf(ctx, path), best = bestLoop(body, keyTolerance(), footfallsOf(clip, body.fps)); if (!best) throw new CommandError('the Clip is too short to loop');
    const marks = [['loop in', best.from], ['loop out', best.to]].map(([name, f]) => Marker.parse({ id: uid(), name, at: rounded(f / body.fps), source: 'computed', by: LOOPER, note: `Loops with a seam of ${gapLine(best)}` }));
    setIn(ctx, [...keys, 'markers'], [...clip.markers.filter((m) => m.by !== LOOPER), ...marks]);
    found = `Loops best from ${clipTime(best.from, body.fps)} to ${clipTime(best.to, body.fps)}, a ${best.lamp} seam of ${gapLine(best)}`;
    return marks.map((m) => m.at);
  },
  readout: () => found,
});
let matched = '';
defineCommand({
  name: 'clip.loop_match', label: 'Match Loop', effect: 'edit',
  describe: "Make the Clip loop: cut to its 'loop in' and 'loop out' markers when it has them, then its end-to-start difference in pose and speed spread across it as an edit, eased in by a falloff, so its last frame flows on into its first; its travel over the ground and the way it turns are kept. Components are kept as samples to take it. Unbake takes it off",
  input: z.object({ path: Path, falloff: z.enum(Object.keys(FALLOFFS)).default('smooth').meta({ description: 'How the change grows from the start to the end' }) }),
  run: (ctx, { path, falloff }) => {
    const { path: at, keys, clip, body } = bodyOf(ctx, path), tol = keyTolerance(), fps = body.fps;
    const [from, to] = ['loop in', 'loop out'].map((name) => clip.markers.find((m) => m.by === LOOPER && m.name === name)), span = from && to && to.at > from.at;
    const source = (d) => (formatOf(d).id === 'components' ? bake(d, 'samples') : d), cut = (d) => (span ? trimmed(source(d), Math.round(from.at * fps), Math.round(to.at * fps)) : source(d));
    let before = null, after = null;
    const out = rebaked(ctx, at, ['body'], (d) => { const loop = cut(d); before = loopGap(loop, tol); try { after = loopMatched(loop, tol, (u) => fall(falloff, 1 - u)); } catch (e) { throw new CommandError(e.message); } return after; });
    // (cut to the span, its markers move with it and those outside it go; the loop markers, its ends now, go too)
    const kept = span ? clip.markers.filter((m) => m.by !== LOOPER).map((m) => ({ ...m, at: rounded(m.at - from.at), ...(m.end !== undefined && { end: rounded(m.end - from.at) }) })).filter((m) => m.at >= 0 && (m.end ?? m.at) <= to.at - from.at + 1e-6) : null;
    if (kept) setIn(ctx, [...keys, 'markers'], kept);
    const dropped = kept ? clip.markers.filter((m) => m.by !== LOOPER).length - kept.length : 0;
    const gap = loopGap(after, tol), moved = compared('body', played('body', cut(body)), played('body', after)), far = !span && before.lamp === 'red';
    const lines = [span ? `Cut to loop in and loop out (${from.at.toFixed(2)} to ${to.at.toFixed(2)} s${dropped ? `, ${dropped} markers outside it dropped` : ''})` : 'The whole Clip',
      `seam ${gapLine(before)} to ${gapLine(gap)}`, far ? `moved frames up to ${moved.cm.toFixed(0)} cm: Find Loop Points first` : `frames moved at most ${moved.cm.toFixed(2)} cm (${moved.joint})`];
    matched = lines.join('; ');
    if (far) toast(`Match Loop moved frames up to ${moved.cm.toFixed(0)} cm: Find Loop Points first`);
    return out;
  },
  readout: () => matched,
});
defineMenu({ id: 'CLIP_MT_loop', label: 'Loop', items: () => ['clip.loop_find', 'clip.loop_match'] });
