// The face's regions, as a Clip's influence weighs them (`Face.<region>`, 1 where none is set) and Paint Capture paints
// them: each its centre on the canonical face (eye widths, x to the face's left, y up) and the ARKit shapes it holds, by
// their names' start. Each face point belongs to every region by nearness, softly, so a weighed region has no seam.
import { CANONICAL } from './face-cage.js';

export const FACE_REGIONS = {
  brows: { label: 'Brows', at: [[-0.45, 0.4], [0.45, 0.4]], shapes: /^brow/i },
  eyes: { label: 'Eyes', at: [[-0.5, 0.09], [0.5, 0.09]], shapes: /^eye/i },
  nose: { label: 'Nose', at: [[0, -0.25]], shapes: /^nose/i },
  cheeks: { label: 'Cheeks', at: [[-0.75, -0.45], [0.75, -0.45]], shapes: /^cheek/i },
  mouth: { label: 'Mouth', at: [[0, -0.68]], shapes: /^(mouth|tongue)/i },
  jaw: { label: 'Jaw', at: [[0, -1.15]], shapes: /^jaw/i },
};
export const faceKey = (region) => `Face.${region}`;
const REGIONS = Object.keys(FACE_REGIONS), SOFT = 0.15;
const shares = CANONICAL.map(([x, y]) => {
  const near = REGIONS.map((id) => Math.exp(-Math.min(...FACE_REGIONS[id].at.map(([u, v]) => Math.hypot(x - u, y - v))) / SOFT));
  const sum = near.reduce((a, e) => a + e, 0);
  return near.map((e) => e / sum);
});
const regionWeight = (weights, id) => weights?.[faceKey(id)] ?? 1;
// a face point's weight, by its index
export const pointWeight = (weights, i) => shares[i].reduce((a, s, r) => a + s * regionWeight(weights, REGIONS[r]), 0);
// a shape's weight, by its name
export const shapeWeight = (weights, name) => { const id = REGIONS.find((r) => FACE_REGIONS[r].shapes.test(name)); return id ? regionWeight(weights, id) : 1; };
// whether any region is weighed below 1
export const weighsFace = (weights) => REGIONS.some((id) => regionWeight(weights, id) < 1);
