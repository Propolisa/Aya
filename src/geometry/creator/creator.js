// The Body creator's state: the part of the body being worked on, what the view shows, and a body shown before it is kept (a slider
// under the hand, a preset pointed at, a fit under way). What is kept is the Body's Collider fitted with Aya, by commands, so
// undo, scripts and the Collider panel all share it.
import { reactive, toRaw } from 'vue';
import { state } from '@/aya.js';
import { ui } from '@/ui/registry.js';
import { activeId } from '@/ui/props/active.js';
import { viewHere } from '@/viewport/instances.js';
import { authoredPart, bodyCollider } from '../collider.js';
import { modelOf } from '../colliders.commands.js';
import { tuned } from '../aya/index.js';

export const creator = reactive({ region: 'head', light: 'Studio', skin: null, hair: null, beard: null, bearded: null, teeth: null, shirt: null, muscles: null, loads: null, holds: null, laying: false, stands: 'rest', parts: [], exact: false, live: true, still: null, stance: null, face: null, pointed: null, stylised: false, detailed: false, fit: null, matching: false });
export const creating = () => ui.workspace === 'body';

export const bodyId = () => activeId('bodies');
export const entryOf = (body = bodyId()) => { const edits = state.value.bodies?.[body]?.geometry ?? [], at = edits.findIndex((e) => e.kind === 'collider'); return at < 0 ? null : { settings: edits[at].settings, path: `bodies["${body}"].geometry[${at}].settings` }; };
/** the Body's Aya, or null where it has none */
export const ayaOf = (body = bodyId()) => { const e = entryOf(body); return e?.settings.aya?.head ? e : null; };
export const plain = (v) => JSON.parse(JSON.stringify(toRaw(v)));

// the followed Character's collider as it plays, shown another way until let go
let was = null;
const liveOf = () => viewHere()?.followed()?.bound?.geometry?.applied.find((a) => a.kind.kind === 'collider' && a.state?.colliders)?.state ?? null;
const named = new WeakMap(), namesOf = (p) => { const key = p?.bound; if (!key) return null; if (!named.has(key)) named.set(key, modelOf(p)?.skeleton.names ?? null); return named.get(key); };
let held = null;
/** the body as shown now: one held before it is kept, or the Body's own */
export const shownSettings = () => held ?? ayaOf()?.settings ?? null;
export function show(settings) {
  held = settings; const live = liveOf(), names = namesOf(viewHere()?.followed()); if (!live || !names) return; if (was?.live !== live) was = { live, colliders: live.colliders };
  live.colliders = bodyCollider([authoredPart(settings, (name) => (name == null ? null : names.indexOf(name)), was.colliders.parts[0].mirror), ...was.colliders.parts.slice(1)]) ?? was.colliders;
}
export function letGo() { held = null; if (was) was.live.colliders = was.colliders; was = null; }
/** the Body under some controls more, shown and not kept */
export const showTurned = (controls) => { const e = ayaOf(); if (e) show(tuned(plain(e.settings), { ...e.settings.aya.controls, ...controls })); };

/** what a picture of a body looks at: its face, the whole of it, or a part of it (`near`, regions.js NEAR) */
export function lookOf({ scene, aya }, { look = 'face', turn = 0, near = null } = {}, size = 72) {
  const { frame: f, place } = aya.head, up = (y, z) => f.at.map((v, e) => v + y * f.up[e] + z * f.forward[e]);
  if (look === 'face') return { at: up(place.chin + 0.5 * place.tall, place.ear + 0.05 * place.tall), tall: 1.22 * place.tall, frame: f, turn, width: size, height: size };
  const feet = aya.frame.joints;
  if (near) {
    const [line, along, share, round = 0] = near, { Head: head, RightWrist: wrist, RightAnkle: ankle } = feet, tall = head[1] - ankle[1], neck = [head[0], head[1] - 0.095 * tall, head[2]], hips = [head[0], ankle[1] + 0.58 * tall, head[2]];
    const [from, to] = { trunk: [head, hips], arm: [neck, wrist], leg: [[0.8 * ankle[0] + 0.2 * head[0], hips[1], hips[2]], ankle] }[line]; return { at: from.map((v, k) => v + along * (to[k] - v)), tall: share * tall, frame: f, turn: round, width: size, height: size };
  }
  const low = Math.min(...['LeftAnkle', 'RightAnkle'].map((n) => feet[n]?.[1] ?? 0)) - 0.12, top = up(place.chin + place.tall, 0)[1]; return { at: [f.at[0], (low + top) / 2, f.at[2]], tall: 1.06 * (top - low), frame: f, turn, width: Math.round(0.62 * size), height: size };
}
globalThis.aya = { ...globalThis.aya, creator };
