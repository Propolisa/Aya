// The Node Editors in the page: each one's element, 2D view, graph and boxes by its area, and what a modal drag shows
// while it runs (a link drawn, nodes moved, a new node placed, the link it would go into, why a link is refused).
import { reactive } from 'vue';
import { linkGeometries } from './layout.js';

export const shown = new Map();
export const drag = reactive({ area: null, link: null, grab: null, ghost: null, insert: null });

export const editorAt = (el) => shown.get(el?.closest?.('[data-node-editor]')?.dataset.nodeEditor);
// a point of the page in an editor's graph, px
export function toGraph(ed, x, y) {
  const r = ed.el.getBoundingClientRect();
  return [(x - r.left - ed.view.x) / ed.view.zoom, (y - r.top - ed.view.y) / ed.view.zoom];
}

// the layer-chain link of a part nearest a point of the graph, within reach, leaving out a node's own links
export function linkNear(ed, [x, y], part, except, reach = 12) {
  const graph = ed.graph(), boxes = ed.boxes();
  let best = null, least = reach / ed.view.zoom;
  const geos = linkGeometries(graph, boxes);
  for (const [i, link] of graph.links.entries()) {
    if (link.part !== part || link.from.node === except || link.to.node === except) continue;
    for (const [px, py] of geos[i].points) { const d = Math.hypot(px - x, py - y); if (d < least) { least = d; best = link; } }
  }
  return best;
}

// the socket element nearest a point of the page, within reach, of a side
export function socketNear(ed, x, y, side, reach = 22) {
  let best = null, least = reach;
  for (const el of ed.el.querySelectorAll(`[data-socket*="|${side}|"]`)) {
    const r = el.getBoundingClientRect(), d = Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    if (d < least) { least = d; best = el; }
  }
  return best;
}
// a socket element's node key, side and socket id
export const socketOf = (el) => { const [node, side, socket] = el.dataset.socket.split('|'); return { node, side, socket }; };
