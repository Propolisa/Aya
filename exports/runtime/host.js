// What the runtime reads of a web host, given by an embedded JS engine (QuickJS in Godot): fetch of a package's files by
// the host's own read(path) (bytes or null), URL and URLSearchParams enough to name them, TextEncoder and structuredClone.
// Imported before the runtime bundle; a browser or Node keeps its own.
export function installHost(read) {
  const g = globalThis;
  g.URLSearchParams ??= class { get() { return null; } };
  g.URL ??= class URL {
    constructor(path, base = '') { this.href = /^[a-z]+:/i.test(path) || !base ? path : base.replace(/[^/]*$/, '') + path; }
    toString() { return this.href; }
  };
  g.TextEncoder ??= class { encode(s) { const u = unescape(encodeURIComponent(s)), out = new Uint8Array(u.length); for (let i = 0; i < u.length; i++) out[i] = u.charCodeAt(i); return out; } };
  g.TextDecoder ??= class { decode(b) { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192)); return decodeURIComponent(escape(s)); } };
  g.structuredClone ??= (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
  g.fetch = async (url) => {
    const bytes = read(String(url.href ?? url).replace(/\?.*$/, ''));
    return { ok: !!bytes, status: bytes ? 200 : 404, arrayBuffer: async () => bytes.buffer, json: async () => JSON.parse(new g.TextDecoder().decode(bytes)) };
  };
}
