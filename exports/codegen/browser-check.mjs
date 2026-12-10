// The generator run in a real browser's worker (generate.browser.js) against Node's, as an export runs it (no #line):
// node exports/codegen/browser-check.mjs [base URL, the test server by default]. Exit 1 when any file differs.
import './host.node.mjs';
import { generateFiles } from './project.mjs';
import { packageScripts } from './scripts.node.mjs';
import { realBrowser } from '../../scripts/browser.mjs';

const base = process.argv[2] ?? 'http://localhost:5520', scripts = packageScripts(), node = generateFiles(undefined, { lines: false }).files;
const { browser, page } = await realBrowser({ headless: true });
try {
  await page.goto(`${base}/docs.html`);
  const out = await page.evaluate(async (scripts) => {
    const { generateRuntime } = await import('/exports/codegen/generate.browser.js');
    const t = performance.now(), { files, report } = await generateRuntime(scripts);
    return { files, failed: report.filter((r) => !r.generated).map((r) => r.module), ms: Math.round(performance.now() - t) };
  }, scripts);
  const differ = Object.keys(node).filter((n) => node[n] !== out.files[n]);
  console.log(`browser: ${Object.keys(out.files).length} files in ${out.ms} ms, ${out.failed.length} not generated, ${differ.length} differ from Node's ${differ.slice(0, 5).join(' ')}`);
  process.exitCode = differ.length || out.failed.length ? 1 : 0;
} finally { await browser.close(); }
