// Recovery snapshots, as Blender's Auto Save and VS Code's hot exit: unsaved edits kept in the project store's .recovery
// folder, never over the project files. A snapshot is a small manifest of the datablocks that differ from the saved
// project, each by its content hash (null: deleted); every datablock is stored once, gzipped, as blobs/<hash>.gz, so
// what the saved project or another snapshot holds already costs nothing again. Oldest snapshots go first past a count
// or a storage ceiling, and blobs no snapshot names go with them. Each snapshot names the project it is of by its uid
// (settings["project"].uid), so a project deleted and made again under its name never gets its predecessor's: those
// are ignored, and let go after FOREIGN days. state.json holds when the project files were last saved and the newest
// snapshot set aside.
import { blobOf, createBlobs, json, parsed } from './blobs.js';

const MB = 1024 * 1024, DAY = 864e5, FOREIGN = 7;

// The newest snapshot newer than the last save or set-aside whose datablocks still differ from the project as loaded
// (current: path to content hash): the one to offer to pick up again, else null
export function pending(snapshots, { saved = 0, dismissed = 0 } = {}, current) {
  const newest = snapshots.filter((s) => s.time > Math.max(saved, dismissed)).at(-1);
  return newest && Object.entries(newest.files).some(([path, hash]) => (current.get(path) ?? null) !== hash) ? newest : null;
}

// A project store's recovery area ({ list, read, write, remove }, store.js) as snapshots
export function createRecovery(area) {
  const blobs = createBlobs(area);
  return {
    // every snapshot, oldest first: { name, time, window, project, files: { path: hash } }
    async snapshots() {
      const names = (await area.list()).map((f) => f.name).filter((n) => n.startsWith('snapshots/'));
      const all = await Promise.all(names.map(async (name) => ({ name, ...parsed(await area.read(name)) })));
      return all.filter((s) => s.files).sort((a, b) => a.time - b.time);
    },
    // changes ([[path, block or null]]) kept as the snapshot `name`, written again in place when it exists; the bytes it
    // added, its blobs first so a manifest never names a missing one
    async take(name, { time, window, project = null }, changes) {
      const have = new Set((await area.list()).map((f) => f.name)), files = {};
      let added = 0;
      for (const [path, block] of changes) {
        const kept = block && await blobs.put(block, have);
        files[path] = kept?.hash ?? null; added += kept?.added ?? 0;
      }
      const manifest = json({ time, window, project, files });
      await area.write(name, manifest);
      return added + manifest.length;
    },
    // a snapshot's datablocks, [[path, block or null]], but those `current` (path to content hash) holds as they are
    blocks: (snapshot, current = new Map()) => Promise.all(Object.entries(snapshot.files).filter(([path, hash]) => (current.get(path) ?? null) !== hash)
      .map(async ([path, hash]) => [path, await blobs.get(hash)])),
    // another project's snapshots let go after FOREIGN days; this one's oldest past `keep` or `ceiling` MB in all (the
    // newest always stays); then blobs none names
    async prune({ keep, ceiling, project = null, now = Date.now() }) {
      const listed = await area.list(), sizes = new Map(listed.map((f) => [f.name, f.size])), all = await this.snapshots();
      const mine = (s) => (s.project ?? null) === project, old = all.filter((s) => !mine(s) && now - s.time > FOREIGN * DAY);
      await Promise.all(old.map((s) => area.remove(s.name)));
      const others = all.filter((s) => !mine(s) && !old.includes(s)), kept = all.filter(mine);
      const named = () => new Set([...kept, ...others].flatMap((s) => Object.values(s.files).filter(Boolean).map(blobOf)));
      const total = () => [...named()].reduce((sum, b) => sum + (sizes.get(b) ?? 0), 0) + kept.reduce((sum, s) => sum + (sizes.get(s.name) ?? 0), 0);
      while (kept.length > 1 && (kept.length > keep || total() > ceiling * MB)) await area.remove(kept.shift().name);
      const live = named();
      await Promise.all(listed.filter((f) => f.name.startsWith('blobs/') && !live.has(f.name)).map((f) => area.remove(f.name)));
    },
    state: async () => parsed(await area.read('state.json')),
    setState: async (change) => { const next = { ...parsed(await area.read('state.json')), ...change }; await area.write('state.json', json(next)); return next; },
  };
}
