// Self and total time per frame name from a speedscope profile: node exports/codegen/prof.mjs prof.speedscope.json [filter]
import { readFileSync } from 'node:fs';
const p = JSON.parse(readFileSync(process.argv[2], 'utf8')), names = p.shared.frames.map((f) => f.name), filter = process.argv[3];
const self = new Map(), total = new Map(), callers = new Map(), byPart = new Map();
let all = 0;
for (const prof of p.profiles) {
  if (prof.type !== 'evented') continue;
  const stack = [];
  let last = prof.startValue;
  const tick = (t) => {
    const d = t - last; last = t;
    if (!stack.length) return;
    if (filter && !stack.some((f) => names[f].includes(filter))) return;
    all += d;
    const real = stack.filter((f) => !/^(CPU_TIME|UNMANAGED_CODE_TIME)$/.test(names[f])), top = names[real.at(-1)];
    const parent = names[real.at(-2)];
    if (process.env.CALLERS && top?.includes(process.env.CALLERS)) callers.set(parent, (callers.get(parent) ?? 0) + d);
    self.set(top, (self.get(top) ?? 0) + d);
    byPart.set(partOf(top), (byPart.get(partOf(top)) ?? 0) + d);
    for (const f of new Set(stack)) total.set(names[f], (total.get(names[f]) ?? 0) + d);
  };
  for (const e of prof.events) { tick(e.at); if (e.type === 'O') stack.push(e.frame); else stack.pop(); }
}
// (the code a frame is in: its name's namespace after '!', Aya.Js the value model, Aya.Gen the generated code)
function partOf(name = '') { const m = /!([A-Za-z]+\.[A-Za-z]+)/.exec(name); return m && m[1].startsWith('Aya.') ? m[1] : 'system'; }
const show = (m, title) => { console.log(`\n${title}`); for (const [k, v] of [...m].sort((a, b) => b[1] - a[1]).slice(0, 35)) console.log(`${(100 * v / all).toFixed(1).padStart(5)}%  ${k.slice(0, 150)}`); };
show(byPart, 'self by part'); show(self, 'self'); show(total, 'total'); if (process.env.CALLERS) show(callers, 'callers of ' + process.env.CALLERS);
