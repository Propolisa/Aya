// A Clip's data kept as keys (formats.js keyedWithin, the reducer) off the page's thread: each { id, data, kind,
// tolerance } answered with { id, keyed, worst } or { id, error }.
import { keyedWithin } from './formats.js';

self.onmessage = ({ data: { id, data, kind, tolerance } }) => {
  try { self.postMessage({ id, ...keyedWithin(data, kind, tolerance) }); } catch (e) { self.postMessage({ id, error: e.message }); }
};
