// A package's own names as a game uses them (character.json, package.js characterData): the Input Actions its maps
// bind, the inputs its layers read by a free name (an Intent's inputs, typed by the socket that reads each; a node's
// output, Node.socket, is the graph's own), the Clips it plays by name, the outputs its nodes raise as Events, its styles, rules and the HUD labels
// its Scripts show. Each { id, describe, type? }.
const SKIP = new Set(['clip', 'clips']);

// every layer list in the data: the Character's, its rules', its Clips'
const layersOf = (d) => [d.character.layers ?? [], ...Object.values(d.rules ?? {}).map((r) => r.layers ?? []), ...Object.values(d.clips ?? {}).map((c) => c.layers ?? [])].flat();
const socketsOf = (d, layer) => (layer.kind === 'clip' ? d.clips?.[layer.settings?.clip]?.inputs : d.scripts?.[layer.kind]?.interface?.inputs) ?? [];
const sources = (d) => Object.values(d.scripts ?? {}).map((s) => Object.values(s.sources ?? {}).join('\n')).join('\n');
const literals = (text, fn) => [...text.matchAll(new RegExp(`\\b${fn}\\(\\s*(['"])([^'"]+)\\1`, 'g'))].map((m) => m[2]);
const unique = (list) => [...new Map(list.map((n) => [n.id, n])).values()].sort((a, b) => a.id.localeCompare(b.id));

function inputs(d) {
  const found = [];
  for (const layer of layersOf(d)) for (const [socket, wire] of Object.entries(layer.settings?.inputs ?? {})) {
    if (!wire?.input || wire.input.includes('.') || SKIP.has(socket)) continue;
    const s = socketsOf(d, layer).find((x) => x.name === socket);
    found.push({ id: wire.input, type: s?.type ?? 'number', describe: s?.description ?? '' });
  }
  return unique(found.filter((n) => n.type === 'number' || n.type === 'point'));
}

function outputs(d) {
  const events = [...Object.values(d.clips ?? {}).flatMap((c) => c.outputs ?? []), ...Object.values(d.scripts ?? {}).flatMap((s) => s.interface?.outputs ?? [])]
    .filter((o) => o.type === 'event').map((o) => ({ id: o.name, describe: o.description ?? '' }));
  const looses = Object.values(d.clips ?? {}).map((c) => c.time?.looses).filter(Boolean).map((id) => ({ id, describe: '' }));
  return unique([...events, ...looses, ...literals(sources(d), 'emit').map((id) => ({ id, describe: '' }))]);
}

function actions(d) {
  const bound = Object.values(d.inputmaps ?? {}).flatMap((m) => JSON.stringify(m).match(/"action":"[^"]+"/g) ?? []).map((m) => m.slice(10, -1));
  return unique([...bound, ...Object.keys(d.inputactions ?? {})].map((id) => ({ id, describe: d.inputactions?.[id]?.describe ?? '' })));
}

export const packageNames = (d) => ({
  actions: actions(d),
  inputs: inputs(d),
  outputs: outputs(d),
  styles: unique(Object.entries(d.styles ?? {}).map(([id, s]) => ({ id, describe: s.describe ?? '' }))),
  rules: unique(Object.entries(d.rules ?? {}).map(([id, r]) => ({ id, describe: r.describe ?? r.label ?? '' }))),
  clips: unique(Object.entries(d.clips ?? {}).map(([id, c]) => ({ id, describe: (c.tags ?? []).join(', ') }))),
  hud: unique(literals(sources(d), 'hud').map((id) => ({ id, describe: '' }))),
});
