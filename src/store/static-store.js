// A project shipped with the app as plain files, a ProjectStore (store.js) that only reads: the examples a static Aya
// serves (server/static-examples.js writes them in `vite build`). files: its files by path in the project, as the
// examples' index lists them; base: the URL they are under.
import { entryOf, sourceExtOf } from './store.js';

const readOnly = () => Promise.reject(new Error('an example is read only: File > New makes a project from it'));

export function staticStore(base, files) {
  const url = (file) => `${base}/${file.split('/').map(encodeURIComponent).join('/')}`;
  const fetched = async (file) => { const res = await fetch(url(file)); if (!res.ok) throw new Error(`${file}: ${res.status}`); return res; };
  const blocks = files.filter((f) => !f.startsWith('.') && f.includes('/') && f.endsWith('.json')), sources = files.filter((f) => !f.startsWith('.') && sourceExtOf(f));
  const area = (dir) => ({
    list: async () => files.filter((f) => f.startsWith(`${dir}/`)).map((f) => ({ name: f.slice(dir.length + 1), size: 0 })),
    read: async (name) => (files.includes(`${dir}/${name}`) ? new Uint8Array(await (await fetched(`${dir}/${name}`)).arrayBuffer()) : null),
    write: readOnly, remove: readOnly,
  });
  return {
    polled: false,
    async scan() {
      const read = Object.fromEntries(await Promise.all([...blocks, ...sources].map(async (f) => [f, await (await fetched(f)).text()])));
      const scanned = new Map();
      for (const f of blocks) scanned.set(f.slice(0, -'.json'.length), JSON.parse(read[f]));
      for (const f of sources) {
        const path = f.slice(0, f.lastIndexOf('.')), block = scanned.get(path) ?? {};
        scanned.set(path, { ...block, sources: { ...block.sources, [sourceExtOf(f)]: read[f] } });
      }
      return new Map([...scanned].map(([path, block]) => [path, entryOf(block)]));
    },
    times: async () => ({}),
    write: readOnly, remove: readOnly,
    recovery: area('.recovery'), revisions: area('.revisions'), derived: area('.derived'),
  };
}
