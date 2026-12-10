// Runs the cases whose id contains a text through C#, printing C# and Node results: node fuzz/one.mjs <text>
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const CG = new URL('../', import.meta.url), want = process.argv[2];
const { cases } = JSON.parse(readFileSync(new URL('cases.json', CG), 'utf8')), some = cases.filter((c) => c.id.includes(want)).slice(0, 3);
writeFileSync(new URL('one-cases.json', CG), JSON.stringify({ cases: some }));
execFileSync(new URL('test/bin/Release/net8.0/Aya.Codegen.Test.exe', CG).pathname.slice(1), [new URL('one-cases.json', CG).pathname.slice(1), new URL('one-results.json', CG).pathname.slice(1)], { stdio: 'inherit' });
const res = JSON.parse(readFileSync(new URL('one-results.json', CG), 'utf8'));
for (const [i, c] of some.entries()) console.log(c.id, '\n node:', JSON.stringify(c.expect ?? c.nodeError)?.slice(0, 600), '\n c#:  ', JSON.stringify(res[i].error ?? res[i].result)?.slice(0, 1500));
