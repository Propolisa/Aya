// Causality inside a State Machine, as one pulse travelling left to right per event: a condition that turns true or
// false pulses the parameter it reads, then the wire's names at both ends, then its row; a transition taken pulses each
// of its conditions so, then its node, then the wire into the state it enters, then the group it is in. Each step STEP ms after the one before.
import { wireKey } from './graph.js';

export const STEP = 110;
// what pulses between two readouts of a graph's nodes ({ key: readout }): each element's key and its step
export function causes(graph, was, now) {
  const steps = new Map(), mark = (key, step) => steps.has(key) || steps.set(key, step);
  const chain = (n, j) => {
    const id = `when:${j}`, wire = graph.links.find((l) => l.to.node === n.key && l.to.socket === id);
    mark(`parameters|${n.conditions[j].if}`, 0); if (wire) mark(wireKey(wire), 1); mark(`${n.key}|${id}`, 2);
  };
  for (const n of graph.nodes.values()) {
    const a = was.get(n.key), b = now.get(n.key); if (!a || !b) continue;
    // (a group lights after the wire into it, as a state inside is entered)
    if (n.kind === 'stategroup' && b.flash && !a.flash) mark(n.key, 5);
    if (n.kind !== 'transition') continue;
    const taken = b.flash && !a.flash, flips = (j) => !!a.rows?.[`when:${j}`]?.on !== !!b.rows?.[`when:${j}`]?.on;
    n.conditions.forEach((_, j) => (taken || flips(j)) && chain(n, j));
    if (!taken) continue;
    mark(n.key, 3);
    const into = graph.links.find((l) => l.from.node === n.key);
    if (into) mark(wireKey(into), 4);
  }
  return steps;
}
