// The generator in a Web Worker: the bundled sources with a project's scripts over them (host.browser.js) generated as
// C#. Asked { sources, scripts: [package, id, source] }, it posts { progress: [done, total, module] } as it goes, then
// { files, report } (project.mjs generateFiles) or { error }.
import { useSources } from './host.browser.js';
import { generateFiles } from './project.mjs';
import { scriptModules } from './scripts.js';

onmessage = ({ data: { sources, scripts } }) => {
  try {
    useSources({ ...sources, ...scriptModules(scripts) });
    postMessage(generateFiles(undefined, { lines: false, progress: (...progress) => postMessage({ progress }) }));
  } catch (e) { postMessage({ error: String(e.stack ?? e) }); }
};
