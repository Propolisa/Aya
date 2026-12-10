// The 3D Viewport's Background Images, as Blender's sidebar panel has them: per view, images, movies or GIFs shown in
// the orthographic view along an axis (or every such view), or in Play's camera view, behind the scene or in front of
// it, sized, turned, moved and flipped on the view's plane. A movie or GIF keeps to the animation worked on: its time
// is the view's from Start, at Speed, from Offset into it, Cyclic or held at its ends; else it plays on its own clock.
// Remove Background mattes it with MODNet (matte.js). The files are this device's (store/media.js). The settings are the
// area's, as Blender's are its 3D View's; in an area that shows a Clip they are that Clip's (clips/clip-views.js), as a
// reference belongs to the motion it is for.
import { z } from 'zod';
import { layout, setAreaSetting } from '@/ui/screen/screen.js';
import { showsIn } from './shows.js';
import { shownKey } from '@/clips/editor.js';
import { clipViewOf, setClipView } from '@/clips/clip-views.js';
import { mediaUrl } from '@/store/media.js';
import { free } from './free-view.js';
import { isOrtho } from './navigation.js';
import { MATTE_RATE, matteAt, readMatte } from './matte.js';

const AXIS_NAMES = { all: 'All Views', front: 'Front', back: 'Back', right: 'Right', left: 'Left', top: 'Top', bottom: 'Bottom', camera: 'Camera' };
export const BackgroundImage = z.object({
  media: z.string().meta({ description: 'The file, as this device keeps it' }),
  name: z.string().default('').meta({ description: "The file's own name" }),
  kind: z.enum(['image', 'movie', 'gif']).default('image'),
  show: z.boolean().default(true).meta({ title: 'Show', description: 'Show it in the views it is for' }),
  axis: z.enum(Object.keys(AXIS_NAMES)).default('all').meta({ title: 'Axis', description: 'The orthographic view it shows in, looking along an axis, or every one of them; Camera: in Play\'s camera view', names: AXIS_NAMES }),
  opacity: z.number().min(0).max(1).default(0.5).meta({ title: 'Opacity', step: 0.05 }),
  depth: z.enum(['back', 'front']).default('back').meta({ title: 'Depth', description: 'Behind the scene, or over it', names: { back: 'Back', front: 'Front' } }),
  size: z.number().min(0.01).default(2).meta({ title: 'Size', description: "Its width in metres; in the camera view, its height as a share of the view's", step: 0.1 }),
  rotation: z.number().default(0).meta({ title: 'Rotation', description: 'Degrees it turns on the view, anticlockwise', unit: '°' }),
  x: z.number().default(0).meta({ title: 'X', description: "Metres right of the world's middle on the view; in the camera view, a share of its height", step: 0.05 }),
  y: z.number().default(0).meta({ title: 'Y', description: "Metres up from the world's middle on the view; in the camera view, a share of its height", step: 0.05 }),
  flipX: z.boolean().default(false).meta({ title: 'Flip Horizontally' }),
  flipY: z.boolean().default(false).meta({ title: 'Flip Vertically' }),
  sync: z.enum(['animation', 'own']).default('animation').meta({ title: 'Sync', description: "Whose time a movie or GIF keeps: the animation's the view shows, or its own clock", names: { animation: 'Animation', own: 'Own Clock' } }),
  start: z.number().default(0).meta({ title: 'Start', description: 'The animation time it starts at', unit: 's', step: 0.1 }),
  offset: z.number().min(0).default(0).meta({ title: 'Offset', description: 'Where in it the start shows', unit: 's', step: 0.1 }),
  speed: z.number().min(0.01).default(1).meta({ title: 'Speed', description: 'Its seconds to a second of the animation', step: 0.05 }),
  loop: z.boolean().default(true).meta({ title: 'Cyclic', description: 'Played round again past its end; else held at its first and last frames' }),
  removeBackground: z.boolean().default(false).meta({ title: 'Remove Background', description: "Matte out what is behind the person with MODNet, each frame once in this tab, or from its bake" }),
  matteSize: z.number().int().min(64).max(512).multipleOf(32).default(256).meta({ title: 'Matte Size', description: 'The shorter side, in pixels, the model mattes at: finer when larger, slower', step: 32 }),
  matteBaked: z.string().default('').meta({ hidden: true, description: 'Its baked matte, as this device keeps it' }),
});
export const BackgroundImages = z.object({ show: z.boolean().default(true), images: z.array(BackgroundImage).default([]) });
// an area's Background Images: its own, or those of the Clip it shows (read again only when they change)
const parsed = new WeakMap(), NONE = {};
const showsClip = (area) => showsIn(area) === 'clip';
export const writeBackgrounds = (area, next) => (showsClip(area) ? setClipView(shownKey(), 'backgroundImages', next) : setAreaSetting(area, 'backgroundImages', next));
export const backgroundIn = (area) => {
  const kept = (showsClip(area) ? clipViewOf(shownKey()).backgroundImages : layout.value.areas[area]?.settings?.view3d?.backgroundImages) ?? NONE;
  return parsed.get(kept) ?? parsed.set(kept, BackgroundImages.parse(kept)).get(kept);
};

// (the direction each axis view looks along; how near to it a view looks along it; where Back and Front lie between
// the camera's near and far, as shares; the rendering group over everything)
const FORWARD = { front: [0, 0, -1], back: [0, 0, 1], right: [-1, 0, 0], left: [1, 0, 0], top: [0, -1, 0], bottom: [0, 1, 0] };
const ALONG = 0.999, BACK = 0.9, FRONT = 2, OVER = 3;
const B = () => globalThis.BABYLON;

// the axis a camera looks along, orthographic, else null
function axisOf(cam) {
  if (!isOrtho(cam)) return null;
  const f = cam.target.subtract(cam.position).normalize();
  return Object.keys(FORWARD).find((a) => B().Vector3.Dot(f, B().Vector3.FromArray(FORWARD[a])) > ALONG) ?? null;
}
const shownIn = (image, view, cam) => {
  if (image.axis === 'camera') return !!view.play && !free.on;
  const axis = axisOf(cam);
  return !!axis && (image.axis === 'all' || image.axis === axis);
};
// a movie's or GIF's time now (s into it) of `length` s
function mediaTime(image, view, length) {
  const clock = image.sync === 'animation' ? view.time() - image.start : performance.now() / 1000;
  const t = clock * image.speed + image.offset;
  return length > 0 ? (image.loop ? ((t % length) + length) % length : Math.min(length, Math.max(0, t))) : 0;
}

// A loaded image's texture, size and what keeps it at a time: { texture, aspect, at(t), length, dispose }
async function loadMedia(image, scene) {
  const url = await mediaUrl(image.media);
  if (!url) return { missing: true };
  if (image.kind === 'movie') {
    const texture = new (B().VideoTexture)(image.media, url, scene, false, true, B().Texture.TRILINEAR_SAMPLINGMODE, { autoPlay: false, muted: true, loop: false });
    const video = texture.video; await new Promise((done) => (video.readyState >= 1 ? done() : video.addEventListener('loadedmetadata', done, { once: true })));
    // (the frame shown, once the video shows the matte frame asked for)
    const frame = (k) => (video.readyState >= 2 && Math.abs(video.currentTime * MATTE_RATE - k) < 0.5 ? createImageBitmap(video) : null);
    return { texture, aspect: video.videoHeight / video.videoWidth, length: video.duration, video, index: (t) => Math.round(t * MATTE_RATE), frame, dispose: () => texture.dispose() };
  }
  if (image.kind === 'gif' && globalThis.ImageDecoder) {
    const frames = await gifFrames(url), { width, height } = frames[0].bitmap, texture = new (B().DynamicTexture)(image.media, { width, height }, scene, false);
    let shown = -1;
    const index = (t) => Math.max(0, frames.findIndex((f) => t < f.until)), frame = (k) => createImageBitmap(frames[k].bitmap);
    const at = (t) => {
      const k = index(t); if (k === shown) return;
      shown = k; const ctx = texture.getContext(); ctx.clearRect(0, 0, width, height); ctx.drawImage(frames[k].bitmap, 0, 0); texture.update();
    };
    return { texture, aspect: height / width, length: frames.at(-1).until, at, index, frame, dispose: () => { texture.dispose(); frames.forEach((f) => f.bitmap.close()); } };
  }
  const texture = new (B().Texture)(url, scene);
  await new Promise((done) => (texture.isReady() ? done() : texture.onLoadObservable.addOnce(done)));
  const { width, height } = texture.getSize();
  return { texture, aspect: height / width, length: 0, index: () => 0, frame: () => stillOf(url), dispose: () => texture.dispose() };
}
// (a GIF's frames, each with the time it shows until)
async function gifFrames(url) {
  const decoder = new ImageDecoder({ data: (await fetch(url)).body, type: 'image/gif' }), frames = [];
  await decoder.tracks.ready;
  for (let i = 0; i < decoder.tracks.selectedTrack.frameCount; i++) {
    const { image: frame } = await decoder.decode({ frameIndex: i });
    frames.push({ bitmap: await createImageBitmap(frame), until: (frames.at(-1)?.until ?? 0) + (frame.duration ?? 1e5) / 1e6 }); frame.close();
  }
  decoder.close();
  return frames;
}
const stillOf = async (url) => createImageBitmap(await (await fetch(url)).blob());
// (a GIF's or image's frames for a bake, as [frame, bitmap])
async function* listed(count, frame) { for (let k = 0; k < count; k++) yield [k, await frame(k)]; }
// (a movie's matte frames for a bake: a video of its own sought to each in turn)
async function* movieFrames(url, length) {
  const video = Object.assign(document.createElement('video'), { src: url, muted: true, preload: 'auto' });
  await new Promise((done) => video.addEventListener('loadeddata', done, { once: true }));
  for (let k = 0; k < Math.ceil(length * MATTE_RATE); k++) {
    video.currentTime = Math.min(length, k / MATTE_RATE);
    await new Promise((done) => video.addEventListener('seeked', done, { once: true }));
    yield [k, await createImageBitmap(video)];
  }
  video.removeAttribute('src'); video.load();
}
// An image's matte frames to bake: { frames, count }, null when this device has not its file
export async function bakeSource(image) {
  const url = await mediaUrl(image.media); if (!url) return null;
  if (image.kind === 'movie') {
    const video = Object.assign(document.createElement('video'), { src: url, preload: 'metadata' });
    await new Promise((done) => video.addEventListener('loadedmetadata', done, { once: true }));
    return { frames: movieFrames(url, video.duration), count: Math.ceil(video.duration * MATTE_RATE) };
  }
  if (image.kind === 'gif') { const frames = await gifFrames(url); return { frames: listed(frames.length, (k) => frames[k].bitmap), count: frames.length }; }
  return { frames: listed(1, () => stillOf(url)), count: 1 };
}

// A movie kept at time t: played along while the view plays at its speed, else held there; nudged when it drifts
const DRIFT = 0.1;
function keepVideo(video, t, playing, rate) {
  video.playbackRate = Math.max(0.0625, rate);
  if (playing && video.paused) video.play().catch(() => {});
  if (!playing && !video.paused) video.pause();
  if (Math.abs(video.currentTime - t) > (playing ? DRIFT : 1 / 120)) video.currentTime = t;
}

// On an instance: its area's images drawn each frame, loaded as they are added and dropped as they go
export function startBackgroundImages(view) {
  const { scene } = view, drawn = new Map();
  const material = (texture) => Object.assign(new (B().StandardMaterial)('background image', scene), { emissiveTexture: texture, disableLighting: true, backFaceCulling: false });
  const keyOf = (image, i) => `${i}|${image.media}|${image.kind}`;
  function drawOf(image, key) {
    if (drawn.has(key)) return drawn.get(key);
    const d = { mesh: null, media: null };
    drawn.set(key, d);
    loadMedia(image, scene).then((media) => {
      d.media = media; if (media.missing || !drawn.has(key)) return media.dispose?.();
      d.mesh = Object.assign(B().MeshBuilder.CreatePlane('background image', { size: 1, sideOrientation: B().Mesh.DOUBLESIDE }, scene), { isPickable: false, applyFog: false, material: material(media.texture) });
      d.mesh.rotationQuaternion = new (B().Quaternion)();
    }).catch(() => { d.media = { missing: true }; });
    return d;
  }
  function place(d, image, cam) {
    const { mesh, media } = d, right = cam.getDirection(B().Axis.X), up = cam.getDirection(B().Axis.Y), forward = cam.target.subtract(cam.position).normalize();
    const camera = image.axis === 'camera', far = image.depth === 'front' ? cam.minZ * FRONT : cam.minZ + (cam.maxZ - cam.minZ) * BACK;
    // (in the camera view, sized and moved by shares of the view's height where it lies)
    const unit = camera ? 2 * far * Math.tan(cam.fov / 2) : 1, height = camera ? image.size * unit : image.size * media.aspect;
    const at = (camera ? cam.position.add(forward.scale(far)) : B().Vector3.Zero()).add(right.scale(image.x * unit)).add(up.scale(image.y * unit));
    mesh.position = at.add(forward.scale(far - B().Vector3.Dot(at.subtract(cam.position), forward)));
    const turn = B().Quaternion.RotationAxis(B().Axis.Z, (-image.rotation * Math.PI) / 180);
    B().Quaternion.FromLookDirectionLHToRef(forward, up, mesh.rotationQuaternion); mesh.rotationQuaternion.multiplyInPlace(turn);
    // (a plane's face looks back along its z, so x is mirrored to read it from the camera)
    mesh.scaling.set((camera ? height / media.aspect : image.size) * (image.flipX ? 1 : -1), height * (image.flipY ? -1 : 1), 1);
    Object.assign(mesh, { renderingGroupId: image.depth === 'front' ? OVER : 0 });
    mesh.material.alpha = image.opacity;
  }
  // (the matte of the frame shown as the plane's opacity, on the GPU at its own resolution; the last one kept until the
  // model has the next)
  function showMatte(d, image, k) {
    if (!image.removeBackground) { d.mesh.material.opacityTexture = null; return; }
    if (image.matteBaked) readMatte(image.matteBaked, image.media);
    const mask = matteAt(image.media, image.matteSize, k, () => d.media.frame(k));
    if (!mask || mask === d.mask) { d.mesh.material.opacityTexture = d.matte ?? null; return; }
    if (d.matte?.getSize().width !== mask.width || d.matte.getSize().height !== mask.height) {
      d.matte?.dispose();
      d.matte = B().RawTexture.CreateLuminanceTexture(mask.data, mask.width, mask.height, scene, false, true, B().Texture.BILINEAR_SAMPLINGMODE);
      d.matte.getAlphaFromRGB = true;
    } else d.matte.update(mask.data);
    d.mask = mask; d.mesh.material.opacityTexture = d.matte;
  }
  scene.onBeforeRenderObservable.add(() => {
    const { show, images } = backgroundIn(view.area()), cam = scene.activeCamera, keys = new Set();
    for (const [i, image] of images.entries()) {
      const key = keyOf(image, i), d = drawOf(image, key); keys.add(key);
      if (!d.mesh) continue;
      const on = show && image.show && shownIn(image, view, cam);
      d.mesh.setEnabled(on); if (!on) { d.media.video?.pause(); continue; }
      place(d, image, cam);
      const t = mediaTime(image, view, d.media.length);
      if (d.media.video) keepVideo(d.media.video, t, image.sync === 'own' || view.playing(), image.speed); else d.media.at?.(t);
      showMatte(d, image, d.media.index(t));
    }
    for (const [key, d] of drawn) if (!keys.has(key)) { d.mesh?.dispose(); d.matte?.dispose(); d.media?.dispose?.(); drawn.delete(key); }
  });
}
// whether this device has an image's file, for the panel to say when it has not
export const missingMedia = async (image) => !(await mediaUrl(image.media));
