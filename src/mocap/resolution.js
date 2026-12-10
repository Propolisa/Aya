// A camera's resolution: Auto picks the lowest mode that keeps the person big enough for the landmarkers (the body's
// crop at least BODY px, with fingers on each hand's at least HAND px). A calibration raises each camera to its highest
// mode while it keeps frames.
export const RESOLUTIONS = ['auto', '640x480', '1280x720', '1920x1080'];
const HEIGHTS = [480, 720, 1080], BODY = 256, HAND = 224;
// (the margin the pose and hand models crop round their points, and the room a lower mode needs before Auto takes it)
const POSE_MARGIN = 1.25, HAND_MARGIN = 2, ROOM = 1.15;

const extent = (points, [w, h]) => Math.max(...[0, 1].map((c) => (Math.max(...points.map((p) => p[c])) - Math.min(...points.map((p) => p[c]))) * (c ? h : w)));
// a sample's crops in px: the body's and its smallest hand's (0 for none seen)
export function cropOf(sample) {
  const size = sample.size ?? [1280, 720], seen = sample.body?.image.filter((_, j) => sample.body.seen[j] > 0.5) ?? [];
  const hands = (sample.hands ?? []).map((h) => extent(h.image, size) * HAND_MARGIN);
  return { body: seen.length > 1 ? Math.round(extent(seen, size) * POSE_MARGIN) : 0, hand: hands.length ? Math.round(Math.min(...hands)) : 0 };
}
// the height Auto picks for a crop seen at `height` lines
export function autoHeight(crop, height, { fingers }) {
  if (!crop.body) return height;
  const at = (px, H) => px * H / height;
  const enough = (H, room) => at(crop.body, H) >= BODY * room && (!fingers || !crop.hand || at(crop.hand, H) >= HAND * room);
  return HEIGHTS.find((H) => enough(H, H < height ? ROOM : 1)) ?? HEIGHTS.at(-1);
}
// a camera's track set to `height` lines at the shape of picture it has
export function setHeight(track, height) {
  const { width, height: now } = track.getSettings();
  if (!now || now === height) return Promise.resolve();
  return track.applyConstraints({ width: { ideal: Math.round(height * width / now) }, height: { ideal: height } }).catch(() => {});
}
// the highest mode the track offers at its shape of picture
export function highest(track) {
  const { width, height } = track.getSettings(), most = track.getCapabilities?.() ?? {};
  return Math.min(most.height?.max ?? height, Math.floor((most.width?.max ?? width) * height / width));
}
