// One picture of a person from a short video of them: about its calmest moment, of as many frames as were still enough to tell more than one does.
import { calibrated, facesIn } from '@/motion/engines/babylon-gnm-fit.js';
import { apartIn } from '@/mocap/gnm/solver.js';
import { finer } from './jobs.js';

// (moments looked at, and the likeliest of them looked at well, for the calmest, how much a turned head counts against one beside a moving face, how long about it is taken, s, how far round the face, and how wide a face is fine enough as filmed, px)
const LOOKS = 20, LIKELY = 3, TURNED = 6, ABOUT = 0.7, ROUND = 0.45, FINE = 520;
// (which of `faces` are likeliest at rest: lips together, eyes as open as they mostly are, looking ahead, and like the most of the others)
function likeliest(faces, { width, height }) {
  const usual = (l) => l.toSorted((a, b) => a - b)[l.length >> 1], all = faces.flatMap((face, at) => (face ? [{ at, ...apartIn(face.image.flatMap(([x, y]) => [x * width, y * height])), mood: face.gnm.expression, turned: 2 * Math.acos(Math.min(1, Math.abs(face.gnm.turns.head[0]))) }] : [])); if (!all.length) throw new Error('no face was found in it');
  const open = usual(all.map((f) => f.lids)), shut = Math.min(...all.map((f) => f.lips)), mid = all[0].mood.map((_, e) => usual(all.map((f) => f.mood[e])));
  const off = (f) => 60 * (f.lips - shut) + 60 * Math.abs(f.lids - open) + TURNED * f.turned + Math.hypot(...f.mood.map((v, e) => v - mid[e])); return all.sort((a, b) => off(a) - off(b)).slice(0, LIKELY).map((f) => f.at);
}
const framed = ({ canvas, timestamp }) => new VideoFrame(canvas, { timestamp: Math.round(timestamp * 1e6) });
/** that picture, a Blob, of the video `blob`; `hold` as GNM reads one picture */
export async function stillOf(blob, status, hold) {
  const { Input, BlobSource, WEBM, MATROSKA, MP4, QTFF, CanvasSink } = await import('mediabunny'), input = new Input({ source: new BlobSource(blob), formats: [WEBM, MATROSKA, MP4, QTFF] });
  try {
    const track = await input.getPrimaryVideoTrack(); if (!track) throw new Error('it has no video that can be read'); const long = await track.computeDuration(), sink = new CanvasSink(track, { poolSize: 0 });
    status?.('Looking for a calm moment'); const looks = []; for await (const got of sink.canvasesAtTimestamps(Array.from({ length: LOOKS }, (_, k) => ((k + 0.5) / LOOKS) * long))) if (got) looks.push(got);
    const likely = likeliest(await facesIn(looks.map(framed), status), looks[0].canvas).map((at) => looks[at]);
    const { placed } = await calibrated(likely.map(framed), status, hold), restless = ({ mood, turned }) => mood + TURNED * turned, calm = placed.reduce((a, b) => (restless(b) < restless(a) ? b : a)), { canvas: { width, height }, timestamp } = likely[calm.at];
    const [x0, y0, x1, y1] = calm.box, by = ROUND * Math.max(x1 - x0, y1 - y0), left = Math.max(0, Math.floor(x0 - by)), top = Math.max(0, Math.floor(y0 - by)), w = Math.min(width, Math.ceil(x1 + by)) - left, h = Math.min(height, Math.ceil(y1 + by)) - top, times = x1 - x0 < FINE ? 2 : 1;
    status?.('Laying its still frames together'); const frames = []; let kept = 0; for await (const { canvas, timestamp: t } of sink.canvases(Math.max(0, timestamp - ABOUT), timestamp + ABOUT)) { if (Math.abs(t - timestamp) < 1e-4) kept = frames.length; frames.push(canvas.getContext('2d').getImageData(left, top, w, h)); }
    const one = await finer({ frames, kept, times }), out = new OffscreenCanvas(times * width, times * height), g = out.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(likely[calm.at].canvas, 0, 0, out.width, out.height); g.putImageData(new ImageData(one.data, one.width, one.height), times * left, times * top); return out.convertToBlob({ type: 'image/png' });
  } finally { input.dispose?.(); }
}
