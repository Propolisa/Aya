// Where training runs: on the dev server (server/train.js, a process of its own) or in this browser (train.worker.js) over
// the Aya folder (src/store/aya-folder.js). Either is a Trainer: start(input) begins a run, follow(onEvent) hears its
// training events (events.js) from the first until it is done, cancel() stops it keeping what finished, drift(export)
// says what changed since an export was trained.
import { DEV_SERVER } from '../core/dev-server.js';
import { ayaRoot } from '../store/aya-folder.js';
import { driftReport } from './versions.js';

const devServerTrainer = {
  kind: 'devServer', label: 'Dev Server',
  async start(input) { const res = await fetch('/api/train', { method: 'POST', body: JSON.stringify(input) }); if (!res.ok) throw new Error((await res.json()).error); },
  follow(onEvent) {
    const source = new EventSource('/api/train/events');
    return new Promise((done) => {
      source.onmessage = ({ data }) => { const e = JSON.parse(data); onEvent(e); if (e.kind === 'done') { source.close(); done(e); } };
      source.onerror = () => { source.close(); done({ kind: 'done', ok: false, error: 'the event stream closed' }); };
    });
  },
  cancel: () => fetch('/api/train', { method: 'DELETE' }).then((r) => r.json()),
  drift: (out) => fetch(`/api/train/drift?export=${out}`).then((r) => r.json()),
};

function browserTrainer() {
  let worker = null, events = [];
  const listeners = new Set();
  const exportsDir = async () => (await (await ayaRoot()).getDirectoryHandle('data', { create: true })).getDirectoryHandle('exports', { create: true });
  return {
    kind: 'browser', label: 'This Browser',
    async start(input) {
      if (worker) throw new Error('a training run is going');
      const root = await ayaRoot();
      events = []; worker = new Worker(new URL('./train.worker.js', import.meta.url), { type: 'module' });
      worker.onmessage = ({ data }) => {
        events.push(data); for (const f of listeners) f(data);
        if (data.kind === 'done') { worker.terminate(); worker = null; }
      };
      worker.onerror = (e) => worker.onmessage({ data: { kind: 'done', ok: false, t: events.at(-1)?.t ?? 0, export: input.export, error: e.message } });
      worker.postMessage({ root, input });
    },
    follow(onEvent) {
      return new Promise((done) => {
        const hear = (e) => { onEvent(e); if (e.kind === 'done') { listeners.delete(hear); done(e); } };
        for (const e of events) hear(e);
        if (events.at(-1)?.kind !== 'done') listeners.add(hear);
      });
    },
    async cancel() { worker?.postMessage('cancel'); return { running: !!worker }; },
    async drift(out) {
      let record = null;
      try { record = JSON.parse(await (await (await (await exportsDir()).getFileHandle(`${out}.run.json`)).getFile()).text()); } catch {}
      return driftReport(out, record);
    },
  };
}

let current = null;
export const trainer = () => (current ??= DEV_SERVER ? devServerTrainer : browserTrainer());
