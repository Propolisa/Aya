// What a Clip viewport frames for the Clip it plays (editor.js shownKey): the camera kept for that Clip (clip-views.js),
// else the bones it keys, the head for a face, the wrists for hands; again as the Clip changes, once it has blended in.
// A camera moved there is kept for the Clip it was moved for.
import { watch } from 'vue';
import { assetAt, focusOf } from '@/motions/assets.js';
import { shownKey } from './editor.js';
import { frameBones, placeCamera, cameraMoved } from './clip-view.js';
import { clipViewOf, setClipView } from './clip-views.js';

// (ms the preview takes to blend in, so the bones are framed where it puts them)
const SETTLE = 300;
// the Clip's own framing, its kept camera set aside (View Selected)
export function refocus() {
  const asset = assetAt(shownKey());
  frameBones(asset ? focusOf(asset) : []);
}
const focus = () => { const kept = clipViewOf(shownKey()).camera; if (kept) placeCamera(kept); else refocus(); };
// (a camera moved is kept only for the Clip it has been placed for, not the one before it while the next one blends in)
let placed = '';
watch(shownKey, (key) => { placed = ''; setTimeout(() => { if (shownKey() === key) { focus(); placed = key; } }, SETTLE); }, { immediate: true });
cameraMoved.add((camera, key) => key && key === placed && setClipView(key, 'camera', camera));
