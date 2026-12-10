// A workspace's layout: a binary tree of splits whose leaves are areas, and the areas by id. Pure functions, so the
// screen, its commands and the tests share them. A split's `size` is its first child's share in percent; `row` puts its
// children side by side, `column` stacks them.
import { z } from 'zod';

const Region = z.object({ shown: z.boolean(), size: z.number().positive().optional(), category: z.string().optional() });
const Space = z.record(z.string(), Region);
// (settings: an editor's own for this area, by editor, as the 3D Viewport's what it shows)
const Area = z.object({ editor: z.string(), spaces: z.record(z.string(), Space).default({}), settings: z.record(z.string(), z.record(z.string(), z.unknown())).default({}) });
const Node = z.lazy(() => z.union([
  z.object({ area: z.string() }),
  z.object({ dir: z.enum(['row', 'column']), size: z.number().min(1).max(99), children: z.tuple([Node, Node]) }),
]));
const Layout = z.object({ tree: Node, areas: z.record(z.string(), Area), maximized: z.object({ area: z.string(), full: z.boolean() }).nullable().default(null) });
export const Saved = z.object({ workspace: z.string().nullable().catch(null), layouts: z.record(z.string(), z.unknown()).catch({}), defaults: z.record(z.string(), z.string()).catch({}) });

export const isLeaf = (node) => 'area' in node;
export const leaves = (node) => (isLeaf(node) ? [node.area] : node.children.flatMap(leaves));
const mapNode = (node, fn) => fn(node) ?? (isLeaf(node) ? node : { ...node, children: node.children.map((c) => mapNode(c, fn)) });

// The split whose children are exactly these two areas, if any: the only areas that share a whole edge.
export const siblings = (node, a, b) => !isLeaf(node) && ([a, b].every((id) => node.children.some((c) => c.area === id))
  || node.children.some((c) => siblings(c, a, b)));

// The area `id` split in two: it keeps the left or top part and `added` takes the rest.
export const splitArea = (tree, id, added, direction, factor) => mapNode(tree, (n) => n.area === id
  ? { dir: direction === 'vertical' ? 'row' : 'column', size: clamp(factor * 100), children: [{ area: id }, { area: added }] } : null);

// The area `id` gone, its sibling taking the whole split.
export const removeArea = (tree, id) => mapNode(tree, (n) => (!isLeaf(n) && n.children.some((c) => c.area === id) ? n.children.find((c) => c.area !== id) : null));

// The area `id` folded to its header, or back to the height it had: the nearest split that stacks it gives its part all
// it can to the other (each pane keeps at least a header) and keeps the size to restore
const holds = (node, id) => leaves(node).includes(id);
export function collapseToggle(tree, id) {
  const stack = (node) => {
    if (isLeaf(node)) return null;
    const i = node.children.findIndex((c) => holds(c, id)), inner = stack(node.children[i]);
    if (inner || node.dir !== 'column') return inner && { ...node, children: node.children.map((c, k) => (k === i ? inner : c)) };
    if (node.collapsed?.child === i) { const { collapsed, ...open } = node; return { ...open, size: collapsed.size }; }
    return { ...node, size: i === 0 ? 0 : 100, collapsed: { child: i, size: node.size } };
  };
  return stack(tree) ?? tree;
}

export const swapAreas = (tree, a, b) => mapNode(tree, (n) => (n.area === a ? { area: b } : n.area === b ? { area: a } : null));

const clamp = (percent) => Math.min(95, Math.max(5, percent));

// A layout from a workspace's definition, whose leaves are { editor, toolbar?, sidebar?, footer? } (a region's shown
// state or { shown, size }), with areas numbered area1, area2...
export function instantiate(definition, regionsOf) {
  const areas = {};
  const build = (node) => {
    if (!node.children) {
      const id = `area${Object.keys(areas).length + 1}`, { editor, settings, ...overrides } = node, regions = regionsOf(editor);
      for (const [r, v] of Object.entries(overrides)) if (regions[r]) Object.assign(regions[r], typeof v === 'object' ? v : { shown: v });
      areas[id] = { editor, spaces: { [editor]: regions }, settings: settings ? { [editor]: settings } : {} };
      return { area: id };
    }
    return { dir: node.dir, size: node.size ?? 50, children: node.children.map(build) };
  };
  return { tree: build(definition), areas, maximized: null };
}

export const newAreaId = (areas) => { let n = 1; while (`area${n}` in areas) n++; return `area${n}`; };

// A saved layout as it was, or null when it no longer holds together (then the workspace's default is used); editors
// renamed since ({ old: new }) are shown by their new names.
export function repair(value, renamed = {}) {
  const parsed = Layout.safeParse(value);
  if (!parsed.success) return null;
  const { tree, areas, maximized } = parsed.data, ids = leaves(tree);
  if (new Set(ids).size !== ids.length || ids.some((id) => !areas[id])) return null;
  for (const id of Object.keys(areas)) if (!ids.includes(id)) delete areas[id];
  for (const area of Object.values(areas)) {
    area.editor = renamed[area.editor] ?? area.editor;
    for (const kept of ['spaces', 'settings']) area[kept] = Object.fromEntries(Object.entries(area[kept]).map(([e, s]) => [renamed[e] ?? e, s]));
  }
  return { tree, areas, maximized: maximized && areas[maximized.area] ? maximized : null };
}
