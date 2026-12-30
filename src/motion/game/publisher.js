// Each Character's game data handed on as it changes (publish.js wires it to the page's games and the dev server's
// package files), only once every datablock it names has resolved: one the project holds whose link or lazy fields are
// still being read, or the Skeleton its Body's model is bound by before it is detected. It is held meanwhile, asked
// for (ask), and handed on as it resolves.
import { reactive } from 'vue';
import { characterData, dataOf, unplayable } from './package.js';
import { lockOf } from '../../store/locks.js';
import { refsOf } from '../../core/cycles.js';

// what each Character of the page's publisher waits for, as collection/id, for the status bar
export const waiting = reactive({});
const NAMED = ['rules', 'clips', 'styles', 'actions', 'skillsets', 'fabrics', 'wearables'];

// what of a Character's data (characterData) has not resolved yet in the project (stored as kept, data as read), as
// collection/id; one named that the project lacks altogether is left out of the package, as before
export function unresolved(stored, data, d) {
  const pending = (kind, id) => (!!stored[kind]?.[id] && !data[kind]?.[id]) || !!data[kind]?.[id]?.$lazy;
  const blocks = [['characters', d.character], ['bodies', d.body], ['pipelines', d.pipeline], ['skeletons', d.skeleton], ...NAMED.flatMap((c) => Object.values(d[c] ?? {}).map((b) => [c, b]))];
  blocks.push(...Object.values(d.modes ?? {}).flatMap((m) => [['characters', m.character], ['pipelines', m.pipeline], ...NAMED.flatMap((c) => Object.values(m[c] ?? {}).map((b) => [c, b]))]));
  const named = blocks.filter(([, b]) => b).flatMap(([c, b]) => refsOf(c, b)).filter(([kind, id]) => id && pending(kind, id));
  const detected = d.body?.model && !d.body.skeleton ? [['skeletons', d.body.model]] : [];
  return [...new Set([...named, ...detected].map(([kind, id]) => `${kind}/${id}`))];
}

// send(d, json) hands on a Character's data, check(d) looks it over first, ask(path) brings a pending datablock in (a
// promise; one that fails is given up, and the data goes without it), waiting keeps what each waits for
export function publisher({ send, check = () => {}, ask = () => {}, waiting = reactive({}) }) {
  const sent = new Map(), asked = new Set(), given = new Set();
  let last = null;
  const request = (path) => { if (asked.has(path)) return; asked.add(path); Promise.resolve(ask(path)).catch(() => given.add(path)).finally(() => last && handOn(...last)); };
  function handOn(stored, data, force = false) {
    last = [stored, data];
    for (const id of Object.keys(data.characters ?? {})) {
      let d; try { d = characterData(data, id); } catch { continue; }
      const pending = unresolved(stored, data, d).filter((p) => !given.has(p));
      if (pending.length) { waiting[id] = pending; pending.forEach(request); continue; }
      // (a Skeleton given up on leaves nothing a game can play: no package rather than one that throws)
      if (unplayable(id, d)) { waiting[id] = [`skeletons/${d.body?.model}`]; continue; }
      delete waiting[id];
      // (with its lock: the revision and hash of each linked datablock it was made from; the package holds their content)
      d = { ...d, lock: lockOf(dataOf(d)).lock };
      const json = JSON.stringify(d);
      if (!force && sent.get(id) === json) continue;
      sent.set(id, json); check(d); send(d, json);
    }
  }
  return { waiting, handOn };
}

// A page's writes of its Characters' packages to the store its project came from, put(id, json, at) one at a time per
// Character, the latest once the one before is done. Held until `ready` settles: true (the project loaded from that
// store) writes the latest held, false drops every write, so a page holding some other project never overwrites its
// package. written() settles once every write handed on so far is done.
export function packageWriter({ put, ready }) {
  const writing = new Map(), idle = new Set();
  let open = null;
  const settled = () => { if (![...writing.values()].some((w) => w.busy)) for (const done of idle) { idle.delete(done); done(); } };
  const step = async (w) => {
    if (w.busy || !w.next) return settled();
    const { id, json, at } = w.next; w.next = null; w.busy = true;
    await Promise.resolve(put(id, json, at)).catch(() => {});
    w.busy = false; step(w);
  };
  Promise.resolve(ready).then((ok) => { open = !!ok; for (const w of writing.values()) if (!open) w.next = null; else step(w); settled(); }, () => { open = false; settled(); });
  function write(id, json, at) {
    if (open === false) return;
    const w = writing.get(id) ?? { busy: false, next: null };
    writing.set(id, w); w.next = { id, json, at };
    if (open) step(w);
  }
  const written = () => (open === null || [...writing.values()].some((w) => w.busy) ? new Promise((done) => idle.add(done)) : Promise.resolve());
  return { write, written };
}
