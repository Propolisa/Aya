// The quality checks on what a 3D Viewport instance plays: the frame of the Character it follows in its scene's World,
// and the Intersections overlay, which draws each body part through the world's geometry as a capsule over the scene.
import { liveChecks } from '@/checks/live.js';
import { frameOf } from './character.js';

// the Intersections overlay: a capsule per part through geometry, made once a part and placed each frame, drawn over
// the scene so a part inside a wall shows
export function intersectionMarks({ scene, followed, world }, colour) {
  const B = window.BABYLON, read = liveChecks([{ id: 'intersect' }]), capsules = new Map();
  const material = Object.assign(new B.StandardMaterial('through', scene), { emissiveColor: colour, disableLighting: true, alpha: 0.6 });
  const capsuleOf = ({ part, ends, radius }) => {
    const length = Math.hypot(...ends[1].map((v, k) => v - ends[0][k])), r = Math.max(radius, 0.015), key = `${part} ${length.toFixed(2)} ${r.toFixed(3)}`;
    return capsules.get(key) ?? capsules.set(key, Object.assign(B.MeshBuilder.CreateCapsule(key, { height: length + 2 * r, radius: r }, scene), { material, isPickable: false, layerMask: 1, renderingGroupId: 1 })).get(key);
  };
  return (on) => {
    const frame = on ? frameOf(followed()) : null, through = frame ? read(frame, world()).intersect?.through ?? [] : [];
    const shown = new Set(through.map((t) => {
      const c = capsuleOf(t), [a, b] = t.ends.map((e) => B.Vector3.FromArray(e)), up = b.subtract(a).normalize();
      c.position = a.add(b).scale(0.5); c.rotationQuaternion = B.Quaternion.FromUnitVectorsToRef(B.Vector3.Up(), up, new B.Quaternion());
      return c;
    }));
    for (const c of capsules.values()) c.isVisible = shown.has(c);
  };
}
