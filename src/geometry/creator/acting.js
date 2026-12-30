// A face as an artist sets it in the Body workspace: sliders by what a face does, each on both sides or one, faces to begin from, and how it goes from one to the next.
import { creator } from './creator.js';

const both = (...names) => ({ left: names.map((n) => `${n}_l`), right: names.map((n) => `${n}_r`) });
/** what a face does, by part: { label, what moves it on its `left` and its `right`, or as a `whole`, or one way and the `other` } */
export const ACTS = {
  Eyes: { shut: { label: 'Shut', ...both('eyes_closed') }, wide: { label: 'Wide', ...both('upper_lid_raiser') }, squint: { label: 'Squint', ...both('lid_tightener') } },
  Brows: { inner: { label: 'Inner Brow Up', ...both('inner_brow_raiser') }, outer: { label: 'Outer Brow Up', ...both('outer_brow_raiser') }, frown: { label: 'Frown', ...both('brow_lowerer') } },
  'Nose and Cheeks': { wrinkle: { label: 'Wrinkle Nose', ...both('nose_wrinkler') }, lift: { label: 'Lift Cheeks', ...both('cheek_raiser') }, puff: { label: 'Puff', ...both('cheek_puff') }, suck: { label: 'Suck In', ...both('cheek_suck') } },
  Mouth: {
    smile: { label: 'Smile', ...both('lip_corner_puller') }, down: { label: 'Corners Down', ...both('lip_corner_depressor') }, stretch: { label: 'Stretch', ...both('lip_stretcher') }, dimple: { label: 'Dimple', ...both('dimpler') }, upper: { label: 'Upper Lip Up', ...both('upper_lip_raiser') },
    lower: { label: 'Lower Lip Down', ...both('lower_lip_depressor') }, pucker: { label: 'Pucker', ...both('lip_pucker') }, press: { label: 'Press', ...both('lip_pressor') }, funnel: { label: 'Funnel', left: ['lip_funneler_lt', 'lip_funneler_lb'], right: ['lip_funneler_rt', 'lip_funneler_rb'] },
    roll: { label: 'Roll In', left: ['lip_suck_lt', 'lip_suck_lb'], right: ['lip_suck_rt', 'lip_suck_rb'] }, chin: { label: 'Chin Up', whole: ['chin_raiser_b'] }, side: { label: 'To the Side', whole: ['mouth_right'], other: ['mouth_left'] },
  },
  'Jaw and Tongue': { jaw: { label: 'Open', whole: ['jaw_drop'] }, jawside: { label: 'Jaw to the Side', whole: ['jaw_sideways_right'], other: ['jaw_sideways_left'] }, thrust: { label: 'Jaw Forward', whole: ['jaw_thrust'] }, tongue: { label: 'Tongue Out', whole: ['tongue_out'] } },
};
const every = Object.assign({}, ...Object.values(ACTS)), named = (o) => { const out = {}; for (const [key, v] of Object.entries(o)) { const [l, r] = Array.isArray(v) ? v : [v, v]; put(out, key, 'left', l); put(out, key, 'right', r); } return out; };
/** faces to begin from: how much of each, of both sides or [left, right] */
export const FACES = Object.fromEntries(Object.entries({
  Rest: {}, Smile: { smile: [0.85, 0.8], lift: 0.7 }, Laugh: { smile: 0.8, lift: 0.8, jaw: 0.35, upper: 0.35 }, Surprise: { inner: 0.9, outer: 0.9, wide: 0.8, jaw: 0.6 }, Anger: { frown: 1, squint: 0.6, wrinkle: 0.6, upper: 0.5 }, Sad: { inner: 0.9, down: 0.7, chin: 0.45, frown: 0.25 },
  Fear: { inner: 0.8, outer: 0.5, frown: 0.4, wide: 0.9, stretch: 0.6, jaw: 0.2 }, Disgust: { wrinkle: 0.8, upper: 0.7, down: 0.3, frown: 0.5 }, Kiss: { pucker: 0.9 }, Smirk: { smile: [0.9, 0], lift: [0.5, 0], outer: [0.6, 0], frown: [0, 0.5] }, Wink: { shut: [1, 0], smile: [0.5, 0.2], lift: [0.5, 0] }, Yawn: { jaw: 1, shut: 0.9, frown: 0.4, wrinkle: 0.3 },
}).map(([n, o]) => [n, named(o)]));
function put(actions, key, side, v) { const act = every[key]; for (const n of act[side] ?? act.whole ?? []) actions[n] = Math.max(0, v); for (const n of act.other ?? []) actions[n] = Math.max(0, -v); }
/** how much of a slider's thing a face does, on a `side` or, for null, the more of the two */
export function much(actions, key, side = null) { const act = every[key], of = (names) => names?.length ? actions?.[names[0]] ?? 0 : null; if (act.whole) return of(act.whole) - (of(act.other) ?? 0); return side ? of(act[side]) : Math.max(of(act.left), of(act.right)); }
/** those actions with a slider at `v`, on a `side` or both */
export function acted(actions, key, side, v) { const out = { ...actions }; for (const s of side ? [side] : ['left', 'right']) put(out, key, s, v); return Object.fromEntries(Object.entries(out).filter(([, q]) => q > 0.001)); }

let going = 0; const eased = (u) => u * u * u * (10 - 15 * u + 6 * u * u);
/** the face gone to { actions, look } over some seconds, as one does and not at once */
export function goTo({ actions = null, look = null, expression = null }, seconds = 0) {
  const mine = ++going, to = actions ?? {}, from = creator.face?.actions ?? {}, set = (face) => { creator.face = face && (face.expression || face.look || Object.keys(face.actions ?? {}).length) ? { actions: null, expression: null, look: null, ...face } : null; };
  if (!seconds || expression || creator.face?.expression) { set({ actions, expression, look }); return Promise.resolve(); }
  const began = performance.now(), names = [...new Set([...Object.keys(to), ...Object.keys(from)])], turn = (l, side) => l?.[side] ?? [0, 0, 0], was = creator.face?.look;
  return new Promise((done) => { const step = () => { if (mine !== going) return done(); const u = Math.min(1, (performance.now() - began) / (1000 * seconds)), w = eased(u), mix = (a, b) => a + (b - a) * w, now = u === 1 ? to : Object.fromEntries(names.map((n) => [n, mix(from[n] ?? 0, to[n] ?? 0)]).filter(([, v]) => v > 1e-4)); set({ actions: now, look: look || was ? (u === 1 ? look : Object.fromEntries(['Left', 'Right'].map((s) => [s, turn(was, s).map((v, e) => mix(v, turn(look, s)[e]))]))) : null }); if (u < 1) requestAnimationFrame(step); else done(); }; step(); });
}
