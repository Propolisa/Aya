// An Aya folder brought into this checkout's data/: a static Aya's export (a .zip, src/store/aya-export.js) or a folder
// on this machine laid out the same. Nothing is written until the person has seen the plan and chosen: each item (the
// browser's project, each project, each clip set, each of Global's datablocks, media and exports files) is new, the
// same, adds files, or differs. New items come in; one that differs stays as it is unless Replace is chosen, and then
// what it replaces is moved into the import's own folder first. A .zip is kept unpacked there as it was received, its
// files checked against its manifest, so whatever is skipped is still on disk.
//   POST /api/import            a .zip (application/zip), or { path } of a folder: received and planned
//   GET  /api/import             the imports so far; GET /api/import/<id> one, with its plan
//   POST /api/import/<id>/apply  { choices: { <item>: action } }: done, with the receipt
import { appendFileSync, copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { Unzip, UnzipInflate } from 'fflate';
import { DATA } from './paths.js';
import { freeName } from '../src/store/copies.js';
import { LEFT_OUT, MANIFEST, receiptOf, safePath, unitOf } from '../src/store/transfer.js';

const sha1Of = (file) => new Promise((done, fail) => { const h = createHash('sha1'); createReadStream(file).on('data', (d) => h.update(d)).on('end', () => done(h.digest('hex'))).on('error', fail); });
const filesUnder = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true, recursive: true }) : []).filter((d) => d.isFile())
  .map((d) => join(d.parentPath, d.name).slice(dir.length + 1).replaceAll('\\', '/'));
const put = (from, to) => { mkdirSync(dirname(to), { recursive: true }); copyFileSync(from, to); };
const moveAside = (from, to) => { mkdirSync(dirname(to), { recursive: true }); renameSync(from, to); };

// the data/ folder of a folder given by path: the folder itself if it holds project/, projects/ or global/, else its data/
const dataOf = (dir) => (['project', 'projects', 'global'].some((a) => existsSync(join(dir, a))) ? dir : join(dir, 'data'));

// a .zip streamed from a request into <dir>/received, each file checked against the manifest
async function receive(req, dir) {
  const into = join(dir, 'received'), upload = join(dir, 'upload.zip');
  mkdirSync(into, { recursive: true });
  await new Promise((done, fail) => { req.on('data', (d) => appendFileSync(upload, d)); req.on('end', done); req.on('error', fail); });
  const names = [];
  await new Promise((done, fail) => {
    const unzip = new Unzip((file) => {
      const name = file.name === MANIFEST ? MANIFEST : file.name.startsWith('data/') && safePath(file.name.slice(5)) ? file.name : null;
      if (!name) { fail(new Error(`${file.name} is not a file of an Aya folder`)); return; }
      const to = join(into, name); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, '');
      names.push(name);
      file.ondata = (err, chunk) => { if (err) fail(err); else appendFileSync(to, chunk); };
      file.start();
    });
    unzip.register(UnzipInflate);
    const stream = createReadStream(upload);
    stream.on('data', (d) => unzip.push(d)); stream.on('end', () => { unzip.push(new Uint8Array(0), true); done(); }); stream.on('error', fail);
  });
  if (!names.includes(MANIFEST)) throw new Error('this .zip has no aya-folder.json: export it from Aya\'s Preferences > Storage');
  const manifest = JSON.parse(readFileSync(join(into, MANIFEST), 'utf8'));
  for (const f of manifest.files) {
    const at = join(into, 'data', f.path);
    if (!safePath(f.path) || !existsSync(at) || statSync(at).size !== f.size || await sha1Of(at) !== f.sha1) throw new Error(`${f.path} did not arrive whole: export the Aya folder again`);
  }
  if (receiptOf(manifest.files) !== manifest.receipt) throw new Error('the manifest does not match its files: export the Aya folder again');
  return join(into, 'data');
}

// what each file and item would do: { items: [{ id, kind, label, status, files, choices, choice, as? }], receipt }
async function plan(source, data) {
  const files = [];
  for (const path of filesUnder(source)) if (!LEFT_OUT.test(path)) {
    const from = join(source, path), size = statSync(from).size, sha1 = await sha1Of(from);
    const to = join(data, path);
    const status = !existsSync(to) ? 'new' : statSync(to).size === size && await sha1Of(to) === sha1 ? 'same' : 'differs';
    files.push({ path, size, sha1, status });
  }
  const items = new Map();
  for (const f of files) {
    const u = unitOf(f.path), item = items.get(u.id) ?? items.set(u.id, { ...u, files: [], counts: { new: 0, same: 0, differs: 0 } }).get(u.id);
    item.files.push(f.path); item.counts[f.status]++;
  }
  const projects = new Set(existsSync(join(data, 'projects')) ? readdirSync(join(data, 'projects'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []);
  for (const item of items.values()) {
    const { new: fresh, same, differs } = item.counts, there = item.kind === 'project' || item.kind === 'set' ? existsSync(join(data, item.id)) : same + differs > 0;
    // (a project or set already here with no file differing but files of its own is still another version of it)
    const extra = item.kind === 'project' || item.kind === 'working' ? filesUnder(join(data, item.kind === 'working' ? 'project' : item.id)).length > same + differs : false;
    item.status = !there && !same && !differs ? 'new' : !fresh && !differs && !extra ? 'same' : !differs && !extra ? 'adds' : 'differs';
    if (item.kind === 'working') {
      item.as = freeName('browser-project', (n) => projects.has(n));
      Object.assign(item, item.status === 'same' ? { choices: ['skip'], choice: 'skip' } : { choices: ['copy', 'skip'], choice: 'copy' });
    } else if (item.status === 'same') Object.assign(item, { choices: ['skip'], choice: 'skip' });
    else if (item.status === 'new') Object.assign(item, { choices: ['import', 'skip'], choice: 'import' });
    else if (item.kind === 'project') Object.assign(item, { as: freeName(item.id.slice('projects/'.length), (n) => projects.has(n)), choices: ['skip', 'copy', 'replace'], choice: 'skip' });
    else if (item.kind === 'set') Object.assign(item, { choices: ['add', 'replace', 'skip'], choice: 'add' });
    else Object.assign(item, { choices: ['skip', 'replace'], choice: 'skip' });
  }
  return { items: [...items.values()], files, receipt: receiptOf(files) };
}

// the plan carried out: { applied: [{ id, action, files }], moved: the files moved aside into <dir>/replaced }
function apply(record, data, choices) {
  const { source } = record, aside = join(record.dir, 'replaced'), applied = [];
  let moved = 0;
  const status = new Map(record.plan.files.map((f) => [f.path, f.status]));
  for (const item of record.plan.items) {
    const action = choices[item.id] ?? item.choice;
    if (!item.choices.includes(action)) throw new Error(`${item.label} cannot be ${action}: it can be ${item.choices.join(', ')}`);
    if (action === 'skip') continue;
    let written = 0;
    if (action === 'copy') {
      const from = item.kind === 'working' ? 'project' : item.id, to = `projects/${item.as}`;
      if (existsSync(join(data, to))) throw new Error(`${to} appeared since the plan was made: import again`);
      for (const path of item.files) { put(join(source, path), join(data, to, path.slice(from.length + 1))); written++; }
    } else if (action === 'replace' && item.kind === 'project') {
      if (existsSync(join(data, item.id))) { moveAside(join(data, item.id), join(aside, item.id)); moved++; }
      for (const path of item.files) { put(join(source, path), join(data, path)); written++; }
    } else {
      for (const path of item.files) {
        const s = status.get(path);
        if (s === 'same' || (s === 'differs' && action !== 'replace')) continue;
        if (s === 'differs') { moveAside(join(data, path), join(aside, path)); moved++; }
        put(join(source, path), join(data, path)); written++;
      }
    }
    applied.push({ id: item.id, label: item.label, action, files: written, ...(item.as && action === 'copy' && { as: item.as }) });
  }
  return { applied, moved, aside: moved ? aside : null };
}

const id = () => new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
export function importApi({ data = DATA } = {}) {
  const root = join(data, 'imports'), records = new Map();
  const recordOf = (name) => {
    if (records.has(name)) return records.get(name);
    const file = join(root, name, 'import.json');
    return /^[\w-]+$/.test(name) && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  };
  const save = (r) => { records.set(r.id, r); writeFileSync(join(r.dir, 'import.json'), JSON.stringify(r, null, 1)); return r; };
  const shown = ({ plan: p, ...r }) => ({ ...r, receipt: p?.receipt, items: p?.items.map(({ files, ...i }) => ({ ...i, size: files.length })) });
  return async (req, res) => {
    const json = (value, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
    const [name, verb] = req.url.split('?')[0].split('/').filter(Boolean);
    try {
      if (req.method === 'GET' && !name) { json(existsSync(root) ? readdirSync(root).map(recordOf).filter(Boolean).map(({ id: i, source, made, done }) => ({ id: i, source, made, done: !!done })) : []); return; }
      if (req.method === 'GET') { const r = recordOf(name); if (r) json(shown(r)); else json({ error: `no import ${name}` }, 404); return; }
      if (req.method === 'POST' && !name) {
        const r = { id: freeName(id(), (n) => existsSync(join(root, n))), made: new Date().toISOString() };
        r.dir = join(root, r.id); mkdirSync(r.dir, { recursive: true });
        if (/zip/.test(req.headers['content-type'] ?? '')) Object.assign(r, { source: await receive(req, r.dir), from: 'zip' });
        else {
          const body = JSON.parse(await new Promise((done) => { let s = ''; req.on('data', (d) => (s += d)); req.on('end', () => done(s)); }));
          const dir = resolve(String(body.path ?? '')), source = dataOf(dir);
          if (!body.path || !existsSync(source)) throw new Error(`${dir} holds no Aya folder: it needs data/ with projects, Global or media in it`);
          if (resolve(source) === resolve(data)) throw new Error('that is this checkout\'s own data folder');
          Object.assign(r, { source, from: 'folder' });
        }
        r.plan = await plan(r.source, data);
        json(shown(save(r)));
        return;
      }
      if (req.method === 'POST' && verb === 'apply') {
        const r = recordOf(name);
        if (!r) { json({ error: `no import ${name}` }, 404); return; }
        if (r.done) { json({ error: 'this import is done: import again to bring in more' }, 409); return; }
        const body = JSON.parse(await new Promise((done) => { let s = ''; req.on('data', (d) => (s += d)); req.on('end', () => done(s || '{}')); }));
        r.done = { at: new Date().toISOString(), ...apply(r, data, body.choices ?? {}) };
        json(shown(save(r)));
        return;
      }
      json({ error: 'not an import route' }, 404);
    } catch (e) { json({ error: e.message }, 400); }
  };
}

export const importServer = () => ({ name: 'aya-import', configureServer(server) { server.middlewares.use('/api/import', importApi()); } });
