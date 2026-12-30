// Aya's half of the live loop: each Character's game data (package.js characterData) handed on the moment an edit
// changes it, to games in this browser at once (live.js) and, under the dev server, to its package files (server/package.js).
import { doc, projectLoaded, run, saving } from '@/aya.js';
import { PROJECT_KEY, wholeGlobal } from '@/core/global.js';
import { openLibrary } from '@/core/library.js';
import { packageWriter, publisher, waiting } from './publisher.js';
import { usingServer } from '@/store/storage.js';
import { publish, onJoin } from './live.js';
import { scriptStatus } from '@/scripts/run.js';
import { scriptError } from './character.js';

const project = PROJECT_KEY ?? 'project';
const now = () => performance.timeOrigin + performance.now();

// (written to the dev server only for a project loaded from it: a page holding a browser's or folder's project leaves
// the dev server's package of the same name alone)
const put = (id, body, at) => usingServer() && fetch(`/api/package/${project}/${encodeURIComponent(id)}`, { method: 'PUT', body, headers: { 'content-type': 'application/json', 'x-aya-sent': String(at) } })
  .then((res) => { if (!res.ok) return res.text().then((t) => console.warn(`aya package ${id}: ${t}`)); }, () => {});
const { write, written } = packageWriter({ put, ready: import.meta.env.DEV && projectLoaded.then((ok) => ok && usingServer()) });
// once the dev server has written every package handed on so far (an export from its packages waits for it)
export { written };

// (a script that does not run is reported as its Character is handed on, with its line: a game's runtime has no parser to find it)
const check = (d) => {
  const broken = Object.keys(d.scripts).filter((s) => scriptStatus(s)?.error).map((s) => scriptError(s, scriptStatus(s).error));
  if (broken.length) console.warn(`aya package ${d.id}: scripts that do not run: ${broken.join('; ')}`);
};
// a pending datablock brought in: its library opened and its lazy fields read, or a Skeleton detected from its model
const ask = (path) => {
  const [kind, id] = path.split('/'), link = doc.stored[kind]?.[id]?.link;
  if (link) return openLibrary(link.library).then(() => wholeGlobal(kind, link.id));
  if (doc.data[kind]?.[id]) return wholeGlobal(kind, id);
  return saving.setup(() => run('skeleton.detect', { model: id }));
};
export const { handOn } = publisher({ check, ask, waiting, send: (d, json) => { publish(project, d); write(d.id, json, now()); } });

doc.subscribe((data) => handOn(doc.stored, data));
onJoin(() => handOn(doc.stored, doc.data, true));
handOn(doc.stored, doc.data);
