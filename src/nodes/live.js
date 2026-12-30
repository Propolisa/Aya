// View > Live Values: what each socket carries while its Character plays, for the sockets whose value changed since the
// last readout, each faded over FADE s once it stops as nodes are (activity.js); a bus counts its values changing.
import { FADE, same } from './activity.js';

const SHOWN = 0.05;
// (the value a link's end reads: a value node's own, or the one a fold's or Group's socket is named for)
function sourceOf(full, end) {
  const own = full.nodes.get(end.node);
  if (own?.value && own.kind !== 'fold') return `${own.wire ?? own.label}.${end.socket}`;
  const at = end.socket.lastIndexOf('.'), node = full.nodes.get(end.socket.slice(0, at));
  return node?.value ? `${node.wire ?? node.label}.${end.socket.slice(at + 1)}` : null;
}
// a value in a few characters: a number to 2 places, a flag on or off, a vector its length, a list its count
export function liveText(v) {
  if (v === undefined) return 'fired';
  if (typeof v === 'boolean') return v ? 'on' : 'off';
  if (typeof v === 'number') return v.toFixed(2);
  if (Array.isArray(v)) return v.length <= 4 && v.every((x) => typeof x === 'number') ? `↗${Math.hypot(...v).toFixed(2)}` : `${v.length} items`;
  return typeof v === 'object' && v ? `${Object.keys(v).length} fields` : String(v);
}
// each socket lit, by `${node}|${side}|${socket}`: { level, text } or a bus's { level, count }, from a readout and the
// one before (`was`), faded from `levels` over dt s
export function liveSockets(graph, live, was, levels = new Map(), dt = 0) {
  if (!live) return new Map();
  const full = graph.full ?? graph, fade = Math.exp(-dt / FADE), out = new Map();
  const changed = (k) => (k in (live.values ?? {}) && !same(live.values[k], was?.values?.[k])) || !!live.fired?.includes(k);
  const put = (key, keys, bus) => {
    if (out.has(key)) return;
    const now = keys.filter(changed), last = levels.get(key), level = now.length ? 1 : (last?.level ?? 0) * fade;
    if (level < SHOWN) return;
    out.set(key, !now.length ? { ...last, level } : bus ? { level, count: now.length } : { level, text: liveText(live.fired?.includes(now[0]) ? undefined : live.values[now[0]]) });
  };
  for (const l of graph.links) {
    const keys = (l.bus ?? [l]).map((m) => sourceOf(full, m.from)).filter(Boolean);
    if (keys.length) for (const [end, side] of [[l.from, 'out'], [l.to, 'in']]) put(`${end.node}|${side}|${end.socket}`, keys, !!l.bus);
  }
  for (const n of graph.nodes.values()) if (n.value && n.kind !== 'fold') for (const o of n.outputs) put(`${n.key}|out|${o.id}`, [`${n.wire ?? n.label}.${o.id}`]);
  return out;
}
