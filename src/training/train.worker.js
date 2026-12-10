// Training in a browser: the pipeline (pipeline/pipeline.js) run in this worker over the Aya folder (host.browser.js), its
// training events posted as they come, a run always ending with a done event. { root, input } starts a run; 'cancel'
// stops it, keeping what finished.
import { useBrowserHost } from './host.browser.js';

const controller = new AbortController();
addEventListener('message', async ({ data }) => {
  if (data === 'cancel') { controller.abort(); return; }
  const { export: out = 'fast', sets, model = true } = data.input, t0 = Date.now();
  let ended = false;
  const emit = (event) => { ended ||= event.kind === 'done'; postMessage(event); };
  try {
    useBrowserHost(data.root);
    const { train } = await import('./pipeline/pipeline.js');
    await train({ out, sets, model, emit, signal: controller.signal });
  } catch (e) {
    if (!ended) emit({ kind: 'done', t: Date.now() - t0, ok: false, ms: Date.now() - t0, export: out, error: e.message, cancelled: controller.signal.aborted });
  }
});
