// Projects in this browser, a Backend (backend.js), for a static Aya: in its Aya folder's data/ (aya-folder.js: this
// browser's storage or a folder the user chose), projects/<name>, the working one in project/ and Global in global/, as a
// checkout keeps them; the examples shipped with the app (server/static-examples.js) read only.
// root: the data/ directory; base: the URL the app is served under.
import { localStore } from './local-store.js';
import { staticStore } from './static-store.js';
import { EXAMPLE, copiedProject, freeName } from './copies.js';
import { pathOf, projectOf } from './store.js';
import { dataRoot } from './aya-folder.js';

export const EXAMPLES_URL = 'aya-static/examples';
const appBase = () => (globalThis.document ? new URL('.', document.baseURI).href.replace(/\/$/, '') : '');

// a project's folder in the Aya folder's data/, as the backend and Preferences > Storage (Use Browser Storage) keep it
export async function browserFolder(name, root = dataRoot()) {
  let dir = await root;
  for (const n of !name || name === 'project' ? ['project'] : name === 'global' ? ['global'] : ['projects', name]) dir = await dir.getDirectoryHandle(n, { create: true });
  return dir;
}

export function localBackend({ root = dataRoot(), base = appBase() } = {}) {
  let index = null;
  const examples = () => (index ??= fetch(`${base}/${EXAMPLES_URL}/index.json`).then((r) => (r.ok ? r.json() : {}), () => ({})));
  const projectsDir = async () => (await root).getDirectoryHandle('projects', { create: true });
  const taken = async () => { const names = new Set(); for await (const [n] of (await projectsDir()).entries()) names.add(n); return names; };
  // (a project is listed once it has been saved: a folder holding only its recovery snapshots or revisions is not one yet)
  async function saved(name) {
    const dir = await browserFolder(name, root);
    for await (const [n] of dir.entries()) if (!n.startsWith('.')) return true;
    return false;
  }
  const titleOf = async (name) => {
    try { return JSON.parse(await (await (await (await (await browserFolder(name, root)).getDirectoryHandle('settings')).getFileHandle('project.json')).getFile()).text()).title ?? ''; } catch { return ''; }
  };
  const self = {
    kind: 'local', label: 'This Browser',
    async list(current) {
      const own = [];
      for (const name of [null, ...await taken()]) if (!name || await saved(name)) own.push({ name: name ?? 'project', title: await titleOf(name), example: false });
      const shipped = Object.entries(await examples()).map(([name, e]) => ({ name, title: e.title, example: true, template: e.template }));
      return { current: { name: current ?? 'project', path: '' }, projects: [...own, ...shipped] };
    },
    async create(name) { const names = await taken(); return freeName(name, (n) => names.has(n)); },
    async copy({ from, name, example = false, clone = false }) {
      const source = await self.store(example ? `${EXAMPLE}${from}` : from), target = await self.create(name), out = await self.store(target);
      for (const [collection, blocks] of Object.entries(copiedProject(projectOf(await source.scan()), { example: example ? from : null, clone })))
        for (const [id, block] of Object.entries(blocks)) await out.write(pathOf(collection, id), block);
      if (!example || clone) for (const { name: file } of await source.revisions.list()) await out.revisions.write(file, await source.revisions.read(file));
      return target;
    },
    async store(name) {
      if (!name?.startsWith(EXAMPLE)) return localStore(await browserFolder(name, root));
      const shipped = name.slice(EXAMPLE.length), files = (await examples())[shipped]?.files;
      if (!files) throw new Error(`no example ${shipped}`);
      return staticStore(`${base}/${EXAMPLES_URL}/${shipped}`, files);
    },
  };
  return self;
}
