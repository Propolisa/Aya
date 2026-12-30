// An export's host in the browser, with no server: Aya's code for each engine from the bundle served with the app
// (engines.node.mjs), the runtime generated in a worker (exports/codegen/generate.browser.js), and each Character's
// package made from the open project and its built model.
import { doc } from '@/aya.js';
import { characterData, dataOf, hashBytes, modelFor } from '@/motion/game/package.js';
import { learns } from '@/motion/model.js';
import { lockOf } from '@/store/locks.js';
import { builtModel } from '@/core/dev-server.js';
import { generateRuntime } from '../../exports/codegen/generate.browser.js';
import { faceFiles, marksFile, modeFiles, packageOf, propFiles } from './package.js';
import { wornFiles } from './worn.js';
import { builtFiles } from './built-model.js';
import { derivedArea } from '@/store/storage.js';
import { offPageInput } from '@/wearables/input.js';
import { fitInWorker } from '@/wearables/jobs.js';

// a Wearable fitted here, in a worker, to a model loaded apart
const publicFile = async (path) => new Uint8Array(await (await fetch(path)).arrayBuffer());
async function decoded(bytes, type) {
  const image = await createImageBitmap(new Blob([bytes], { type }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }), { width: w, height: h } = image;
  const canvas = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true });
  canvas.drawImage(image, 0, 0);
  return { data: canvas.getImageData(0, 0, w, h).data, w, h };
}
const fitHere = async (model, fitted, built) => fitInWorker(await offPageInput(model, fitted, { read: publicFile, decode: decoded, built }));
const NO_AREA = { read: async () => null, write: async () => {} };

const ENGINES_BUNDLE = 'aya-export/engines.json';
const fromGlob = (files) => Object.fromEntries(Object.entries(files).map(([path, text]) => [path.split('/').at(-1), text]));
const LICENCES = fromGlob(import.meta.glob('../corpus/licences/*.txt', { query: '?raw', import: 'default', eager: true }));
const PROMPTS = fromGlob(import.meta.glob('../input/prompts/*.svg', { query: '?raw', import: 'default', eager: true }));
const assets = { licence: (name) => LICENCES[name], prompt: (name) => PROMPTS[`${name}.svg`] };

let sources = null;
// (a compiled kernel's bytes, carried as base64)
const unbundled = (engines) => Object.fromEntries(Object.entries(engines).map(([engine, files]) => [engine,
  Object.fromEntries(Object.entries(files).map(([p, v]) => [p, v?.base64 ? Uint8Array.from(atob(v.base64), (c) => c.charCodeAt(0)) : v]))]));
// (the last runtime generated, by the scripts it was made with: an export without script changes generates nothing)
let last = { key: null, made: null };
export const browserHost = {
  sources: async (engine) => (await (sources ??= fetch(new URL(ENGINES_BUNDLE, document.baseURI)).then((r) => (r.ok ? r.json().then(unbundled) : r.text().then((t) => Promise.reject(new Error(`no engine code at ${ENGINES_BUNDLE}: ${t}`)))))
    .catch((e) => { sources = null; throw e; })))[engine],
  async model(file) {
    const res = await fetch(new URL(`models/${file}`, document.baseURI));
    if (!res.ok) throw new Error(`no model ${file}: ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  },
  async runtime(scripts, progress) {
    const key = JSON.stringify(scripts);
    if (last.key !== key) last = { key, made: await generateRuntime(scripts, progress) };
    return last.made;
  },
};

// the model files cut per pipeline and detail, by the bytes they were cut from
// a prop's model file as the app serves it, or null
const readProp = async (asset) => { const res = await fetch(asset).catch(() => null); return res?.ok && !/html/.test(res.headers.get('content-type') ?? '') ? new Uint8Array(await res.arrayBuffer()) : null; };

const cuts = new Map();
async function modelOf(d) {
  if (!learns(d.pipeline)) return null;
  const res = await builtModel(d.character.pipeline);
  if (!res.ok) throw new Error(`no model built for pipeline ${d.character.pipeline}: train it first`);
  const bytes = new Uint8Array(await res.arrayBuffer()), key = `${d.character.pipeline}/${d.character.detail}`, hash = hashBytes(bytes);
  if (cuts.get(key)?.hash !== hash) cuts.set(key, { hash, model: modelFor(bytes, d.character.detail) });
  return cuts.get(key).model;
}

// (a cut model's marks made once a session)
const marked = new WeakMap(), marksOf = (model) => marked.get(model) ?? marked.set(model, marksFile(model)).get(model);

// the open project's Characters as packages [{ id, files, manifest }], each as Aya hands it on to games (publish.js),
// its version one on from the manifest `before(id)` gives when a file changed
export async function projectPackages(project, ids, before = async () => null) {
  const all = Object.keys(doc.data.characters ?? {}), picked = ids.length ? ids : all, missing = picked.filter((id) => !all.includes(id));
  if (missing.length) throw new Error(`no Character ${missing.join(', ')} in the project: it has ${all.join(', ') || 'none'}`);
  return Promise.all(picked.map(async (id) => {
    let d = characterData(doc.data, id);
    d = { ...d, lock: lockOf(dataOf(d)).lock };
    const worn = await wornFiles(d, derivedArea() ?? NO_AREA, fitHere), props = { ...await propFiles(d, readProp), ...await faceFiles(d, readProp), ...await builtFiles(d, publicFile) }, model = await modelOf(d), modes = await modeFiles(d, modelOf);
    return { id, ...packageOf(project, d, model, assets, await before(id), { ...worn, ...props, ...modes, ...(model && marksOf(model)) }) };
  }));
}
