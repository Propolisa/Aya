// The Timeline's commands: the playhead (scrubbing the live scene's history, stepping and jumping), the range, the
// history's settings, and keeping a range as a Recording or sending it for review. Scrubbing and the range change what
// is shown and played, never the document; saving and reviewing edit it, so undo covers them.
import { keepLock } from '@/store/global.js';
import { z } from 'zod';
import { ref } from '@/core/refs.js';
import { defineCommand, CommandError } from '@/core/commands.js';
import { defineTopic } from '@/core/help.js';
import { Thread, globalRecording, startThread } from '@/motions/review.commands.js';
import { GLOBAL, keepInGlobal } from '@/core/global.js';
import { libraries } from '@/core/library.js';
import { addModal, pointer } from '@/ui/input/events.js';
import { checks } from '@/checks/registry.js';
import { clock, edgePan } from './ruler.js';
import { chosen, enabled, limitOf, setCheck, settingsOf } from './checks.js';
import { compareAll, compareWith, compareTracks, dropCompared, forks, stopComparing, clearHistory, clearRange, jump, moveRangeEdge, rangeAcross, recordingOf, remember, scrubTo, setRange, settings, shownHistory, shownTreeNow, step, take, timeline } from './live.js';
import { clipOf, stripAtPointer, strips } from './strips.js';
import { branchAtPointer, historyPast, timeAtPx, timeView } from './view.js';
import { run } from '@/aya.js';
import { invoke } from '@/ui/input/invoke.js';
import { keyOf } from '@/motions/clips.js';

defineTopic({ name: 'timeline', describe: 'The Timeline keeps every frame the live scene plays (a few minutes) as a tree of branches; scrub it to see the scene as it was, play on from an earlier frame to branch there',
  doc: "Times are seconds of the Timeline: the live history from when the runtime started playing, an open Recording from its start. A branch is a number; its chain is its own frames and its parents' up to where it forked. timeline.state tells what is kept and the branches; anim.change_frame scrubs (on a branch); timeline.range_set and timeline.save_recording or timeline.submit_review keep a span of a chain; graph.check_set chooses the checks drawn and saved." });

const kept = () => !!shownHistory()?.count;
const live = () => kept() && !timeline.recording;
const ranged = () => live() && !!timeline.range;
// (the longest frame step an edge pan counts, s, so a stalled frame does not jump the view)
const MOST_STEP = 0.1;
const Time = z.number().meta({ description: 'Seconds on the Timeline' });
const Branch = z.number().int().meta({ description: 'A branch of the history (timeline.state lists them); the one shown when left out' });

// the time at a client x on the time axis, from the box it is laid in (the playhead's own box moves with the time)
const timeAt = (el, x) => timeAtPx(x - el.offsetParent.getBoundingClientRect().left);
// While a drag holds the pointer near an edge of the time axis (el's box), the view pans toward the history past it,
// faster nearer the edge and at a rate in px per second whatever the frame rate; moved() follows each pan. Returns the
// stop.
function panAtEdges(el, moved) {
  let last = performance.now(), frame = requestAnimationFrame(tick);
  function tick(now) {
    const box = el.getBoundingClientRect(), speed = edgePan(pointer.x - box.left, box.width), dt = Math.min(MOST_STEP, (now - last) / 1000);
    last = now;
    if (speed && historyPast(speed, box.width)) { timeView.x -= speed * dt; moved(); }
    frame = requestAnimationFrame(tick);
  }
  return () => cancelAnimationFrame(frame);
}

// the time under the pointer while the button pressed is held, until released, the view panning near its edges; Esc or
// the right button go back
function dragTime(event, { change, done = () => {}, cancel = () => {} }) {
  const el = event.target.closest('[data-view2d]'), from = timeline.time, at = () => timeAt(el, pointer.x);
  change(at());
  const unpan = panAtEdges(el.offsetParent, () => change(at()));
  const end = (then) => { unpan(); stop(); then(); };
  const stop = addModal({
    hints: [{ keys: 'Release', label: 'Confirm' }, { keys: 'Esc', label: 'Cancel' }],
    handle(e) {
      if (e.type === 'MOUSEMOVE') change(at());
      else if (e.type === 'LEFTMOUSE' && e.value === 'RELEASE') end(() => done(at()));
      else if ((e.type === 'ESC' || e.type === 'RIGHTMOUSE') && e.value === 'PRESS') end(() => cancel(from));
      return true;
    },
  });
  return true;
}
const overAxis = (event) => event?.type === 'LEFTMOUSE' && event.target?.closest?.('[data-view2d]');
// an end of the range dragged by its handle, along the chain, the grab kept where it was taken; Esc puts it back
function dragEdge(event, edge) {
  const r = timeline.range, grab = r[edge] - timeAt(event.target.closest('[data-view2d]'), event.x);
  return dragTime(event, { change: (t) => moveRangeEdge(r, edge, t + grab, branchAtPointer(event.target)), cancel: () => setRange(r.from, r.to, r.branch) });
}

defineCommand({
  name: 'anim.change_frame', label: 'Change Frame', effect: 'view', poll: kept,
  describe: 'Move the playhead to a time of a branch: the live scene pauses and shows that moment as it was, the character, its camera and overlays',
  doc: 'Dragging the playhead scrubs, onto any branch it is dragged to. Play, or any movement, goes on from the moment shown: from an earlier frame, on a new branch.',
  input: z.object({ time: Time.optional(), branch: Branch.optional() }),
  run: (_, { time, branch }) => scrubTo(time ?? timeline.time, branch),
  invoke: (_, input, event) => {
    if (!overAxis(event)) return run('anim.change_frame', input).catch(() => {});
    const was = timeline.branch, to = (t) => scrubTo(t, branchAtPointer(event.target));
    if (event.value === 'PRESS' || event.value === 'CLICK_DRAG') return dragTime(event, { change: to, cancel: (t) => scrubTo(t, was) });
    to(timeAt(event.target.closest('[data-view2d]'), event.x));
  },
});

defineCommand({
  name: 'screen.frame_offset', label: 'Frame Offset', effect: 'view', poll: kept,
  describe: 'Step the playhead by frames, back (below 0) or on; the live scene pauses on the frame',
  input: z.object({ delta: z.number().int() }), run: (_, { delta }) => step(delta),
});

defineCommand({
  name: 'screen.frame_jump', label: 'Jump to Endpoint', effect: 'view', poll: kept,
  describe: 'Move the playhead to the first frame kept, or to the newest',
  input: z.object({ end: z.boolean().default(false).meta({ description: 'true: the newest frame' }) }), run: (_, { end }) => jump(end),
});

defineCommand({
  name: 'timeline.range_set', label: 'Set Range', effect: 'view', poll: kept,
  describe: "Choose a span of a branch's chain to save or review: from and to in seconds, or one end at the playhead (mark in or out)",
  doc: 'Dragging on the ruler chooses one on the branch shown; dragging across the branches chooses one along the chain joining its ends; dragging either edge of the range moves that end, still along the chain; I and O set its in and out at the playhead; Alt P clears it.',
  input: z.object({ from: Time.optional(), to: Time.optional(), branch: Branch.optional(), mark: z.enum(['in', 'out']).optional().meta({ description: 'Set this end at the playhead' }) }),
  run: (_, { from, to, branch, mark }) => {
    const r = timeline.range ?? { from: timeline.time, to: shownHistory().head(), branch: timeline.branch };
    if (mark === 'in') from = timeline.time; else if (mark === 'out') to = timeline.time;
    setRange(from ?? r.from, to ?? r.to, branch ?? (mark ? timeline.branch : r.branch));
  },
  invoke: (_, input, event) => {
    if (!overAxis(event)) return run('timeline.range_set', input).catch(() => {});
    const edge = event.target.closest('[data-range-edge]')?.dataset.rangeEdge;
    if (edge && timeline.range) return dragEdge(event, edge);
    const start = timeAt(event.target.closest('[data-view2d]'), event.x), from = branchAtPointer(event.target) ?? timeline.branch;
    return dragTime(event, { change: (t) => rangeAcross(from, start, branchAtPointer(event.target) ?? from, t), cancel: clearRange });
  },
});

// A press on the ruler or the branches, by the Timeline's tool: Scrub moves the playhead while held, Select drags out a
// range; Ctrl held gives the other (the range's edges drag their ends either way)
defineCommand({
  name: 'timeline.press', label: 'Scrub or Select', effect: 'view', poll: kept,
  describe: 'A press on the Timeline: scrub the playhead, or drag out a range, by the tool chosen (other: the other one, as Ctrl gives it)',
  input: z.object({ other: z.boolean().default(false) }),
  run: () => {},
  invoke: (_, { other = false }, event) => invoke((timeline.tool === 'select') !== other ? 'timeline.range_set' : 'anim.change_frame', {}, event),
});
defineCommand({
  name: 'timeline.tool_set', label: 'Timeline Tool', effect: 'view', describe: 'What a drag on the Timeline does: scrub the playhead (the default) or select a range; Ctrl held gives the other',
  input: z.object({ tool: z.enum(['scrub', 'select']) }), run: (_, { tool }) => { timeline.tool = tool; },
});

defineCommand({ name: 'timeline.range_clear', label: 'Clear Range', describe: 'Clear the span chosen on the Timeline', effect: 'view', input: z.object({}), poll: () => !!timeline.range, run: clearRange });

const newId = () => `rec-${new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-')}`;
const nextName = (data) => `Recording ${Object.keys(data.recordings ?? {}).length + 1}`;
// a range of the live history kept as a Recording datablock; returns its id
function saveRange(ctx, range, { name, note = '' }) {
  if (!range) throw new CommandError('choose a range on the Timeline first (drag on the ruler, or I and O)');
  const made = recordingOf(range, note); if (!made) throw new CommandError('the range holds no frames');
  let id = newId(); while (ctx.doc.stored.recordings?.[id]) id += 'x';
  // (with its lock: what its settings' links resolved to, so it replays the same whatever they do later)
  const lock = made.fields.settings && keepLock(made.fields.settings.data);
  ctx.doc.set(['recordings', id], { id, name: name ?? nextName(ctx.doc.data), ...made.fields, ...(lock && { lock }) });
  remember(id, made.memo);
  return id;
}

defineCommand({
  name: 'timeline.save_recording', label: 'Save Recording', effect: 'edit', poll: ranged,
  describe: 'Keep the range chosen on the Timeline as a Recording: its frames to replay and scrub, the inputs, its start and the series of the checks on',
  input: z.object({ name: z.string().min(1).optional().meta({ description: 'Its name in the Outliner and the Properties editor', suggest: nextName }),
    note: z.string().default('').meta({ description: 'What it shows, for whoever watches it later' }) }),
  dialog: true, preview: () => timeline.range && `Keeps ${clock(timeline.range.to - timeline.range.from)} of play, from ${clock(timeline.range.from)}`,
  run: (ctx, { name, note }) => saveRange(ctx, timeline.range, { name, note }),
});

defineCommand({
  name: 'timeline.submit_review', label: 'Submit for Review', effect: 'edit', poll: () => ranged() || !!timeline.recording,
  describe: 'Start a review thread on the range chosen on the Timeline, saved as a new Recording, or on the Recording open',
  doc: 'The thread lives in the review whose key is recordings/<id>, beside the clips\' reviews (review.threads lists it). The review and the Recording are kept in Global, the project linking to them, so the reviewer has both whether or not the project is saved.',
  input: z.object({ text: z.string().min(1).meta({ description: 'What you noticed' }), recording: ref('recordings', 'A Recording to review; the open one, or the range saved as a new one, when left out').optional(), by: z.string().optional().meta({ hidden: true }),
    picture: Thread.shape.picture.meta({ ...Thread.shape.picture.meta(), hidden: true }), angles: Thread.shape.angles.meta({ ...Thread.shape.angles.meta(), hidden: true }) }),
  // (from the interface: the Report Moment card, on the range chosen or the Recording, opened first when it is not)
  invoke: (ctx, { recording }) => {
    const opening = recording && recording !== timeline.recording ? run('recording.open', { recording }) : Promise.resolve();
    opening.then(() => run('timeline.report_moment', { chosen: true })).catch(() => {});
  },
  run: submitReview,
});
// a review thread on a Recording (the open one, or the range saved as a new one), with pictures of it; returns its id
// the range chosen on the Timeline kept as a new Recording, in Global too, for a reply to show (none when no range)
export const rangeChosen = () => (!timeline.recording && timeline.range && timeline.range.to > timeline.range.from ? timeline.range : null);
export function keepRange(ctx, note) {
  if (!rangeChosen()) return undefined;
  const id = saveRange(ctx, timeline.range, { note });
  keepInGlobal(ctx.doc, 'recordings', id, { as: globalRecording(id) });
  return id;
}
export function submitReview(ctx, { text, recording, by, picture, angles }) {
  const id = recording ?? timeline.recording ?? saveRange(ctx, timeline.range, { note: text });
  if (!ctx.doc.stored.recordings?.[id]) throw new CommandError(`no recordings["${id}"]`);
  keepInGlobal(ctx.doc, 'recordings', id, { as: globalRecording(id) });
  startThread(ctx.doc, [`recordings/${id}`], text, by, { recording: ctx.doc.stored.recordings[id].link?.id, picture, angles });
  return id;
}

const KEEP = { recording: 'A Recording of the take, to replay and scrub', video: 'An MP4 of the frames drawn, kept as media' };
defineCommand({
  name: 'timeline.record', label: 'Record', effect: 'edit', poll: live,
  describe: 'Start recording what plays, or stop and keep what was recorded as a Recording, a video or both',
  doc: 'Recording marks where it began; stopping saves from there to the newest frame, as timeline.save_recording saves a range. With video on, each frame drawn is filmed as it is drawn, stamped with the motion time it plays (Playback Sync Every Frame gives each the same), and the next frame waits for the encoder. Stopping returns { recording, video }: the Recording\'s id and the video\'s media name. In an ephemeral script the Recording is kept in Global, where recording.open finds it, as the project is left as it was.',
  input: z.object({
    on: z.boolean().optional().meta({ description: 'true starts, false stops; left out, it toggles' }),
    video: z.boolean().default(false).meta({ description: 'Starting: film the frames drawn too' }),
    keep: z.array(z.enum(Object.keys(KEEP))).default(['recording', 'video']).meta({ description: 'Stopping: what to keep of the take', descriptions: KEEP }),
    name: z.string().min(1).optional().meta({ description: "Stopping: the Recording's name" }),
  }),
  run: async (ctx, { on, video, keep, name }) => {
    if ((on ?? !timeline.taking) === !!timeline.taking) return null;
    const films = await import('./video.js');
    if (!timeline.taking) { take(); if (video) await films.startVideo().catch((e) => { take(); throw new CommandError(e.message); }); return null; }
    const range = take(), media = await films.stopVideo(keep.includes('video')).catch((e) => { throw new CommandError(e.message); });
    const id = range && keep.includes('recording') ? saveRange(ctx, range, { name }) : null;
    const values = id && ctx.doc.stored.recordings[id];
    if (id && libraries.has(GLOBAL)) ctx.doc.lasting('Keep Recording', () => ctx.doc.setIn(GLOBAL, ['recordings', globalRecording(id)], values));
    return { recording: id, video: media };
  },
});

defineCommand({
  name: 'timeline.state', label: 'Timeline State', effect: 'read',
  describe: "What the Timeline keeps: the branch shown's frames and span, snapshots, memory, the branches, the playhead and its branch, the range, the checks on and the open Recording",
  input: z.object({}),
  run: () => {
    const h = shownHistory(), tree = shownTreeNow(), at = (t) => +t.toFixed(3);
    return { frames: h?.count ?? 0, from: h?.count ? at(h.time(h.first)) : 0, to: at(h?.head() ?? 0), snapshots: tree?.snapshots ?? 0, megabytes: +((tree?.bytes ?? 0) / 1e6).toFixed(1),
      playhead: at(timeline.time), branch: timeline.branch, scrubbing: timeline.scrubbing, range: timeline.range, recording: timeline.recording, recordingByHand: !!timeline.taking,
      branches: (tree?.branches() ?? []).map((b) => ({ ...b, fork: at(b.fork), from: at(b.from), to: at(b.to) })), restoreDrift: timeline.drift, checks: enabled().map((c) => c.id), settings: { ...settings }, settingsChanges: { ...forks },
      compare: compareTracks().map(({ id, label, tone, frame }) => ({ id, label, tone, frame })), rework: timeline.rework };
  },
});

defineCommand({
  name: 'timeline.history_set', label: 'History Settings', effect: 'view',
  describe: 'How long the Timeline keeps play and how often it keeps a state to restore from; the history starts again',
  input: z.object({ seconds: z.number().min(5).max(1800).optional().meta({ description: 'How long it keeps, s' }), every: z.number().min(0.02).max(5).optional().meta({ description: 'A state kept every this many s: shorter restores faster and costs more memory' }) }),
  run: (_, { seconds, every }) => Object.assign(settings, seconds && { seconds }, every && { every }),
});

defineCommand({
  name: 'timeline.settings_mode', label: 'Settings Changes', effect: 'view',
  describe: 'What a change of the project settings does while paused on a frame: Fork keeps the future played and replays its inputs under the new settings on a branch beside it, to compare; Recompute replays the future in place',
  doc: 'Inputs are what the player asked, so replaying them under new settings shows how the Character would behave. fore is how many frames after the playhead are replayed, nearest first, in the background; Recompute lets go of the frames past them.',
  input: z.object({ mode: z.enum(['fork', 'recompute']).optional(), fore: z.number().int().min(1).max(100000).optional().meta({ description: 'Frames replayed after the playhead' }) }),
  run: (_, { mode, fore }) => Object.assign(forks, mode && { mode }, fore && { fore }),
});

const BranchIds = z.array(z.number().int()).meta({ description: 'Branches (timeline.state lists them)' });
defineCommand({
  name: 'timeline.compare', label: 'Compare Tracks', effect: 'view',
  describe: 'Show the Character of each branch at the playhead together, each in its tone: every branch, or the ones given',
  input: z.object({ branches: BranchIds.optional() }),
  run: (_, { branches }) => (branches ? compareWith(...branches) : compareAll()),
});
defineCommand({
  name: 'timeline.compare_drop', label: 'Stop Comparing Track', effect: 'view',
  describe: 'Take a branch out of the comparison; it is the first let go when the history runs short of memory, unless shown or played into',
  input: z.object({ branch: Branch }),
  run: (_, { branch }) => dropCompared(branch),
});
defineCommand({ name: 'timeline.compare_stop', label: 'Stop Comparing', describe: 'Show only the branch shown again', effect: 'view', input: z.object({}), run: stopComparing });

defineCommand({ name: 'timeline.clear', label: 'Clear History', describe: 'Forget the history kept so far; the Timeline starts again from now', effect: 'view', input: z.object({}), run: clearHistory });

defineCommand({
  name: 'timeline.list', label: 'Clips Played', effect: 'read',
  describe: 'List the clips the runtime played, newest last: dataset, clip, move kind, Timeline time and what the match saw',
  doc: 'start and end are seconds of the Timeline; t is where in its clip it was entered; cost is the gait match\'s cost when chosen; ahead is the obstacle a move was chosen for.',
  input: z.object({ last: z.number().int().positive().default(20) }),
  run: (_, { last }) => strips.value.slice(-last).map(({ note, ...s }, i, list) => ({ ...s, start: +s.start.toFixed(2), end: +(list[i + 1]?.start ?? shownHistory().head()).toFixed(2) })),
});

defineCommand({
  name: 'timeline.open_clip', label: 'Open Clip', effect: 'view',
  describe: 'Open the clip of the strip under the pointer, at the time it was entered',
  input: z.object({}),
  run: () => { throw new CommandError('point at a strip on the Timeline'); },
  invoke: (_, __, event) => { const s = event && stripAtPointer(event.target), c = s && clipOf(s); if (!c) return false; run('motions.open', { clip: keyOf(c), at: s.t }).catch(() => {}); return true; },
});

// the series of a check over a span, summed up for the assistant: least, most and mean, and the frames past its limit
defineCommand({
  name: 'timeline.series', label: 'Check Series', effect: 'read',
  describe: 'A check\'s values over the Timeline (or a span of it): least, most, mean, the share of frames past its limit and the worst moments',
  input: z.object({ check: ref('checks', 'The check'), from: Time.optional(), to: Time.optional() }),
  run: (_, { check, from, to }) => {
    const h = shownHistory(); if (!h?.count) return null;
    const s0 = from === undefined ? h.first : h.frameAt(from), s1 = to === undefined ? h.end - 1 : h.frameAt(to), limit = limitOf(check), values = [];
    for (let s = s0; s <= s1; s++) { const v = h.value(check, s); if (Number.isFinite(v)) values.push([h.time(s), v]); }
    if (!values.length) return { check, values: 0, note: chosen[check]?.on ? 'no values yet' : 'the check is off: graph.check_set turns it on' };
    const vs = values.map(([, v]) => v), past = limit === null ? [] : values.filter(([, v]) => v > limit);
    return { check, values: vs.length, least: Math.min(...vs), most: Math.max(...vs), mean: vs.reduce((a, v) => a + v, 0) / vs.length, limit,
      pastLimit: +(past.length / vs.length).toFixed(3), worst: [...values].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t, v]) => ({ time: +t.toFixed(3), at: clock(t), value: +v.toFixed(3) })) };
  },
});

defineCommand({
  name: 'graph.checks', label: 'Checks', effect: 'read',
  describe: 'List every quality check the Graph Editor can draw: id, label, what it measures, unit, limit, whether it is on and its settings',
  input: z.object({}),
  run: () => [...checks.values()].map((c) => ({ id: c.id, label: c.label, describe: c.describe, unit: c.unit, limit: limitOf(c.id), on: !!chosen[c.id]?.on, settings: settingsOf(c.id) })),
});

defineCommand({
  name: 'graph.check_set', label: 'Set Check', effect: 'view',
  describe: 'Turn a quality check on or off in the Graph Editor, or change its settings; a check turned on is evaluated over the whole history at once',
  doc: 'The checks on are evaluated on every frame as it plays, and saved with every Recording.',
  input: z.object({ check: ref('checks', 'The check'), on: z.boolean().optional().meta({ description: 'true draws it, false hides it; left out, it toggles' }), settings: z.record(z.string(), z.unknown()).optional() }),
  run: (_, { check, on, settings: s }) => {
    if (!checks.has(check)) throw new CommandError(`no check ${check}; checks: ${[...checks.keys()].join(', ')}`);
    const parsed = s && checks.get(check).settings.partial().safeParse(s);
    if (parsed && !parsed.success) throw new CommandError(`${check}: ${parsed.error.issues[0].message}`);
    setCheck(check, { on: on ?? (s ? undefined : !chosen[check]?.on), settings: s });
  },
});
