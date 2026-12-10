// The generator's host in a browser or worker: the sources bundled with the app (bundle.node.mjs writes them), laid
// under a virtual root with project files over them (a project's scripts), POSIX paths, sha1 in JS (host.js).
import { useHost } from './host.js';

export const ROOT = '/aya';

// files: path from the repository's root -> text
export function useSources(files) {
  const at = (file) => path.relative(ROOT, file);
  useHost({ root: ROOT, path, read: (file) => { const text = files[at(file)]; if (text === undefined) throw new Error(`no source ${at(file)} in the bundle`); return text; },
    exists: (file) => at(file) in files, hash: sha1 });
}

const normal = (p) => p.split('/').reduce((parts, s) => (s === '..' ? parts.slice(0, -1) : s === '.' || s === '' ? parts : [...parts, s]), []);
const path = {
  dirname: (p) => p.slice(0, Math.max(p.lastIndexOf('/'), 0)) || '/',
  resolve: (...ps) => '/' + normal(ps.reduce((at, p) => (p.startsWith('/') ? p : `${at}/${p}`), '')).join('/'),
  relative: (from, to) => {
    const a = normal(from), b = normal(to);
    let k = 0;
    while (k < a.length && a[k] === b[k]) k++;
    return [...a.slice(k).map(() => '..'), ...b.slice(k)].join('/');
  },
};

// SHA-1 of a string's UTF-8 bytes, as Node's createHash('sha1') gives it
function sha1(text) {
  const bytes = new TextEncoder().encode(text), words = new Uint32Array(((bytes.length + 8) >> 6) * 16 + 16), w = new Uint32Array(80);
  bytes.forEach((b, i) => { words[i >> 2] |= b << (24 - (i % 4) * 8); });
  words[bytes.length >> 2] |= 0x80 << (24 - (bytes.length % 4) * 8);
  const blocks = ((bytes.length + 8) >> 6) + 1;
  words[blocks * 16 - 1] = bytes.length * 8; words[blocks * 16 - 2] = Math.floor(bytes.length / 0x20000000);
  let [h0, h1, h2, h3, h4] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const rotl = (x, n) => (x << n) | (x >>> (32 - n));
  for (let o = 0; o < blocks * 16; o += 16) {
    for (let t = 0; t < 80; t++) w[t] = t < 16 ? words[o + t] : rotl(w[t - 3] ^ w[t - 8] ^ w[t - 14] ^ w[t - 16], 1);
    let [a, b, c, d, e] = [h0, h1, h2, h3, h4];
    for (let t = 0; t < 80; t++) {
      const f = t < 20 ? (b & c) | (~b & d) : t < 40 ? b ^ c ^ d : t < 60 ? (b & c) | (b & d) | (c & d) : b ^ c ^ d;
      const k = t < 20 ? 0x5a827999 : t < 40 ? 0x6ed9eba1 : t < 60 ? 0x8f1bbcdc : 0xca62c1d6;
      [a, b, c, d, e] = [(rotl(a, 5) + f + e + k + w[t]) >>> 0, a, rotl(b, 30) >>> 0, c, d];
    }
    [h0, h1, h2, h3, h4] = [(h0 + a) >>> 0, (h1 + b) >>> 0, (h2 + c) >>> 0, (h3 + d) >>> 0, (h4 + e) >>> 0];
  }
  return [h0, h1, h2, h3, h4].map((h) => h.toString(16).padStart(8, '0')).join('');
}
