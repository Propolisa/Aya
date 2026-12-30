// The Timeline's history as a tree of branches. Play resumed from a frame scrubbed back to starts a branch there (a fork
// of the branch that frame is on) instead of overwriting what came after, so every take stays to compare. A frame holds
// its time and step, the input the runtime took (what the player asked), a note of what played, its drawing packed in
// `stride` numbers and, now and then, what the runtime read out there. Inputs are the truth: every `every` s a branch
// keeps a snapshot of the runtime's state, a cache any frame restores from with the inputs since, along its chain.
// Frames are numbered by serial along a chain (a branch's first frame follows the frame it forked at), so a frame is
// (branch, serial). Frames older than `seconds` behind the newest let go; past `budget` frames, so do the branches shown
// least recently (never the one played into, the one shown, or their ancestors). Each branch knows the settings
// version it played under from each serial on (changes: [[serial, version]]), so a frame restores under its own.
const COMPACT = 4096, LOOK_BACK = 64;

function createBranch(id, parent, fork, start, settings) {
  const s0 = parent ? fork + 1 : 0;
  return { id, parent, fork, start: s0, first: s0, end: s0, base: s0, t0: parent ? parent.time(fork) : start, lastSnapshot: -Infinity, used: 0,
    times: [], steps: [], poses: [], inputs: [], notes: [], played: [], series: new Map(), snapshots: new Map(), readouts: new Map(), changes: settings === undefined ? [] : [[s0, settings]],
    time(s) { return this.times[s - this.base]; },
    head() { return this.end > this.first ? this.time(this.end - 1) : this.t0; },
  };
}

// a branch's frames before serial s let go
function letGo(b, s) {
  for (const map of [b.snapshots, b.readouts]) for (const k of map.keys()) if (k < s) map.delete(k);
  b.first = s;
  const n = s - b.base;
  if (n < COMPACT || n < (b.end - b.base) / 2) return;
  for (const list of [b.times, b.steps, b.poses, b.inputs, b.notes, b.played, ...b.series.values()]) list.splice(0, n);
  b.base = s;
}
// a branch's frames from serial s on let go
function cut(b, s) {
  if (s >= b.end) return;
  for (const map of [b.snapshots, b.readouts]) for (const k of map.keys()) if (k >= s) map.delete(k);
  for (const list of [b.times, b.steps, b.poses, b.inputs, b.notes, b.played, ...b.series.values()]) list.length = Math.max(0, s - b.base);
  b.changes = b.changes.filter(([at], k) => at < s || k === 0);
  b.end = Math.max(s, b.first);
  b.lastSnapshot = Math.max(-Infinity, ...[...b.snapshots.keys()].map((k) => b.time(k)));
}
const settingsOn = (b, s) => b.changes.findLast(([at]) => at <= s)?.[1];

export function createTree({ stride, seconds = 180, every = 0.25, budget = seconds * 240, start = 0, root = 0 }) {
  const branches = new Map(), views = new Map();
  let nextId = root + 1, clock = 0, edits = 0, tip = createBranch(root, null, -1, start), shown = tip;
  branches.set(root, tip);

  const childrenOf = (b) => [...branches.values()].filter((c) => c.parent === b);
  const chainOf = (b) => { const chain = []; for (let k = b; k; k = k.parent) chain.unshift(k); return chain; };
  const within = (a, b) => chainOf(branches.get(b)).some((k) => k.id === a);
  // the branch whose chain joins two points (branch, time): the deeper when one is on the other's chain, else the later's
  const joining = (a, ta, b, tb) => (within(a, b) ? b : within(b, a) ? a : tb >= ta ? b : a);

  // The frames along a branch's chain, from the oldest kept to its newest, as one history: serials, times, poses,
  // values, and the plan to restore any of them.
  function path(id) {
    if (views.has(id)) return views.get(id);
    const leaf = branches.get(id); if (!leaf) return null;
    const chain = chainOf(leaf);
    const owner = (s) => { for (let k = chain.length - 1; k > 0; k--) if (s >= chain[k].start) return chain[k]; return chain[0]; };
    const at = (s) => { const b = owner(s); return [b, s - b.base]; };
    const segEnd = (k) => (k + 1 < chain.length ? chain[k + 1].start : leaf.end);
    const first = () => { for (let k = 0; k < chain.length; k++) if (chain[k].first < segEnd(k)) return chain[k].first; return leaf.end; };
    const time = (s) => { const [b, i] = at(s); return b.times[i]; };
    const view = {
      id, stride, seconds, every, owner,
      // (counts writes and cuts of frames already kept, for what is derived from them)
      get edits() { return edits; },
      get first() { return first(); }, get end() { return leaf.end; }, get count() { return leaf.end - first(); },
      live: (s) => s >= first() && s < leaf.end,
      time, head: () => (leaf.end > first() ? time(leaf.end - 1) : leaf.t0),
      step: (s) => { const [b, i] = at(s); return b.steps[i]; },
      input: (s) => { const [b, i] = at(s); return b.inputs[i]; },
      note: (s) => { const [b, i] = at(s); return b.notes[i]; },
      // the Clips frame s played, each at its time then ([{ key, clip, at, weight }], null when not kept)
      played: (s) => { const [b, i] = at(s); return b.played[i] ?? null; },
      pose: (s) => { const [b, i] = at(s); return b.poses[i]; },
      value: (id2, s) => { const [b, i] = at(s); return b.series.get(id2)?.[i] ?? NaN; },
      setValue: (id2, s, v) => { const [b, i] = at(s); (b.series.get(id2) ?? b.series.set(id2, []).get(id2))[i] = Math.fround(v ?? NaN); },
      hasSnapshot: (s) => owner(s).snapshots.has(s),
      // the settings version frame s played under (null when none was kept)
      settingsAt(s) {
        for (let k = s; ;) { const b = owner(k), v = settingsOn(b, k); if (v !== undefined) return v; if (!b.parent) return null; k = b.fork; }
      },
      // frame s played again: its pose, note and readout replaced, and its snapshot where it keeps one
      write(s, { pose, note = null, played = null, readout, snapshot, settings }) {
        const [b, i] = at(s);
        edits++;
        b.poses[i] = Float32Array.from(pose); b.notes[i] = note; b.played[i] = played;
        if (readout) b.readouts.set(s, readout); else b.readouts.delete(s);
        if (snapshot && b.snapshots.has(s)) b.snapshots.set(s, snapshot());
        if (settings !== undefined && settingsOn(b, s) !== settings) b.changes = [...b.changes.filter(([a]) => a < s), [s, settings]];
      },
      // what the runtime read out at or shortly before frame s
      readout(s) { for (let k = s; k >= Math.max(first(), s - LOOK_BACK); k--) { const r = owner(k).readouts.get(k); if (r) return r; } return null; },
      setReadout: (s, r) => { owner(s).readouts.set(s, r); },
      // the newest frame at or before t (the first when t is before it)
      frameAt(t) {
        let lo = first(), hi = leaf.end - 1;
        if (hi < lo) return -1;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (time(mid) <= t + 1e-9) lo = mid; else hi = mid - 1; }
        return lo;
      },
      // the snapshot to restore frame s from, and the inputs that bring it to s
      restorePlan(s) {
        if (!view.live(s)) return null;
        let k = s; while (k >= first() && !view.hasSnapshot(k)) k--;
        if (k < first()) return null;
        return { from: k, state: owner(k).snapshots.get(k), inputs: Array.from({ length: s - k }, (_, j) => [view.step(k + 1 + j), view.input(k + 1 + j)]) };
      },
      // the chain's branches over the kept frames: [{ id, s0, s1 }], oldest first
      segments: () => chain.map((b, k) => ({ id: b.id, s0: Math.max(b.first, b.start), s1: segEnd(k) - 1 })).filter((g) => g.s1 >= g.s0),
      // frames s0 to s1 as plain data: their times from t0 (s0's start), steps, inputs, notes, poses, the series asked
      // for and the readouts kept ([[j, readout]])
      slice(s0, s1, ids = [], t0 = time(s0) - view.step(s0)) {
        const n = Math.max(0, s1 - s0 + 1), out = { times: new Float64Array(n), steps: new Float64Array(n), inputs: [], notes: [], poses: new Float32Array(n * stride), series: {}, readouts: [] };
        for (const id2 of ids) out.series[id2] = new Float32Array(n);
        for (let j = 0; j < n; j++) {
          const s = s0 + j, [b, i] = at(s);
          out.times[j] = b.times[i] - t0; out.steps[j] = b.steps[i]; out.inputs.push(b.inputs[i]); out.notes.push(b.notes[i]);
          out.poses.set(b.poses[i], j * stride);
          for (const id2 of ids) out.series[id2][j] = b.series.get(id2)?.[i] ?? NaN;
          if (b.readouts.has(s)) out.readouts.push([j, b.readouts.get(s)]);
        }
        return out;
      },
    };
    views.set(id, view);
    return view;
  }

  // frame: { dt, input, note, pose (stride numbers), readout }, kept on the branch played into; snapshot() is asked for
  // only when one is due. Returns its serial.
  // (settings: the version it played under)
  function push(frame) {
    const s = append(tip, frame);
    tip.used = ++clock;
    trim(tip.head());
    return s;
  }
  function append(b, { dt, input = null, note = null, played = null, pose, snapshot, readout, settings }) {
    const t = b.head() + dt, s = b.end++;
    b.times.push(t); b.steps.push(dt); b.inputs.push(input); b.notes.push(note); b.played.push(played); b.poses.push(Float32Array.from(pose));
    if (readout) b.readouts.set(s, readout);
    if (snapshot && t - b.lastSnapshot >= every - 1e-9) { b.snapshots.set(s, snapshot()); b.lastSnapshot = t; }
    if (settings !== undefined && settingsOn(b, s) !== settings) b.changes.push([s, settings]);
    return s;
  }

  const kept = () => new Set([...chainOf(tip), ...chainOf(shown)]);
  function remove(b) { branches.delete(b.id); views.delete(b.id); }
  function trim(now) {
    let emptied = false;
    for (const b of branches.values()) {
      let s = b.first; while (s < b.end && b.time(s) < now - seconds) s++;
      if (s > b.first) { letGo(b, s); emptied ||= s === b.end; }
    }
    let total = [...branches.values()].reduce((n, b) => n + b.end - b.first, 0);
    if (!emptied && total <= budget) return;
    const keep = kept();
    for (;;) {
      const leaves = [...branches.values()].filter((b) => !keep.has(b) && !childrenOf(b).length);
      const gone = leaves.find((b) => b.first === b.end) ?? (total > budget && leaves.sort((a, b) => a.used - b.used)[0]);
      if (!gone) return;
      total -= gone.end - gone.first; remove(gone);
    }
  }

  // Play goes on from frame s of a chain: on its branch when s is that branch's newest frame and nothing forks there,
  // else on a new branch forked at s (id: its id, as a tree kept beside this one names it). Returns the branch's id.
  function fork(view, s, id) {
    const b = view.owner(s);
    if (tip !== b && tip.end === tip.start && !childrenOf(tip).length) remove(tip);
    if (id !== undefined && branches.has(id)) tip = branches.get(id);
    else if (s === b.end - 1 && !childrenOf(b).some((c) => c.fork === s)) tip = b;
    else { id ??= nextId; nextId = Math.max(nextId, id + 1); tip = createBranch(id, b, s); branches.set(id, tip); }
    return show(tip.id);
  }

  // the branch shown: kept from letting go, and the most recently used
  function show(id) {
    shown = branches.get(id) ?? shown;
    for (const b of chainOf(shown)) b.used = ++clock;
    return shown.id;
  }

  // A branch off frame s of a chain that play does not go into: it replays the chain's later inputs under settings
  // version `settings`, its frames appended by append(id, frame). Returns its id.
  function branchOff(view, s, settings) {
    const b = createBranch(nextId++, view.owner(s), s, undefined, settings);
    b.replays = view.id; b.used = ++clock; branches.set(b.id, b);
    return b.id;
  }

  // each branch as the Timeline draws it: its parent's id, where it forks (s), its span (s), frames kept, the settings
  // version it plays under last, and the chain it replays (settings forks)
  const list = () => [...branches.values()].map((b) => ({ id: b.id, parent: b.parent?.id ?? null, fork: b.t0, from: b.first < b.end ? b.time(b.first) - b.steps[b.first - b.base] : b.t0, to: b.head(), frames: b.end - b.first,
    settings: b.changes.at(-1)?.[1] ?? null, replays: b.replays ?? null }));

  return {
    stride, seconds, every,
    get tip() { return tip.id; }, get shown() { return shown.id; },
    get count() { return [...branches.values()].reduce((n, b) => n + b.end - b.first, 0); },
    get snapshots() { return [...branches.values()].reduce((n, b) => n + b.snapshots.size, 0); },
    get bytes() { return [...branches.values()].reduce((n, b) => n + (b.end - b.base) * (stride * 4 + 40 + b.series.size * 8), 0); },
    has: (id) => branches.has(id), path, push, fork, show, within, branches: list, branchOff,
    append: (id, frame) => append(branches.get(id), frame),
    // a branch's frames from serial s on let go (never before its latest fork's frame): what a recompute does not reach
    cut(id, s) { const b = branches.get(id); edits++; cut(b, Math.max(s, b.first, ...childrenOf(b).map((c) => c.fork + 1))); },
    // the settings version the frames of a chain after serial s play under from now: each branch along it from there
    restyle(view, s, settings) {
      for (const g of view.segments()) {
        const b = branches.get(g.id), from = Math.max(s + 1, b.start);
        if (from <= g.s1) b.changes = [...b.changes.filter(([at]) => at < from), [from, settings]];
      }
    },
    // a branch let go first when memory runs short (unless shown or played into)
    forget(id) { const b = branches.get(id); if (b) b.used = 0; },
    // where a branch forks off its parent (serial), and the chain it replays
    forkOf: (id) => { const b = branches.get(id); return b?.parent ? { parent: b.parent.id, at: b.fork, replays: b.replays ?? null } : null; },
    joining,
    // a range { from, to, branch } with one end ('from' or 'to') dragged to time t on a branch: the other end kept, along
    // the chain joining the two
    withEdge(range, edge, t, branch = range.branch) {
      const kept = edge === 'from' ? range.to : range.from;
      return { from: Math.min(kept, t), to: Math.max(kept, t), branch: joining(range.branch, kept, branch, t) };
    },
    // every branch with its chain's view, to go over each frame once: [{ id, view, s0, s1 }]
    spans: () => [...branches.values()].map((b) => ({ id: b.id, view: path(b.id), s0: Math.max(b.first, b.start), s1: b.end - 1 })).filter((x) => x.s1 >= x.s0),
    // the branches forking off a chain between serials s0 and s1, and theirs below them, parents first:
    // [{ id, parent, fork (its parent's serial) }]
    forksOff(view, s0, s1) {
      const onChain = new Set(view.segments().map((g) => g.id)), out = [];
      const below = (b) => { out.push({ id: b.id, parent: b.parent.id, fork: b.fork }); childrenOf(b).forEach(below); };
      for (const b of branches.values()) if (!onChain.has(b.id) && b.parent && onChain.has(b.parent.id) && b.fork >= s0 && b.fork <= s1 && view.owner(b.fork) === b.parent) below(b);
      return out;
    },
  };
}

// The frames onion skins show around time t of a chain, `every` s apart: up to `before` older and `after` newer, each
// the newest frame at or before its time. Snapped, the times are multiples of `every` floored from t, so scrubbing
// within a step keeps every ghost; else they are t plus or minus multiples. Returns [{ key (branch:serial), s, side (-1
// before, 1 after), rank (1 nearest) }], each frame once, oldest first.
export function ghostFrames(view, t, { before = 0, after = 0, every, snap = true }) {
  if (!view.count || !(every > 0)) return [];
  const k = snap ? Math.floor(t / every + 1e-9) : t / every, lo = view.time(view.first) - 1e-9, hi = view.head() + 1e-9;
  const seen = new Set(snap ? [] : [view.frameAt(t)]), out = [];
  const add = (side, n, at) => {
    for (let rank = 1; rank <= n; rank++) {
      const m = at(rank) * every;
      if (m < lo || m > hi) break;
      const s = view.frameAt(m);
      if (!seen.has(s)) { seen.add(s); out.push({ key: `${view.owner(s).id}:${s}`, s, side, rank }); }
    }
  };
  add(-1, before, (rank) => k - rank + (snap ? 1 : 0));
  add(1, after, (rank) => k + rank);
  return out.sort((a, b) => a.s - b.s);
}
