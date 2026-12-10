// Walking a Babel AST: a node's children, and each node's parent

const isNode = (v) => v && typeof v.type === 'string';
// (keys starting with _ hold facts the passes attach, not children)
const isChildKey = (k) => k[0] !== '_' && k !== 'loc';

export function children(node) {
  const out = [];
  for (const k in node) {
    if (!isChildKey(k)) continue;
    const v = node[k];
    if (Array.isArray(v)) out.push(...v.filter(isNode));
    else if (isNode(v)) out.push(v);
  }
  return out;
}

// visit(node, parent) for every node under root, parents first; visit returns false to skip a node's children
export function walk(root, visit, parent = null) {
  if (visit(root, parent) === false) return;
  for (const c of children(root)) walk(c, visit, root);
}

export function parents(root) {
  const map = new Map();
  walk(root, (n, p) => { map.set(n, p); });
  return map;
}
