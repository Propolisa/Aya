// Exports from the app: once (File > Export, to a folder or a .zip) or to Export Targets kept for the project in this
// browser, each a game's project to keep up to date: a folder the browser was given, built here with no server, or a
// folder on the dev server's machine, built there by scripts/export.mjs. A live target is exported again after each edit.
// Every run's progress and result is in `exporting`, which the status bar shows.
import { reactive } from 'vue';
import { doc } from '@/aya.js';
import { PROJECT_KEY } from '@/core/global.js';
import { DEV_SERVER } from '@/core/dev-server.js';
import { uid } from '@/core/uid.js';
import { recall, update } from '@/store/kv.js';
import { ENGINES, Settings, settled } from './engines.js';
import { characterData } from '@/motion/game/package.js';
import { buildExport } from './build.js';
import { folderSink, writeExport, zipSink } from './write.js';

const PROJECT = PROJECT_KEY ?? 'project', KEY = `export-targets:${PROJECT}`, LIVE_DELAY = 1500;
// targets: [{ id, name, where: 'folder' | 'server', live, settings, folder (its name), path (the server's) }];
// runs: by target id, or 'once': { state: 'running' | 'done' | 'error' | 'permission', stage, done, total, error, written, removed, warnings, at }
export const exporting = reactive({ targets: [], runs: {} });
const handles = new Map();

export const targetName = (t) => `${t.name} (${ENGINES[t.settings.engine].label})`;
export const targetOf = (id) => exporting.targets.find((t) => t.id === id || t.name === id) ?? (() => { throw new Error(`no Export Target ${id}`); })();

recall(KEY).then((kept = []) => {
  for (const t of kept) if (t.handle) handles.set(t.id, t.handle);
  exporting.targets = kept.map(({ handle, ...t }) => t);
  played = playedNow();
  doc.subscribe(edited);
}).catch(() => {});
const keep = () => update(KEY, () => exporting.targets.map((t) => ({ ...JSON.parse(JSON.stringify(t)), ...(handles.has(t.id) && { handle: handles.get(t.id) }) })));

async function pickFolder() {
  if (!globalThis.showDirectoryPicker) throw new Error('this browser cannot write to a folder: use Chrome or Edge, or export a .zip');
  try { return await showDirectoryPicker({ id: 'aya-export', mode: 'readwrite' }); } catch (e) { if (e.name === 'AbortError') return null; throw e; }
}

// an export built here into a sink: the open project's packages, the runtime generated in a worker
async function inBrowser(settings, sink, progress) {
  const { browserHost, projectPackages } = await import('./host.browser.js'), s = settled(settings);
  progress('Packages', 0, 1);
  const manifest = async (id) => { const b = await sink.read(`${s.packages}/${id}/manifest.json`); return b && JSON.parse(new TextDecoder().decode(b)); };
  const built = await buildExport({ project: PROJECT, settings: s, packages: await projectPackages(PROJECT, s.characters, manifest) }, browserHost, progress);
  return { ...await writeExport(built, sink, (done, total) => progress('Writing', done, total)), warnings: built.warnings };
}

// an export built on the dev server into a folder of its machine, from the packages it keeps written
async function onServer(settings, path, progress) {
  await (await import('@/motion/game/publish.js')).written();
  const res = await fetch('/api/export', { method: 'POST', body: JSON.stringify({ project: PROJECT, out: path, settings }) });
  if (!res.ok) throw new Error(`the dev server does not export: ${res.status}`);
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '', result = null;
  for (let r; !(r = await reader.read()).done;) {
    const lines = (rest + r.value).split('\n'); rest = lines.pop();
    for (const line of lines.filter(Boolean)) {
      const m = JSON.parse(line);
      if (m.error) throw new Error(m.error);
      if (m.result) result = m.result; else progress(m.stage, m.done, m.total);
    }
  }
  if (!result) throw new Error('the export stopped before it finished');
  return result;
}

// a run shown in `exporting.runs[key]`, one at a time per key: asked again while running, it runs once more after,
// however often it was asked
const current = new Map(), queued = new Map();
function track(key, work) {
  if (current.has(key)) {
    if (!queued.has(key)) queued.set(key, current.get(key).catch(() => {}).then(() => { queued.delete(key); return track(key, work); }));
    return queued.get(key);
  }
  const p = shown(key, work).finally(() => current.delete(key));
  current.set(key, p);
  return p;
}
async function shown(key, work) {
  const run = exporting.runs[key] = reactive({ state: 'running', stage: 'Starting', done: 0, total: 0, at: Date.now() });
  try {
    return Object.assign(run, await work((stage, done, total) => Object.assign(run, { stage, done, total })), { state: 'done', at: Date.now() });
  } catch (e) {
    Object.assign(run, { state: e.state ?? 'error', error: e.message, at: Date.now() });
    throw e;
  }
}

// File > Export: once, to a folder picked now or as a .zip download; null when no folder was picked
export async function exportOnce(settings, to) {
  const s = settled(settings);
  if (to === 'folder') {
    const folder = await pickFolder();
    return folder && track('once', (p) => inBrowser(s, folderSink(folder), p));
  }
  return track('once', async (p) => {
    const sink = zipSink(), result = await inBrowser(s, sink, p), url = URL.createObjectURL(new Blob([sink.zip()], { type: 'application/zip' }));
    Object.assign(document.createElement('a'), { href: url, download: `${PROJECT}-${s.engine}.zip` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    return result;
  });
}

// a new Export Target: a folder picked now (where 'folder'), or a path on the dev server's machine; null when none was picked
export async function addTarget({ name, where, path, live, ...settings }) {
  if (where === 'server' && !DEV_SERVER) throw new Error('this Aya runs without a dev server: export to a folder');
  if (where === 'server' && !path) throw new Error('give the folder on the dev server\'s machine as path');
  const folder = where === 'folder' ? await pickFolder() : null;
  if (where === 'folder' && !folder) return null;
  const s = Settings.parse(settings), target = { id: uid(), name: name || folder?.name || path.split(/[\\/]/).filter(Boolean).at(-1), where, live, settings: s, ...(folder ? { folder: folder.name } : { path }) };
  if (folder) handles.set(target.id, folder);
  exporting.targets.push(target);
  await keep();
  runTarget(target.id).catch(() => {});
  return target;
}

export async function removeTarget(id) {
  const t = targetOf(id);
  exporting.targets.splice(exporting.targets.indexOf(t), 1);
  handles.delete(t.id); delete exporting.runs[t.id];
  await keep();
}

const denied = (t) => Object.assign(new Error(`the browser asks again for the folder "${t.folder}": export.target_allow`), { state: 'permission' });
export function runTarget(id) {
  const t = targetOf(id);
  return track(t.id, async (p) => {
    if (t.where === 'server') return onServer(t.settings, t.path, p);
    const folder = handles.get(t.id);
    if (await folder.queryPermission({ mode: 'readwrite' }) !== 'granted') throw denied(t);
    return inBrowser(t.settings, folderSink(folder), p);
  });
}
export async function allowTarget(id) {
  const t = targetOf(id), folder = handles.get(t.id);
  if (await folder?.requestPermission({ mode: 'readwrite' }) !== 'granted') throw denied(t);
  return runTarget(t.id);
}
export const setLive = async (id, live) => { targetOf(id).live = live; await keep(); };

// live targets exported again once edits to what the Characters play pause
let timer = 0, played = '';
const playedNow = () => { try { return JSON.stringify(Object.keys(doc.data.characters ?? {}).map((id) => characterData(doc.data, id))); } catch { return ''; } };
function edited() {
  if (!exporting.targets.some((t) => t.live)) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    const now = playedNow();
    if (now === played) return;
    played = now;
    for (const t of exporting.targets.filter((x) => x.live)) runTarget(t.id).catch(() => {});
  }, LIVE_DELAY);
}
