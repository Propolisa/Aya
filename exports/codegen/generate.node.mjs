// The runtime's modules generated as C# into a folder on disk: node exports/codegen/generate.node.mjs [outDir]. Each
// pass's fuzz cases (passes/*.fixture.js) go to <outDir>/passes, generated apart so the runtime does not carry them.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT } from './host.node.mjs';
import { generateFiles } from './project.mjs';
import { SOURCES } from './stale.mjs';

export const PASS_FIXTURES = readdirSync(resolve(ROOT, 'exports/codegen/passes')).filter((f) => f.endsWith('.fixture.js')).map((f) => `exports/codegen/passes/${f}`);

// every module from the entries as C# files in a folder, with generated.json saying which could not be made
export function generate(out, entries) {
  rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
  const report = [];
  for (const entry of entries) {
    const made = generateFiles(entry);
    for (const [cls, cs] of Object.entries(made.files)) writeFileSync(resolve(out, `${cls}.cs`), cs);
    report.push(...made.report);
  }
  writeFileSync(resolve(out, 'generated.json'), JSON.stringify(report, null, 1));
  writeFileSync(resolve(out, SOURCES), JSON.stringify(Object.fromEntries(report.map((r) => [r.module, r.hash])), null, 1));
  return report;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = resolve(process.argv[2] ?? resolve(ROOT, 'exports/codegen/gen')), t0 = performance.now();
  const report = [...generate(out, [undefined]), ...generate(resolve(out, 'passes'), PASS_FIXTURES)];
  console.log(`${report.filter((r) => r.generated).length}/${report.length} generated in ${(performance.now() - t0).toFixed(0)} ms`);
  for (const r of report.filter((r) => !r.generated)) console.log('FAIL', r.module, r.error);
}
