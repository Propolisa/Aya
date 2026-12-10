// The runtime generated as C# in the browser, off the page's thread (generate-worker.browser.js), from the sources bundled with
// the app (bundle.node.mjs): { files: class name -> C#, report }. progress(done, total, module) as it goes.
import { BUNDLE } from './bundle.js';

let sources = null;
const bundle = () => (sources ??= fetch(new URL(BUNDLE, document.baseURI)).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`no generator sources at ${BUNDLE}`)))));

// scripts: a project's scripts with a source, [package, id, source] (scripts.js scriptsOf)
export async function generateRuntime(scripts, progress = () => {}) {
  const worker = new Worker(new URL('./generate-worker.browser.js', import.meta.url), { type: 'module' });
  try {
    worker.postMessage({ sources: await bundle(), scripts });
    return await new Promise((done, fail) => {
      worker.onmessage = ({ data }) => (data.progress ? progress(...data.progress) : data.error ? fail(new Error(data.error)) : done(data));
      worker.onerror = (e) => fail(new Error(e.message));
    });
  } finally { worker.terminate(); }
}
