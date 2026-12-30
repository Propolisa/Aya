// A project on the dev server (server/project.js), a ProjectStore (store.js): read once, then kept current by its
// aya:block events. With `lazy` ({ collection: [path] }), those fields are left out, a datablock read whole by whole(path).
import { uid } from '../core/uid.js';
import { entryOf, pathOf, scanOf } from './store.js';

export function devServerStore({ project = null, window = uid(), hot, base = '', lazy = null } = {}) {
  const headers = { 'x-aya-window': window, ...(project && { 'x-aya-project': project }) };
  let cache = null;
  const request = async (path, init, api = '/api/project') => {
    const res = await fetch(`${base}${api}${path}`, { ...init, headers });
    if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${api}${path}: ${res.status} ${await res.text()}`);
    return res;
  };
  const url = (path) => `/${path.split('/').map(encodeURIComponent).join('/')}`;
  const areaOf = (api) => ({
    list: async () => (await request('', {}, api)).json(),
    read: async (name) => { try { const res = await request(url(name), {}, api); return res.status === 204 ? null : new Uint8Array(await res.arrayBuffer()); } catch (e) { console.warn(`${api}/${name} could not be read:`, e.message); return null; } },
    // (keepalive, so a snapshot taken as the page unloads still arrives)
    write: (name, bytes) => request(url(name), { method: 'PUT', body: bytes, keepalive: bytes.length < 60000 }, api),
    remove: (name) => request(url(name), { method: 'DELETE' }, api),
  });
  const put = (path, entry) => (entry ? cache?.set(path, entry) : cache?.delete(path));
  // the cache changed at once, so a scan meanwhile finds the write, and back should it fail
  const cached = async (path, entry, step) => { const was = cache?.get(path); put(path, entry); try { await step(); } catch (e) { put(path, was); throw e; } };
  return {
    async scan() { cache ??= scanOf(await (await request(lazy ? `?lazy=${encodeURIComponent(JSON.stringify(lazy))}` : '')).json()); return new Map(cache); },
    whole: async (path) => (await request(url(path))).json(),
    times: async (collection) => (await request(`${url(collection)}?times`)).json(),
    write: (path, block) => cached(path, entryOf(block), () => request(url(path), { method: 'PUT', body: JSON.stringify(block) })),
    remove: (path) => cached(path, null, () => request(url(path), { method: 'DELETE' })),
    recovery: areaOf('/api/recovery'),
    revisions: areaOf('/api/revisions'),
    derived: areaOf('/api/derived'),
    watch(changed) {
      const on = ({ project: p, collection, id, block, from }) => {
        if (from === window || (p ?? null) !== project) return;
        if (block) cache?.set(pathOf(collection, id), entryOf(block)); else cache?.delete(pathOf(collection, id));
        changed();
      };
      hot?.on('aya:block', on);
      return () => hot?.off?.('aya:block', on);
    },
  };
}
