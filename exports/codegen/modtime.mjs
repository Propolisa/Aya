// Self time per source module in a scenario, Node (cpuprofile) against the generated C# (speedscope): node modtime.mjs <cpuprofile> <speedscope> <frames>
import { readFileSync } from 'node:fs';
const [cpu, ss, frames] = process.argv.slice(2), node = new Map(), cs = new Map();
const add = (m, k, v) => m.set(k, (m.get(k) ?? 0) + v);
const p = JSON.parse(readFileSync(cpu, 'utf8')), byId = new Map(p.nodes.map((n) => [n.id, n]));
const inPlay = new Set();
const mark = (n, on) => { on ||= n.callFrame.functionName === 'play' && n.callFrame.url.includes('equivalence/scenario'); if (on) inPlay.add(n.id); for (const c of n.children ?? []) mark(byId.get(c), on); };
mark(p.nodes[0], false);
p.samples.forEach((id, i) => { if (!inPlay.has(id)) return; const u = byId.get(id).callFrame.url.match(/(src|exports)\/[^?]*\.js/)?.[0] ?? (byId.get(id).callFrame.url.includes('zod') ? 'zod' : 'builtins/gc'); add(node, u, p.timeDeltas[i] / 1000); });
const s = JSON.parse(readFileSync(ss, 'utf8')), names = s.shared.frames.map((f) => f.name);
const modOf = (n) => { const c = n.match(/Aya\.Gen\.M_(\w+?)(\+|\.)/)?.[1]; return c ? (c.startsWith('nm_') ? 'zod' : (c.startsWith('exports_') ? c.replace(/^exports_/, 'exports/') : 'src/' + c).replace(/_/g, '/') + '.js') : 'support (R, B, G, GC)'; };
for (const prof of s.profiles) {
  const stack = []; let last = prof.startValue;
  for (const e of prof.events) {
    const real = stack.filter((f) => !/^(CPU_TIME|UNMANAGED_CODE_TIME)$/.test(names[f]));
    if (real.some((f) => names[f].includes('M_exports_equivalence_scenario.play'))) add(cs, modOf(names[real.at(-1)]), e.at - last);
    last = e.at; if (e.type === 'O') stack.push(e.frame); else stack.pop();
  }
}
const nAll = [...node.values()].reduce((a, b) => a + b, 0), cAll = [...cs.values()].reduce((a, b) => a + b, 0);
const keys = [...new Set([...node.keys(), ...cs.keys()])].sort((a, b) => (cs.get(b) ?? 0) - (cs.get(a) ?? 0));
console.log(`share of play() self time: node ${nAll.toFixed(0)} ms, C# ${cAll.toFixed(0)} ms`);
for (const k of keys.slice(0, 25)) console.log(`${(100 * (node.get(k) ?? 0) / nAll).toFixed(1).padStart(5)}% node ${(100 * (cs.get(k) ?? 0) / cAll).toFixed(1).padStart(5)}% C#  ${k}`);
