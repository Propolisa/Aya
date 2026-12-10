// Two revisions of a Character or a Group compared as the Node Editor draws them (graph.js): the nodes added, removed and
// changed, and the wires added and removed.
import { buildGraph, buildGroupGraph } from './graph.js';

const BUILD = { characters: buildGraph, groups: buildGroupGraph };
const graphOf = (collection, id, block, data) => BUILD[collection]?.(id, { ...data, [collection]: { ...data[collection], [id]: block } });
const wireOf = (l) => `${l.from.node}.${l.from.socket} > ${l.to.node}.${l.to.socket}`;
const faceOf = (n) => JSON.stringify([n.label, n.muted, n.layerKind ?? n.kind, n.group, n.pick, n.rules?.map((r) => [r.id, r.on])]);
const labels = (graph, keys) => keys.map((k) => graph.nodes.get(k).label);

// { nodes: { added, removed, changed }, wires: { added, removed } } by label and wire; null for a kind with no graph
export function graphChanges(collection, id, before, after, data) {
  const a = before && graphOf(collection, id, before, data), b = after && graphOf(collection, id, after, data);
  if (!a || !b) return null;
  const was = [...a.nodes.keys()], now = [...b.nodes.keys()], wiresA = a.links.map(wireOf), wiresB = new Set(b.links.map(wireOf));
  return {
    nodes: { added: labels(b, now.filter((k) => !a.nodes.has(k))), removed: labels(a, was.filter((k) => !b.nodes.has(k))),
      changed: labels(b, now.filter((k) => a.nodes.has(k) && faceOf(a.nodes.get(k)) !== faceOf(b.nodes.get(k)))) },
    wires: { added: [...wiresB].filter((w) => !wiresA.includes(w)), removed: wiresA.filter((w) => !wiresB.has(w)) },
  };
}
