// A head made from a photo or a video may be somebody's face. It leaves Aya only once whoever made it has said that it is no real
// person's, or that it is their own and they accept what may be done with it. Every package is asked here (export/package.js).
export const WHOSE = { nobody: 'Not a real person', me: 'My own face' };
export const WARNING = "this copies a face from a picture. Using anyone else's picture without their clear permission can break privacy, biometric data, publicity, copyright and deepfake law: you could be sued, fined or prosecuted. Pass agreed: true only if it is you, someone who has clearly agreed, or no real person";
/** whether a Body's `aya` was given a head from a picture: `picture` { whose }, which stays till it is fitted to its model again */
export const pictured = (aya) => !!(aya?.picture || aya?.gnm?.another);
/** whether it has one that nobody has said may leave */
export const heldBack = (aya) => pictured(aya) && !Object.hasOwn(WHOSE, aya.picture?.whose ?? '');
const anyHeld = (v) => !!v && typeof v === 'object' && (heldBack(v) || Object.values(v).some(anyHeld));
/** throws where `data`, a Character's and all it goes on as, holds such a head */
export function mayLeave(data) { if (anyHeld(data)) throw new Error('This character has a face made from a photo or video, so it cannot be exported yet. Open the Body workspace and answer "Whose face is this?"'); }
