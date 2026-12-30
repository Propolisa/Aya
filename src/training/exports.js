// The exports: what the runtime plays from, trained once (train.js) and written at each quality, one file each
// (data/exports/<quality>.bin through the server): the skeleton, the body's prior and the slope fit, the sequences
// (the blend picker, the map, the styles), the gait parts navigation chooses among, the actions gameplay plays (the
// events that pass its rules) and the map's dots. Low and medium keep fewer gait parts (every other one of a cycle's:
// its neighbours overlap), fewer libraries and fewer actions of each kind (spread over their heights); high keeps all.
import { state, setChannels } from './state.js';
import { eventKind, inGameplay } from './event-player.js';
import { packExport, unpack, through } from './pack.js';
import { Body } from '../motion/synth.js';
import { RUNNER_SETS } from '../corpus/corpus.js';
import { mantles } from '../corpus/analysis.js';

export const QUALITIES = ['low', 'medium', 'high'];
// (HOLD's locomotion categories only: its reach, box, chair, floor, climb and jump takes are actions, not a gait; and
// ACCAD's walking and running, CMU's picked walks and runs; and the generated balance and sneak walks, played where the world calls for them; and
// every swimmer's strokes)
const LOCOMOTION = ['walk', 'omni walk', 'backward', 'sidestep', 'turn', 'jog', 'sprint', 'omni run', 'start-stop', 'transitions'].map((k) => `HOLD ${k}`);
const gaitClip = (clip) => !clip.set || clip.set in RUNNER_SETS || clip.set === 'swim' || (clip.set === 'hold' && LOCOMOTION.includes(clip.style)) || /^(ACCAD|CMU) (walk|run)$/.test(clip.style) || (clip.set === 'generated' && /^Generated (balance|sneak)$/.test(clip.style));
// (a still stand only from a take recorded as an idle, 100STYLE's ID: a pause inside a walk or before a sprint is no idle)
const idleTake = (c) => !c.still || c.clip.take === 'ID';
// the gait parts navigation chooses among: the locomotion libraries' cycles' parts, every `every`th of a cycle's
export const gaitParts = (cycles, keep = () => true, every = 1) => cycles.filter((c) => gaitClip(c.clip) && idleTake(c) && keep(c.clip)).flatMap((c) => (c.parts ?? []).filter((_, i) => i % every === 0).map((p) => ({ ...p, clip: c.clip })));
const locomotion = (clip) => !clip.set || clip.set === 'hold' || clip.set === 'accad';
const TIERS = {
  low: { gait: (clip) => clip.style === 'Neutral' || clip.set === 'hold' || /^Generated (balance|sneak)$/.test(clip.style), every: 2, sequences: locomotion, actions: 40 },
  medium: { gait: () => true, every: 2, sequences: locomotion, actions: 150 },
  high: { gait: () => true, every: 1, sequences: () => true, actions: Infinity },
};
// up to n of a kind's actions, spread evenly over what sets them apart (a turn's angle, a vault's bar, a reach's height,
// the rest's rise)
// (a rise onto a top with the hands on it a kind of its own, the mantle, so its moves are spread among themselves)
const kindOf = (e) => { const k = eventKind(e); return (k === 'onto' || k === 'climb') && mantles(e) ? 'mantle' : k; };
const spread = (events, n) => {
  const byKind = new Map(); for (const e of events) { const k = kindOf(e); (byKind.get(k) ?? byKind.set(k, []).get(k)).push(e); }
  return [...byKind].flatMap(([kind, list]) => {
    // (ties by clip and time, so a run picks the same whatever order its clips finished in)
    const key = (e) => (kind === 'turn' ? e.turn : kind === 'vault' ? e.box.height : kind === 'reach' ? e.reach.at[1] : e.rise); list.sort((a, b) => key(a) - key(b) || a.clip.name.localeCompare(b.clip.name) || (a.takeoff ?? a.start ?? 0) - (b.takeoff ?? b.start ?? 0));
    if (list.length <= n) return list;
    const picked = new Set(Array.from({ length: n }, (_, i) => list[Math.round(i * (list.length - 1) / (n - 1))]));
    // (a move picked keeps its mirrored twin: the other side of the same take, no less playable)
    return list.filter((e) => picked.has(e) || [...picked].some((p) => twins(p, e)));
  });
};
// a take and its mirror (PARC's _flipped files): the same move at the same moment
const twins = (a, b) => a.clip.name.replace('_flipped', '') === b.clip.name.replace('_flipped', '') && a.clip.name !== b.clip.name && Math.abs((a.takeoff ?? 0) - (b.takeoff ?? 0)) < 0.05;
export function exportOf(quality) {
  const t = TIERS[quality], named = ({ clip, ...x }) => ({ ...x, clip: clip.name });
  const sequences = state.sequences.filter((q) => t.sequences(q.clip)), parts = gaitParts(state.cycles, t.gait, t.every);
  const events = spread(state.events.filter((e) => inGameplay(e, eventKind(e))), t.actions);
  const clips = new Map(); for (const x of [...sequences, ...parts, ...events, ...state.cycles]) clips.set(x.clip.name, x.clip);
  return {
    quality, skeleton: (({ names, parents, offsets, tips }) => ({ names, parents, offsets, tips }))(state.skeleton), meanQ: state.skeleton.meanQ,
    clips: [...clips.values()].map(({ name, style, take, set, file, offset }) => ({ name, style, take, set, file, offset })),
    prior: state.prior, slope: state.slope, sequences: sequences.map(named), parts: parts.map(named), events: events.map(named),
    dots: state.cycles.filter((c) => c.map).map((c) => ({ map: c.map.slice(0, 2), clip: c.clip.name })),
    actions: state.actions.map(({ name, map }) => ({ name, map })), terms: state.significant?.kept.length, explainedByMap: state.explainedByMap,
  };
}
// (TOLERANCE: the largest error quantizing may make in any value, in its own units: rad, m, m/s; ?tolerance= to train with
// another; 0 keeps 32-bit floats)
const TOLERANCE = +(new URLSearchParams(location.search).get('tolerance') ?? 2.5e-4);
export async function writeExports() {
  for (const q of QUALITIES) {
    const value = exportOf(q), packed = packExport(value, TOLERANCE), body = new Uint8Array(await through(packed, new CompressionStream('gzip')));
    await fetch(`/export/${q}`, { method: 'POST', body });
    const f = fidelity(value, unpack(packed));
    console.log(`export ${q}: ${(body.length / 1e6).toFixed(1)} MB (${(packed.byteLength / 1e6).toFixed(1)} MB unzipped), tolerance ${TOLERANCE}: worst joint moved ${(f.joint * 1000).toFixed(2)} mm, worst value off ${f.value.toExponential(1)}`);
  }
}
// how far quantizing moved what plays: the largest joint displacement (m) over the poses the runtime makes from a sample
// of the export (gait parts at 8 phases of their cycle, actions' frames, sequences' means), and the largest error of any
// number in it
export function fidelity(original, kept) {
  const body = new Body(state.skeleton, state.prior), joints = (x) => body.fk(x, [0, 0, 0]).at, SAMPLE = 400;
  const pose = (p, th) => Float64Array.from(p.mean, (m, c) => p.re.reduce((a, r, k) => a + r[c] * Math.cos((k + 1) * th) - p.im[k][c] * Math.sin((k + 1) * th), m));
  const poses = []; const every = (list) => Math.max(1, Math.floor(list.length / SAMPLE));
  original.parts.forEach((p, i) => { if (i % every(original.parts) === 0) for (let t = 0; t < 8; t++) poses.push([pose(p, t * Math.PI / 4), pose(kept.parts[i], t * Math.PI / 4)]); });
  original.events.forEach((e, i) => { if (i % every(original.events) === 0) e.curves.forEach((x, r) => { if (r % 6 === 0) poses.push([x, kept.events[i].curves[r]]); }); });
  original.sequences.forEach((q, i) => poses.push([q.mean, kept.sequences[i].mean]));
  let joint = 0; for (const [a, b] of poses) { const ja = joints(a), jb = joints(b); ja.forEach((p, j) => (joint = Math.max(joint, Math.hypot(p[0] - jb[j][0], p[1] - jb[j][1], p[2] - jb[j][2])))); }
  let value = 0; const walk = (a, b) => { if (a === null || typeof a !== 'object') return; if (ArrayBuffer.isView(a) || (Array.isArray(a) && typeof a[0] === 'number')) { for (let i = 0; i < a.length; i++) value = Math.max(value, Math.abs(a[i] - b[i])); return; } for (const k in a) walk(a[k], b?.[k]); };
  walk(original, kept);
  return { joint, value };
}
export async function loadExport(quality) {
  const r = await fetch(`/export/${quality}`); if (!r.ok) return null;
  return unpack(await through(await r.arrayBuffer(), new DecompressionStream('gzip')));
}
// the runtime's state from an export
export function useExport(x) {
  setChannels(x.skeleton, x.meanQ);
  const byName = new Map(x.clips.map((c) => [c.name, c])), linked = (list) => list.map((o) => ({ ...o, clip: byName.get(o.clip) }));
  Object.assign(state, { quality: x.quality, clips: x.clips, prior: x.prior, slope: x.slope, sequences: linked(x.sequences), parts: linked(x.parts), events: linked(x.events), cycles: linked(x.dots), actions: x.actions, significant: { kept: { length: x.terms } }, explainedByMap: x.explainedByMap });
}
