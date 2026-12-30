// GNM's head made light (public/models/gnm-head.json, scripts/gnm-light.mjs): the GNM face cage mesh type, and the parts
// procedural eyes and mouths are made of, laid on the canonical face. Fetched once with GNM's expressions, which tell its
// lips apart; GNM null until both are.
import { FACE_POINTS, MEDIAPIPE, meshType } from './face-cage.js';
import { jawSides, loadGnmExpressions, playedComponents, pointsOfFace } from './gnm-face.js';

const triples = (flat) => Array.from({ length: flat.length / 3 }, (_, i) => [flat[3 * i], flat[3 * i + 1], flat[3 * i + 2]]);
// the mesh type from the light head's data: its parts, jaw, its points' GNM vertices, the place GNM's space is laid by and
// its lips where they touch (its points, upper then lower)
export const gnmHeadOf = ({ cage, parts, jaw, place, lips }) => {
  const at = new Map(cage.gnm.map((g, i) => [g, i]));
  return meshType('gnm', 'GNM head', triples(cage.points), triples(cage.triangles), { vertices: Int32Array.from(cage.gnm), parts, jaw, place, lips: lips?.map((vs) => vs.map((g) => at.get(g))) });
};

// GNM's parts inside the mouth, in the order a fitted cage's inside keeps them
export const INSIDE = ['upper_teeth_and_gums', 'lower_teeth_and_gums', 'tongue'];
// a GNM cage's inside (points, or xyz flat as stored: its INSIDE parts' points one after another), by the cage it was fitted with
export const cageInside = new WeakMap();

export let GNM = null;
let loading = null;
export const loadGnmHead = (url = `${globalThis.location?.origin ?? ''}/models/gnm-head.json`) =>
  (loading ??= Promise.all([fetch(url).then((r) => r.json()), loadGnmExpressions(url.replace('gnm-head.json', 'gnm-expressions.bin'))]).then(([data]) => { const head = gnmHeadOf(data); jawSides(head); return (GNM = head); }));
// the mesh type of a cage (points): MediaPipe's by its count, else GNM's
export const meshFor = (cage) => (cage.length === FACE_POINTS ? MEDIAPIPE : GNM);
// A face as it plays: its GNM components, `gain` times as strong, and its MediaPipe points, kept in `into`
export function facePlayed(raw, gain, into) {
  const components = GNM && playedComponents(raw, GNM, (into.components ??= new Float32Array(96)), gain);
  return { components, face: pointsOfFace(raw, components, GNM, (into.points ??= new Float32Array(FACE_POINTS * 3))) };
}
// what the geometry and the skin play a face by (geometry.js look)
export const lookOf = (raw, gain, into) => ({ ...facePlayed(raw, gain, into), shut: raw?.eyes ?? null, gaze: raw?.gaze ?? null });
