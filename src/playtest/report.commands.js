// Reporting a moment of play without a mouse: hold View on a pad (F8 on the keyboard) and play pauses, the last seconds
// are chosen on the Timeline and loop in the 3D Viewport with onion skins spread over them, a few quick tags and the
// words (typed, or spoken while RB is held) make the report, and it is sent as timeline.submit_review does, with a small
// picture of the moment. Its controls are one action layer (reportActions), the same on every device.
import { reactive } from 'vue';
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { defineTopic } from '@/core/help.js';
import { ctx, run } from '@/aya.js';
import { toast } from '@/ui/toast.js';
import { layered, legend, pushActions } from '@/input/prompts.js';
import { addToMenu } from '@/input/app-menu.js';
import { padListeners, rumble, sticks } from '@/input/devices.js';
import { scene } from '../viewport/view.js';
import { onionTracks, setTracks } from '@/playground/onion.js';
import { holdFor, releaseFrom, scrubTo, scrubLane, step, setRange, clearRange, rangeAcross, moveRangeEdge, shownHistory, timeline } from '@/timeline/live.js';
import { submitReview } from '@/timeline/timeline.commands.js';
import { setView } from '@/playground/camera.js';
import { glideFrom } from '@/playground/free-view.js';
import { reviewsOf } from '@/motions/review.commands.js';
import { talk } from '@/speech/fields.js';
import { TAGS, lastSeconds, reportText, toggled } from './report.js';
import { viewport } from '../viewport/stage.js';

defineTopic({ name: 'playtest', describe: 'Reporting a moment of play from a pad or the keyboard: hold View (F8), choose the span, tag it, say or type what happened, send',
  doc: 'timeline.report_moment opens the report on the last seconds; timeline.report_range, timeline.report_tag and timeline.report_dictate shape it; timeline.report_send sends it as timeline.submit_review, timeline.report_cancel puts back what was there. preferences.playtest_set chooses speech or typing on a pad, the speech model and the seconds.' });

// ---- settings, kept on this device
import { PadText, Model, Seconds, playtest } from './settings.js';
export { PadText, Model, Seconds, playtest };

defineCommand({ name: 'preferences.playtest_set', label: 'Playtest Reports', effect: 'view',
  describe: 'Choose how reports are written from a controller (speech or typing), the speech model, and how many seconds a report opens on',
  input: z.object({ padText: PadText.optional(), model: Model.optional(), seconds: Seconds.optional() }),
  run: (_, input) => { Object.assign(playtest, Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined))); } });

// ---- the report open: tags, text, picture, and whether the range plays as a preview (until the playhead is moved)
export const report = reactive({ open: false, previewing: true, tags: [], text: '', picture: '', angles: [], recording: null });
let before = null, stopActions = null;

const span = (h) => ({ lo: h.time(h.first) - h.step(h.first), hi: h.head() });
const isOpen = () => report.open;

// the 3D Viewport at its next frame, small, as a JPEG data URL ('' when it does not draw soon)
function picture(width = 320) {
  const s = scene();
  if (!s) return Promise.resolve('');
  return new Promise((done) => {
    const late = setTimeout(() => done(''), 500);
    s.onAfterRenderObservable.addOnce(() => {
      clearTimeout(late);
      const from = s.getEngine().getRenderingCanvas(), c = document.createElement('canvas');
      c.width = width; c.height = Math.round((width * from.height) / from.width);
      c.getContext('2d').drawImage(from, 0, 0, c.width, c.height);
      done(c.toDataURL('image/jpeg', 0.7));
    });
  });
}

// ---- the range looping as a preview, on the Timeline's own playhead: moved by anything else (a drag on the Timeline,
// the stick), it stays where it was put; a range chosen anew plays again
let loopFrame = 0, last = 0, at = 0, put = null, chosen = '';
const where = () => `${timeline.branch} ${timeline.time}`, rangeKey = () => JSON.stringify(timeline.range);
function loop(now) {
  if (!report.open) return;
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  navigate(dt);
  if (put !== where()) report.previewing = false;
  if (!marking && chosen !== rangeKey()) { chosen = rangeKey(); report.previewing = !!timeline.range; at = timeline.range?.from ?? 0; }
  const r = timeline.range;
  if (report.previewing && r) {
    at += dt;
    if (at > r.to || at < r.from) at = r.from;
    scrubTo(at, r.branch);
  }
  put = where();
  loopFrame = requestAnimationFrame(loop);
}
const startLoop = () => { cancelAnimationFrame(loopFrame); last = performance.now(); put = where(); chosen = ''; loopFrame = requestAnimationFrame(loop); };

// (on the range chosen, else a Recording open whole, else the last seconds of play)
async function open({ seconds, chosen }) {
  const h = shownHistory(), kept = chosen ? timeline.range : null;
  before = { range: timeline.range, tracks: onionTracks() };
  Object.assign(report, { open: true, previewing: true, tags: [], text: '', picture: '', angles: [], recording: timeline.recording });
  holdFor(report);
  scrubTo(kept ? kept.to : h.head());
  const { from, to } = kept ?? (timeline.recording ? { from: span(h).lo, to: span(h).hi } : lastSeconds(h.head(), span(h).lo, seconds));
  setRange(from, to, timeline.branch);
  stopActions = pushActions(reportActions);
  report.picture = await picture();
  if (!report.open) return;
  setTracks([{ id: 'report', label: 'Report Range', tone: 0, shown: true, span: () => timeline.range }]);
  startLoop();
}
function close() {
  cancelAnimationFrame(loopFrame); stopActions?.(); stopActions = null;
  talk(false);
  report.open = false; setTracks(before.tracks);
  const h = shownHistory();
  if (before.range) setRange(before.range.from, before.range.to, before.range.branch); else clearRange();
  if (h?.count && !report.recording) scrubTo(h.head());
  releaseFrom(report);
}

defineCommand({
  name: 'timeline.report_moment', label: 'Report Moment', effect: 'view', poll: () => !report.open && !!shownHistory()?.count,
  describe: 'Pause play and open a report on the last seconds of the Timeline, to tag, describe and send for review',
  doc: 'Hold View on a pad for half a second, or press F8. The range loops in the 3D Viewport with onion skins spread over it while the report is written; timeline.report_send sends it, timeline.report_cancel puts back what was there.',
  input: z.object({ seconds: Seconds.optional(),
    chosen: z.boolean().default(false).meta({ description: 'Open on the range chosen on the Timeline, when there is one' }) }),
  run: (_, { seconds, chosen }) => open({ seconds: seconds ?? playtest.seconds, chosen }),
});

defineCommand({
  name: 'timeline.report_range', label: 'Set Report Edge', effect: 'view', poll: isOpen,
  describe: "Set the report's start or end at a time (the playhead when left out); the range plays from its start",
  input: z.object({ edge: z.enum(['from', 'to']).meta({ description: 'from: the start, to: the end' }),
    at: z.number().optional().meta({ description: 's on the branch shown; the playhead when left out' }) }),
  run: (_, { edge, at = timeline.time }) => setEdge(edge, at),
});
// (with no range chosen, the other end is the history's far end)
function setEdge(edge, t, branch = timeline.branch) {
  const { lo, hi } = span(shownHistory());
  moveRangeEdge(timeline.range ?? { from: lo, to: hi, branch }, edge, t, branch);
}

defineCommand({
  name: 'timeline.report_tag', label: 'Tag Report', effect: 'view', poll: isOpen,
  describe: TAGS.map((t) => `${t.id}: ${t.describe}`).join('; '),
  input: z.object({ tag: z.enum(TAGS.map((t) => t.id)) }),
  run: (_, { tag }) => { report.tags = toggled(report.tags, tag); },
});

defineCommand({
  name: 'timeline.report_dictate', label: 'Talk', effect: 'view', poll: isOpen,
  describe: 'Start or stop speech to text into the report: on while the talk button (RB) is held, off when let go',
  input: z.object({ on: z.boolean() }),
  // (the shared dictation, into the report's text field)
  run: (_, { on }) => { if (on) document.querySelector('[data-report-text]')?.focus(); return talk(on); },
});

defineCommand({
  name: 'timeline.report_send', label: 'Send Report', effect: 'edit', poll: isOpen,
  describe: 'Send the report for review: its range saved as a Recording with a picture of the moment, the tags and text as the thread, the app version with it; play goes on',
  input: z.object({ text: z.string().optional().meta({ description: 'What you noticed; the text written when left out' }) }),
  run: (_, { text = report.text }) => {
    const full = reportText(report.tags, text);
    if (!full) throw new CommandError('write or say what you noticed, or pick a tag');
    const length = timeline.range.to - timeline.range.from;
    const id = submitReview(ctx, { text: full, recording: report.recording ?? undefined, picture: report.picture || undefined, angles: report.angles.length ? report.angles : undefined });
    rumble();
    toast('Report sent', report.recording ? `on ${ctx.doc.get(['recordings', id])?.name ?? id}` : `${length.toFixed(1)} s of play kept as ${ctx.doc.get(['recordings', id])?.name ?? id}`);
    close();
    return id;
  },
});

// ---- camera angles kept with the report, to show the problem from where it reads best
const camera = () => viewport.camera;
defineCommand({
  name: 'timeline.report_angle', label: 'Capture Angle', effect: 'view', poll: isOpen,
  describe: "Keep the 3D Viewport's camera as it is now with the report, with a small picture of what it sees; several can be kept",
  input: z.object({}),
  run: async () => {
    const cam = camera(), angle = { target: cam.target.asArray(), alpha: cam.alpha, beta: cam.beta, radius: cam.radius, fov: cam.fov, picture: await picture(160) };
    if (report.open) report.angles = [...report.angles, angle];
  },
});
defineCommand({ name: 'timeline.report_angle_remove', label: 'Remove Angle', effect: 'view', poll: isOpen, describe: 'Drop a camera angle kept with the report',
  input: z.object({ index: z.number().int().min(0) }), run: (_, { index }) => { report.angles = report.angles.filter((a, k) => k !== index); } });

defineCommand({
  name: 'review.show_angle', label: 'Show Angle', effect: 'view',
  describe: "Look at the scene from a camera angle kept with a review thread: the 3D Viewport's Free view glides there",
  input: z.object({ thread: z.string().meta({ description: 'The thread, by id (review.threads lists them)' }), angle: z.number().int().min(0).default(0) }),
  run: ({ doc }, { thread, angle }) => {
    const kept = Object.values(reviewsOf(doc.get(['reviews']))).flatMap((r) => r.threads).find((t) => t.id === thread)?.angles?.[angle];
    if (!kept) throw new CommandError(`thread ${thread} keeps no angle ${angle}`);
    setView('free');
    const cam = camera();
    glideFrom(cam);
    cam.target.set(...kept.target);
    Object.assign(cam, { alpha: kept.alpha, beta: kept.beta, radius: kept.radius, fov: kept.fov });
  },
});

defineCommand({ name: 'timeline.report_cancel', label: 'Cancel Report', effect: 'view', poll: isOpen,
  describe: 'Close the report without sending it: the range and play as they were', input: z.object({}), run: close });


// ---- the controls while it is open, on the Timeline's playhead as the mouse has it: the left stick scrubs (further,
// faster) and moves between branches (up, down), the D-pad steps a frame; LT and RT tapped set the start and end there,
// held they drag a range out from where they were pressed. Tags, a camera angle, Send and Cancel. All are heard while
// typing, so the text field keeps the focus; Alt with Home, End and the arrows does the same on the keyboard.
const attempt = (name, input) => run(name, input).catch(() => {});
export const SCRUB = 4, DEAD = 0.2, LANE = 0.6, HOLD_MS = 500, OPEN = 'select';
let marking = null, lane = 0, aim = 0, aimed = '';
const mark = (edge) => (down) => {
  if (down) { marking = { edge, branch: timeline.branch, t: timeline.time, dragged: false }; return; }
  if (marking && !marking.dragged) attempt('timeline.report_range', { edge: marking.edge, at: marking.t });
  marking = null;
};
export const reportActions = () => [
  { id: 'send', label: 'Send', key: 'RET', pad: 'buttonSouth', typing: true, run: () => run('timeline.report_send').catch((e) => toast(e.message)) },
  { id: 'cancel', label: 'Cancel', key: 'ESC', pad: 'buttonEast', typing: true, back: true, run: () => attempt('timeline.report_cancel') },
  { id: 'start', label: 'Start', key: 'Alt HOME', pad: 'leftTrigger', typing: true, hold: mark('from'), run: () => attempt('timeline.report_range', { edge: 'from' }) },
  { id: 'end', label: 'End', key: 'Alt END', pad: 'rightTrigger', typing: true, hold: mark('to'), run: () => attempt('timeline.report_range', { edge: 'to' }) },
  { id: 'earlier', label: 'Frame Back', key: 'Alt LEFT_ARROW', pad: 'dpadLeft', typing: true, repeat: true, run: () => step(-1) },
  { id: 'later', label: 'Frame On', key: 'Alt RIGHT_ARROW', pad: 'dpadRight', typing: true, repeat: true, run: () => step(1) },
  { id: 'angle', label: 'Angle', key: 'Alt C', pad: 'leftShoulder', typing: true, run: () => attempt('timeline.report_angle') },
  ...TAGS.map((t) => ({ id: t.id, label: t.label, key: `Alt ${t.key}`, pad: t.pad, typing: true, hidden: true, run: () => attempt('timeline.report_tag', { tag: t.id }) })),
];
// the left stick on the playhead, and a held trigger's range following it
function navigate(dt) {
  const [x, y] = sticks.leftStick;
  // (aimed between frames, so a slow push still moves on)
  if (Math.abs(x) > DEAD) {
    const { lo, hi } = span(shownHistory());
    if (aimed !== where()) aim = timeline.time;
    aim = Math.min(hi, Math.max(lo, aim + Math.sign(x) * ((Math.abs(x) - DEAD) / (1 - DEAD)) ** 2 * SCRUB * dt));
    scrubTo(aim); aimed = where();
  }
  const v = Math.abs(y) > LANE && Math.abs(y) > Math.abs(x) ? Math.sign(y) : 0;
  if (v && v !== lane) scrubLane(-v);
  lane = v;
  if (marking && (marking.dragged ||= where() !== `${marking.branch} ${marking.t}`)) rangeAcross(marking.branch, marking.t, timeline.branch, timeline.time);
}
// (View held half a second opens it)
let holding = 0;
if (globalThis.document) padListeners.add((button, down) => {
  if (button !== OPEN) return;
  clearTimeout(holding);
  if (down && !layered()) holding = setTimeout(() => !timeline.recording && shownHistory()?.count && attempt('timeline.report_moment'), HOLD_MS);
});
addToMenu({ id: 'report', label: 'Report Moment', hint: 'The last seconds of play, to tag and describe', pad: 'buttonWest', when: () => !timeline.recording && !!shownHistory()?.count, run: () => attempt('timeline.report_moment') });
legend.push({ id: 'report', pad: OPEN, label: 'Hold: Report', when: () => !timeline.recording && !!shownHistory()?.count });
