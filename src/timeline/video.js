// A take's video: each frame of the 3D Viewport read off the canvas as it is drawn and stamped with the motion time it
// plays, so a frame slow to draw still lasts its step; the next frame waits until the encoder has taken it. WebGL or
// WebGPU alike, encoded by the browser (WebCodecs) into an MP4.
import { scene } from '../viewport/view.js';
import { viewport } from '../viewport/stage.js';
import { playClock } from '../playground/time.js';
import { keepMedia } from '@/store/media.js';

let video = null;
export const filming = () => !!video;

export async function startVideo() {
  const s = scene();
  if (!s) throw new Error('no 3D Viewport to film');
  const { Output, Mp4OutputFormat, BufferTarget, CanvasSource, QUALITY_HIGH, getFirstEncodableVideoCodec } = await import('mediabunny');
  const canvas = s.getEngine().getRenderingCanvas(), even = (n) => n - (n % 2), size = { width: even(canvas.width), height: even(canvas.height) };
  const codec = await getFirstEncodableVideoCodec(['avc', 'vp9', 'av1'], size);
  if (!codec) throw new Error('this browser encodes no video');
  const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
  const source = new CanvasSource(canvas, { codec, bitrate: QUALITY_HIGH, transform: { ...size, fit: 'fill' } });
  output.addVideoTrack(source);
  await output.start();
  const v = video = { output, time: 0, failed: null, last: Promise.resolve(), busy: false, holds: () => v.busy };
  viewport.holds.add(v.holds);
  v.observer = s.onAfterRenderObservable.add(() => {
    if (v.failed) return;
    const dt = playClock().elapsed();
    v.busy = true;
    v.last = source.add(v.time, dt).catch((e) => { v.failed = e; }).finally(() => { v.busy = false; });
    v.time += dt;
  });
}

// the take's video ended: kept as media, its name returned, or let go (keep false: null)
export async function stopVideo(keep = true) {
  const v = video;
  if (!v) return null;
  video = null;
  scene()?.onAfterRenderObservable.remove(v.observer);
  await v.last;
  viewport.holds.delete(v.holds);
  if (v.failed || !keep) { await v.output.cancel(); if (v.failed) throw new Error(`the video failed: ${v.failed.message}`); return null; }
  await v.output.finalize();
  return keepMedia(new File([v.output.target.buffer], 'take.mp4', { type: 'video/mp4' }));
}
