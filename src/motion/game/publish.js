// Aya's half of the live loop: each Character's game data (package.js characterData) handed on the moment an edit
// changes it, to games in this browser at once (live.js) and, under the dev server, to its package files (server/package.js).
import { doc } from '@/aya.js';
import { PROJECT_KEY } from '@/core/global.js';
import { characterData, dataOf } from './package.js';
import { lockOf } from '@/store/locks.js';
import { publish, onJoin } from './live.js';
import { scriptStatus } from '@/scripts/run.js';
import { scriptError } from './character.js';

const project = PROJECT_KEY ?? 'project', sent = new Map(), writing = new Map();
const now = () => performance.timeOrigin + performance.now();

// one write at a time per Character, the latest data written once the one before is done
function write(id, json, at) {
  if (!import.meta.env.DEV) return;
  const w = writing.get(id) ?? { busy: false, next: null };
  writing.set(id, w); w.next = { json, at };
  if (w.busy) return;
  const step = async () => {
    const { json: body, at: stamp } = w.next; w.next = null; w.busy = true;
    await fetch(`/api/package/${project}/${encodeURIComponent(id)}`, { method: 'PUT', body, headers: { 'content-type': 'application/json', 'x-aya-sent': String(stamp) } })
      .then((res) => { if (!res.ok) return res.text().then((t) => console.warn(`aya package ${id}: ${t}`)); }, () => {});
    w.busy = false; if (w.next) step();
  };
  step();
}

function handOn(data, force = false) {
  for (const id of Object.keys(data.characters ?? {})) {
    // (with its lock: the revision and hash of each linked datablock it was made from; the package holds their content)
    let d; try { d = characterData(data, id); } catch { continue; }
    d = { ...d, lock: lockOf(dataOf(d)).lock };
    const json = JSON.stringify(d);
    if (!force && sent.get(id) === json) continue;
    sent.set(id, json); const at = now();
    // (a script that does not run is reported here, with its line: a game's runtime has no parser to find it)
    const broken = Object.keys(d.scripts).filter((s) => scriptStatus(s)?.error).map((s) => scriptError(s, scriptStatus(s).error));
    if (broken.length) console.warn(`aya package ${id}: scripts that do not run: ${broken.join('; ')}`);
    publish(project, d); write(id, json, at);
  }
}

doc.subscribe((data) => handOn(data));
onJoin(() => handOn(doc.data, true));
handOn(doc.data);
