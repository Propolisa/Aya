// A Character's motion process as a node graph: a view of its datablocks (its Pipeline's stages, its layer stack, the
// Rules it follows by the behaviour they come from), wired as runtime.js update runs them. Node kinds come from the
// registries (stages and their methods, layer kinds, rule situations), so a new one shows as a node with no editor code.
// Every edit of the graph is a command on those datablocks' data paths; what the runtime cannot run is refused with the
// reason.
import { stages, layerKinds, categoryOf } from '../motion/stages.js';
import { applied, partOf, stageOf, kindLabel, movedLayer, uniqueName, Layer, clipsOfLayer } from '../motion/stack.js';
import { situations, Rule } from '../motion/rules.js';
import { learns } from '../motion/model.js';
import '../motion/traversal/parkour.js';
import { formatPath, getAt, parsePath } from '../core/paths.js';
import { OWN, behaviourOf, behavioursIn, orderOf } from './behaviours.js';
import { SECTIONS, layout } from './layout.js';
import { SOCKETS, carried } from './types.js';
import { addMachineInputs, buildMachineGraph, machineLinkEdit, machineDeleteEdit } from './machine.js';

export { SOCKETS } from './types.js';

// what each frame stage takes and gives, as runtime.js update passes them on
const FLOW = {
  travel: [['intent', 'model'], ['latent']],
  synthesis: [['latent', 'model'], ['coefficients']],
  parkour: [[], [['parkour', 'move']]],
  warp: [[['rules', 'move'], ['parkour', 'move']], ['move']],
  select: [['move'], ['move']],
  transition: [['coefficients', 'move'], ['pose', 'events']],
  ground: [['pose'], ['pose', 'contacts']],
  flight: [['pose', 'contacts'], ['pose', 'contacts']],
  balance: [['pose', 'contacts'], ['pose']],
};
// the layer chains: a part of the stack runs between two stages, carrying these types
export const CHAINS = {
  coefficients: { head: 'stage:synthesis', tail: 'stage:transition', types: ['coefficients'], label: 'coefficient' },
  pose: { head: 'stage:flight', tail: 'stage:balance', types: ['pose', 'contacts'], label: 'pose' },
};
// the stages a pose watch reads, by the runtime's own names for where their poses leave them
const WATCHED = ['synthesis', 'transition', 'ground', 'flight', 'balance'];
const GAIT = { label: 'Gait Rules', describe: 'Every character\'s own: a start, a stop and a sharp turn, when the gait calls for them', rows: ['Start', 'Stop', 'Turn'] };

// a layer of a stack at `path` as a node: its pose watched where the runtime runs it (a group's where its last layer runs).
// A custom node's kind works out values alone: it takes and gives no pose, so it is no link of the chain.
function layerNode(layer, index, path, key, groups = {}) {
  const part = stageOf(layer), kind = layerKinds.get(layer.kind), value = !!kind?.node, types = value ? [] : CHAINS[part].types, own = `/${layer.name ?? layer.kind}`;
  const group = layer.kind === 'group' ? layer.settings?.group : undefined, last = group && groups[group]?.layers.at(-1);
  const bindings = bindingsOf(layer), declared = valuesOf(kind, 'inputs'), bound = bindings.filter((b) => !declared.some((s) => s.id === b.id)).map((b) => socket([b.id, 'value']));
  return { key, kind: 'layer', layerKind: layer.kind, clips: clipsOfLayer(layer), part, value, role: kind?.node?.role, tint: `category-${categoryOf(kind)}`, index, bindings, label: layer.name || kindLabel(layer.kind), describe: kind?.describe ?? `No layer kind ${layer.kind}`,
    group, enter: group ?? (layer.kind === 'state-machine' ? `machine:${layer.name}` : undefined), path: `${path}.layers[${index}]`, muted: !layer.enabled, runtimeKey: own,
    watch: last ? `${own}/${last.name}` : group ? null : own, inputs: [...types.map(socket), ...declared, ...bound], outputs: [...types.map(socket), ...valuesOf(kind, 'outputs')] };
}
// a node kind's own sockets (motion/nodes.js), carrying values
const valuesOf = (kind, side) => (kind?.node?.interface[side] ?? []).map((s) => ({ ...socket([s.name, carried(s.type)]), describe: s.description }));
// a layer's input bindings, whatever its kind: each setting given `input` ("<layer name>.<output>"), by its own name (the
// settings' own: input), and the weight's
function bindingsOf(layer) {
  const found = [], walk = (o, name) => {
    if (!o || typeof o !== 'object') return;
    if (typeof o.input === 'string' && o.input) found.push({ id: name, input: o.input });
    for (const [k, v] of Object.entries(o)) if (k !== 'input') walk(v, k);
  };
  walk(layer.settings, 'input');
  return [...found, ...(layer.input ? [{ id: 'weight', input: layer.input }] : [])];
}
// the wires into the nodes' inputs, each from the output its binding names; an output a layer's kind does not declare
// shows as it is used, a Clip's an event its markers fire
function linkValues(nodes, link) {
  const byName = new Map([...nodes.values()].filter((n) => n.kind === 'layer').map((n) => [n.label, n]));
  for (const to of nodes.values()) for (const b of to.bindings ?? []) {
    const at = b.input.lastIndexOf('.'), from = at > 0 ? byName.get(b.input.slice(0, at)) : null, out = b.input.slice(at + 1);
    if (!from || from === to) continue;
    if (!from.outputs.some((o) => o.id === out)) from.outputs.push(socket([out, from.value ? 'value' : 'events']));
    link(from.key, out, to.key, b.id, { value: true });
  }
}
const socket = (spec) => { const [id, type] = Array.isArray(spec) ? spec : [spec, spec]; return { id, type, label: id === type ? SOCKETS[type].label : kindLabel(id), multi: id === 'rules' }; };
const stageNode = (s, extra) => ({ key: `stage:${s.name}`, kind: s.when === 'build' ? 'build' : 'stage', stage: s.name, label: kindLabel(s.name), describe: s.describe,
  inputs: (FLOW[s.name]?.[0] ?? []).map(socket), outputs: (FLOW[s.name]?.[1] ?? []).map(socket), ...extra });

// the graph of a Character in a project's data: { id, path, nodes (by key), links, frames, slots (the rules each of the
// warp's Rules links gives) }
export function buildGraph(id, data) {
  const character = data.characters?.[id], path = formatPath(['characters', id]), nodes = new Map(), links = [];
  if (!character) return null;
  const pipelinePath = data.pipelines?.[character.pipeline] && formatPath(['pipelines', character.pipeline]);
  const add = (node) => nodes.set(node.key, { inputs: [], outputs: [], ...node });
  const link = (from, out, to, into, extra) => links.push({ from: { node: from, socket: out }, to: { node: to, socket: into }, ...extra });

  // (a pipeline that learns nothing builds no stages: its model is made from the Character's Skeleton)
  const learned = learns(data.pipelines?.[character.pipeline]);
  if (learned) for (const s of stages.values()) if (s.when === 'build') add(stageNode(s, { path: pipelinePath && `${pipelinePath}.stages.${s.name}` }));
  add({ key: 'model', kind: 'model', label: 'Model', describe: learned ? 'The model the pipeline\'s build stages made, at the character\'s level of detail' : 'The model made from the Character\'s Skeleton: its pipeline learns no motion', outputs: [socket('model')], path });
  add({ key: 'intent', kind: 'intent', label: 'Intent', describe: 'What the player, a script or the Gym asks of the character each frame', outputs: [socket('intent')] });
  const picks = data.pipelines?.[character.pipeline]?.stages ?? {};
  const frame = (name) => add(stageNode(stages.get(name), { path: pipelinePath && `${pipelinePath}.stages.${name}`, pick: picks[name], mutable: !!stages.get(name).mute, muted: !!picks[name]?.muted, ...(WATCHED.includes(name) && { watch: name }) }));
  // (and no moves to find: no parkour, warp or select)
  ['travel', 'synthesis', ...(learned ? ['warp', 'select'] : []), 'transition', 'ground', 'flight', 'balance'].forEach(frame);
  if (learned) add(stageNode(stages.get('parkour'), { path: data.parkour?.[character.parkour] && formatPath(['parkour', character.parkour]) }));
  if (learned) add({ key: 'gait', kind: 'gait', ...GAIT, outputs: [socket('move')] });
  add({ key: 'output', kind: 'output', label: 'Output', describe: 'What the runtime answers each frame: the pose, the root\'s move and the events', watch: 'output', inputs: [socket('pose'), socket('events')] });

  // the layer stack in the order it applies, each layer a node of its part's chain
  const order = [...partOf(character.layers, 'coefficients'), ...partOf(character.layers, 'pose')];
  for (const index of order) {
    const layer = character.layers[index], key = nodes.has(`layer:${layer.name}`) ? `layer:${layer.name}#${index}` : `layer:${layer.name}`;
    add(layerNode(layer, index, path, key, data.groups));
  }
  const lists = ruleLists(character, data);
  lists.forEach(add);

  const fixed = { fixed: true };
  link('intent', 'intent', 'stage:travel', 'intent', fixed);
  link('model', 'model', 'stage:travel', 'model', fixed);
  link('model', 'model', 'stage:synthesis', 'model', fixed);
  link('stage:travel', 'latent', 'stage:synthesis', 'latent', fixed);
  for (const [part, chain] of Object.entries(CHAINS)) {
    const keys = [chain.head, ...[...nodes.values()].filter((n) => n.kind === 'layer' && n.part === part && !n.value).map((n) => n.key), chain.tail];
    keys.slice(1).forEach((to, i) => chain.types.forEach((t) => link(keys[i], t, to, t, { part })));
  }
  const followed = lists.filter((l) => l.rules.some((r) => r.on));
  followed.forEach((l, slot) => link(l.key, 'move', 'stage:warp', 'rules', { slot }));
  if (learned) link('gait', 'move', 'stage:warp', 'rules', { ...fixed, slot: followed.length });
  link('stage:parkour', 'parkour', 'stage:warp', 'parkour', fixed);
  link('stage:warp', 'move', 'stage:select', 'move', fixed);
  link('stage:select', 'move', 'stage:transition', 'move', fixed);
  link('stage:transition', 'pose', 'stage:ground', 'pose', fixed);
  link('stage:transition', 'events', 'output', 'events', fixed);
  link('stage:ground', 'pose', 'stage:flight', 'pose', fixed);
  link('stage:ground', 'contacts', 'stage:flight', 'contacts', fixed);
  link('stage:balance', 'pose', 'output', 'pose', fixed);

  addMachineInputs(nodes, link, character, data);
  linkValues(nodes, link);
  addDrivers(nodes, links, character, path, data);
  const shown = links.filter((l) => nodes.has(l.from.node) && nodes.has(l.to.node));
  const graph = { id, path, character, pipeline: character.pipeline, nodes, links: shown, chains: CHAINS, slots: followed.map((l) => onRules(l)) };
  return withView({ ...graph, frames: framesOf(graph) });
}

// ---- rules by behaviour: a node each for the behaviours a Character's rules come from (Rules for its own), a row a rule,
// in the order it follows them. A behaviour's rules the project has that it does not follow are rows turned off; a node
// shows while it follows one of its rules or holds a place (ui.nodes: added from the Add menu, or left with none on), as
// does a rule of its own not followed.
const DEFAULTS = Rule.schema.parse({ id: '', name: '' });
const INPUT = { button: (r) => kindLabel(r.button), held: (r) => `${kindLabel(r.button)} held`, stick: () => 'Stick' };
const onRules = (list) => list.rules.filter((r) => r.on).map((r) => r.id);
const rulesOf = (node) => (node.kind === 'rule' ? [node.rule] : node.rules.map((r) => r.id));

// a rule as a row: its name, whether it is followed, what asks for it, and the range it takes (else its situation)
function ruleRow(id, block, on, data) {
  const kind = situations.get(block.situation), range = block.situation === 'gap' ? 'width' : 'height', [lo, hi] = block[range] ?? DEFAULTS[range];
  const value = String([lo, hi]) === String(DEFAULTS[range]) ? kind?.label ?? block.situation : hi >= 50 ? `${lo}+ m` : `${lo}-${hi} m`;
  return { id, key: `rule:${id}`, on, label: block.name ?? id, path: formatPath(['rules', id]), describe: `${kind?.label ?? block.situation}: ${kind?.describe ?? ''}`,
    input: INPUT[block.input]?.(block) ?? '', value, behaviour: behaviourOf(id, block, data).id, order: orderOf(id, block, data) };
}
// (also: a behaviour's id to list even when nothing shows it, to open it)
function ruleLists(character, data, also = null) {
  const rules = data.rules ?? {}, placed = character.ui?.nodes ?? {}, lists = new Map();
  const listOf = (b) => lists.get(b.id) ?? lists.set(b.id, { behaviour: b, rows: [] }).get(b.id);
  for (const id of character.rules) if (rules[id]) listOf(behaviourOf(id, rules[id], data)).rows.push(ruleRow(id, rules[id], true, data));
  const off = Object.entries(rules).filter(([id]) => !character.rules.includes(id));
  const shown = new Set([...lists.keys(), ...(also ? [also] : []), ...behavioursIn(data).filter((b) => placed[`behaviour:${b.id}`]).map((b) => b.id),
    ...off.filter(([id]) => placed[`rule:${id}`]).map(([id, block]) => behaviourOf(id, block, data).id)]);
  for (const [id, block] of off) {
    const b = behaviourOf(id, block, data);
    if (b === OWN ? placed[`rule:${id}`] : shown.has(b.id)) listOf(b).rows.push(ruleRow(id, block, false, data));
  }
  // (a row turned off stays where it goes turned on)
  const inPlace = (rows) => rows.filter((r) => !r.on).reduce((ids, r) => followed(ids, r.id, rows), onRules({ rules: rows })).map((id) => rows.find((r) => r.id === id));
  return [...lists.values()].map(({ behaviour: b, rows }) => ({ key: `behaviour:${b.id}`, kind: 'behaviour', behaviour: b.id, label: b.label, describe: b.describe,
    enter: `behaviour:${b.id}`, rules: inPlace(rows), outputs: [socket('move')] }));
}
function ruleNode(id, block, on) {
  const kind = situations.get(block.situation), path = formatPath(['rules', id]);
  return { key: `rule:${id}`, kind: 'rule', rule: id, label: block.name ?? id, describe: `${kind?.label ?? block.situation}: ${kind?.describe ?? ''}`, path, linked: on,
    layers: block.layers.map((l, i) => ({ name: l.name, enabled: l.enabled, path: `${path}.layers[${i}]`, runtimeKey: `${id}/${l.name ?? l.kind}` })), inputs: [], outputs: [socket('move')] };
}

// a behaviour's graph, entered from its node: its rules as nodes, those followed linked to its output first match first.
// Its places and collapsed nodes are the Character's, kept apart by the behaviour node's key.
export function buildBehaviourGraph(id, data, key) {
  const main = buildGraph(id, data), list = main?.nodes.get(key) ?? (main && ruleLists(main.character, data, key.slice('behaviour:'.length)).find((l) => l.key === key));
  if (list?.kind !== 'behaviour') return null;
  const nodes = new Map(list.rules.map((r) => [r.key, ruleNode(r.id, data.rules[r.id], r.on)])), on = list.rules.filter((r) => r.on);
  nodes.set('output', { key: 'output', kind: 'groupout', label: 'Group Output', describe: `The rules ${list.label} gives the warp, first match first`, inputs: [socket(['rules', 'move'])], outputs: [] });
  const links = on.map((r, slot) => ({ from: { node: r.key, socket: 'move' }, to: { node: 'output', socket: 'rules' }, slot }));
  return withView({ id: key, group: key, list: true, behaviour: list.behaviour, label: list.label, path: main.path, character: main.character, main, nodes, links, chains: {}, frames: [], slots: on.map((r) => [r.id]), prefix: `${key}/` });
}

// each driver a node feeding the property it drives: an input of the node whose data path holds it (the model's when
// none does more closely)
function addDrivers(nodes, links, owner, path, data) {
  owner.drivers?.forEach((d, i) => {
    const holds = (p) => p && (d.path.startsWith(`${p}.`) || d.path.startsWith(`${p}[`));
    const depth = (n) => Math.max(-1, ...[n.path, ...(n.rules ?? []).map((r) => r.path)].filter(holds).map((p) => p.length));
    const target = [...nodes.values()].filter((n) => depth(n) >= 0).sort((a, b) => depth(b) - depth(a))[0] ?? nodes.get('model'), id = `driver:${i}`;
    target.inputs.push({ id, type: 'value', label: kindLabel(d.path.match(/[A-Za-z_]\w*/g)?.at(-1) ?? 'value') });
    nodes.set(id, { key: id, kind: 'driver', index: i, label: 'Driver', describe: `Drives ${d.path} each frame`, path: `${path}.drivers[${i}]`, target: d.path, missing: getAt(data, parsePath(d.path)) === undefined, inputs: [], outputs: [socket('value')] });
    links.push({ from: { node: id, socket: 'value' }, to: { node: target.key, socket: id }, driver: true });
  });
}

// a Group's graph, entered from a group layer: its layers between the group's input and output
// (`prefix`: the runtime's key of the group layer entered, which its layers' keys start with)
export function buildGroupGraph(id, data, prefix = '') {
  const group = data.groups?.[id]; if (!group) return null;
  const path = formatPath(['groups', id]), types = CHAINS[group.part].types, nodes = new Map(), links = [];
  const chains = { [group.part]: { head: 'input', tail: 'output', types, label: CHAINS[group.part].label } };
  nodes.set('input', { key: 'input', kind: 'groupin', label: 'Group Input', describe: 'What the stack gives the group', inputs: [], outputs: types.map(socket) });
  group.layers.forEach((l, index) => nodes.set(`layer:${l.name}`, { ...layerNode(l, index, path, `layer:${l.name}`), runtimeKey: `${prefix}/${l.name}`, watch: null }));
  nodes.set('output', { key: 'output', kind: 'groupout', label: 'Group Output', describe: 'What the group gives the stack', inputs: types.map(socket), outputs: [] });
  const keys = [...nodes.keys()];
  keys.slice(1).forEach((to, i) => types.forEach((t) => links.push({ from: { node: keys[i], socket: t }, to: { node: to, socket: t }, part: group.part })));
  return withView({ id, group: id, row: true, label: group.name ?? id, path, character: { ...group, rules: [] }, nodes, links, chains, frames: [] });
}
// the graph the editor shows inside a node: a fold's, a behaviour's (its node's key) or a Group's
export function insideGraph(inside, character, data, prefix) {
  if (foldsOf(data.characters?.[character])[inside]) return foldedGraph(character, data, inside);
  if (inside.startsWith('machine:')) { const g = buildMachineGraph(buildGraph(character, data), data, inside); return g && withView(g); }
  return inside.startsWith('behaviour:') ? buildBehaviourGraph(character, data, inside) : buildGroupGraph(inside, data, prefix);
}

// ---- folds: the Character's graph as the editor shows it, a frame folded to one node as Blender's node groups are: the
// Pipeline's stages, the Behaviours, Finishing and a frame of value nodes the person made (Archery) folded;
// each as ui.folds keeps it. Tab enters one, its nodes between its input and output. Each node keeps its key, so an
// edit acts on the same data in a fold or out of it.
const FOLDS = {
  pipeline: { label: 'Pipeline', tint: 'stage', folded: true, describe: 'The frame stages and the coefficient layers: the latent point travels and makes coefficients, the moves are matched to the world and fitted, and the transition makes a pose, grounded and carried', has: (n) => (n.kind === 'stage' && n.stage !== 'balance') || (n.kind === 'layer' && n.part === 'coefficients' && !n.value), watch: 'flight' },
  behaviours: { label: 'Behaviours', tint: 'behaviour', folded: true, list: true, describe: 'The rules the Character follows, first match first, by the behaviour they come from, the gait\'s own last', has: (n) => n.kind === 'behaviour' || n.kind === 'gait' },
  finishing: { label: 'Finishing', tint: 'layer', folded: true, describe: 'The pose layers in the order they apply, then balance', has: (n) => (n.kind === 'layer' && n.part === 'pose' && !n.value) || n.stage === 'balance', watch: 'balance' },
};
// the folds of a Character's graph: its own, and each frame of value nodes the person made
export function foldsOf(character) {
  const valued = (key) => !!layerKinds.get(character.layers?.find((l) => `layer:${l.name}` === key.replace(/#\d+$/, ''))?.kind)?.node;
  const frames = (character?.ui?.frames ?? []).flatMap((f, i) => (f.nodes.length && f.nodes.every(valued) ? [[`frame:${i}`, { label: f.label, tint: 'layer', folded: true, gameplay: true, describe: `${f.label}: nodes working out values together, framed by hand`, has: (n) => f.nodes.includes(n.key) && n.value }]] : []));
  return { ...FOLDS, ...Object.fromEntries(frames) };
}
export const isFolded = (character, key) => character?.ui?.folds?.[key] ?? foldsOf(character)[key]?.folded ?? false;
const linkKey = (l) => `${l.from.node}.${l.from.socket}>${l.to.node}.${l.to.socket}`;
// links with their ends moved by `end` ({ node, socket }, or null to leave the link out), each once, a multi-input's
// slots counted again
function moved(links, end) {
  const out = new Map();
  for (const l of links) { const from = end(l, 'from'), to = end(l, 'to'); if (from && to) { const m = { ...l, from, to }; out.set(m.from.node === l.from.node && m.to.node === l.to.node ? `${linkKey(m)}#${l.slot}` : linkKey(m), m); } }
  const slots = new Map();
  return [...out.values()].map((l) => (l.slot === undefined ? l : { ...l, slot: slots.set(`${l.to.node}.${l.to.socket}`, (slots.get(`${l.to.node}.${l.to.socket}`) ?? -1) + 1).get(`${l.to.node}.${l.to.socket}`) }));
}
// the sockets at links' ends on one side, as `def` gives each
const socketsAt = (links, side, def) => [...new Map(links.map((l) => [crossId(l, side), def(l)])).values()].filter(Boolean);
const defOf = (graph, end, side) => graph.nodes.get(end.node)?.[side === 'from' ? 'outputs' : 'inputs'].find((s) => s.id === end.socket);
// a socket where a link crosses a fold's border: a value's one for each output it carries, named by the node and output
// (the node's name alone for an output named generically, or as the person renamed it, ui.sockets), the chain's by type
const GENERIC = ['value', 'result', 'out', 'output'];
const crossId = (l, side) => (l.value ? `${l.from.node}.${l.from.socket}` : l[side].socket);
function crossDef(full, l, side, fold) {
  const def = defOf(full, l[side], side); if (!l.value || !def) return def;
  const id = crossId(l, side), from = full.nodes.get(l.from.node), named = full.character.ui?.sockets?.[`${fold}/${id}`];
  return { ...defOf(full, l.from, 'from'), id, label: named ?? (GENERIC.includes(l.from.socket) ? from.label : `${from.label} ${kindLabel(l.from.socket)}`), fold, renamable: true };
}

// the Character's graph folded: each fold folded a node taking and giving what its nodes take and give outside it
export function mainGraph(id, data) {
  const full = buildGraph(id, data); if (!full) return null;
  const folds = Object.entries(foldsOf(full.character)).filter(([k]) => isFolded(full.character, k)), at = (key) => folds.find(([, f]) => f.has(full.nodes.get(key)))?.[0];
  const nodes = new Map([...full.nodes].filter(([k]) => !at(k)));
  const links = moved(full.links, (l, side) => {
    const f = at(l[side].node);
    return f ? (f === at(l[side === 'from' ? 'to' : 'from'].node) ? null : { node: f, socket: crossId(l, side) }) : l[side];
  });
  for (const [key, fold] of folds) {
    const members = [...full.nodes.values()].filter(fold.has); if (!members.length) continue;
    const into = full.links.filter((l) => at(l.to.node) === key && at(l.from.node) !== key), out = full.links.filter((l) => at(l.from.node) === key && at(l.to.node) !== key);
    nodes.set(key, { key, kind: 'fold', tint: fold.tint, label: fold.label, describe: `${fold.describe}. Tab enters it`, enter: key, watch: fold.watch, value: fold.gameplay, index: Math.min(...members.map((n) => n.index ?? Infinity)),
      inputs: socketsAt(into, 'to', (l) => crossDef(full, l, 'to', key)), outputs: socketsAt(out, 'from', (l) => crossDef(full, l, 'from', key)), rules: members.flatMap((n) => n.rules ?? []) });
  }
  const end = (key) => at(key) ?? key, chains = Object.fromEntries(Object.entries(CHAINS).filter(([part]) => part === 'pose' || !folds.some(([k]) => k === 'pipeline')).map(([part, c]) => [part, { ...c, head: end(c.head), tail: end(c.tail) }]));
  const graph = { ...full, full, nodes, links: links.filter((l) => l.from.node !== l.to.node), chains };
  return withView({ ...graph, frames: framesOf(graph) });
}
// a fold entered: its nodes along their own spine, what they take from outside given by its input, what they give by its output
function foldedGraph(id, data, key) {
  const full = buildGraph(id, data), fold = full && foldsOf(full.character)[key]; if (!fold) return null;
  const inside = (k) => fold.has(full.nodes.get(k)), crossing = (side) => full.links.filter((l) => inside(l[side === 'to' ? 'from' : 'to'].node) && !inside(l[side].node));
  const nodes = new Map([...full.nodes].filter(([k]) => inside(k)));
  // (each socket of the input and output named as the outside node's it stands for)
  const given = socketsAt(crossing('from'), 'from', (l) => crossDef(full, l, 'from', key)), taken = socketsAt(crossing('to'), 'to', (l) => ({ ...crossDef(full, l, 'to', key), multi: !l.value && crossing('to').filter((m) => m.to.socket === l.to.socket).length > 1 }));
  if (given.length) nodes.set('input', { key: 'input', kind: 'groupin', label: 'Group Input', describe: `What ${fold.label} takes from the Character's graph`, inputs: [], outputs: given });
  nodes.set('output', { key: 'output', kind: 'groupout', label: 'Group Output', describe: `What ${fold.label} gives the Character's graph`, inputs: taken, outputs: [] });
  const links = moved(full.links, (l, side) => (inside(l[side].node) ? l[side] : side === 'from' ? (inside(l.to.node) ? { node: 'input', socket: crossId(l, 'from') } : null) : (inside(l.from.node) ? { node: 'output', socket: crossId(l, 'to') } : null)));
  const ends = { pipeline: { tail: 'output' }, finishing: { head: 'input', tail: 'output' } }[key];
  const chains = Object.fromEntries(Object.entries(CHAINS).filter(([, c]) => ends && (inside(c.head) || inside(c.tail))).map(([part, c]) => [part, { ...c, ...(part === 'pose' && ends) }]));
  return withView({ ...full, id: key, group: key, fold: key, list: fold.list, label: fold.label, full, nodes, links, chains, frames: [], prefix: `${key}/` });
}

// each node collapsed (H) or shown whole (Ctrl H) as the graph's interface data says (`whole`: always); else its linked sockets alone
function withView(graph) {
  const { hidden = [], showSockets = [] } = graph.character.ui ?? {}, own = (k) => (graph.prefix ?? '') + k;
  for (const node of graph.nodes.values()) Object.assign(node, { hidden: hidden.includes(own(node.key)), open: !!node.whole || showSockets.includes(own(node.key)) });
  return graph;
}

// ---- frames: a section's each, around its nodes by their role, then the frames the person made (ui.frames), whose
// nodes leave their section's: a group named for what it does, as Archery
function framesOf({ character, nodes }) {
  const tagged = new Set((character.ui?.frames ?? []).flatMap((f) => f.nodes)), all = [...nodes.values()].filter((n) => !tagged.has(n.key) && n.kind !== 'fold');
  const folds = foldsOf(character), foldOf = (label) => Object.keys(FOLDS).find((k) => FOLDS[k].label === label);
  return [...SECTIONS.map((s) => ({ key: `part:${s.label}`, label: s.label, describe: s.describe, part: true, fold: foldOf(s.label), nodes: all.filter(s.has).map((n) => n.key) })).filter((f) => f.nodes.length > 1),
    // (a State Machine's groups of states are its own, shown inside it)
    ...(character.ui?.frames ?? []).flatMap((f, i) => (f.nodes.some((k) => k.startsWith('machine:')) ? [] : [{ key: `frame:${i}`, label: f.label, index: i, ...(folds[`frame:${i}`] && { fold: `frame:${i}` }), nodes: f.nodes.filter((k) => nodes.has(k)) }]))];
}

// ---- edits: each the command that makes it, { command, input }, or { refused } with the reason; a folded graph's on the
// whole graph, a fold's socket (or a fold's input or output, entered) standing for the node it links inside (or outside)
function inner(graph, end, side) {
  const node = graph.nodes.get(end.node), other = side === 'from' ? 'to' : 'from';
  const fold = node?.kind === 'fold' ? foldsOf(graph.character)[end.node] : graph.fold && (end.node === 'input' || end.node === 'output') && foldsOf(graph.character)[graph.fold];
  if (!fold) return end;
  const within = (k) => fold.has(graph.full.nodes.get(k)), entered = node.kind !== 'fold';
  const l = graph.full.links.find((x) => crossId(x, side) === end.socket && within(x[entered ? other : side].node) !== within(x[entered ? side : other].node) && within(x[entered ? other : side].node));
  return l ? { ...end, node: l[side].node, socket: l[side].socket } : end;
}
const innerLink = (graph, link) => ({ ...link, from: inner(graph, link.from, 'from'), to: inner(graph, link.to, 'to') });
// a link's source as the whole graph has it: its node, its output and the name its values go by ("<node name>.<output>")
export function sourceOf(graph, link) {
  const end = inner(graph, link.from, 'from'), node = (graph.full ?? graph).nodes.get(end.node);
  return { node, socket: end.socket, name: node && `${node.label}.${end.socket}` };
}
// the links of one type between two folds as one bus, a socket for it on each fold in place of theirs, but for the
// folds `open` (selected, or the bus hovered); each bus link lists the links it carries
export function bundled(graph, open = []) {
  const groups = new Map(), typeOf = (l) => graph.nodes.get(l.from.node).outputs.find((s) => s.id === l.from.socket)?.type;
  for (const l of graph.links) {
    const ends = [l.from.node, l.to.node];
    if (ends.some((k) => graph.nodes.get(k)?.kind !== 'fold' || open.includes(k))) continue;
    const key = `${ends.join('>')}:${typeOf(l)}`;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  const buses = [...groups].filter(([, list]) => list.length > 1); if (!buses.length) return graph;
  const carried = new Set(buses.flatMap(([, list]) => list)), nodes = new Map(graph.nodes), links = graph.links.filter((l) => !carried.has(l));
  // (a socket goes into the bus only when every link at it does)
  const only = (side, list) => new Set(list.map((l) => l[side].socket).filter((id) => graph.links.every((m) => m[side].node !== list[0][side].node || m[side].socket !== id || carried.has(m))));
  const swap = (sockets, ids, bus) => { const at = sockets.findIndex((s) => ids.has(s.id)); return at < 0 ? [...sockets, bus] : [...sockets.slice(0, at), bus, ...sockets.slice(at).filter((s) => !ids.has(s.id))]; };
  for (const [key, list] of buses) {
    const from = nodes.get(list[0].from.node), to = nodes.get(list[0].to.node), type = typeOf(list[0]);
    const bus = { id: `bus:${key}`, type, label: `${list.length} ${SOCKETS[type].label.toLowerCase()}${type === 'value' ? 's' : ''}`, bus: true,
      names: list.map((l) => from.outputs.find((s) => s.id === l.from.socket)?.label ?? l.from.socket) };
    nodes.set(from.key, { ...from, outputs: swap(from.outputs, only('from', list), bus) });
    nodes.set(to.key, { ...to, inputs: swap(to.inputs, only('to', list), bus) });
    links.push({ from: { node: from.key, socket: bus.id }, to: { node: to.key, socket: bus.id }, bus: list });
  }
  return { ...graph, nodes, links };
}
// a link's key by its ends, as ui.wires keeps it
export const wireKey = (link) => `${link.from.node}.${link.from.socket}>${link.to.node}.${link.to.socket}`;
const refused = (reason) => ({ refused: reason });
const set = (path, value) => ({ command: 'data.set', input: { path, value } });
const setMany = (edits) => (edits.length === 1 ? set(edits[0].path, edits[0].value) : { command: 'data.set_many', input: { edits } });
const labelOf = (graph, key) => graph.nodes.get(key)?.label ?? key;
const without = (record, keys) => Object.fromEntries(Object.entries(record).filter(([k]) => !keys.includes(k)));
const placeKey = (graph, key) => (graph.prefix ?? '') + key;
// a node of the graph, or a rule shown as a row of a behaviour's node
export function nodeOf(graph, key) {
  const row = !graph.nodes.has(key) && [...graph.nodes.values()].flatMap((n) => n.rules ?? []).find((r) => r.key === key);
  return graph.nodes.get(key) ?? (row ? { key, kind: 'rule', rule: row.id, label: row.label, linked: row.on, inputs: [], outputs: [socket('move')] } : graph.full?.nodes.get(key));
}

// where a node sits in a layer chain: the part and its place (-1 for the head, the part's length for the tail)
function inChain(graph, key) {
  const node = graph.nodes.get(key);
  for (const [part, chain] of Object.entries(graph.chains)) {
    const layers = partOf(applied(graph.character.layers), part);
    if (key === chain.head) return { part, at: -1, layers };
    if (key === chain.tail) return { part, at: layers.length, layers };
    if (node?.kind === 'layer' && node.part === part) return { part, at: applied(graph.character.layers).indexOf(graph.character.layers[node.index]) - layers[0], layers };
  }
  return null;
}
// a layer moved to just after another node of its chain, as layer.move takes it (indices in the applied order); a layer
// moved by hand before goes back to its own place in the chain
function moveAfter(graph, key, after) {
  const node = graph.nodes.get(key), there = inChain(graph, after), here = inChain(graph, key);
  if (!there || there.part !== node.part) return refused(`${node.label} is a ${graph.chains[node.part].label} layer: it runs between ${labelOf(graph, graph.chains[node.part].head)} and ${labelOf(graph, graph.chains[node.part].tail)}`);
  const offset = there.layers[0], from = offset + here.at, to = offset + Math.min(there.layers.length - 1, there.at < here.at ? there.at + 1 : there.at);
  if (from === to) return refused(`${node.label} already runs there`);
  const placed = graph.character.ui?.nodes ?? {};
  if (!placed[key]) return { command: 'layer.move', input: { path: `${graph.path}.layers`, from, to } };
  return setMany([{ path: `${graph.path}.layers`, value: movedLayer(graph.character.layers, from, to) }, { path: `${graph.path}.ui.nodes`, value: without(placed, [key]) }]);
}

// the rules followed with `moved` put at a slot of the Rules input (before the rules it gives now), else after the last
// rule the input gives
function rulesAt(graph, moved, slot) {
  const rest = graph.character.rules.filter((r) => !moved.includes(r)), given = graph.slots.flat().filter((r) => !moved.includes(r));
  const anchor = slot === undefined ? undefined : graph.slots.slice(slot).flat().find((r) => !moved.includes(r));
  const at = anchor ? rest.indexOf(anchor) : given.length ? rest.indexOf(given.at(-1)) + 1 : rest.length;
  return [...rest.slice(0, at), ...moved, ...rest.slice(at)];
}
// a rule turned on, before the first one followed that comes after it as the behaviours and their presets order them;
// one of its own goes last
function followed(rules, id, rows) {
  const order = (r) => rows.find((x) => x.id === r)?.order ?? null;
  const mine = order(id), next = mine === null ? -1 : rules.findIndex((r) => order(r) > mine);
  return next < 0 ? [...rules, id] : [...rules.slice(0, next), id, ...rules.slice(next)];
}
// the rules followed set to `rules`, as edits: a behaviour's node left with none on keeps its place, so it stays shown,
// and a rule of its own turned off stays a row of Rules
function rulesEdits(graph, rules) {
  const main = graph.main ?? graph, lists = [...main.nodes.values()].filter((n) => n.kind === 'behaviour'), placed = graph.character.ui?.nodes ?? {};
  const emptied = lists.filter((l) => onRules(l).length && !onRules(l).some((r) => rules.includes(r)) && !placed[l.key]);
  const dropped = lists.filter((l) => l.behaviour === OWN.id).flatMap(onRules).filter((r) => !rules.includes(r) && !placed[`rule:${r}`]);
  const boxes = emptied.length ? layout(main) : null, keep = { ...Object.fromEntries(emptied.map((l) => [l.key, [boxes.get(l.key).x, boxes.get(l.key).y]])), ...Object.fromEntries(dropped.map((r) => [`rule:${r}`, [0, 0]])) };
  return [{ path: `${graph.path}.rules`, value: rules }, ...(Object.keys(keep).length ? [{ path: `${graph.path}.ui.nodes`, value: { ...placed, ...keep } }] : [])];
}
const rows = (graph) => [...(graph.main ?? graph).nodes.values()].flatMap((n) => n.rules ?? []);

// rules turned on or off for the Character: on, each takes its place among its behaviour's; off, it stays a row turned off
export function followEdit(graph, ids, on) {
  const now = graph.character.rules, value = on ? ids.reduce((rules, id) => (rules.includes(id) ? rules : followed(rules, id, rows(graph))), now) : now.filter((r) => !ids.includes(r));
  if (String(value) === String(now)) return refused(on ? 'already followed' : 'not followed');
  return setMany(rulesEdits(graph, value));
}

// a link from an output to an input ({ node, socket, slot? }): a layer placed after a node of its chain, a rule or a
// behaviour's rules followed at a slot of the Rules input, or why the runtime cannot run it
export function linkEdit(graph, from, to) {
  if (graph.machine) return machineLinkEdit(graph, from, to);
  if (graph.full) return linkEdit(graph.full, inner(graph, from, 'from'), inner(graph, to, 'to'));
  const a = nodeOf(graph, from.node), b = graph.nodes.get(to.node);
  if (!a || !b) return refused('no such node');
  if (from.node === to.node) return refused('a node cannot feed itself');
  const out = a.outputs.find((s) => s.id === from.socket) ?? a.outputs[0], into = b.inputs.find((s) => s.id === to.socket) ?? b.inputs.find((s) => s.type === out?.type);
  if (!out || !into) return refused(out ? `${b.label} takes no ${SOCKETS[out.type].label}` : `${a.label} gives nothing`);
  if (out.type !== into.type) return refused(`${SOCKETS[out.type].label} cannot feed ${SOCKETS[into.type].label}`);
  if (a.kind === 'rule' || a.kind === 'behaviour') {
    if (into.id !== 'rules') return refused('a rule feeds the Warp stage\'s Rules');
    const on = a.kind === 'behaviour' ? onRules(a) : [], value = rulesAt(graph, on.length ? on : rulesOf(a), to.slot);
    return String(value) === String(graph.character.rules) ? refused(`${a.label} is already followed there`) : setMany(rulesEdits(graph, value));
  }
  const existing = graph.links.some((l) => l.from.node === from.node && l.to.node === to.node);
  if (existing) return refused(`${a.label} already feeds ${b.label}`);
  if (b.kind === 'layer') return moveAfter(graph, b.key, a.key);
  if (a.kind === 'layer' && b.key === graph.chains[a.part]?.tail) return moveAfter(graph, a.key, b.key);
  return refused(`the stages run in a fixed order: ${a.label} cannot feed ${b.label}`);
}

// a link taken away: rules the character no longer follows (a behaviour's node stays); any other link is what the
// runtime runs
export function unlinkEdit(graph, link) {
  if (graph.machine) return [link.from.node, link.to.node].some((k) => k.startsWith('transition:')) ? machineDeleteEdit(graph, [link.from.node, link.to.node].filter((k) => k.startsWith('transition:'))) : refused('Entry always leads to the first state');
  if (graph.full) return unlinkEdit(graph.full, innerLink(graph, link));
  const a = nodeOf(graph, link.from.node);
  if (a?.kind === 'rule' || a?.kind === 'behaviour') return setMany(rulesEdits(graph, graph.character.rules.filter((r) => !rulesOf(a).includes(r))));
  if (a?.kind === 'driver') return set(`${graph.path}.drivers`, graph.character.drivers.filter((_, i) => i !== a.index));
  if (a?.kind === 'layer' || graph.nodes.get(link.to.node)?.kind === 'layer') return refused('a layer stays in its chain: mute it (M) or delete it (X)');
  return refused('the stages run in a fixed order, always linked');
}

// a node dropped onto a link: an existing layer moved there, or a new layer of a kind added there
export function insertEdit(graph, link, { node, kind }) {
  if (graph.full) return insertEdit(graph.full, innerLink(graph, link), { node, kind });
  if (!link.part) return refused('layers go into the coefficient chain or the pose chain');
  if (kind) {
    const part = layerKinds.get(kind)?.stage; if (!part) return refused(`no layer kind ${kind}`);
    const chain = graph.chains[part] ?? CHAINS[part];
    if (part !== link.part) return refused(`a ${chain.label} layer runs between ${labelOf(graph, chain.head)} and ${labelOf(graph, chain.tail)}`);
    const there = inChain(graph, link.from.node);
    return { command: 'layer.add', input: { path: `${graph.path}.layers`, kind, at: (there.layers[0] ?? partOf(applied(graph.character.layers), 'coefficients').length) + there.at + 1 } };
  }
  if (link.from.node === node || link.to.node === node) return refused(`${labelOf(graph, node)} already runs there`);
  return graph.nodes.get(node)?.kind === 'layer' ? moveAfter(graph, node, link.from.node) : refused('only layers go into a chain');
}

// nodes deleted: layers leave the stack, rules and behaviours' rules the character (the Rule datablocks stay), frames go;
// stages always run
export function deleteEdit(graph, keys) {
  if (graph.machine) return machineDeleteEdit(graph, keys);
  const picked = keys.map((k) => nodeOf(graph, k)).filter(Boolean), c = graph.character, edits = [];
  const layers = picked.filter((n) => n.kind === 'layer').map((n) => n.index), rules = picked.filter((n) => n.kind === 'rule' || n.kind === 'behaviour').flatMap(rulesOf);
  const frames = keys.filter((k) => k.startsWith('frame:')).map((k) => +k.slice(6));
  if (layers.length) edits.push({ path: `${graph.path}.layers`, value: c.layers.filter((_, i) => !layers.includes(i)) });
  if (rules.length) edits.push({ path: `${graph.path}.rules`, value: c.rules.filter((r) => !rules.includes(r)) });
  const gone = [...picked.filter((n) => ['layer', 'rule', 'behaviour'].includes(n.kind)).map((n) => placeKey(graph, n.key)), ...rules.map((r) => `rule:${r}`)];
  if (gone.some((k) => c.ui?.nodes?.[k])) edits.push({ path: `${graph.path}.ui.nodes`, value: without(c.ui.nodes, gone) });
  if (frames.length) edits.push({ path: `${graph.path}.ui.frames`, value: c.ui.frames.filter((_, i) => !frames.includes(i)) });
  const drivers = picked.filter((n) => n.kind === 'driver').map((n) => n.index);
  if (drivers.length) edits.push({ path: `${graph.path}.drivers`, value: c.drivers.filter((_, i) => !drivers.includes(i)) });
  if (edits.length) return setMany(edits);
  return refused(picked.length ? `${picked.map((n) => n.label).join(', ')}: a stage always runs; choose its method instead` : 'nothing selected');
}

// nodes muted or unmuted, each toggled as Blender's mute does: a layer's mute is its enable, a rule's whether it is
// followed (a behaviour's rules all on, else all off)
export function muteEdit(graph, keys) {
  const picked = keys.map((k) => nodeOf(graph, k)).filter(Boolean), layers = picked.filter((n) => n.kind === 'layer'), muting = picked.filter((n) => n.mutable && n.path);
  const rules = picked.filter((n) => n.kind === 'rule' || n.kind === 'behaviour').flatMap(rulesOf);
  if (!layers.length && !rules.length && !muting.length) return refused('only layers, rules and Latent Synthesis mute: the other stages always run');
  const on = !rules.every((r) => graph.character.rules.includes(r));
  const follow = rules.length ? rulesEdits(graph, on ? rules.reduce((list, id) => (list.includes(id) ? list : followed(list, id, rows(graph))), graph.character.rules) : graph.character.rules.filter((r) => !rules.includes(r))) : [];
  return setMany([...layers.map((n) => ({ path: `${n.path}.enabled`, value: n.muted })), ...muting.map((n) => (n.pick ? { path: `${n.path}.muted`, value: !n.muted } : { path: n.path, value: { method: stages.get(n.stage).methods.keys().next().value, settings: {}, muted: true } })), ...follow]);
}

// nodes moved to new places (px), kept with the Character as interface data
export const moveEdit = (graph, places) => set(`${graph.path}.ui.nodes`, { ...graph.character.ui?.nodes, ...Object.fromEntries(Object.entries(places).map(([k, p]) => [placeKey(graph, k), p])) });
// the graph laid out again: its nodes moved by hand back in their places; a node shown by its place alone (a rule or a
// behaviour none of whose rules are followed) keeps one, the layout's
export function arrangeEdit(graph) {
  const prefix = graph.prefix ?? '', places = graph.character.ui?.nodes ?? {}, auto = layout(graph, { placed: false });
  const own = (k) => (prefix ? k.startsWith(prefix) : !k.includes('/')), shownBy = (k) => !prefix && (k.startsWith('rule:') || (k.startsWith('behaviour:') && !onRules(graph.nodes.get(k) ?? { rules: [] }).length));
  const kept = Object.entries(places).filter(([k]) => !own(k) || shownBy(k)).map(([k, p]) => { const box = own(k) && auto.get(k.slice(prefix.length)); return [k, box ? [box.x, box.y] : p]; });
  return set(`${graph.path}.ui.nodes`, Object.fromEntries(kept));
}
// nodes collapsed to their header (H), or shown whole (Ctrl H), each toggled; `list`: hidden or showSockets
export function toggleEdit(graph, keys, list) {
  const picked = keys.filter((k) => graph.nodes.has(k)).map((k) => placeKey(graph, k)), now = graph.character.ui?.[list] ?? [];
  if (!picked.length) return refused('select the nodes to toggle');
  const on = !picked.every((k) => now.includes(k));
  return set(`${graph.path}.ui.${list}`, on ? [...new Set([...now, ...picked])] : now.filter((k) => !picked.includes(k)));
}

// nodes joined in a new frame, out of the frames they were in
export function joinEdit(graph, keys, label = 'Frame') {
  const picked = keys.filter((k) => graph.nodes.has(k));
  if (!picked.length) return refused('select the nodes to frame');
  const frames = (graph.character.ui?.frames ?? []).map((f) => ({ ...f, nodes: f.nodes.filter((k) => !picked.includes(k)) })).filter((f) => f.nodes.length);
  return set(`${graph.path}.ui.frames`, [...frames, { label, nodes: picked }]);
}

// the node kinds the Add menu offers, from the registries: each stage's methods, each layer kind, each rule situation, each behaviour
export const addable = (data) => ({
  stages: [...stages.values()].map((s) => ({ stage: s.name, label: kindLabel(s.name), when: s.when, methods: [...s.methods.values()].map((m) => ({ name: m.name, describe: m.describe })) })),
  layers: [...layerKinds.values()].map((k) => ({ kind: k.kind, label: k.node?.label ?? kindLabel(k.kind), part: k.stage, category: categoryOf(k), describe: k.describe })),
  situations: [...situations.values()].map((k) => ({ situation: k.kind, label: k.label, describe: k.describe })),
  behaviours: behavioursIn(data).map(({ id, label, describe }) => ({ behaviour: id, label, describe })),
});

// layer nodes made a Group of the id given: the group ({ part, layers }), and the stack with a group layer in their place
export function groupEdit(graph, keys, id) {
  if (graph.full) return groupEdit(graph.full, keys, id);
  const known = keys.map((k) => graph.nodes.get(k)).filter(Boolean), picked = known.filter((n) => n.kind === 'layer');
  if (!picked.length || picked.length < known.length) return refused('select layer nodes to group: stages, rules and drivers stay where the runtime runs them');
  const parts = new Set(picked.map((n) => n.part));
  if (parts.size > 1) return refused('a group holds layers of one part: coefficient or pose');
  const [part] = parts, layers = graph.character.layers, chosen = picked.map((n) => n.index).sort((a, b) => a - b), kept = layers.filter((_, i) => !chosen.includes(i));
  const layer = Layer.parse({ kind: 'group', name: uniqueName(kept, kindLabel(id)), settings: { group: id, part } });
  return { group: { part, layers: chosen.map((i) => layers[i]) }, stack: layers.flatMap((l, i) => (i === chosen[0] ? [layer] : chosen.includes(i) ? [] : [l])) };
}

// group nodes ungrouped: each group layer replaced by its group's layers, weighted and enabled by it (the Group stays)
export function ungroupEdit(graph, keys, groups = {}) {
  if (graph.full) return ungroupEdit(graph.full, keys, groups);
  const picked = keys.map((k) => graph.nodes.get(k)).filter((n) => n?.kind === 'layer' && groups[n.group]);
  if (!picked.length) return refused('select a group node to ungroup');
  const layers = graph.character.layers.flatMap((l, i) => (!picked.some((n) => n.index === i) ? [l]
    : groups[l.settings.group].layers.map((m) => ({ ...m, weight: m.weight * l.weight, enabled: l.enabled && m.enabled }))));
  return set(`${graph.path}.layers`, layers.reduce((named, l) => [...named, { ...l, name: uniqueName(named, l.name) }], []));
}
