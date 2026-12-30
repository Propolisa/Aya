// A Body given a person's head from a photo or a video. Only on a server of one's own: it is not in what a static Aya is built of
// (creator.ui.js), for it is too easily turned on someone who never agreed to it.
import { watch } from 'vue';
import { z } from 'zod';
import { CommandError, defineCommand } from '@/core/commands.js';
import { run } from '@/aya.js';
import { viewport } from '@/viewport/stage.js';
import { forgetMedia, keepMedia, mediaUrl } from '@/store/media.js';
import { whole } from '../aya/complexion.js';
import { shapesOf } from '../aya/settle.js';
import { aya, bared, Body, fitTo } from './creator.commands.js';
import { WARNING } from '../whose-face.js';
import { ayaOf, creator, plain } from './creator.js';
import { gnmFor } from './figure.js';
import { headIn, wearing } from './from-photo.js';
import { colouringIn } from './model-colours.js';
import { laySkin, layPhoto, skinFile } from './photo-skin.js';

// (a face tells nothing of the body under it, which stays as it was fitted: every shape whose bone is neither neck nor head)
function keepBody(settings, was) { const had = new Map(shapesOf(was.scene).map((n) => [n.name, n])); for (const n of shapesOf(settings.scene)) { const bone = settings.bones[n.id]; if (bone && !/neck|head|eye|jaw/i.test(bone) && had.has(n.name)) n.args = plain(had.get(n.name).args); } }
// (its own likeness may still be on its way up, which the head is laid by; one that wears a photo's head already has where)
async function gnmOnce(settings, until = performance.now() + 60e3) { for (;;) try { return await gnmFor(settings); } catch (e) { if (!/still being made/.test(e.message) || performance.now() > until) throw new CommandError(e.message); await new Promise((r) => setTimeout(r, 400)); } }
defineCommand({
  name: 'body.from_photo', label: 'From a Photo', effect: 'edit',
  describe: "Give a Body the head of a person in a picture or a short video: its shape read by GNM, its colours the picture's. It is read on this device and not kept",
  input: z.object({ body: Body, url: z.string().meta({ title: 'Picture', description: 'Where the picture or video is: one clear face, looking ahead' }),
    agreed: z.boolean().default(false).meta({ title: 'Agreed', description: 'That it is a picture of you, of someone who has clearly agreed, or of no real person' }) }),
  run: async (_, { body, url, agreed }) => {
    if (!agreed) throw new CommandError(WARNING); const was = aya(body).settings, says = (stage) => { if (creator.fit) creator.fit.stage = stage; };
    const known = was.aya.gnm, laid = known?.another ? { turn: known.turn, size: known.size, at: known.at, cut: known.cut } : await gnmOnce(was), blob = await fetch(url).then((r) => { if (!r.ok) throw new CommandError('the picture could not be read'); return r.blob(); });
    if (was.aya.picture?.skin) await forgetMedia(was.aya.picture.skin); return fitTo(body, async (model) => { says('Reading the face'); const head = await headIn(blob, says), worn = await wearing({ ...model, meshes: await bared(model) }, was.aya.head, laid, head); return { ...worn, head }; }, async (settings, { head, Q, own, line, cut }) => { keepBody(settings, was);
      const [a, b, c] = laid.turn, mirrored = a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]) < 0; const seen = head.pictured(Q, mirrored), by = head.identity.map((v) => +v.toFixed(4)); const { complexion, light, between, beard } = colouringIn(settings, own, seen); layPhoto(head.canvas, seen, beard, by.slice(0, 24).join(), own); return { likeness: 'gnm', picture: {}, gnm: { ...laid, cut, another: true, by, calm: head.calm, lids: head.lids, view: seen.view, light, between, line }, complexion: { ...whole(settings.aya.complexion), ...complexion } };
    });
  },
});
defineCommand({
  name: 'body.keep_skin', label: 'Keep Their Skin', effect: 'edit',
  describe: "Keep the skin of the picture a Body was made from with the project, so it is there when it is opened again; or delete it. It is a picture of a person's face",
  input: z.object({ body: Body, keep: z.boolean().meta({ title: 'Keep', description: 'Off deletes the file for good' }) }),
  run: async (_, { body, keep }) => {
    const { settings, path } = aya(body), was = plain(settings.aya), put = (skin) => run('data.set', { path: `${path}.aya`, value: { ...was, picture: { ...was.picture, skin } } }); if (!was.gnm?.another) throw new CommandError('this Body was not made from a picture');
    if (!keep) { if (was.picture?.skin) await forgetMedia(was.picture.skin); await put(undefined); return 'deleted'; }
    if (!creator.photo?.own || creator.photo.of !== was.gnm.by.slice(0, 24).join()) throw new CommandError('its picture is no longer here: make it from the picture again, then keep its skin'); await put(await keepMedia(await skinFile(creator.photo))); return 'kept';
  },
});
// (a skin that was kept goes on again when its Body is opened)
watch(() => { const gnm = ayaOf()?.settings.aya; return gnm?.picture?.skin && gnm.gnm?.by ? [gnm.picture.skin, gnm.gnm.by.slice(0, 24).join()].join('|') : ''; }, async (told) => {
  const [name, of] = told.split('|'); if (!name || creator.photo?.of === of) return; const url = await mediaUrl(name); if (!url) return console.warn('the skin kept for this Body is not here'); while (!globalThis.BABYLON || !viewport.scene) await new Promise((r) => setTimeout(r, 200)); await laySkin(new Uint8Array(await (await fetch(url)).arrayBuffer()));
}, { immediate: true });
