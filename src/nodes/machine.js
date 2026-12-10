// A State Machine as nodes, as Unity's Animator and Unreal's state machine editor show one. Outside, its node takes a
// value for each name it reads: the Character's parameters from a Character node (Intent feeding it), each action from
// an Action node, a value node's output by its wire; a name nothing gives is a broken input. Tab enters it: Parameters
// on the left, Entry, Any State and its aliases, each state a node, each transition a small node between two states, a
// row per condition wired from the parameter it reads, drawn as a named variable (hover to see the wire).
import { PARAMETERS, namesRead, State, Transition, Alias } from '../motion/layers/state-machine.js';
import { kindLabel } from '../motion/stack.js';
import { actionNamed } from '../input/actions.js';
import { refsIn } from '../ui/props/schema.js';

const value = (id, label = kindLabel(id), extra) => ({ id, type: 'value', label, ...extra });
const STATE = { id: 'state', type: 'state', label: 'State' };
const ASPECT = { pressed: 'Pressed', released: 'Released', 'held for': 'Held For', true: 'Held', false: 'Held', above: 'Value', below: 'Value' };

// what gives a name a State Machine reads: the Character, an action, a value node's output ("<node>.<output>"), or none
export function sourceOfName(name, data, labels) {
  if (name in PARAMETERS) return { kind: 'character' };
  const at = name.lastIndexOf('.');
  if (at > 0 && labels.has(name.slice(0, at))) return { kind: 'value' };
  return actionNamed(name, data) ? { kind: 'action', action: actionNamed(name, data) } : null;
}

// outside: each State Machine node's inputs, one a name it reads, wired from the Character, an Action node or a value
// node's output; Intent feeds the Character
export function addMachineInputs(nodes, link, character, data) {
  const machines = [...nodes.values()].filter((n) => n.layerKind === 'state-machine'), labels = new Set([...nodes.values()].map((n) => n.label));
  for (const node of machines) for (const [name, how] of namesRead(character.layers[node.index].settings ?? {})) {
    const source = sourceOfName(name, data, labels), aspects = [...new Set([...how].map((h) => ASPECT[h] ?? 'Value'))].join(', ');
    node.inputs.push(value(name, name, { broken: !source && `Nothing gives ${name}: it reads as 0` }));
    if (source?.kind === 'value') node.bindings.push({ id: name, input: name });
    if (source?.kind === 'character') {
      if (!nodes.has('character')) nodes.set('character', { key: 'character', kind: 'character', tint: 'category-input', label: 'Character', describe: "The Character's parameters each frame, as Intent moves it: how fast it goes, whether it is on the ground or in the air, and the view's pitch",
        inputs: [{ id: 'intent', type: 'intent', label: 'Intent' }], outputs: Object.entries(PARAMETERS).map(([id, describe]) => value(id, kindLabel(id), { describe })) });
      link('character', name, node.key, name, { value: true });
    }
    if (source?.kind === 'action') {
      const key = `action:${name}`, was = nodes.get(key);
      nodes.set(key, { key, kind: 'action', tint: 'category-input', label: source.action.label, name, describe: source.action.describe, inputs: [], outputs: [value('value', was ? 'Value' : aspects)] });
      link(key, 'value', node.key, name, { value: true });
    }
  }
  if (nodes.has('character')) link('intent', 'intent', 'character', 'intent', { fixed: true });
}

const fromKey = (t, states, aliases) => (t.from === 'Any' ? 'any' : states.some((s) => s.name === t.from) ? `state:${t.from}` : aliases.some((a) => a.name === t.from) ? `alias:${t.from}` : null);
const clipName = (data, id) => (id ? (data.clips?.[id]?.name ?? id).split('/').at(-1) : 'nothing');
// a condition as a row reads: "speed above 1.5", "jump pressed", "not grounded"
export const conditionText = ({ if: name, is, value: v }) => ({ true: name, false: `not ${name}`, 'held for': `${name} held ${v} s` }[is] ?? (['pressed', 'released'].includes(is) ? `${name} ${is}` : `${name} ${is} ${v}`));

// inside: a State Machine layer's graph, by its node's enter key (machine:<layer name>, then /<group path> inside a
// group), its places the Character's kept apart by that key
export function buildMachineGraph(main, data, key) {
  const index = main?.character.layers.findIndex((l) => l.kind === 'state-machine' && (key === `machine:${l.name}` || key.startsWith(`machine:${l.name}/`)));
  if (!(index >= 0)) return null;
  const layer = main.character.layers[index], base = `machine:${layer.name}`, view = key.slice(base.length + 1);
  const flat = flatMachine(main, data, index);
  return flat && { ...viewed(flat, groupsOf(main.character, base), view, base), id: key, group: key, view, base, up: view ? (view.includes('/') ? `${base}/${view.slice(0, view.lastIndexOf('/'))}` : base) : null,
    label: view ? view.split('/').at(-1) : layer.name, prefix: `${key}/` };
}
function flatMachine(main, data, index) {
  const layer = main.character.layers[index], settings = layer.settings ?? {}, { states = [], transitions = [], aliases = [] } = settings;
  const path = `${main.path}.layers[${index}].settings`, runtimeKey = `/${layer.name}`, nodes = new Map(), links = [];
  const add = (node) => nodes.set(node.key, { whole: true, runtimeKey, buffer: settings.buffer ?? 0.25, inputs: [], outputs: [], ...node });
  const link = (from, out, to, into, extra) => links.push({ from: { node: from, socket: out }, to: { node: to, socket: into }, ...extra });
  const labels = new Set([...main.nodes.values()].map((n) => n.label)), read = namesRead(settings);
  add({ key: 'parameters', kind: 'parameters', tint: 'category-input', label: 'Parameters', describe: 'Every name the State Machine reads, with its value now: the Character\'s, each action\'s and the graph\'s inputs',
    outputs: [...read].map(([name, how]) => value(name, name, { how: [...how], broken: !sourceOfName(name, data, labels) && `Nothing gives ${name}: it reads as 0` })) });
  add({ key: 'entry', kind: 'entry', tint: 'groupin', label: 'Entry', describe: 'Where the State Machine starts: its first state', outputs: [STATE] });
  if (states.length) link('entry', 'state', `state:${states[0].name}`, 'state');
  if (transitions.some((t) => t.from === 'Any')) add({ key: 'any', kind: 'any', tint: 'groupin', label: 'Any State', describe: 'A transition from Any State leaves whichever state plays, but the one it enters', outputs: [STATE] });
  aliases.forEach((a, i) => add({ key: `alias:${a.name}`, kind: 'alias', tint: 'groupin', label: a.name, describe: `Stands for ${a.states.join(', ') || 'no states'}: a transition from it leaves any of them`, path: `${path}.aliases[${i}]`, outputs: [STATE] }));
  states.forEach((s, i) => {
    const points = s.blend?.points ?? [];
    add({ key: `state:${s.name}`, kind: 'state', tint: 'category-animation', state: s.name, label: s.name, path: `${path}.states[${i}]`, describe: points.length ? `Blends ${points.length} Clips by ${s.blend.by}` : `Plays ${clipName(data, s.clip)}`,
      inputs: [{ ...STATE, label: points.length ? `Blend by ${s.blend.by}` : clipName(data, s.clip) }, ...(points.length ? [value('by', s.blend.by)] : [])], outputs: [STATE],
      items: points.map((p, k) => ({ id: `point:${k}`, label: clipName(data, p.clip), value: p.at == null ? 'measured' : `${p.at}` })), blend: points.length ? s.blend : null, previews: refsIn(State, s) });
    if (points.length) link('parameters', s.blend.by, `state:${s.name}`, 'by', { value: true, variable: true });
  });
  transitions.forEach((t, i) => {
    const key = `transition:${t.id || i}`, from = fromKey(t, states, aliases), to = states.some((s) => s.name === t.to) ? `state:${t.to}` : null;
    // (one leaving Any State or an alias is tinted as they are, as Unity marks Any State's)
    add({ key, kind: 'transition', tint: from === `state:${t.from}` ? 'stage' : 'groupin', index: i, conditions: t.when, end: t.end, label: `${t.from === 'Any' ? 'Any State' : t.from} to ${t.to || 'nothing'}`, path: `${path}.transitions[${i}]`, describe: `From ${t.from} to ${t.to}${t.end ? ' at its end' : ''}, cross-fading over ${t.blend} s`,
      broken: (!from || !to) && `No state ${!from ? t.from : t.to}`, inputs: [{ ...STATE, label: t.end ? `At end, ${t.blend} s` : `${t.blend} s` }, ...t.when.map((c, j) => value(`when:${j}`, conditionText(c)))], outputs: [STATE] });
    if (from) link(from, 'state', key, 'state');
    if (to) link(key, 'state', to, 'state');
    t.when.forEach((c, j) => link('parameters', c.if, key, `when:${j}`, { value: true, variable: true }));
  });
  return { machine: true, path: main.path, settingsPath: path, settings, runtimeKey, character: main.character, main, nodes, links, chains: {}, frames: [] };
}

// ---- groups: states framed by hand as any nodes are (ui.frames, each naming the nodes by key), a frame's label the
// group's path ("Combat/Sword"). Only the view groups them: the machine plays flat, as Unity's sub-state machines do. It
// shows a level at a time, each group one node Tab enters, a link crossing a group's border drawn to its node outside
// and to Up inside; Parameters, Entry, Any State and aliases stay at the top, joined to groups by plain wires.
const parentOf = (path) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const within = (path, view) => (view ? path.startsWith(`${view}/`) : !!path);
// a machine's groups: { path: [member key (state:<name>)] }
export const groupsOf = (character, base) => Object.fromEntries((character.ui?.frames ?? []).filter((f) => f.nodes.some((k) => k.startsWith(`${base}/`))).map((f) => [f.label, f.nodes.map((k) => k.slice(base.length + 1))]));
function viewed(flat, groups, view, base) {
  const groupOf = new Map(Object.entries(groups).flatMap(([path, keys]) => keys.map((k) => [k, path])));
  const end = (k, side) => flat.links.find((l) => !l.value && (side === 'from' ? l.to.node === k : l.from.node === k))?.[side].node;
  // (a state is in its frame's group; a transition in its state's, as Unity keeps it with its source, one from Any State
  // or an alias in the group it enters; Parameters wherever the view is)
  const groupOfState = (k) => (flat.nodes.get(k)?.kind === 'state' ? groupOf.get(k) ?? '' : null);
  const pathOf = (k) => { const kind = flat.nodes.get(k)?.kind; return kind === 'parameters' ? view : kind === 'state' ? groupOfState(k) : kind === 'transition' ? groupOfState(end(k, 'from')) ?? groupOfState(end(k, 'to')) ?? '' : ''; };
  const shownAs = (k) => { const p = pathOf(k); return p === view ? k : within(p, view) ? `group:${p.slice(view ? view.length + 1 : 0).split('/')[0]}` : 'up'; };
  if (!view && !groupOf.size) return flat;
  const nodes = new Map([...flat.nodes].filter(([k]) => shownAs(k) === k));
  for (const [k, n] of flat.nodes) {
    const shown = shownAs(k); if (shown === k || shown === 'up' || nodes.has(shown)) continue;
    const path = (view ? `${view}/` : '') + shown.slice(6), states = [...flat.nodes.values()].filter((m) => m.kind === 'state' && (pathOf(m.key) === path || within(pathOf(m.key), path)));
    nodes.set(shown, { whole: true, runtimeKey: flat.runtimeKey, key: shown, kind: 'stategroup', tint: 'category-animation', label: shown.slice(6), path: null, group: path, enter: `${base}/${path}`, members: states,
      transitions: [...flat.nodes.values()].filter((m) => m.kind === 'transition' && (pathOf(m.key) === path || within(pathOf(m.key), path))).map((m) => m.index),
      describe: `${states.length} states grouped: ${states.map((m) => m.label).join(', ')}. Tab enters it`, previews: states.find((m) => m.previews?.length)?.previews ?? [],
      inputs: [{ ...STATE, label: `${states.length} states` }], outputs: [STATE] });
  }
  if (view) nodes.set('up', { whole: true, key: 'up', kind: 'up', tint: 'groupin', label: parentOf(view).split('/').at(-1) || 'Top', describe: 'What lies outside this group: transitions in from it and out to it. Tab leaves', inputs: [STATE], outputs: [STATE] });
  const links = new Map();
  for (const l of flat.links) {
    const from = shownAs(l.from.node), to = shownAs(l.to.node);
    if (from === to || (l.value && (from !== l.from.node || to !== l.to.node))) continue;
    const m = { ...l, from: from === l.from.node ? l.from : { node: from, socket: 'state' }, to: to === l.to.node ? l.to : { node: to, socket: 'state' } };
    links.set(`${m.from.node}.${m.from.socket}>${m.to.node}.${m.to.socket}`, m);
  }
  return { ...flat, nodes, links: [...links.values()] };
}

// ---- edits inside a State Machine, each the data.set of its settings' lists ({ refused } with the reason)
const refused = (reason) => ({ refused: reason });
const setLists = (graph, lists) => ({ command: 'data.set_many', input: { edits: Object.entries(lists).map(([list, value]) => ({ path: `${graph.settingsPath}.${list}`, value })) } });
const nameOf = (graph, key) => (key === 'any' ? 'Any' : graph.nodes.get(key)?.label);
// a free name for a new state or alias: `base`, else `base.001`
export const freeName = (graph, base) => { const taken = new Set([...graph.settings.states ?? [], ...graph.settings.aliases ?? []].map((s) => s.name)); for (let n = 0; ; n++) { const name = n ? `${base}.${String(n).padStart(3, '0')}` : base; if (!taken.has(name)) return name; } };

// a wire drawn: from a state, Any State or an alias to a state, a new transition; Entry to a state, its first state; a
// transition's end moved to another state; a parameter to a condition, the name it reads
export function machineLinkEdit(graph, from, to) {
  const a = graph.nodes.get(from.node), b = graph.nodes.get(to.node), { states = [], transitions = [] } = graph.settings;
  if (!a || !b) return refused('no such node');
  if (a.kind === 'parameters') {
    if (b.kind !== 'transition' || !to.socket?.startsWith('when:')) return refused('a parameter feeds a condition of a transition');
    const j = +to.socket.slice(5);
    return setLists(graph, { transitions: transitions.map((t, i) => (i === b.index ? { ...t, when: t.when.map((c, k) => (k === j ? { ...c, if: from.socket } : c)) } : t)) });
  }
  if (b.kind === 'transition' && a.kind !== 'transition') return setLists(graph, { transitions: transitions.map((t, i) => (i === b.index ? { ...t, from: nameOf(graph, from.node) } : t)) });
  if (b.kind !== 'state') return refused('a transition enters a state');
  if (a.kind === 'entry') return setLists(graph, { states: [states.find((s) => s.name === b.state), ...states.filter((s) => s.name !== b.state)] });
  if (a.kind === 'transition') return setLists(graph, { transitions: transitions.map((t, i) => (i === a.index ? { ...t, to: b.state } : t)) });
  if (a.key === b.key) return refused('a state cannot enter itself');
  return setLists(graph, { transitions: [...transitions, Transition.parse({ from: nameOf(graph, from.node), to: b.state })] });
}
// nodes deleted: states (with the transitions to and from them, and out of the aliases), transitions and aliases
export function machineDeleteEdit(graph, keys) {
  const picked = keys.map((k) => graph.nodes.get(k)).filter(Boolean), { states = [], transitions = [], aliases = [] } = graph.settings;
  const gone = new Set(picked.filter((n) => n.kind === 'state' || n.kind === 'alias').map((n) => n.label)), cut = new Set(picked.filter((n) => n.kind === 'transition').map((n) => n.index));
  if (!gone.size && !cut.size) return refused(picked.length ? 'Parameters, Entry and Any State are the State Machine\'s own' : 'nothing selected');
  return setLists(graph, { states: states.filter((s) => !gone.has(s.name)), transitions: transitions.filter((t, i) => !cut.has(i) && !gone.has(t.from) && !gone.has(t.to)),
    aliases: aliases.filter((a) => !gone.has(a.name)).map((a) => ({ ...a, states: a.states.filter((s) => !gone.has(s)) })) });
}
// a state, alias or group renamed, and every transition, alias and frame naming it
export function machineRenameEdit(graph, key, name) {
  const node = graph.nodes.get(key), { states = [], transitions = [], aliases = [] } = graph.settings, was = node?.label;
  if (node?.kind === 'stategroup') return renameGroup(graph, node.group, name);
  if (node?.kind !== 'state' && node?.kind !== 'alias') return refused('only states, aliases and groups have names');
  if (!name.trim() || name === was) return refused('give it a new name');
  if ([...states, ...aliases].some((s) => s.name === name)) return refused(`${name} is taken`);
  const renamed = (n) => (n === was ? name : n), member = (k) => (k === `${graph.base}/state:${was}` ? `${graph.base}/state:${name}` : k);
  const edit = setLists(graph, { states: states.map((s) => ({ ...s, name: renamed(s.name) })), aliases: aliases.map((a) => ({ ...a, name: renamed(a.name), states: a.states.map(renamed) })),
    transitions: transitions.map((t) => ({ ...t, from: renamed(t.from), to: renamed(t.to) })) });
  if (framesOf(graph).some((f) => f.nodes.includes(`${graph.base}/state:${was}`))) edit.input.edits.push(setFrames(graph, framesOf(graph).map((f) => ({ ...f, nodes: f.nodes.map(member) }))));
  return edit;
}

// ---- groups of states, each a frame of the Character's ui.frames (see groupsOf): edits of those frames alone
const framesOf = (graph) => graph.character.ui?.frames ?? [];
const setFrames = (graph, frames) => ({ path: `${graph.path}.ui.frames`, value: frames });
const ours = (graph, f) => f.nodes.some((k) => k.startsWith(`${graph.base}/`));
// (this machine's frames of one path merged, the empty dropped)
const tidy = (graph, frames) => [...frames.reduce((m, f, i) => { const k = ours(graph, f) ? f.label : i; if (m.has(k)) m.get(k).nodes.push(...f.nodes); else m.set(k, { ...f, nodes: [...f.nodes] }); return m; }, new Map()).values()].filter((f) => f.nodes.length);
const moveGroups = (graph, from, to) => framesOf(graph).map((f) => (ours(graph, f) && (f.label === from || f.label.startsWith(`${from}/`)) ? { ...f, label: to + f.label.slice(from.length) } : f));
const childNames = (graph) => new Set(Object.keys(groupsOf(graph.character, graph.base)).filter((p) => within(p, graph.view)).map((p) => p.slice(graph.view ? graph.view.length + 1 : 0).split('/')[0]));
// the selected states and groups put in a new group where the view is (Ctrl G)
export function machineGroupEdit(graph, keys, label = 'Group') {
  const picked = keys.map((k) => graph.nodes.get(k)).filter((n) => n?.kind === 'state' || n?.kind === 'stategroup');
  if (!picked.length) return refused('select the states or groups to group');
  const taken = childNames(graph); let name = label; for (let n = 1; taken.has(name); n++) name = `${label}.${String(n).padStart(3, '0')}`;
  const path = graph.view ? `${graph.view}/${name}` : name, members = picked.filter((n) => n.kind === 'state').map((n) => `${graph.base}/${n.key}`);
  let frames = framesOf(graph).map((f) => ({ ...f, nodes: f.nodes.filter((k) => !members.includes(k)) }));
  for (const g of picked.filter((n) => n.kind === 'stategroup')) frames = moveGroups({ ...graph, character: { ui: { frames } } }, g.group, `${path}/${g.label}`);
  return { command: 'data.set_many', input: { edits: [setFrames(graph, tidy(graph, [...frames, { label: path, nodes: members }]))] } };
}
// the selected groups ungrouped (Alt G): what they hold moved up a level
export function machineUngroupEdit(graph, keys) {
  const picked = keys.map((k) => graph.nodes.get(k)).filter((n) => n?.kind === 'stategroup');
  if (!picked.length) return refused('select a group to ungroup');
  let frames = framesOf(graph);
  for (const g of picked) {
    const up = parentOf(g.group);
    frames = frames.flatMap((f) => (!ours(graph, f) ? [f] : f.label === g.group ? (up ? [{ ...f, label: up }] : []) : f.label.startsWith(`${g.group}/`) ? [{ ...f, label: (up ? `${up}/` : '') + f.label.slice(g.group.length + 1) }] : [f]));
  }
  return { command: 'data.set_many', input: { edits: [setFrames(graph, tidy(graph, frames))] } };
}
function renameGroup(graph, group, name) {
  const to = (parentOf(group) ? `${parentOf(group)}/` : '') + name;
  if (!name.trim() || name.includes('/') || to === group) return refused('give it a new name, without /');
  if (childNames(graph).has(name)) return refused(`${name} is taken`);
  return { command: 'data.set_many', input: { edits: [setFrames(graph, moveGroups(graph, group, to))] } };
}
// a new state or alias, its place kept where it was asked for
export function machineAddEdit(graph, what, at) {
  const name = freeName(graph, what === 'alias' ? 'Alias' : 'State'), list = what === 'alias' ? 'aliases' : 'states', make = what === 'alias' ? Alias : State;
  const edit = setLists(graph, { [list]: [...graph.settings[list] ?? [], make.parse({ name })] });
  if (at) edit.input.edits.push({ path: `${graph.path}.ui.nodes`, value: { ...graph.character.ui?.nodes, [`${graph.prefix}${what === 'alias' ? 'alias' : 'state'}:${name}`]: at } });
  return edit;
}
