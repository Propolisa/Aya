// How much each node of a graph contributes now, 0 to 1, for the Node Editor to light it as the Character plays: a layer
// by how much it changed the pose this step (runtime.js effects, on a log scale), a node working out values while what
// it gives changes, a rule or state while its readout is on, a stage by its readout's level (the latent point's speed),
// a fold as the most active node inside it. Each level fades over FADE s once its cause stops, so a brief contribution
// still shows.
export const FADE = 0.4;
const LEAST = 0.002, MOST = 10;
const scale = (d) => (d > LEAST ? Math.min(1, Math.log(d / LEAST) / Math.log(MOST / LEAST)) : 0);
export const same = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.abs(a - b) < 1e-4 : JSON.stringify(a) === JSON.stringify(b));

// (what a node gives now that changed since the last readout, or a readout lit)
function nowOf(node, live, was, readout) {
  if (node.kind === 'layer' && !node.value) return scale(live.effects?.[node.runtimeKey] ?? 0);
  if (node.value) {
    const name = node.wire ?? node.label, outs = node.outputs.map((o) => `${name}.${o.id}`);
    return outs.some((k) => k in (live.values ?? {}) && !same(live.values[k], was?.values?.[k])) || outs.some((k) => live.fired?.includes(k)) ? 1 : 0;
  }
  return readout?.on ? 1 : node.kind === 'stage' ? readout?.level ?? 0 : 0;
}

// the levels of a graph's nodes from a readout and the one before (`was`), faded from `levels` over dt s
export function activityOf(graph, live, was, readouts, levels = new Map(), dt = 0, stageReadout = () => null) {
  if (!live) return new Map();
  const full = graph.full ?? graph, fade = Math.exp(-dt / FADE), out = new Map();
  // (a node folded away is read as the whole graph has it)
  const readoutOf = (node) => readouts.get(node.key) ?? (node.kind === 'stage' ? stageReadout(node, live) : null);
  for (const node of full.nodes.values()) out.set(node.key, Math.max(nowOf(node, live, was, readoutOf(node)), (levels.get(node.key) ?? 0) * fade));
  for (const node of graph.nodes.values()) if (node.kind === 'fold') out.set(node.key, Math.max(0, ...(node.members ?? []).map((k) => out.get(k) ?? 0), (levels.get(node.key) ?? 0) * fade));
  return out;
}
