// Takes in the app, one pipeline whatever the source: Footage (a take's videos, from a recording, a stored take or
// files imported) read, placed from every camera, solved, judged and kept as a Take and its Clip of set "mocap". The
// Clip keeps the take's record, so a take is found and read again from its footage in any project.
import { computed, watch } from 'vue';
import { z } from 'zod';
import { run, state, saving, PROJECT } from '@/aya.js';
import { defineCommand, CommandError } from '@/core/commands.js';
import { defineRefs, ref, settingsOf } from '@/core/refs.js';
import { GLOBAL, EXAMPLE_OPEN, globalBlock, globalCollection, unreadGlobal, wholeGlobal } from '@/core/global.js';
import { libraries } from '@/core/library.js';
import { targetSkeleton } from '@/corpus/retarget.js';
import { judgeClip } from '@/checks/clips.js';
import { sources } from '@/motions/clips.js';
import { takeData, takeFrames, takeStage, recordOf, staged } from '@/clips/clips.commands.js';
import { captureOf, derived } from '@/clips/captured.js';
import { Data } from '@/clips/clip.js';
import { faceData } from '@/clips/face.js';
import { clipEditor } from '@/clips/editor.js';
import { addModal } from '@/ui/input/events.js';
import { toast } from '@/ui/toast.js';
import { startJob } from '@/ui/screen/jobs.js';
import { invoke } from '@/ui/input/invoke.js';
import { framesOf, qualityOf, withWeights, FPS } from './take.js';
import { Take } from './mocap.commands.js';
import { capture, readClip, readSides, readingWith, running, setupNow, stopCapture } from './capture.js';
import { rigOf } from './views.js';
import { CHOICES, DEFAULTS, READS } from './engines.js';
import { session } from './session.js';

export const SET = 'mocap';
const round = (v) => Math.round(v * 1e4) / 1e4;
const stamp = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
const kept = (frames) => frames.map((f) => ({ root: f.root.map(round), q: f.q.map((q) => q.map(round)), ...(f.w && { w: f.w }) }));

// ---- Footage: a take's videos, the main camera's first: { name, video, camera, sides: [{ video, start, camera }],
// rig, rigs, until: s read of it, all where left out }. Each video is a Blob, or once stored its name in the media
// folder of the take's `project`; a start unknown (null) is found from the content as it is read
export const mediaOf = (name, project = PROJECT) => `/api/mocap/media/${name}${project ? `?project=${project}` : ''}`;
export const videoOf = (take) => mediaOf(take.video, take.project || PROJECT);
// a read's landmarks kept beside its videos, for its review (review.js) and to solve again: each moment's points in the picture, the face's
// whole mesh among them (to 1e-4; a GNM face's fit beside it
// of it) and the main camera's in the room (to 0.1 mm)
export const readName = (take) => `${take}.read.json`;
const rounded = (v) => (typeof v === 'number' ? round(v) : Array.isArray(v) ? v.map(rounded) : v ?? null);
const pictured = (s) => ({ time: round(s.time), body: s.body ? { image: rounded(s.body.image.map((p) => p.slice(0, 2))) } : null, hands: (s.hands ?? []).map((h) => ({ image: rounded(h.image.map((p) => p.slice(0, 2))) })), ...(s.face?.image && { face: { image: rounded(s.face.image), ...(s.face.gnm && { gnm: rounded(s.face.gnm) }) } }) });
const keptRead = (read) => new Blob([JSON.stringify({ main: read.samples.map((s) => ({ ...pictured(s), ...(s.room && { room: rounded(s.room) }) })), sides: (read.views ?? []).map((v) => v.map(pictured)) })], { type: 'application/json' });
async function store(name, video) {
  const put = await fetch(`/api/mocap/media/${name}`, { method: 'PUT', body: video, headers: PROJECT ? { 'x-aya-project': PROJECT } : {} });
  if (!put.ok) throw new Error(`the take's video was not stored: ${await put.text()}`);
}
// a stored take's Footage, its videos fetched
export async function storedFootage(take) {
  const fetched = async (name) => { const r = await fetch(mediaOf(name, take.project || PROJECT)); if (!r.ok) throw new Error(`${name} is not in ${take.project || 'the project'}'s media`); return r.blob(); };
  const [video, ...sides] = await Promise.all([take.video, ...take.sides.map((s) => s.video)].map(fetched));
  return { ...take, video, sides: take.sides.map((s, k) => ({ ...s, video: sides[k] })) };
}
// the rig Footage is placed with: its own, else this device's for its cameras
const rigFor = (footage) => footage.rig ?? rigOf([footage.camera ?? '', ...(footage.sides ?? []).map((s) => s.camera ?? '')]);
// the calibrated cameras Footage is read from (1 where no rig places those beside the main one)
export const camerasOf = (footage) => (footage?.sides?.length && rigFor(footage) ? 1 + footage.sides.length : 1);

// ---- Read: Footage read with a setup, every camera beside the main one first, then the main one, placed from them:
// the Footage with its samples, the rig and each start found (one not found stays unknown). Esc stops it
export async function readFootage(footage, setup) {
  const rig = rigFor(footage), cameras = camerasOf(footage);
  if (footage.sides?.length && cameras === 1) toast(`${footage.name}: read from its main camera alone; calibrating the cameras would read the others too`);
  let stopped = false;
  const removeModal = addModal({ handle: (e) => { if (e.type !== 'ESC' || e.value !== 'PRESS') return false; stopped = true; stopCapture(); return true; }, hints: [{ keys: 'Esc', label: 'Cancel' }] });
  try {
    return await readingWith(setup, cameras, async () => {
      clipEditor.status = `Reading ${footage.name}${cameras > 1 ? ` from its ${cameras} cameras` : ''}`;
      const sides = () => readSides(footage.sides.map((s) => ({ file: s.video, start: s.start ?? 0 })), footage.until);
      const read = await readClip(session.video, footage.video, { until: footage.until, beside: cameras > 1 ? { sides, rig, rigs: footage.rigs, unsynced: footage.sides.map((s) => s.start === null) } : null });
      if (stopped || read.cancelled) throw new Error('Reading cancelled');
      return { ...footage, samples: read.samples, views: read.views, rig: cameras > 1 ? rig : footage.rig ?? null, rigs: read.rigs ?? footage.rigs ?? [],
        sides: (footage.sides ?? []).map((s, k) => ({ ...s, start: read.starts?.[k] ?? s.start })) };
    });
  } finally { removeModal(); clipEditor.status = ''; }
}

// ---- Solve and judge: samples on the corpus skeleton, their quality as a Take
async function judged(samples, settings) {
  const skel = await targetSkeleton(), frames = framesOf(samples, skel, settings);
  if (frames.length < 2) throw new Error('the camera saw no one in that take');
  const { spans, checks, decision, grade, skate, jitter, floating } = qualityOf(frames, skel, judgeClip);
  return { frames: kept(frames), quality: { grade, spans, checks, decision, skate, jitter, floating } };
}

// ---- Keep: a take as a Take and in its Clip, which keeps its record
// takes solved, waiting to be kept (their frames are too many to pass as a command's input)
const solved = new Map();
// a take's Clip (takes kept before Clips were named mocap/<id> have theirs in recorded/)
export function clipOf(ctx, id) {
  for (const key of [`${SET}/${id}`, `recorded/${id}`]) {
    const global = libraries.has(GLOBAL) && globalBlock('clips', key), clip = global || ctx.doc.data.clips?.[key];
    if (clip) return { key, clip, global: !!global };
  }
  return null;
}
// the take kept in the project, and its frames and face as its Clip's captured channels (staged for clip.new while it
// has none)
function keptIn(ctx, take) {
  ctx.doc.set(['takes', take.id], Take.schema.parse({ ...take, count: take.frames.length }));
  const { face, shapes, expression } = take.face ?? {}, read = Object.fromEntries(Object.entries({ body: takeData(take), face, shapes, expression }).filter(([, v]) => v));
  const found = clipOf(ctx, take.id); if (!found) return staged.set(takeStage(take.id), read);
  const { key, clip, global } = found;
  // (a kind whose data was edited keeps the edit, its new capture beside it for Unbake)
  const capture = captureOf(read, (d) => Data.parse(d)), fresh = Object.keys(read).filter((kind) => !clip.data?.[kind] || derived(clip, kind));
  const pick = (o) => Object.fromEntries(fresh.map((kind) => [kind, o[kind]]));
  const made = Object.fromEntries(Object.entries({ ...clip.made, ...pick(capture.made) }).filter(([kind]) => fresh.includes(kind) || !read[kind]));
  const again = { ...clip, raw: { ...clip.raw, ...read }, data: { ...clip.data, ...pick(capture.data) }, made, take: recordOf(take) };
  if (global) ctx.doc.setIn(GLOBAL, ['clips', key], again); else ctx.doc.set(['clips', key], again);
}
defineCommand({
  name: 'mocap.take_keep', label: 'Keep Take', effect: 'edit',
  describe: 'Keep a take the Mocap workspace solved as a Take datablock, shown in the Data workspace with its checks, and in its Clip where it has one',
  input: z.object({ id: z.string().regex(/^[\w-]+$/).meta({ description: 'The take solved in the workspace' }) }),
  run: (ctx, { id }) => {
    const take = solved.get(id); if (!take) throw new CommandError(`no take ${id} solved in the Mocap workspace`);
    solved.delete(id);
    keptIn(ctx, { ...take, id, name: take.name ?? id });
    return `takes["${id}"]`;
  },
});
// Footage read (`samples` its samples) solved with `settings`, judged and kept as take `id`: a new one, its videos
// stored, or the stored take it was read again from (its videos named), which keeps what it was made with; its id
export async function keepTake(read, settings, id = `${read.source === 'clip' ? `${read.name.replace(/[^\w-]+/g, '-')}-` : ''}${stamp()}`) {
  const { frames, quality } = await judged(read.samples, settings), was = typeof read.video === 'string' ? read : null;
  const ext = read.video?.type?.includes('mp4') ? 'mp4' : 'webm', name = (k) => (k ? `${id}-${k}.${ext}` : `${id}.${ext}`);
  const video = was ? read.video : read.video ? name(0) : '', sides = (read.sides ?? []).map((s, k) => ({ video: was ? s.video : name(k + 1), start: s.start, camera: s.camera ?? '' }));
  await Promise.all([!was && video && store(video, read.video), ...(was ? [] : sides.map((s, k) => store(s.video, read.sides[k].video))), read.samples?.length && store(readName(id), keptRead(read))]);
  if (!was && EXAMPLE_OPEN) toast(`${id} is kept in the example ${EXAMPLE_OPEN}: File > Save as Your Own makes it a project of your own, its takes with it`);
  solved.set(id, { name: was?.name ?? id, source: read.source, licence: was?.licence ?? (read.source === 'clip' ? (settings.licence ?? 'as its source') : 'own capture'), fps: FPS,
    settings: was?.settings ?? settings, read: read.read ?? null, frames, quality, face: faceData(read.samples), project: was ? was.project : PROJECT ?? '', camera: read.camera ?? '',
    video, sides, rig: read.rig ?? null, rigs: read.rigs ?? [], missing: read.missing ?? [] });
  await run('mocap.take_keep', { id });
  return id;
}

// a take's Clip kept without its record (as one kept in an example before Clips kept them) given it, so the take is
// found and read again from its videos
const Linked = z.object({ video: z.string().regex(/^[\w.-]+$/).meta({ description: "The main camera's video, in the project's media folder" }),
  sides: z.array(z.object({ video: z.string().regex(/^[\w.-]+$/), start: z.number().nullable().default(null), camera: z.string().default('') })).default([])
    .meta({ description: 'The videos of the cameras beside it, each with when it began after the main one (s; null to find it as it is read) and its camera id in the rig' }),
  project: z.string().default('').meta({ description: 'The project whose media folder holds them' }) });
defineCommand({
  name: 'mocap.take_link', label: 'Link Footage', effect: 'edit',
  describe: "Give a take's Clip, kept without its record, the videos it was read from, so the take is found and read again from them",
  input: z.object({ take: z.string().regex(/^[\w-]+$/).meta({ description: "The take, by its Clip's name (mocap/<take>)" }), footage: Linked }),
  run: (ctx, input) => {
    const found = clipOf(ctx, input.take); if (!found) throw new CommandError(`no Clip for the take ${input.take}`);
    if (found.global && unreadGlobal('clips', found.key)) return wholeGlobal('clips', found.key).then(() => run('mocap.take_link', input));
    const take = recordOf(Take.schema.parse({ ...input.footage, source: 'camera', id: input.take, name: input.take }));
    if (found.global) ctx.doc.setIn(GLOBAL, ['clips', found.key], { ...found.clip, take }); else ctx.doc.set(['clips', found.key, 'take'], take);
    return `${found.global ? 'global:' : ''}clips["${found.key}"].take`;
  },
});

// ---- Takes found: the project's, and those only their Clips record (kept in an example, or in another project)
export function takesOf(data) {
  const clips = { ...(libraries.has(GLOBAL) && globalCollection('clips')), ...data?.clips };
  const recorded = Object.values(clips).filter((c) => c?.take?.id).map((c) => [c.take.id, { count: 0, ...c.take }]);
  return { ...Object.fromEntries(recorded), ...data?.takes };
}
defineRefs('takes', (data) => Object.values(takesOf(data)).map((t) => ({ id: t.id, name: t.name ?? t.id, block: t })));
// the takes as the Data workspace's rows
export const takeRows = computed(() => Object.values(takesOf(state.value)).map((t) => Object.freeze({
  key: `${SET}/${t.id}`, name: t.name, set: SET, file: t.id, types: ['mocap'], frames: t.count || t.frames?.length || 0, ...t.quality,
})));
// a take deleted with its Clip (clip.delete, which asks first for a Global one), else alone
export function deleteTake(id) {
  const found = clipOf({ doc: { data: state.value } }, id);
  return found ? invoke('clip.delete', { key: found.key }) : run('data.remove', { path: `takes["${id}"]` });
}
// a take's frames for the players: its Clip's captured body, else (kept before) its own
export async function framesOfTake(id) {
  const ctx = { doc: { data: state.value } }, found = clipOf(ctx, id);
  if (found?.global && unreadGlobal('clips', found.key)) await wholeGlobal('clips', found.key);
  const body = clipOf(ctx, id)?.clip.raw?.body;
  return body ? takeFrames(body) : (state.value.takes?.[id]?.frames ?? []).slice();
}
sources.set(SET, async (item) => withWeights(await framesOfTake(item.file)));

// ---- Reading a take again
const Setup = z.object({
  model: z.enum(['lite', 'full', 'heavy']).default('full').meta({ description: "MediaPipe Pose's model on the main camera" }),
  engines: z.object({ body: z.string().default(DEFAULTS.body), hands: z.string().default(DEFAULTS.hands), face: z.string().default(DEFAULTS.face) }).prefault({})
    .meta({ widget: 'mocap-take-engines', description: 'What reads each part; RTMPose needs the take recorded with calibrated cameras beside the main one' }),
  fingers: z.boolean().default(true).meta({ description: 'Read the fingers' }),
  face: z.boolean().default(true).meta({ description: 'Read the face' }),
  smoothing: z.number().min(0.05).max(10).default(1.5).meta({ description: "The One Euro filter's cutoff at rest, Hz: lower steadies a still pose more" }),
  response: z.number().min(0).max(100).default(10).meta({ description: "The One Euro filter's speed coefficient: higher follows quick moves with less lag" }),
  both: z.boolean().default(false).meta({ description: "Filter the joints and root forward and backward over the take, so they lag neither way" }),
});
defineRefs('mocap-reads', () => Object.entries(READS).map(([id, r]) => ({ id, name: r.label, describe: r.describe, settings: id === 'custom' ? Setup : z.object({}) })));
// what Footage is read with by a preset ({ model, engines, fingers, face, smoothing, response }): Live's what made it
// (a take from before takes kept their engines, MediaPipe's; Footage never read, the camera's setup with MediaPipe's
// heavy model), Custom's the settings given, a named one's for one camera or, where it has its own, for several
export function setupOf(take, preset, settings = {}) {
  if (preset === 'live' && !take.settings) return { ...setupNow(), model: 'heavy' };
  const made = take.settings ?? {}, model = made.model ?? 'full', named = READS[preset];
  const setup = preset === 'custom' ? Setup.parse(settings) : preset === 'live' ? Setup.parse({ engines: { body: `mediapipe-${model}`, hands: 'mediapipe', face: 'mediapipe' }, ...made })
    : (camerasOf(take) > 1 && named.several) || named.setup;
  // (a MediaPipe body picked is the model the main camera runs)
  const body = CHOICES.body.find((c) => c.id === setup.engines.body);
  return { ...setup, ...(body?.engine === 'mediapipe' && { model: body.model }) };
}
// what reads each part of a take with a setup, as its cameras allow
const readers = (take, setup) => ['body', 'hands', 'face'].map((part) => running(part, { ...setup, calibrated: camerasOf(take) }).label).join(', ');
const said = (q) => `${q?.grade ?? 'no grade'}, foot slide ${q?.skate ?? '?'} m/s, jitter ${q?.jitter ?? '?'} m/s², floating ${Math.round(100 * (q?.floating ?? 0))}%`;

// (why a take can't be read again)
export const NO_VIDEO = 'This take was kept without its video (Keep Video was off), so it cannot be read again';
// a Clip recorded before takes kept their record: the video the Mocap workspace kept for it, named as it (null: none)
const footage = new Map();
const footageOf = (id) => footage.get(id) ?? footage.set(id, Promise.any(['webm', 'mp4'].map((ext) => fetch(mediaOf(`${id}.${ext}`), { method: 'HEAD' })
  .then((r) => (r.ok ? `${id}.${ext}` : Promise.reject())))).catch(() => null)).get(id);
// Re-read from Footage as a menu's items: none unless the Clip is a take (an id), greyed with why where it can't be read
// again. A recorded Clip with no take (`recorded`, its id) is linked to its video first, or asks for it with Link Footage.
export function rereadItems(take, recorded) {
  if (!take && recorded && takesOf(state.value)[recorded]) take = recorded;
  if (!take && !recorded) return [];
  if (!take) return [{ label: 'Re-read from Footage...', describe: 'Links the video it was recorded from, then reads it again',
    run: async () => {
      const video = await footageOf(recorded);
      if (!video) return invoke('mocap.take_link', { take: recorded });
      await run('mocap.take_link', { take: recorded, footage: { video } });
      invoke('mocap.take_reread', { take: recorded });
    } }];
  const without = !takesOf(state.value)[take]?.video;
  return [{ command: 'mocap.take_reread', input: { take }, label: 'Re-read from Footage...', disabled: without, ...(without && { describe: NO_VIDEO }) }];
}
// Re-read for a Clip by key: the take it keeps, else a recorded or mocap Clip's own id
export function rereadOf(key) {
  const clip = state.value.clips?.[key] ?? (libraries.has(GLOBAL) ? globalCollection('clips')[key] : undefined), id = clip?.take?.id;
  return rereadItems(id && takesOf(state.value)[id] ? id : undefined, /^(recorded|mocap)\//.test(key) ? key.split('/')[1] : undefined);
}
// the read under way ({ key, promise }), held from the moment it starts, and the last change, for its readout
let reading = null;
let change = '';
const keyOf = (input) => JSON.stringify(input);
defineCommand({
  name: 'mocap.take_reread', label: 'Re-read from Footage', effect: 'edit', dialog: true,
  describe: "Read a take again from its videos with a preset (Live, Balanced, Best) or your own settings (Custom), in place: its Clip, strips and links stay. A take with cameras beside the main one is read from all of them where a rig places them, its own or this device's",
  input: z.object({ take: ref('takes', 'The take'), preset: ref('mocap-reads', 'What it is read with').default('best'), settings: settingsOf('preset', 'Your own settings, for Custom') }),
  poll: (ctx) => Object.keys(takesOf(ctx.doc.data)).length > 0,
  preview: (ctx, { take, preset, settings }) => {
    const t = takesOf(ctx.doc.data)[take]; if (!t || !READS[preset]) return '';
    return `Now ${said(t.quality)}. ${READS[preset].label} reads with ${readers(t, setupOf(t, preset, settings))}`;
  },
  readout: () => change,
  run: (ctx, input) => {
    const t = takesOf(ctx.doc.data)[input.take]; if (!t) throw new CommandError(`no take ${input.take}`);
    if (!t.video) throw new CommandError(NO_VIDEO);
    // (the same read asked again joins it; another is refused until it ends)
    if (reading?.key === keyOf(input)) return reading.promise;
    if (reading) throw new CommandError('A take is being read; wait or press Esc');
    if (capture.source) throw new CommandError('Stop the camera or the video being read first');
    const setup = setupOf(t, input.preset, input.settings), clip = clipOf(ctx, input.take);
    // (a job in the status bar, seen in the Mocap workspace with its Clip open: each camera's frames as they are read)
    const again = async () => {
      await run('screen.workspace_set', { workspace: 'mocap' });
      if (clip) await run('clip.open', { clip: clip.key });
      const label = `Reading ${input.take} again with ${READS[input.preset]?.label ?? 'your settings'}`, done = startJob(label, { cancel: stopCapture });
      const told = watch(() => capture.progress, (p) => { done.label(`${label}: ${Math.round(p * 100)}%`); done.progress(p); });
      try { return await readAgain(); } finally { told(); done(); }
    };
    const readAgain = async () => {
      const read = await readFootage(await storedFootage(t), setup);
      if (clip?.global) await wholeGlobal('clips', clip.key);
      await keepTake({ ...read, video: t.video, sides: read.sides.map((s, k) => ({ ...s, video: t.sides[k].video })), read: { ...setup, preset: input.preset } }, setup, input.take);
      // (a take read again is saved as it is kept, never lost to a reload)
      await saving.saveOnly([`takes/${input.take}`, ...(clip ? [`${clip.global ? 'global:' : ''}clips/${clip.key}`] : [])]);
      change = `${said(t.quality)} before; ${said(takesOf(state.value)[input.take]?.quality)} now`;
      toast(`${input.take} read again: ${change}`);
      return `takes["${input.take}"]`;
    };
    const promise = again().finally(() => { reading = null; });
    reading = { key: keyOf(input), promise };
    return promise;
  },
});
