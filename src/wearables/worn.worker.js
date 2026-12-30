// wornFrom (worn.js) off the page: its input in, { out } or { error } back
import { wornFrom } from './worn.js';

const buffersOf = (out) => [...Object.values(out.mesh), ...Object.values(out.hidden), ...Object.values(out.under), ...Object.values(out.colliders ?? {}), ...(out.look ? [out.look.albedo, out.look.normal] : [])].filter(Boolean).map((a) => a.buffer);
self.onmessage = ({ data }) => {
  try {
    const out = wornFrom(data);
    self.postMessage({ out }, [...new Set(buffersOf(out))]);
  } catch (error) { self.postMessage({ error: error.message }); }
};
