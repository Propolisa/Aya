// A Wearable fitted to a model, as kept: its name in a project's derived area, made from the Wearable's fit and the model
// alone, so the app (jobs.js) and an export (export/worn.js) find the same file; and the file's bytes, a JSON head naming
// each typed array (its path, type and length), then their bytes in turn.

// (raised when the fit or the bake changes what it makes, so what was kept is made again)
const MADE_BY = 55;

// what of a Wearable its fit is made from, so an edit to its cloth or name never fits it again. A part of the body, and what is cut over one, is
// made from the shape of the Body too, where its stack has a Collider fitted with Aya
export const shapeOf = (stack) => stack?.find((e) => e.kind === 'collider' && e.enabled !== false && e.settings?.aya)?.settings.scene;
export const fittedOf = ({ mesh, hides, fit, trim, holds, look, source, simulation, bone, items, seams }, shape) => ({ mesh, hides, fit, trim, holds, look, ...(shape && (fit?.to === 'skin' || fit?.over) && { shape }), ...(source?.mesh && { source, simulation, bone, items, seams }) });

export const digested = async (bytes) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].slice(0, 16).map((b) => b.toString(16).padStart(2, '0')).join('');
export const keptName = async (fitted, model) => `wearables/${await digested(new TextEncoder().encode(JSON.stringify({ fitted, model, MADE_BY })))}.bin`;

const TYPES = { Float32Array, Float64Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Uint32Array, Int32Array };
export function packed(value) {
  const arrays = [], head = JSON.stringify(value, function (k, v) { return ArrayBuffer.isView(v) ? { $array: arrays.push(v) - 1, type: v.constructor.name, length: v.length } : v; });
  const text = new TextEncoder().encode(head), start = (8 + text.length + 7) & ~7, offsets = [];
  let size = start; for (const a of arrays) { offsets.push(size); size = (size + a.byteLength + 7) & ~7; }
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, text.length, true); out.set(text, 8);
  arrays.forEach((a, i) => out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), offsets[i]));
  new DataView(out.buffer).setUint32(4, start, true);
  return out;
}
// (null for no file; what is not one throws, so it is made again)
export function unpacked(bytes) {
  if (!bytes) return null;
  if (new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true) > bytes.length) throw new Error('not a kept result');
  const view = new DataView(bytes.buffer, bytes.byteOffset), head = new TextDecoder().decode(bytes.subarray(8, 8 + view.getUint32(0, true))), buffer = bytes.slice().buffer;
  const arrays = [];
  JSON.parse(head, (k, v) => (v?.$array !== undefined ? (arrays[v.$array] = v) : v));
  let at = view.getUint32(4, true);
  const views = arrays.map(({ type, length }) => { const out = new TYPES[type](buffer, at, length); at = (at + out.byteLength + 7) & ~7; return out; });
  return JSON.parse(head, (k, v) => (v?.$array !== undefined ? views[v.$array] : v));
}
