// A project kept in one store and mirrored both ways to others, its sync targets. A pass compares content hashes: the
// project store's against what Aya last read from it (a change saved elsewhere is handed on), and each target's against
// the project's and against the hashes both had when they last agreed (the target's base). The side that changed is
// copied to the other; a datablock changed on both sides is a conflict, left as it is on each side until resolve().
// Revisions follow (revisions.js syncRevisions) when a pass copied something or a target is new.
import { hashOf } from './store.js';
import { syncRevisions } from './revisions.js';

const SOON = 250;
const fail = (message) => { throw new Error(message); };

// received(path, block): a datablock the project store has now (null: deleted). warn(target, path, problem, inProject):
// a conflict (no problem) or an unreadable file, once each. changed(moved): after each pass and while it copies, moved
// when a target's base changed. shared(step): runs each pass and resolve, as under a lock other windows share.
export function createSync(primary, { received = () => {}, warn = () => {}, changed = () => {}, shared = (step) => step() } = {}) {
  const targets = new Map(), seen = new Map(), dirty = new Set();
  let work = Promise.resolve(), queued = null, timer = null, moved = false, error = null;
  const serial = (step) => (work = work.then(() => shared(step), () => shared(step)));
  const sync = () => (queued ??= serial(async () => { queued = null; await pass(); }));
  const soon = () => { clearTimeout(timer); timer = setTimeout(sync, SOON); };
  const stopWatch = primary.watch?.(sync);
  const put = (store, path, block) => (block ? store.write(path, block) : store.remove(path));
  const hand = (path, block, hash) => { if (block) seen.set(path, hash); else seen.delete(path); received(path, block); };
  const copying = (t) => { t.copied = true; if (!t.syncing) { t.syncing = true; changed(false); } };
  const settle = (t, path, hash) => {
    if ((t.base[path] ?? null) !== hash) { moved = true; if (hash) t.base[path] = hash; else delete t.base[path]; }
    t.conflicts.delete(path);
  };

  async function scanPrimary() {
    const scan = await primary.scan();
    for (const [path, e] of scan) if (!e.problem && !dirty.has(path) && seen.get(path) !== e.hash) hand(path, e.block, e.hash);
    for (const path of [...seen.keys()]) if (!scan.has(path) && !dirty.has(path)) hand(path, null);
    return scan;
  }

  // one target against the project: pulls and conflicts first, pushes (push) once every target has been pulled from
  async function reconcile(t, a, b, push) {
    for (const path of new Set([...a.keys(), ...b.keys(), ...Object.keys(t.base)])) {
      const x = a.get(path), y = b.get(path), broken = x?.problem ?? y?.problem;
      if (broken && !t.problems.has(path)) warn(t.id, path, broken, !!x?.problem);
      if (broken) { t.problems.set(path, broken); continue; }
      t.problems.delete(path);
      if (dirty.has(path)) continue;
      const ha = x?.hash ?? null, hb = y?.hash ?? null, h0 = t.base[path] ?? null;
      if (ha === hb) settle(t, path, ha);
      else if (hb === h0) { if (push) { copying(t); await put(t.store, path, x?.block); settle(t, path, ha); } }
      else if (ha === h0) {
        copying(t); await put(primary, path, y?.block);
        if (y) a.set(path, y); else a.delete(path);
        hand(path, y?.block ?? null, hb); settle(t, path, hb);
      } else if (!t.conflicts.has(path)) { t.conflicts.add(path); warn(t.id, path); }
    }
  }

  async function pass() {
    dirty.clear();
    let a;
    try { a = await scanPrimary(); error = null; } catch (e) { error = e.message; changed(false); return; }
    const scans = new Map();
    for (const t of targets.values()) try { scans.set(t, await t.store.scan()); } catch (e) { t.error = e.message; }
    // a target changed while another was not open reaches the project before the project's own state is pushed out
    for (const push of [false, true]) {
      for (const [t, b] of scans) try { await reconcile(t, a, b, push); } catch (e) { t.error = e.message; scans.delete(t); }
    }
    for (const t of scans.keys()) {
      const revised = (t.copied || !t.synced) && primary.revisions && t.store.revisions && syncRevisions(primary.revisions, t.store.revisions);
      const error = revised ? await revised.then(() => null, (e) => `revisions not synced: ${e.message}`) : null;
      Object.assign(t, { error, synced: Date.now(), copied: false });
    }
    targets.forEach((t) => { t.syncing = false; });
    changed(moved); moved = false;
  }

  return {
    // the project store's datablocks, as Aya loads them
    async load() { const scan = await primary.scan(); seen.clear(); scan.forEach((e, p) => { if (!e.problem) seen.set(p, e.hash); }); return scan; },
    // one datablock saved to the project store as Aya changed it (null: deleted), rejecting when it is not; the targets follow
    async save(path, block) {
      const was = seen.get(path), see = (hash) => (hash ? seen.set(path, hash) : seen.delete(path));
      dirty.add(path); see(block && hashOf(block));
      try { await put(primary, path, block); error = null; } catch (e) { see(was); error = e.message; changed(false); throw e; } finally { soon(); }
    },
    add(id, store, base = {}) {
      targets.set(id, { id, store, base: { ...base }, conflicts: new Set(), problems: new Map(), syncing: false, error: null, synced: null, stop: store.watch?.(sync) });
      return sync();
    },
    drop(id) { targets.get(id)?.stop?.(); targets.delete(id); changed(false); },
    sync,
    // a conflict ended by keeping the project's version (keep 'project') or the target's
    resolve: (id, path, keep) => serial(async () => {
      const t = targets.get(id) ?? fail(`${id} is not syncing now`), [from, to] = keep === 'project' ? [primary, t.store] : [t.store, primary];
      const entry = (await from.scan()).get(path), block = entry?.block ?? null, hash = entry?.hash ?? null;
      if (entry?.problem) throw new Error(`${path} cannot be read: ${entry.problem}`);
      await put(to, path, block);
      if (to === primary) hand(path, block, hash);
      settle(t, path, hash); changed(true); moved = false; soon();
    }),
    status: () => ({ error, targets: [...targets.values()].map(({ id, syncing, error: e, synced, conflicts, problems }) => ({ id, syncing, error: e, synced, conflicts: [...conflicts], problems: [...problems] })) }),
    base: (id) => ({ ...targets.get(id)?.base }),
    rebase: (id, base) => { const t = targets.get(id); if (t) t.base = { ...base }; },
    has: (id) => targets.has(id),
    // true when a store finds changes from outside only by scanning again
    polled: () => !!primary.polled || [...targets.values()].some((t) => t.store.polled),
    stop() { clearTimeout(timer); stopWatch?.(); targets.forEach((t) => t.stop?.()); targets.clear(); },
  };
}
