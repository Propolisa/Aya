// The Node Editor's layout, px. A node shows its title and its linked sockets; selected or shown whole (Ctrl H), its rows
// as Blender lays them out: its outputs, its own fields, its inputs and its live readout, a socket both taken and given on
// one row (as Blender's Bake node pairs them); a collapsed node (H) is its header alone, its sockets on its ends. A
// Character's graph reads along one spine that never wraps, framed by role: Inputs on the left, Behaviours, the Pipeline,
// its Finishing pose layers, and above them the Gameplay nodes that work out values. A node moved by hand keeps its place
// (ui.nodes) until the graph is arranged again.
import { parsePath } from '../core/paths.js';

// (px between sockets on a header)
export const ROW = 22, PREVIEW = 52, HEADER = 26, SUBTITLE = 14, PAD = 6, MULTI_GAP = 9, SPREAD = 6;
// (between nodes in a lane, in a column, between sections and lanes; the editor a layout fits)
const COMPACT = 120, GAP = 40, STACK = 12, COLUMN = 64, LANE = 48, VIEW = [1400, 800], NEARLY = 0.95;
const WIDTH = { fold: 190, build: 210, model: 150, intent: 120, stage: 170, layer: 170, rule: 190, behaviour: 210, gait: 210, output: 130, driver: 190, groupin: 130, groupout: 130, body: 170, retarget: 130, skin: 130, geometry: 170, character: 130, action: 130, parameters: 170, entry: 110, any: 110, alias: 130, state: 190, transition: 170, stategroup: 190, up: 110 };
// (a build stage is its header alone, its method in it)
const FIELDS = { stage: ['method'], model: ['pipeline', 'detail'], layer: ['weight', 'blend', 'mask'], rule: ['situation', 'action', 'input'], gait: ['text Start, Stop, Turn'], driver: ['expr', 'smooth'] };
const LIVE = new Set(['model', 'body', 'intent', 'stage', 'layer', 'rule', 'gait', 'output', 'driver', 'state', 'transition', 'stategroup']);
// (kinds whose outputs sit on their header, as a list's do)
const ON_HEADER = new Set(['behaviour', 'gait']);

// each node's frame by its role, from its kind
export const SECTIONS = [
  { label: 'Inputs', describe: 'What the motion starts from: the actions and the view, what is asked, the model the pipeline\'s build stages made, and the drivers', has: (n) => ['intent', 'character', 'action', 'model', 'build', 'driver'].includes(n.kind) || (n.value && n.role === 'input') },
  { label: 'Behaviours', describe: 'The rules it follows by the behaviour they come from, first match first, the gait\'s own last; Tab enters one to edit its rules as nodes', has: (n) => n.kind === 'behaviour' || n.kind === 'gait' || n.key === 'behaviours' },
  { label: 'Pipeline', describe: 'Each frame the latent point travels and makes coefficients; parkour matches the rules to the world ahead, the warp fits the first that matches and select picks the one that plays; the transition makes a pose, and the body is grounded and carried', has: (n) => (n.kind === 'stage' && n.stage !== 'balance') || (n.kind === 'layer' && n.part === 'coefficients') || n.key === 'pipeline' },
  { label: 'Finishing', describe: 'The pose layers in the order they apply, then balance, what the runtime answers each frame and the Body it is drawn as', has: (n) => (n.kind === 'layer' && n.part === 'pose' && !n.value) || n.stage === 'balance' || n.kind === 'output' || n.kind === 'body' || n.key === 'finishing' },
  { label: 'Gameplay', describe: 'Nodes that work out values each frame, as an aim, a charge or a score, for the layers and each other; Ctrl J frames some under a name of their own', has: (n) => n.value && n.role !== 'input' },
];
const INPUTS = ['layer', 'action', 'intent', 'character', 'model', 'build', 'driver'];

// the sockets drawn on a node's header: a collapsed node's all, a list's outputs
export const headerSockets = (node) => [...(node.hidden ? node.inputs.map((socket) => ({ socket, side: 'in' })) : []),
  ...(node.hidden || ON_HEADER.has(node.kind) ? node.outputs.map((socket) => ({ socket, side: 'out' })) : [])];

export function rowsOf(node, graph) {
  if (node.hidden) return [];
  const links = (end, s) => graph.links.filter((l) => l[end].node === node.key && l[end].socket === s.id).length;
  const shown = (s, ...ends) => node.open || ends.some((end) => links(end, s)), whole = (list) => (node.open ? list : []);
  const paired = (s) => !s.multi && node.inputs.some((i) => i.id === s.id) && node.outputs.some((o) => o.id === s.id);
  const sockets = (list, side, end) => list.filter((s) => !paired(s) && shown(s, end))
    .map((socket) => ({ socket, side, h: socket.multi ? Math.max(ROW, MULTI_GAP * (links('to', socket) + 1) + 4) : ROW }));
  const fields = whole([...(FIELDS[node.kind] ?? []), ...(node.layerKind === 'group' ? ['group'] : []), ...(node.layers ?? []).map((_, i) => `layer ${i}`)]);
  return [...(node.subtitle ? [{ subtitle: node.subtitle, h: SUBTITLE }] : []), ...node.outputs.filter((s) => paired(s) && shown(s, 'from', 'to')).map((socket) => ({ socket, side: 'both', h: ROW })),
    ...(ON_HEADER.has(node.kind) ? [] : sockets(node.outputs, 'out', 'from')), ...fields.map((field) => ({ field, h: ROW })),
    ...whole(node.rules ?? []).map((rule) => ({ rule, h: ROW })), ...sockets(node.inputs, 'in', 'to'), ...(node.previews?.length ? [{ preview: true, h: PREVIEW }] : []), ...(node.items ?? []).map((item) => ({ item, h: ROW })), ...whole(LIVE.has(node.kind) ? [{ readout: true, h: ROW }] : [])];
}
// the datablocks a node's data lives in other than the graph's own, each [collection, id]: a fold's, its nodes'
export const homeOf = (path) => path && parsePath(path).slice(0, 2);
export function homesOf(graph, node) {
  const own = String(homeOf((graph.full ?? graph).path)), homes = node.homes ?? [homeOf(node.path)];
  return [...new Map(homes.filter((h) => h && String(h) !== own).map((h) => [String(h), h])).values()];
}
// (a header as wide as its icon, name, where it lives and its buttons need, up to WIDEST; past that its name is drawn
// smaller, down to half size, then cut short)
const CHAR = 6.3, BUTTON = 18, HOME = 30, WIDEST = 260;
const besideName = (node, graph) => 36 + homesOf(graph, node).length * HOME + [node.enter, node.watch, node.kind === 'layer'].filter(Boolean).length * BUTTON;
const nameWidth = (node) => (node.label?.length || 1) * CHAR;
export const nameScale = (node, graph, w) => Math.max(0.5, Math.min(1, (w - besideName(node, graph)) / nameWidth(node)));
export function sizeOf(node, graph) {
  const rows = rowsOf(node, graph), w = Math.max(node.open ? WIDTH[node.kind] : Math.min(COMPACT, WIDTH[node.kind]), Math.min(WIDEST, Math.ceil(besideName(node, graph) + nameWidth(node))));
  return [w, node.hidden ? HEADER : HEADER + (rows.length ? rows.reduce((h, r) => h + r.h, 0) + PAD : 0)];
}

// a socket's point on its node's box: inputs on the left, outputs on the right; a multi-input's links stacked by slot
export function socketPoint(graph, box, node, side, id, slot = 0) {
  const onHeader = headerSockets(node).filter((s) => s.side === side), at = onHeader.findIndex((s) => s.socket.id === id);
  const x = side === 'in' ? box.x : box.x + box.w;
  if (at >= 0) return [x, box.y + HEADER / 2 + (at - (onHeader.length - 1) / 2) * SPREAD];
  let y = box.y + HEADER;
  for (const row of rowsOf(node, graph)) {
    if (row.socket?.id === id && (row.side === side || row.side === 'both')) return [x, row.socket.multi ? y + 2 + MULTI_GAP * (slot + 0.5) + 2 : y + row.h / 2];
    y += row.h;
  }
  return null;
}

// ---- where each node goes: { x, y, w, h } by its key; `placed`, nodes moved by hand where they were moved to, the
// others of their column making room for them
export function layout(graph, { placed = true } = {}) {
  const size = (key) => sizeOf(graph.nodes.get(key), graph), places = placed ? graph.character.ui?.nodes ?? {} : {};
  const fixed = new Map([...graph.nodes.keys()].flatMap((k) => { const p = places[(graph.prefix ?? '') + k]; return p ? [[k, { x: p[0], y: p[1], w: size(k)[0], h: size(k)[1] }]] : []; }));
  const boxes = new Map([...fixed].map(([k, b]) => [k, { ...b }]));
  const put = (key, x, y) => { const [w, h] = size(key); boxes.set(key, { x, y, w, h }); return y + h; };
  const lanes = lanesOf(graph), pills = (side) => Map.groupBy(graph.links.filter((l) => stubbed(lanes, l)), (l) => l[side].node);
  // (between two nodes top aligned: room for the wider pill, or for both where a pill of each meets at one height)
  const height = (l, side) => socketPoint(graph, { x: 0, y: 0, w: 0 }, graph.nodes.get(l[side].node), side === 'from' ? 'out' : 'in', l[side].socket, l.slot)?.[1];
  const [out, into] = [pills('from'), pills('to')], ends = (by, k) => (by.get(k) ?? []).map((l) => [pillWidth(graph, l), height(l, by === out ? 'from' : 'to')]);
  const gap = (a, b) => { const left = a ? ends(out, a) : [], right = ends(into, b);
    return STACK + Math.max(GAP - STACK, ...[...left, ...right].map(([w]) => w), ...left.flatMap(([w, y]) => right.filter(([, v]) => Math.abs(y - v) < ROW).map(([v]) => w + v))); };
  (graph.machine ? arrangeMachine : graph.list ? arrangeList : graph.row ? arrangeChain : arrangeCharacter)({ graph, boxes, put, size, fixed, lanes, gap });
  for (const [k, b] of fixed) boxes.set(k, b);
  return boxes;
}

const widest = (keys, size) => Math.max(0, ...keys.map((k) => size(k)[0]));
const tallest = (keys, size) => Math.max(0, ...keys.map((k) => size(k)[1]));
const stackHeight = (keys, size) => Math.max(0, keys.reduce((h, k) => h + size(k)[1] + STACK, 0) - STACK);
// keys left to right from (x, y), top aligned, room left between them for their stubs; the x after the last
const row = (keys, x, y, { put, size, gap }) => keys.reduce((at, k, i) => { const left = at + (i ? gap(keys[i - 1], k) - GAP : 0); put(k, left, y); return left + size(k)[0] + GAP; }, x);
// keys one under another from (x, y), round the nodes placed by hand; the y under the last
function stack(keys, x, y, { put, size, fixed }) {
  const clear = (top, [w, h]) => { const hit = [...fixed.values()].find((b) => b.x < x + w && b.x + b.w > x && b.y < top + h + STACK && b.y + b.h + STACK > top); return hit ? clear(hit.y + hit.h + STACK, [w, h]) : top; };
  return keys.filter((k) => !fixed.has(k)).reduce((at, k) => put(k, x, clear(at, size(k))) + STACK, y) - STACK;
}
// keys, in their order, into the fewest columns no taller than TALL, each into the shortest, masonry-wise: { columns,
// height, width } (one column when they fit)
const TALL = 640;
function packed(keys, size, tall = TALL) {
  const count = Math.max(1, Math.ceil(stackHeight(keys, size) / tall)), columns = Array.from({ length: count }, () => []), heights = Array(count).fill(0);
  for (const k of keys) { const c = heights.indexOf(Math.min(...heights)); columns[c].push(k); heights[c] += size(k)[1] + STACK; }
  return { columns, height: Math.max(0, ...heights) - STACK, width: widest(keys, size) + GAP, span: count * (widest(keys, size) + GAP) - GAP };
}
// keys stacked from x, y, packed into columns rightward when taller than tall
function stackPacked(keys, x, y, layout, tall = TALL) {
  const { columns, width } = packed(keys, layout.size, tall);
  columns.forEach((column, i) => stack(column, x + i * width, y, layout));
}
// keys one under another as stack does, but a column taller than TALL packed into several of varied height, so it stays
// compact: each node in the order of the heights of the nodes it feeds (their barycentre, as layered layouts order a
// column), level with what it feeds; the columns grow leftward from x, toward them
function masonry(keys, x, y, layout) {
  const { graph, boxes, size, fixed } = layout, free = keys.filter((k) => !fixed.has(k));
  if (stackHeight(free, size) <= TALL) return stack(keys, x, y, layout);
  const fed = (k) => graph.links.filter((l) => l.from.node === k && boxes.has(l.to.node)).map((l) => boxes.get(l.to.node)).map((b) => b.y + b.h / 2);
  const at = new Map(free.map((k) => { const ys = fed(k); return [k, ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : Infinity]; }));
  const order = [...free].sort((a, b) => at.get(a) - at.get(b)), { height, span, width } = packed(order, size), known = [...at.values()].filter(Number.isFinite);
  const top = known.length ? known.reduce((a, b) => a + b, 0) / known.length - height / 2 : y;
  stackPacked(order, x + width - GAP - span, top, layout);
}
// of 1 to n, the least count whose layout ([w, h]) shows about as large in the editor as the best does
function fittest(n, measure) {
  const zooms = Array.from({ length: Math.max(1, n) }, (_, i) => { const [w, h] = measure(i + 1); return Math.min(1, VIEW[0] / w, VIEW[1] / h); });
  return zooms.findIndex((z) => z >= NEARLY * Math.max(...zooms)) + 1;
}

// a Character's graph: one spine at y 0, the pipeline's stages and coefficient layers, then its pose layers, balance and
// the output, in the order they run; the inputs in a column on the left, the actions and view above Intent; under the
// spine the behaviours and the moves they feed; the value nodes in a band above, in rows by what they take, and each
// frame of them a lane above that
function arrangeCharacter(layout) {
  const { graph, size, lanes } = layout, has = (k) => graph.nodes.has(k), framed = new Set(lanes.flat());
  const all = [...graph.nodes.values()].filter((n) => !framed.has(n.key)), of = (f) => all.filter(f).map((n) => n.key);
  const [inputs, lists, , , values] = SECTIONS.map((s) => of(s.has));
  const slot = (k) => graph.links.find((l) => l.from.node === k && l.to.node === 'stage:warp')?.slot ?? Infinity;
  inputs.sort((a, b) => INPUTS.indexOf(graph.nodes.get(a).kind) - INPUTS.indexOf(graph.nodes.get(b).kind));
  lists.sort((a, b) => slot(a) - slot(b));
  const moves = ['stage:parkour', 'stage:warp', 'stage:select'].filter(has), layers = (part) => of((n) => n.kind === 'layer' && n.part === part && !n.value);
  const head = ['input', 'pipeline', 'stage:travel', 'stage:synthesis', ...layers('coefficients'), 'stage:transition', 'stage:ground', 'stage:flight'].filter(has);
  // (a Slot folded with its Skillsets where it runs among the pose layers, after Finishing while that is folded)
  const index = (k) => graph.nodes.get(k).index ?? Infinity, slots = of((n) => n.kind === 'fold' && n.slot);
  const tail = [...(has('finishing') ? ['finishing', ...slots] : [...layers('pose'), ...slots].sort((a, b) => index(a) - index(b))), 'stage:balance', 'output', 'body'].filter(has);
  const listsX = widest(inputs, size) + COLUMN, movesX = listsX + widest(lists, size) + COLUMN, under = tallest([...head, ...tail], size) + LANE;
  // (the transition right of select, which feeds it)
  const beforeTransition = head.slice(0, head.indexOf('stage:transition')), movesEnd = row(moves, movesX, under, layout);
  const spineX = Math.max(movesX, movesEnd - beforeTransition.reduce((w, k) => w + size(k)[0] + GAP, 0));
  const tailX = row(head, spineX, 0, layout) - GAP + COLUMN;
  row(tail, tailX, 0, layout);
  const above = inputs.slice(0, Math.max(0, inputs.indexOf('intent')));
  masonry(inputs, 0, above.length ? -stackHeight(above, size) - STACK : 0, layout);
  masonry(lists, listsX, under, layout);
  const rows = laneRows(layout, lanes, band(layout, values, tail, spineX), spineX);
  // (the pose layers among them, as they run)
  if (rows.length) flow(layout, [...rows, [tail, tailX, 0]]);
  follow(layout, tail, new Set(values));
  // (a frame entered alone: its group's input and output at its sides, level with its middle)
  if (rows.length && [...head, ...tail].every((k) => k === 'input' || k === 'output')) sides(layout, lanes.flat());
}
// the spine's nodes each right of the band's nodes feeding it, so their wires drop into it
function follow({ graph, boxes, put, gap }, spine, band) {
  spine.reduce((before, k) => {
    const b = boxes.get(k), feeds = graph.links.filter((l) => l.to.node === k && !l.last && band.has(l.from.node)).map((l) => boxes.get(l.from.node)).filter(Boolean);
    put(k, Math.max(b.x, before ? boxes.get(before).x + boxes.get(before).w + gap(before, k) : -Infinity, ...feeds.map((f) => f.x + f.w + COLUMN)), b.y);
    return k;
  }, null);
}
function sides({ boxes, put, size, gap, graph }, keys) {
  const block = keys.map((k) => boxes.get(k)), mid = (Math.min(...block.map((b) => b.y)) + Math.max(...block.map((b) => b.y + b.h))) / 2;
  const room = (pairs) => COLUMN - GAP + Math.max(GAP, ...pairs.map(([a, b]) => gap(a, b)));
  if (graph.nodes.has('input')) put('input', Math.min(...block.map((b) => b.x)) - room(keys.map((k) => ['input', k])) - size('input')[0], mid - size('input')[1] / 2);
  put('output', Math.max(...block.map((b) => b.x + b.w)) + room(keys.map((k) => [k, 'output'])), mid - size('output')[1] / 2);
}
// the frames of value nodes, each a lane of its nodes in the order they run
export function lanesOf(graph) {
  const node = (k) => graph.nodes.get(k), taken = new Set();
  return graph.frames.filter((f) => !f.part && !f.skillset).map((f) => f.nodes.filter((k) => graph.nodes.has(k)))
    .filter((keys) => keys.length && keys.every((k) => node(k).value && !taken.has(k)) && keys.every((k) => taken.add(k)))
    .map((keys) => keys.sort((a, b) => node(a).index - node(b).index));
}
// lanes stacked upward from above `top`, the one running last nearest: each [keys, x, y]
function laneRows({ graph, size }, lanes, top, x) {
  const step = (keys) => keys.reduce((s, k) => s + graph.nodes.get(k).index, 0) / keys.length;
  let bottom = top - FRAMED;
  return [...lanes].sort((a, b) => step(b) - step(a)).map((keys) => { const y = bottom - tallest(keys, size); bottom = y - FRAMED; return [keys, x, y]; });
}
// rows of nodes ([keys, x, y]) in a block as wide as the widest row: each node, in the order all run, after the node
// before it in its row and, as far as the block allows, after the nodes of rows above it takes from, so wires run right
// and down
function flow({ graph, size, put, gap }, rows) {
  const at = (k) => graph.nodes.get(k).index ?? Infinity, rowOf = new Map(rows.flatMap((row) => row[0].map((k) => [k, row]))), xs = new Map();
  // (a node's width with the room after it, and so the width from a node to its row's end)
  const span = (keys, i) => size(keys[i])[0] + (i < keys.length - 1 ? gap(keys[i], keys[i + 1]) : 0);
  const rest = (keys, i) => keys.slice(i).reduce((w, _, j) => w + span(keys, i + j), 0), right = Math.max(...rows.map(([keys, x]) => x + rest(keys, 0)));
  for (const k of [...rowOf.keys()].sort((a, b) => at(a) - at(b))) {
    const [keys, x, y] = rowOf.get(k), i = keys.indexOf(k), before = keys[i - 1], earliest = before ? xs.get(before) + span(keys, i - 1) : x;
    const takes = graph.links.filter((l) => l.to.node === k && !l.last && xs.has(l.from.node) && rowOf.get(l.from.node)[2] < y).map((l) => xs.get(l.from.node) + size(l.from.node)[0] + COLUMN);
    xs.set(k, Math.max(earliest, Math.min(right - rest(keys, i), Math.max(earliest, ...takes))));
    put(k, xs.get(k), y);
  }
}
// value nodes in a band above the spine, ending before the first spine node they give to (else from where the first
// runs), in columns by what they take: each right of all it
// takes from before it in the stack (what it takes from after is the frame before's); each column ordered by the heights
// of the nodes it is linked to, sweeping right then left a few times (Sugiyama's barycentres), so links cross little
const SWEEPS = 4;
// (the band's top, else the spine's)
function band(layout, keys, spine, leftmost) {
  const { graph, boxes, size } = layout, node = (k) => graph.nodes.get(k), inBand = new Set(keys), depth = new Map(), columns = [];
  // (a wire read the same step runs right; one read as the step before left it, or closing a loop, does not count)
  const before = (l) => !l.last || !inBand.has(l.from.node), visiting = new Set();
  const takes = (k) => graph.links.filter((l) => l.to.node === k && boxes.has(l.from.node) && before(l)).map((l) => l.from.node);
  const gives = (k) => graph.links.filter((l) => l.from.node === k && inBand.has(l.to.node) && before(l)).map((l) => l.to.node);
  const depthOf = (k) => {
    if (depth.has(k)) return depth.get(k);
    visiting.add(k);
    const d = 1 + Math.max(-1, ...graph.links.filter((l) => l.to.node === k && inBand.has(l.from.node) && before(l) && !visiting.has(l.from.node)).map((l) => depthOf(l.from.node)));
    visiting.delete(k);
    return depth.set(k, d).get(k);
  };
  const sorted = [...keys].sort((a, b) => node(a).index - node(b).index);
  if (!sorted.length) return 0;
  for (const k of sorted) (columns[depthOf(k)] ??= []).push(k);
  const first = spine.find((s) => node(s).kind !== 'layer' || node(s).index > node(sorted[0]).index);
  // (room for a track each: between the band and the spine for the wires into it, after a column for the wires leaving it)
  const drawn = graph.links.filter((l) => !l.last && inBand.has(l.from.node)), tracks = (list) => list.reduce((h, l) => h + (l.bus ? BUS_TRACK : TRACK), 0);
  const after = (c) => COLUMN + tracks(drawn.filter((l) => columns[c].includes(l.from.node)));
  const top = -FRAMED - tracks(drawn.filter((l) => spine.includes(l.to.node))) - Math.max(...columns.map((c) => packed(c, size).height));
  // (ending left of the first spine node it gives to, so its links run right and down; else from where it runs)
  const consumers = graph.links.filter((l) => inBand.has(l.from.node) && spine.includes(l.to.node)).map((l) => boxes.get(l.to.node).x);
  const width = columns.reduce((w, c, i) => w + packed(c, size).span + after(i), 0);
  const start = consumers.length ? Math.max(leftmost, Math.min(...consumers) - width) : boxes.get(first)?.x ?? 0;
  const xs = columns.reduce((x, c, i) => [...x, x.at(-1) + packed(c, size).span + after(i)], [start]);
  const middle = (k) => boxes.get(k).y + boxes.get(k).h / 2;
  const mean = (ks, k) => (ks.length ? ks.reduce((y, f) => y + middle(f), 0) / ks.length : middle(k));
  const place = (c, by) => { if (by) { const at = new Map(columns[c].map((k) => [k, mean(by(k).filter((f) => boxes.has(f)), k)])); columns[c].sort((a, b) => at.get(a) - at.get(b)); } stackPacked(columns[c], xs[c], top, layout); };
  columns.forEach((_, c) => place(c));
  for (let sweep = 0; sweep < SWEEPS; sweep++) {
    for (let c = 1; c < columns.length; c++) place(c, takes);
    for (let c = columns.length - 2; c >= 0; c--) place(c, gives);
  }
  // (then neighbours swapped where that crosses fewer links, each link counted as the straight line between its sockets)
  const lines = graph.links.filter((l) => !l.last && (inBand.has(l.from.node) || inBand.has(l.to.node)));
  const crossings = () => crossingsOf(lines.filter((l) => boxes.has(l.from.node) && boxes.has(l.to.node)).map((l) => ({ l, points: [
    socketPoint(graph, boxes.get(l.from.node), node(l.from.node), 'out', l.from.socket), socketPoint(graph, boxes.get(l.to.node), node(l.to.node), 'in', l.to.socket, l.slot)] }))).length;
  for (let sweep = 0, least = crossings(); sweep < SWEEPS; sweep++) columns.forEach((column, c) => column.slice(1).forEach((_, i) => {
    [column[i], column[i + 1]] = [column[i + 1], column[i]]; place(c);
    const now = crossings();
    if (now < least) least = now; else { [column[i], column[i + 1]] = [column[i + 1], column[i]]; place(c); }
  }));
  return top;
}
// a Group's graph: its input, layers and output in a row
const arrangeChain = (layout) => row([...layout.graph.nodes.keys()], 0, 0, layout);

// a State Machine's graph, read left to right: Parameters, then Entry, Any State and the aliases, then its states in
// columns by how many transitions it takes to reach them, each column's transitions out right of it; each column ordered
// by the heights of the nodes it is linked to, sweeping right then left (as band does)
function arrangeMachine(layout) {
  const { graph, size } = layout, kind = (k) => graph.nodes.get(k).kind, keys = [...graph.nodes.keys()];
  const flow = graph.links.filter((l) => !l.value), next = (k) => flow.filter((l) => l.from.node === k).map((l) => l.to.node);
  const starts = keys.filter((k) => ['entry', 'any', 'alias', 'up'].includes(kind(k))), depth = new Map(starts.map((k) => [k, -1]));
  // (breadth first: a state one past the transitions into it, a transition where its state leaves from)
  for (let edge = starts; edge.length;) edge = edge.flatMap((k) => next(k).flatMap((t) => (kind(t) === 'transition' ? [[t, depth.get(k)], ...next(t).map((s) => [s, depth.get(k) + 1])] : [[t, depth.get(k) + 1]])))
    .filter(([k, d]) => !depth.has(k) && depth.set(k, d)).map(([k]) => k).filter((k) => kind(k) !== 'transition');
  const last = Math.max(0, ...depth.values()) + 1;
  for (const k of keys) if (!depth.has(k) && kind(k) !== 'parameters') depth.set(k, kind(k) === 'transition' ? depth.get(flow.find((l) => l.to.node === k)?.from.node) ?? last : last);
  const columns = [['parameters'], starts];
  for (let d = -1; d <= last; d++) columns.push(...(d >= 0 ? [keys.filter((k) => (kind(k) === 'state' || kind(k) === 'stategroup') && depth.get(k) === d)] : []), keys.filter((k) => kind(k) === 'transition' && depth.get(k) === d));
  const shown = columns.filter((c) => c.length && c.every((k) => graph.nodes.has(k)));
  // (room right of Parameters for its variables' names; a column taller than the whole would be at the view's aspect
  // packed into several)
  const area = keys.reduce((a, k) => a + (size(k)[0] + COLUMN) * (size(k)[1] + STACK), 0), tall = Math.max(TALL, Math.sqrt(area * VIEW[1] / VIEW[0]));
  const xs = shown.reduce((x, c, i) => [...x, x.at(-1) + packed(c, size, tall).span + COLUMN * (i ? 1 : 2)], [0]);
  const { boxes } = layout, middle = (k) => boxes.get(k).y + boxes.get(k).h / 2;
  const linked = (k) => flow.filter((l) => l.from.node === k || l.to.node === k).map((l) => (l.from.node === k ? l.to.node : l.from.node)).filter((o) => boxes.has(o));
  const place = (c, sort) => {
    if (sort) { const at = new Map(shown[c].map((k) => { const o = linked(k); return [k, o.length ? o.reduce((y, f) => y + middle(f), 0) / o.length : middle(k)]; })); shown[c].sort((a, b) => at.get(a) - at.get(b)); }
    stackPacked(shown[c], xs[c], -packed(shown[c], size, tall).height / 2, layout, tall);
  };
  shown.forEach((_, c) => place(c));
  for (let sweep = 0; sweep < SWEEPS; sweep++) for (let c = 2; c < shown.length; c++) place(c, true);
}
// a behaviour's graph: its rules in columns, first match first down each, the output beside them, level with their middle
function arrangeList(layout) {
  const { graph, put, size } = layout, rules = [...graph.nodes.keys()].filter((k) => k !== 'output');
  // (row by row, so the rules first in order sit high, level with the output's first slots)
  const grid = (count) => { const columns = Array.from({ length: count }, (_, c) => rules.filter((_, i) => i % count === c)); return { columns, rows: Array.from({ length: Math.max(0, ...columns.map((c) => c.length)) }, (_, r) => tallest(columns.map((c) => c[r]).filter(Boolean), size)) }; };
  const measure = (count) => { const { columns, rows } = grid(count); return [columns.reduce((w, c) => w + widest(c, size) + COLUMN, 0) + size('output')[0], rows.reduce((h, r) => h + r + LANE, -LANE)]; };
  const { columns, rows } = grid(fittest(rules.length, measure)), tops = rows.reduce((t, h) => [...t, t.at(-1) + h + LANE], [0]);
  const right = columns.reduce((x, column) => { column.forEach((k, r) => put(k, x, tops[r])); return x + widest(column, size) + COLUMN; }, 0);
  put('output', right, Math.max(0, (tops.at(-1) - LANE - size('output')[1]) / 2));
}

// a wire drawn as a stub at each end, named: one read as the step before left it, one its graph marks a variable, one
// in a lane passing over two or more of its nodes
export const stubbed = (lanes, l) => !!(l.last || l.variable) || lanes.some((lane) => { const i = lane.indexOf(l.from.node), j = lane.indexOf(l.to.node); return i >= 0 && j >= 0 && Math.abs(j - i) > 2; });
// a wire's name, as its stubs show it
export function wireName(graph, l) {
  const from = graph.nodes.get(l.from.node), def = from.outputs.find((s) => s.id === l.from.socket);
  if (def.bus) return def.items.length === 1 ? def.items[0].label : `${def.items.length} values`;
  return ['fold', 'parameters', 'groupin'].includes(from.kind) || def.id === def.type ? def.label : `${from.label} ${def.label}`;
}
// (px a stub runs from its socket to its name; a name's px a character, its pill's padding and mark)
export const STUB = 16;
const PILL_CHAR = 5.6, PILL = 24;
const pillWidth = (graph, l) => STUB + wireName(graph, l).length * PILL_CHAR + PILL;

// ---- links: a curve from an output to an input, routed round the nodes in its way along the free height nearest its
// ends; a link running back goes round through the gap between the rows it joins, or round the nodes in its way
const REACH = 12, ROUND = 10, SAMPLES = 24, CLEAR = 14;
export function linkPath([x1, y1], [x2, y2], ym, routed = false, reach = REACH) {
  if (!routed && x2 - x1 >= 2 * REACH) {
    const h = Math.max(REACH, (x2 - x1) / 2), at = (t, p0, p1, p2, p3) => (1 - t) ** 3 * p0 + 3 * (1 - t) ** 2 * t * p1 + 3 * (1 - t) * t ** 2 * p2 + t ** 3 * p3;
    const points = Array.from({ length: SAMPLES + 1 }, (_, i) => [at(i / SAMPLES, x1, x1 + h, x2 - h, x2), at(i / SAMPLES, y1, y1, y2, y2)]);
    return { d: `M${x1},${y1} C${x1 + h},${y1} ${x2 - h},${y2} ${x2},${y2}`, points };
  }
  const corners = [[x1, y1], [x1 + reach, y1], [x1 + reach, ym], [x2 - reach, ym], [x2 - reach, y2], [x2, y2]];
  return { d: rounded(corners), points: corners.flatMap((p, i) => (i ? Array.from({ length: 8 }, (_, k) => p.map((v, j) => corners[i - 1][j] + (v - corners[i - 1][j]) * (k + 1) / 8)) : [p])) };
}
function rounded(points) {
  const toward = (p, q, r) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, k = Math.min(r, l / 2) / l; return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]; };
  return points.reduce((d, p, i) => {
    if (i === 0) return `M${p.join(',')}`;
    if (i === points.length - 1) return `${d} L${p.join(',')}`;
    return `${d} L${toward(p, points[i - 1], ROUND).join(',')} Q${p.join(',')} ${toward(p, points[i + 1], ROUND).join(',')}`;
  }, '');
}
const inside = ([x, y], b) => x > b.x + 1 && x < b.x + b.w - 1 && y > b.y + 1 && y < b.y + b.h - 1;
// the free heights for a link to run along between x0 and x1, past `others` (nodes and frames' labels): [below them, above]
function freeHeights(others, x0, x1, below, above) {
  const across = others.filter((o) => o.x < x1 && o.x + o.w > x0), blocking = (y) => across.filter((o) => y > o.y - CLEAR && y < o.y + o.h + CLEAR);
  let down = below, up = above;
  for (let hit = blocking(down); hit.length; hit = blocking(down)) down = Math.max(...hit.map((o) => o.y + o.h)) + CLEAR;
  for (let hit = blocking(up); hit.length; hit = blocking(up)) up = Math.min(...hit.map((o) => o.y)) - CLEAR;
  return [down, up];
}
// a link as drawn between its nodes' boxes: its ends, path and points; routed round the nodes in its way below them or
// above, on the side crossing fewer other links (as straight lines between their sockets), else nearer its ends
export function linkGeometry(graph, boxes, link) {
  const from = boxes.get(link.from.node), to = boxes.get(link.to.node);
  const a = socketPoint(graph, from, graph.nodes.get(link.from.node), 'out', link.from.socket), b = socketPoint(graph, to, graph.nodes.get(link.to.node), 'in', link.to.socket, link.slot);
  const between = to.y > from.y + from.h ? (from.y + from.h + to.y) / 2 : to.y + to.h < from.y ? (to.y + to.h + from.y) / 2 : Math.max(from.y + from.h, to.y + to.h) + GAP / 2;
  const path = linkPath(a, b, between), others = [...boxes].filter(([k]) => k !== link.from.node && k !== link.to.node).map(([, box]) => box);
  // (a bus falling further than it runs drops straight, as a trunk does)
  const steep = link.bus && Math.abs(b[1] - a[1]) > Math.abs(b[0] - a[0]);
  if (!steep && !path.points.some((p) => others.some((o) => inside(p, o)))) return { a, b, ...path };
  const labels = (graph.frames ?? []).map((f, _, all) => frameBox(f, boxes, all)).filter(Boolean).map((f) => ({ ...f, h: FRAME_LABEL })), back = b[0] - a[0] < 2 * REACH;
  const heights = freeHeights([...others, ...labels], Math.min(a[0], b[0]) - REACH, Math.max(a[0], b[0]) + REACH, (back ? Math.max(from.y + from.h, to.y + to.h) : from.y + from.h) + CLEAR, Math.min(from.y, to.y) - CLEAR);
  const lines = graph.links.filter((l) => l !== link && !l.last && boxes.has(l.from.node) && boxes.has(l.to.node)).map((l) => ({ l, points: [
    socketPoint(graph, boxes.get(l.from.node), graph.nodes.get(l.from.node), 'out', l.from.socket), socketPoint(graph, boxes.get(l.to.node), graph.nodes.get(l.to.node), 'in', l.to.socket, l.slot)] }));
  const cost = (ym) => { const routed = linkPath(a, b, ym, true); return crossingsOf([{ l: link, points: routed.points }, ...lines]).filter((pair) => pair.includes(link)).length * 1e6 + Math.abs(ym - a[1]) + Math.abs(ym - b[1]); };
  // (a link running rightward goes under what is in its way where that stays near its ends, rather than over the graph)
  const under = !back && heights[0] <= Math.max(from.y + from.h, to.y + to.h) + LANE;
  const side = under || cost(heights[0]) <= cost(heights[1]) ? 1 : -1, ym = heights[side > 0 ? 0 : 1];
  return { a, b, ym, side, ...linkPath(a, b, ym, true) };
}
// every link's geometry, links routed along the same free height spread over tracks of their own, so none run on top of
// each other and few cross: those turning back nearest, then those going on, the one ending soonest furthest, the
// narrowest nearest the nodes, the wider turning sooner; a node's buses going one way share one track, as a trunk
const TRACK = 6, BUS_TRACK = 10;
export function linkGeometries(graph, boxes) {
  const framed = lanesOf(graph), geos = graph.links.map((l) => ({ ...linkGeometry(graph, boxes, l), stub: stubbed(framed, l), bus: !!l.bus, from: l.from.node }));
  const lanes = Map.groupBy(geos.filter((g) => g.side && !g.stub), (g) => `${g.side}:${Math.round(g.ym / TRACK)}`);
  for (const lane of lanes.values()) {
    const beyond = (g) => g.side * (g.b[1] - g.ym) > 0, tracks = [];
    const units = [...Map.groupBy(lane, (g) => (g.bus ? `${g.from}:${beyond(g)}` : g)).values()];
    const span = (u) => [Math.min(...u.flatMap((g) => [g.a[0], g.b[0]])) - REACH, Math.max(...u.flatMap((g) => [g.a[0], g.b[0]])) + REACH], end = (u) => Math.max(...u.map((g) => g.b[0]));
    units.sort((u, v) => beyond(u[0]) - beyond(v[0]) || u[0].side * (end(v) - end(u)) || span(u)[1] - span(u)[0] - (span(v)[1] - span(v)[0])).forEach((u) => {
      const [x0, x1] = span(u), t = tracks.findIndex((track) => track.every(([u0, u1]) => x1 < u0 || x0 > u1));
      for (const g of u) g.track = t < 0 ? tracks.length : t;
      if (t < 0) tracks.push([]);
      tracks[u[0].track].push([x0, x1]);
    });
    const step = lane.some((g) => g.bus) ? BUS_TRACK : TRACK;
    for (const g of lane) Object.assign(g, linkPath(g.a, g.b, g.ym + g.side * g.track * step, true, REACH + (tracks.length - 1 - g.track) * step / 2));
  }
  return geos;
}

// a frame's box around its nodes and the frames of `frames` holding only its nodes (a Skillset's holding its own frames
// even where they hold all its nodes), room left for its label
export const FRAME_PAD = 14, FRAME_LABEL = 22;
// (room between two framed rows: a frame's padding below, a lane's gap, the next frame's label and padding)
const FRAMED = LANE + 2 * FRAME_PAD + FRAME_LABEL;
export function frameBox(frame, boxes, frames = []) {
  const inner = frames.filter((f) => f !== frame && f.nodes.length && (f.nodes.length < frame.nodes.length || (frame.skillset && !f.skillset)) && f.nodes.every((k) => frame.nodes.includes(k)));
  const members = [...frame.nodes.map((k) => boxes.get(k)), ...inner.map((f) => frameBox(f, boxes, frames))].filter(Boolean);
  if (!members.length) return null;
  const x0 = Math.min(...members.map((b) => b.x)), y0 = Math.min(...members.map((b) => b.y)), x1 = Math.max(...members.map((b) => b.x + b.w)), y1 = Math.max(...members.map((b) => b.y + b.h));
  return { x: x0 - FRAME_PAD, y: y0 - FRAME_PAD - FRAME_LABEL, w: x1 - x0 + 2 * FRAME_PAD, h: y1 - y0 + 2 * FRAME_PAD + FRAME_LABEL };
}

// the pairs of links that cross ([{ l, points }]): links sharing a node are left out, as they meet at it
export function crossingsOf(drawn) {
  const cross = (p, q, r, s) => { const d = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0]); if (!d) return false; const t = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / d, u = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d; return t > 0 && t < 1 && u > 0 && u < 1; };
  const meets = (a, b) => [a.l.from.node, a.l.to.node].some((n) => n === b.l.from.node || n === b.l.to.node);
  const pairs = [];
  for (let i = 0; i < drawn.length; i++) for (let j = i + 1; j < drawn.length; j++) {
    const a = drawn[i], b = drawn[j]; if (meets(a, b)) continue;
    if (a.points.some((p, k) => k && b.points.some((q, m) => m && cross(a.points[k - 1], p, b.points[m - 1], q)))) pairs.push([a.l, b.l]);
  }
  return pairs;
}
