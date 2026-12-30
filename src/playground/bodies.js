// A Character standing still holds up a hand the others playing with it can high five (markup tagged high-five, as the
// High Five rule looks for). Characters playing together meet each other through motion/crowd.js.

import { boneNamed } from '../motion/bones.js';

// (m/s under which a body stands still; m over the ground a held-up hand is marked at, and its size)
const STILL = 0.15, HAND = { up: 1.5, size: 0.15 };

// A World whose markup leaves out the hand marked `own`, so a Character never high fives itself
export const withoutHand = (world, own) => ({ ...world, markup: (at, radius) => (world.markup?.(at, radius) ?? []).filter((m) => m.name !== own) });

// A Character's held-up hand, as markup the others' High Five finds: over its right wrist while it stands still
export function handMark(scene, name) {
  const B = window.BABYLON, m = B.MeshBuilder.CreateBox(name, { size: HAND.size }, scene);
  Object.assign(m, { isPickable: false, isVisible: false, metadata: { tags: ['high-five'] } });
  m.setEnabled(false);
  return {
    name,
    update({ joints, skeleton, ground, speed }) {
      const wrist = joints?.[boneNamed(skeleton, 'RightWrist')], on = !!wrist && speed < STILL;
      m.setEnabled(on);
      if (on) { m.position.set(wrist[0], ground + HAND.up, wrist[2]); m.computeWorldMatrix(true); }
    },
    dispose: () => m.dispose(),
  };
}
