// The 3D Viewport's Background Images (background-images.js): added from a file or a drop, removed, and set, on the
// area under the pointer unless one is named.
import { changesTo } from '@/core/doc.js';
import { z } from 'zod';
import { defineCommand } from '@/core/commands.js';
import { defineDropBox } from '@/ui/input/index.js';
import { areaId } from '@/ui/screen/screen.js';
import { keepMedia } from '@/store/media.js';
import { run } from '@/aya.js';
import { BackgroundImage, backgroundIn, bakeSource, writeBackgrounds } from './background-images.js';
import { bakeMatte } from './matte.js';

const Area = z.string().optional().meta({ description: 'The 3D Viewport area; left out, the one under the pointer' });
const Index = z.number().int().min(0).meta({ description: 'Which image, counted from 0 in the list' });
const write = writeBackgrounds;
const withImage = (area, index, change) => {
  const kept = backgroundIn(area); if (!kept.images[index]) throw new Error(`no background image ${index}`);
  write(area, { ...kept, images: kept.images.map((image, i) => (i === index ? change(image) : image)) });
};

// (a file's type as one: a GIF, a movie or an image; null for anything else)
const kindOf = (type = '') => (type === 'image/gif' ? 'gif' : type.startsWith('video/') ? 'movie' : type.startsWith('image/') ? 'image' : null);
async function addFile(file, area) {
  const kind = kindOf(file.type); if (!kind) throw new Error(`${file.name} is not an image or a movie`);
  return run('view3d.background_image_add', { area, media: await keepMedia(file), name: file.name, kind });
}
const pickFile = (area) => {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept: 'image/*,video/*' });
  input.onchange = () => input.files[0] && addFile(input.files[0], area).catch(() => {});
  input.click();
};

defineCommand({
  name: 'view3d.background_image_add', label: 'Add Image', effect: 'view',
  describe: 'Add a background image, movie or GIF to a 3D Viewport; from the pointer, it asks for the file',
  input: z.object({ area: Area, media: BackgroundImage.shape.media, name: BackgroundImage.shape.name, kind: BackgroundImage.shape.kind }),
  run: (_, { area: given, ...image }) => { const area = areaId(given), kept = backgroundIn(area); write(area, { ...kept, images: [...kept.images, BackgroundImage.parse(image)] }); },
  invoke: (_, input) => (input.media ? run('view3d.background_image_add', input) : pickFile(areaId(input.area))),
});
defineCommand({
  name: 'view3d.background_image_remove', label: 'Remove Image', effect: 'view', describe: "Remove a background image from a 3D Viewport (its file stays on this device)",
  input: z.object({ area: Area, index: Index }),
  run: (_, { area: given, index }) => { const area = areaId(given), kept = backgroundIn(area); write(area, { ...kept, images: kept.images.filter((_, i) => i !== index) }); },
});
defineCommand({
  name: 'view3d.background_image_set', label: 'Set Background Image', effect: 'view', describe: "Set a background image's settings: where it shows, how, and how a movie or GIF keeps time",
  input: changesTo(BackgroundImage.omit({ media: true, name: true, kind: true, matteBaked: true })).extend({ area: Area, index: Index }),
  run: (_, { area: given, index, ...settings }) => withImage(areaId(given), index, (image) => ({ ...image, ...settings })),
});
defineCommand({
  name: 'view3d.background_image_matte_bake', label: 'Bake Matte', effect: 'view',
  describe: "Matte every frame of a background movie, GIF or image and keep the mattes on this device, encoded as a grey video, so Remove Background reads them rather than running the model",
  input: z.object({ area: Area, index: Index }),
  run: async (_, { area: given, index }) => {
    const area = areaId(given), image = backgroundIn(area).images[index]; if (!image) throw new Error(`no background image ${index}`);
    const source = await bakeSource(image); if (!source) throw new Error(`${image.name} is not on this device`);
    const matteBaked = await bakeMatte(image.media, image.matteSize, source.frames, source.count);
    withImage(area, index, (now) => ({ ...now, matteBaked, removeBackground: true }));
    return matteBaked;
  },
});
defineCommand({
  name: 'view3d.background_image_matte_clear', label: 'Clear Baked Matte', effect: 'view', describe: "Forget a background image's baked matte; Remove Background mattes it live again",
  input: z.object({ area: Area, index: Index }),
  run: (_, { area: given, index }) => withImage(areaId(given), index, (image) => ({ ...image, matteBaked: '' })),
});
defineCommand({
  name: 'view3d.background_images_show', label: 'Background Images', effect: 'view', describe: "Show or hide a 3D Viewport's background images together",
  input: z.object({ area: Area, show: z.boolean() }),
  run: (_, { area: given, show }) => { const area = areaId(given); write(area, { ...backgroundIn(area), show }); },
});

defineDropBox({ id: 'view3d.background_image', type: 'file', editor: 'view3d', poll: (items) => items.some((i) => kindOf(i.mime)),
  label: (items) => `Add ${items.find((i) => kindOf(i.mime)).label} as a background image`,
  drop: (items, at) => Promise.all(items.filter((i) => kindOf(i.mime)).map((i) => addFile(i.value, at.area))) });
