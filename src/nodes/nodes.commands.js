// The Node Editor's commands, as Blender's node operators: link, unlink, insert, delete, mute, move, frame and select
// nodes of a Character's graph (graph.js). Each edit is the command on the Character, Rule or Pipeline data paths that
// graph.js maps it to, run as one undo step; what the runtime cannot run fails with the reason. A command left without
// its character acts on the active one, and without its nodes on those selected.
import { z } from 'zod';
import { newId, ref } from '../core/refs.js';
import { commands, defineCommand, CommandError } from '../core/commands.js';
import { defineTopic } from '../core/help.js';
import { formatPath } from '../core/paths.js';
import { layoutOf } from '../ui/panels/panel-state.js';
import { Rule, situations } from '../motion/rules.js';
import { RULE_DEFAULTS } from '../motion/authoring.commands.js';
import '../motion/traversal/presets.commands.js';
import '../motion/interact/presets.commands.js';
import { parsePath } from '../core/paths.js';
import { Group } from '../motion/groups.js';
import { Driver } from '../motion/drivers.js';
import { foldsOf, insideGraph, isFolded, mainGraph, nodeOf, linkEdit, unlinkEdit, insertEdit, deleteEdit, muteEdit, moveEdit, arrangeEdit, toggleEdit, followEdit, joinEdit, groupEdit, ungroupEdit } from './graph.js';
import { BEHAVIOURS, behavioursIn } from './behaviours.js';
import { machineAddEdit, machineGroupEdit, machineRenameEdit, machineUngroupEdit } from './machine.js';
import { layout } from './layout.js';
import { selection, clipboard, overlays, legendShown } from './state.js';
import { nodeView, isolatesOf, seesOf, setEyes } from './view.js';
import { copyNodes, pasteNodes } from './clipboard.js';

defineTopic({ name: 'nodes', describe: 'The Node Editor shows a Character\'s motion process as a graph: its pipeline\'s stages, its layers and the rules it follows by behaviour, wired as the runtime runs them',
  doc: 'Node keys: stage:<stage> (stage:synthesis), layer:<layer name> (layer:Reach), behaviour:<behaviour> (behaviour:traversal, behaviour:sit; behaviour:rules for rules of its own), and model, intent, gait, output. A rule is a row of its behaviour\'s node, rule:<rule id>; inside the behaviour (node.group_edit) it is a node. node.follow turns rules on or off; node.link places a layer after a node of its chain, or makes the character follow a rule or a behaviour\'s rules at a slot of the warp; node.insert puts a layer (new, by kind, or one already there) after a node; node.delete, node.mute_toggle, node.move and node.join act on nodes; node.arrange lays the graph out again. The Pipeline\'s stages, the Behaviours, each Slot and a frame of value nodes made by hand, the Character\'s or a Skillset\'s inside its Slot, show folded to one node (node.fold_toggle), as Blender\'s node groups do: node.group_edit enters one (group: pipeline, behaviours, finishing, slot:<name>, frame:<index>, skillset:<id>:frame:<index>), and its nodes keep their keys. Each runs the data path edit it maps to; the graph refuses what the runtime cannot run.' });

defineTopic({ name: 'high-five', describe: 'How a behaviour is made from another: High Five from Touch Things (docs/high-five.md)',
  doc: '1. Select Touch Things in the Node Editor, Shift D: Touch Things.001, a local copy with its rule. 2. Tab into it; set the rule\'s name and label to High Five, tag high-five, height 1.2 to 2. 3. Its layers: Right Hand alone, timing strike, palm ahead; a Transform Bone Lean In before it. 4. Tab out, rename it, link it to the Warp\'s Rules. 5. Play by a target tagged high-five and press Use.' });

const fail = (message) => { throw new CommandError(message); };
// the character named, else the active one, as the Properties editor shows it
function characterOf(ctx, id) {
  const all = ctx.doc.get(['characters']) ?? {}, picked = id ?? ctx.ui?.active?.characters;
  if (id && !all[id]) fail(`no characters["${id}"]`);
  return Object.hasOwn(all, picked ?? '') ? picked : Object.keys(all)[0] ?? fail('no Character: make one with character.new');
}
// the graph a command acts in: a Group's or a behaviour's when named, else the one the editor is inside when no character
// is named, else the character's
function graphOf(ctx, id, group = id ? null : selection.inside) {
  if (!group) return mainGraph(characterOf(ctx, id), ctx.doc.data);
  return insideGraph(group, characterOf(ctx, id), ctx.doc.data) ?? fail(group.startsWith('behaviour:') ? `no ${group} node` : `no groups["${group}"]`);
}
// an edit graph.js mapped, run inside this command's own step
function apply(ctx, edit) {
  if (edit.refused) fail(edit.refused);
  const c = commands.get(edit.command);
  return c.run(ctx, c.input.parse(edit.input));
}
const selectedOr = (nodes, graph) => nodes ?? (selection.character === graph.id ? selection.selected : []);
const freshIn = (ctx, collection, base) => { const taken = ctx.doc.get([collection]) ?? {}; for (let n = 0; ; n++) { const id = n ? `${base}-${n}` : base; if (!taken[id]) return id; } };

const Character = ref('characters', 'The Character; the active one when left out').optional();
const InGroup = z.string().optional().meta({ description: 'A Group\'s id, or a behaviour node\'s key: act in its graph instead' });
const Key = z.string().meta({ description: 'A node\'s key: stage:synthesis, layer:Reach, behaviour:traversal, rule:ledge (a row of its behaviour\'s node), model, intent, gait or output' });
const Nodes = z.array(Key).optional().meta({ description: 'Node keys; the selected nodes when left out' });
const Place = z.tuple([z.number(), z.number()]).meta({ description: 'A place in the graph, px' });

defineCommand({
  name: 'node.link', label: 'Link Nodes', effect: 'edit',
  describe: 'Link a node\'s output to another node\'s input, as the runtime can run it: a layer placed right after a node of its chain, or a rule (or a behaviour\'s rules) the character follows from then on',
  doc: 'Linking Flight to the Reach layer runs Reach first among the pose layers; linking a layer to Balance runs it last; linking a rule or a behaviour to stage:warp adds its rules to the character\'s (slot: its place among the warp\'s Rules links, first match first). Stages always run in their order, so links between them are refused.',
  input: z.object({ character: Character, group: InGroup, from: Key, to: Key, socket: z.string().optional().meta({ description: 'The output it leaves; the first that fits when left out' }),
    into: z.string().optional().meta({ description: 'The input it enters; the first that fits when left out' }), slot: z.number().int().min(0).optional().meta({ description: 'Its place among a multi-input\'s links (the warp\'s rules)' }) }),
  run: (ctx, { character, group, from, to, socket, into, slot }) => apply(ctx, linkEdit(graphOf(ctx, character, group), { node: from, socket }, { node: to, socket: into, slot })),
});

defineCommand({
  name: 'node.unlink', label: 'Unlink Nodes', effect: 'edit',
  describe: 'Take a link away: a rule\'s or a behaviour\'s link to the warp, and the character no longer follows its rules (the Rules stay); the runtime\'s own links stay',
  input: z.object({ character: Character, group: InGroup, from: Key, to: Key }),
  run: (ctx, { character, group, from, to }) => {
    const graph = graphOf(ctx, character, group), row = nodeOf(graph, from)?.kind === 'rule' && { from: { node: from }, to: { node: to } };
    const link = graph.links.find((l) => l.from.node === from && l.to.node === to) ?? row ?? fail(`${from} does not feed ${to}`);
    apply(ctx, unlinkEdit(graph, link));
  },
});

defineCommand({
  name: 'node.insert', label: 'Insert Node', effect: 'edit',
  describe: 'Put a layer into its chain right after a node, as dropping a node on a link does: a layer node already there moved, or a new layer of a kind; a new one without `after` goes at the end of its part',
  input: z.object({ character: Character, group: InGroup, after: Key.optional().meta({ description: 'The node it follows: the head of its chain (stage:synthesis, stage:flight) or a layer' }),
    node: Key.optional().meta({ description: 'A layer node to move' }), kind: z.string().optional().meta({ description: 'A layer kind to add (style, reach, push-out, balance)' }) }),
  run: (ctx, { character, group, after, node, kind }) => {
    const graph = graphOf(ctx, character, group);
    if (!node === !kind) fail('name a layer node to move or a layer kind to add');
    if (!after) return node ? fail('name the node it goes after') : commands.get('layer.add').run(ctx, commands.get('layer.add').input.parse({ path: `${graph.path}.layers`, kind }));
    const follows = (l) => l.part && l.from.node === after, link = graph.links.find(follows) ?? graph.full?.links.find(follows) ?? fail(`${after} is not in a layer chain`);
    apply(ctx, insertEdit(graph, link, { node, kind }));
  },
});

defineCommand({
  name: 'node.delete', label: 'Delete', effect: 'edit',
  describe: 'Delete nodes: a layer leaves the stack, a rule the character (the Rule datablock stays), a frame its nodes; a stage always runs',
  input: z.object({ character: Character, group: InGroup, nodes: Nodes }),
  run: (ctx, { character, group, nodes }) => { const graph = graphOf(ctx, character, group); apply(ctx, deleteEdit(graph, selectedOr(nodes, graph))); },
});

defineCommand({
  name: 'node.mute_toggle', label: 'Toggle Node Mute', effect: 'edit',
  describe: 'Mute or unmute layer nodes (a muted layer is disabled and blends out over its blend time) or Latent Synthesis (its joints rest at the mean pose while the Character still travels)',
  input: z.object({ character: Character, group: InGroup, nodes: Nodes }),
  run: (ctx, { character, group, nodes }) => { const graph = graphOf(ctx, character, group); apply(ctx, muteEdit(graph, selectedOr(nodes, graph))); },
});

defineCommand({
  name: 'node.move', label: 'Move Nodes', effect: 'edit',
  describe: 'Move nodes to places in the graph, kept with the Character as interface data (ui.nodes)',
  input: z.object({ character: Character, group: InGroup, places: z.record(Key, Place).meta({ description: 'Each node\'s new place by its key' }) }),
  run: (ctx, { character, group, places }) => apply(ctx, moveEdit(graphOf(ctx, character, group), places)),
});

defineCommand({
  name: 'node.arrange', label: 'Arrange', effect: 'edit',
  describe: 'Lay the graph out again: each node in its section\'s column, left to right, the pipeline in lanes; nodes moved by hand go back too',
  input: z.object({ character: Character, group: InGroup }),
  run: (ctx, { character, group }) => apply(ctx, arrangeEdit(graphOf(ctx, character, group))),
});

defineCommand({
  name: 'node.follow', label: 'Follow Rules', effect: 'edit',
  describe: 'Turn rules on or off for the Character: on, each takes its place among its behaviour\'s rules; off, it is no longer followed and stays a row of its behaviour\'s node',
  input: z.object({ character: Character, group: InGroup, nodes: Nodes, on: z.boolean().meta({ description: 'On to follow them, off to stop' }) }),
  run: (ctx, { character, group, nodes, on }) => {
    const graph = graphOf(ctx, character, group), ids = selectedOr(nodes, graph).map((k) => nodeOf(graph, k)).filter((n) => n?.kind === 'rule').map((n) => n.rule);
    apply(ctx, ids.length ? followEdit(graph, ids, on) : { refused: 'name rule nodes or rows: rule:<rule id>' });
  },
});

const toggle = (name, label, list, describe) => defineCommand({ name, label, effect: 'edit', describe, input: z.object({ character: Character, group: InGroup, nodes: Nodes }),
  run: (ctx, { character, group, nodes }) => { const graph = graphOf(ctx, character, group); apply(ctx, toggleEdit(graph, selectedOr(nodes, graph), list)); } });
toggle('node.hide_toggle', 'Collapse', 'hidden', 'Collapse the selected nodes to their headers, or expand them again');
toggle('node.hide_socket_toggle', 'Toggle Hidden Node Sockets', 'showSockets', 'Show every socket and field of the selected nodes while they are not selected, or only their linked sockets again');

defineCommand({
  name: 'node.join', label: 'Join in New Frame', effect: 'edit',
  describe: 'Group nodes in a new frame, out of any frame they were in',
  input: z.object({ character: Character, nodes: Nodes, label: z.string().default('Frame') }),
  run: (ctx, { character, nodes, label }) => { const graph = graphOf(ctx, character); apply(ctx, joinEdit(graph, selectedOr(nodes, graph), label)); },
});

defineCommand({
  name: 'node.add_rule', label: 'Add Rule Node', effect: 'edit',
  describe: 'Show a rule in a Character\'s graph, a row of its behaviour\'s node (Rules for its own) turned off until it is turned on or linked to the warp: a new Rule from a situation\'s preset, or one the project has',
  doc: `Presets: ${[...situations.values()].map((k) => `${k.kind} (${k.label})`).join(', ')}; each starts with its situation's natural action and input.`,
  input: z.object({ character: Character, situation: z.enum([...situations.keys()]).optional().meta({ description: 'Make a new Rule for this situation' }),
    rule: ref('rules', 'Show this Rule instead').optional() }),
  run: (ctx, { character, situation, rule }) => {
    const graph = graphOf(ctx, character, null);
    if (!situation === !rule) fail('name a situation for a new rule, or a rule');
    if (rule && !ctx.doc.get(['rules', rule])) fail(`no rules["${rule}"]`);
    const id = rule ?? freshIn(ctx, 'rules', situation);
    if (situation) ctx.doc.set(['rules', id], Rule.schema.parse({ situation, ...RULE_DEFAULTS[situation], id, name: id }));
    apply(ctx, moveEdit(graph, { [`rule:${id}`]: [0, 0] }));
    return formatPath(['rules', id]);
  },
});

defineCommand({
  name: 'node.add_behaviour', label: 'Add Behaviour Node', effect: 'edit',
  describe: 'Show a behaviour in a Character\'s graph, its rules turned off until they are turned on or it is linked to the warp; its rules the project lacks are linked from their presets',
  doc: `Behaviours: ${BEHAVIOURS.map((b) => `${b.id} (${b.label}: rules ${b.presets.join(', ')})`).join('; ')}.`,
  input: z.object({ character: Character, behaviour: ref('behaviours', 'A preset behaviour, or a Behaviour of the project\'s'), at: Place.optional() }),
  run: (ctx, { character, behaviour, at }) => {
    const graph = graphOf(ctx, character, null), found = behavioursIn(ctx.doc.data).find((b) => b.id === behaviour) ?? fail(`no behaviour ${behaviour}`), make = (name, input) => commands.get(name).run(ctx, commands.get(name).input.parse(input));
    if (behaviour === 'traversal') found.presets.filter((p) => !ctx.doc.get(['rules', p])).forEach((preset) => make('rule.from_preset', { preset }));
    else if (!found.local) make('rule.preset', { preset: behaviour });
    const key = `behaviour:${behaviour}`, gait = layout(graph).get('gait') ?? { x: 0, y: 0, h: -24 };
    apply(ctx, moveEdit(graph, { [key]: at ?? [gait.x, gait.y + gait.h + 24] }));
    return key;
  },
});

// ---- copies, as Blender's: duplicate (Shift D), linked duplicate (Alt D), and the clipboard (Ctrl C, Ctrl V) across Characters
// (the new nodes selected, the last active, as Blender selects a duplicate)
function paste(ctx, graph, clip, mode) {
  const out = pasteNodes(graph, clip, ctx.doc.data, mode); if (out.refused) fail(out.refused);
  out.writes.forEach(([path, value]) => ctx.doc.set(parsePath(path), value));
  Object.assign(selection, { character: graph.id, selected: out.keys, active: out.keys.at(-1) ?? null });
  return out.keys;
}
defineCommand({
  name: 'node.duplicate', label: 'Duplicate', effect: 'edit',
  describe: 'Duplicate nodes: a behaviour a local copy with its rules (Touch Things.001), each editable on its own; a rule a copy in its behaviour; a layer a copy after it in its chain, a group layer with a copy of its Group. Linked, a group layer shares its Group',
  doc: 'Copies are not followed until linked to the Warp stage: links to nodes left behind are not kept, as in Blender. Returns the keys of the new nodes, selected.',
  input: z.object({ character: Character, group: InGroup, nodes: Nodes, linked: z.boolean().default(false).meta({ description: 'Share the Groups and behaviours instead of copying them' }) }),
  run: (ctx, { character, group, nodes, linked }) => { const graph = graphOf(ctx, character, group); return paste(ctx, graph, copyNodes(graph, selectedOr(nodes, graph), ctx.doc.data), linked ? 'linked' : 'duplicate'); },
});
defineCommand({
  name: 'node.clipboard_copy', label: 'Copy', effect: 'view',
  describe: 'Copy the selected nodes to the clipboard, with the links between them, for pasting into the graph of any Character',
  input: z.object({ character: Character, group: InGroup, nodes: Nodes }),
  run: (ctx, { character, group, nodes }) => {
    const graph = graphOf(ctx, character, group), keys = selectedOr(nodes, graph); if (!keys.length) fail('select the nodes to copy');
    clipboard.nodes = copyNodes(graph, keys, ctx.doc.data);
    return keys;
  },
});
defineCommand({
  name: 'node.clipboard_paste', label: 'Paste', effect: 'edit',
  describe: 'Paste the copied nodes: a rule or behaviour this Character does not show yet is shown, sharing its data, as Blender pastes a group node; one it shows is copied; layers are copied into their chains',
  input: z.object({ character: Character, group: InGroup }),
  poll: () => !!clipboard.nodes,
  run: (ctx, { character, group }) => paste(ctx, graphOf(ctx, character, group), clipboard.nodes ?? fail('nothing copied: Ctrl C copies the selected nodes'), 'paste'),
});

// ---- selection: view state, never undone; the active node's datablock shows in the Properties editor
// (a node's datablock: Parkour the character's, a stage its pipeline's, a layer or the model its character's, a rule its own)
function showInProperties(ctx, graph, key) {
  const node = graph.nodes.get(key); if (!node || !ctx.ui) return;
  const [collection, id] = node.stage === 'parkour' ? ['parkour', graph.character.parkour] : node.kind === 'stage' || node.kind === 'build' ? ['pipelines', graph.pipeline] : node.kind === 'rule' ? ['rules', node.rule] : ['characters', graph.id];
  if (!id) return;
  ctx.ui.active[collection] = id; layoutOf('properties', 'main').tab = collection;
}
const PICK = {
  set: (keys) => keys,
  extend: (keys, was) => [...new Set([...was, ...keys])],
  toggle: (keys, was) => [...was.filter((k) => !keys.includes(k)), ...keys.filter((k) => !was.includes(k))],
};
defineCommand({
  name: 'node.select', label: 'Select Nodes', effect: 'view',
  describe: 'Select nodes of a Character\'s graph; the last one picked is active and its datablock shows in the Properties editor',
  input: z.object({ character: Character, nodes: z.array(Key), mode: z.enum(['set', 'extend', 'toggle']).default('set') }),
  run: (ctx, { character, nodes, mode }) => {
    const graph = graphOf(ctx, character), was = selection.character === graph.id ? selection.selected : [];
    const keys = nodes.filter((k) => graph.nodes.has(k) || graph.frames.some((f) => f.key === k)), picked = PICK[mode](keys, was), active = keys.at(-1);
    Object.assign(selection, { character: graph.id, selected: picked, active: picked.includes(active) ? active : picked.includes(selection.active) ? selection.active : null });
    if (selection.active) showInProperties(ctx, graph, selection.active);
  },
});

defineCommand({
  name: 'node.select_all', label: 'Select All', effect: 'view', describe: 'Select every node, none, or the inverse',
  input: z.object({ character: Character, action: z.enum(['select', 'deselect', 'invert', 'toggle']).default('toggle') }),
  run: (ctx, { character, action }) => {
    const graph = graphOf(ctx, character), all = [...graph.nodes.keys()], was = selection.character === graph.id ? selection.selected : [];
    const how = action === 'toggle' ? (was.length ? 'deselect' : 'select') : action;
    selection.selected = { select: all, deselect: [], invert: all.filter((k) => !was.includes(k)) }[how];
    selection.character = graph.id;
    if (!selection.selected.includes(selection.active)) selection.active = null;
  },
});

// ---- node groups: a Group datablock of layers any Character can use, a group layer playing it in a stack
defineCommand({
  name: 'node.group_make', label: 'Make Group', effect: 'edit',
  describe: 'Make a Group of the selected layer nodes, one part of the stack: a group layer plays it in their place, and any Character can add it',
  input: z.object({ character: Character, nodes: Nodes, id: newId('groups', 'group', 'Its id; group, group-1 and on when left out').optional() }),
  run: (ctx, { character, nodes, id }) => {
    const graph = graphOf(ctx, character), made = id ?? freshIn(ctx, 'groups', 'group');
    // (inside a State Machine, states group by a frame, for the view alone)
    if (graph.machine) return apply(ctx, machineGroupEdit(graph, selectedOr(nodes, graph)));
    if (graph.group) fail('a group is made from a Character\'s layers: leave this group first (Tab)');
    if (ctx.doc.get(['groups', made])) fail(`groups["${made}"] exists`);
    const edit = groupEdit(graph, selectedOr(nodes, graph), made); if (edit.refused) fail(edit.refused);
    ctx.doc.set(['groups', made], Group.schema.parse({ ...edit.group, id: made, name: made }));
    apply(ctx, { command: 'data.set', input: { path: `${graph.path}.layers`, value: edit.stack } });
    return formatPath(['groups', made]);
  },
});

defineCommand({
  name: 'node.group_ungroup', label: 'Ungroup', effect: 'edit',
  describe: 'Put the layers of the selected group nodes back in the stack in their place; the Group stays for others',
  input: z.object({ character: Character, nodes: Nodes }),
  run: (ctx, { character, nodes }) => { const graph = graphOf(ctx, character); apply(ctx, graph.machine ? machineUngroupEdit(graph, selectedOr(nodes, graph)) : ungroupEdit(graph, selectedOr(nodes, graph), ctx.doc.get(['groups']))); },
});

const InMachine = z.string().optional().meta({ description: "A State Machine's graph (machine:<layer name>); the one the editor is inside when left out" });
// (the State Machine graph a command acts in)
const machineOf = (ctx, character, group) => { const graph = graphOf(ctx, character, group); return graph.machine ? graph : fail('Tab into a State Machine node first, or name it: group machine:<layer name>'); };
defineCommand({
  name: 'node.state_add', label: 'Add State', effect: 'edit',
  describe: 'Add a state, or an alias of several states, to a State Machine: it plays nothing until given a Clip; drag a wire to it from another state to make a transition',
  input: z.object({ character: Character, group: InMachine, what: z.enum(['state', 'alias']).default('state'), at: Place.optional() }),
  run: (ctx, { character, group, what, at }) => apply(ctx, machineAddEdit(machineOf(ctx, character, group), what, at)),
});
defineCommand({
  name: 'node.state_rename', label: 'Rename State', effect: 'edit',
  describe: "Rename a State Machine's state or alias, and every transition and alias naming it",
  input: z.object({ character: Character, group: InMachine, node: Key, name: z.string() }),
  run: (ctx, { character, group, node, name }) => apply(ctx, machineRenameEdit(machineOf(ctx, character, group), node, name)),
});

defineCommand({
  name: 'node.group_edit', label: 'Edit Group', effect: 'view',
  describe: 'Enter the active group, behaviour or State Machine node to edit its layers, its rules or its states as nodes, or leave the one the editor is in',
  input: z.object({ group: z.string().optional().meta({ description: 'A Group\'s id, a behaviour node\'s key or a State Machine\'s (machine:<layer name>) to enter' }) }),
  run: (ctx, { group }) => {
    const id = characterOf(ctx), here = selection.inside ? insideGraph(selection.inside, id, ctx.doc.data) : mainGraph(id, ctx.doc.data);
    const entered = here?.nodes.get(selection.active), target = group ?? (selection.character === here?.id ? entered?.enter : null);
    // (leaving goes back to the graph it was entered from: a fold a State Machine was entered from)
    // (a State Machine's group leaves to the level above it)
    if (!target && here?.up) return Object.assign(selection, { inside: here.up, character: here.up, selected: [], active: null });
    if (!target && selection.inside) return Object.assign(selection, { inside: selection.outside ?? null, outside: null, selected: [], active: null });
    if (!target || !insideGraph(target, id, ctx.doc.data)) fail('make a group, fold, behaviour or State Machine node active to enter it');
    Object.assign(selection, { outside: group ? null : here?.base ? selection.outside : selection.inside, inside: target, insideKey: entered?.group === target ? entered.runtimeKey : '', character: target, selected: [], active: null });
  },
});

defineCommand({
  name: 'node.fold_toggle', label: 'Toggle Fold', effect: 'edit',
  describe: "Fold a frame of the Character's graph to one node, as a node group, or open it: the Pipeline, Behaviours, Finishing, a Slot or a frame of value nodes made by hand, the Character's or a Skillset's",
  input: z.object({ character: Character, fold: z.string().optional().meta({ description: "pipeline, behaviours, finishing, slot:<name>, frame:<index> or skillset:<id>:frame:<index>; the active node's when left out" }) }),
  run: (ctx, { character, fold }) => {
    const id = characterOf(ctx, character), c = ctx.doc.get(['characters', id]), sets = ctx.doc.data.skillsets, folds = foldsOf(c, sets), active = mainGraph(id, ctx.doc.data).full.nodes.get(selection.active);
    const key = fold ?? (folds[selection.active] ? selection.active : Object.keys(folds).find((k) => active && folds[k].has(active)));
    if (!folds[key]) fail('make a fold or a node in one active: the Pipeline, Behaviours, Finishing or a frame of value nodes');
    apply(ctx, { command: 'data.set', input: { path: `${formatPath(['characters', id])}.ui.folds`, value: { ...c.ui?.folds, [key]: !isFolded(c, key, sets) } } });
  },
});

defineCommand({
  name: 'node.socket_rename', label: 'Rename Socket', effect: 'edit',
  describe: "Name a socket where links cross a fold's border; an empty name gives back the one made from its node and output",
  input: z.object({ character: Character, fold: z.string().meta({ description: 'The fold: pipeline, behaviours, finishing or frame:<index>' }), socket: z.string().meta({ description: 'The socket, by its id' }), name: z.string() }),
  run: (ctx, { character, fold, socket, name }) => {
    const id = characterOf(ctx, character), named = { ...ctx.doc.get(['characters', id, 'ui', 'sockets']) }, key = `${fold}/${socket}`;
    if (name.trim()) named[key] = name.trim(); else delete named[key];
    apply(ctx, { command: 'data.set', input: { path: `${formatPath(['characters', id])}.ui.sockets`, value: named } });
  },
});

defineCommand({
  name: 'node.wire_toggle', label: 'Toggle Wire Variable', effect: 'edit',
  describe: 'Draw a link as a named variable, set at its source and got where it is used, or as a whole wire (Alt click a wire)',
  input: z.object({ character: Character, wire: z.string().meta({ description: 'The link by its ends: "<node>.<output>><node>.<input>"' }), variable: z.boolean() }),
  run: (ctx, { character, wire, variable }) => {
    const id = characterOf(ctx, character);
    apply(ctx, { command: 'data.set', input: { path: `${formatPath(['characters', id])}.ui.wires`, value: { ...ctx.doc.get(['characters', id, 'ui', 'wires']), [wire]: variable } } });
  },
});
defineCommand({ name: 'node.wire_types_toggle', label: 'Wire Types', effect: 'view', describe: "Show a legend in the corner: each wire type's colour, socket shape and weight, and each kind of node's colour and icon; shown at first inside a Slot or a lane",
  input: z.object({}), run: () => { overlays.wireTypes = !legendShown(); } });
defineCommand({ name: 'node.live_values_toggle', label: 'Live Values', effect: 'view', describe: 'While the Character plays, show each changing value beside its socket and light it; a folded node\'s sockets count the values changing in their bus',
  input: z.object({}), run: () => { overlays.liveValues = !overlays.liveValues; } });

// ---- drivers: data on the Character, a node each feeding the property it drives
const ownerOf = (ctx, path, character) => { const [collection, id] = parsePath(path); return collection === 'characters' ? characterOf(ctx, id) : characterOf(ctx, character); };
defineCommand({
  name: 'driver.add', label: 'Add Driver', effect: 'edit',
  describe: 'Drive a value each frame with an expression of what the Character does and is asked (speed, asked, latent, turn, jump, use, held, air, time, gameplay values, variables), eased over smooth seconds',
  doc: 'path: the value driven, the Character\'s own (characters["hero"].layers[0].weight) or a rule\'s it follows; vars: names for values at data paths. aya.drive(path, expr) runs it from a script. A driver on the same path is replaced.',
  input: Driver.extend({ character: Character }),
  run: (ctx, { character, ...driver }) => {
    const owner = ownerOf(ctx, driver.path, character), path = formatPath(['characters', owner, 'drivers']), drivers = ctx.doc.get(parsePath(path)) ?? [];
    if (ctx.doc.get(parsePath(driver.path)) === undefined) fail(`nothing at ${driver.path}`);
    apply(ctx, { command: 'data.set', input: { path, value: [...drivers.filter((d) => d.path !== driver.path), driver] } });
    return `${path}[${drivers.filter((d) => d.path !== driver.path).length}]`;
  },
});
defineCommand({
  name: 'driver.remove', label: 'Delete Driver', effect: 'edit', describe: 'Stop driving a value: its driver removed',
  input: z.object({ path: z.string(), character: Character }),
  run: (ctx, { path: driven, character }) => {
    const owner = ownerOf(ctx, driven, character), path = formatPath(['characters', owner, 'drivers']), drivers = ctx.doc.get(parsePath(path)) ?? [];
    if (!drivers.some((d) => d.path === driven)) fail(`no driver on ${driven}`);
    apply(ctx, { command: 'data.set', input: { path, value: drivers.filter((d) => d.path !== driven) } });
  },
});

// ---- pose watch, as Unreal's: a node's pose drawn as a ghost skeleton in the 3D Viewport while its Character plays
defineCommand({
  name: 'node.pose_watch', label: 'Toggle Pose Watch', effect: 'view',
  describe: 'Watch the pose the selected nodes give (stages, layers, the output): drawn as ghost skeletons in the 3D Viewport, their joints in the Sidebar',
  input: z.object({ character: Character, nodes: Nodes }),
  run: (ctx, { character, nodes }) => {
    const graph = graphOf(ctx, character), picked = selectedOr(nodes, graph).map((k) => graph.nodes.get(k)).filter((n) => n?.watch);
    if (!picked.length) fail('select a node that gives a pose: a stage after travel, a layer or the output');
    const on = !picked.every((n) => selection.watches[n.key]);
    selection.watches = { ...selection.watches, ...Object.fromEntries(picked.map((n) => [n.key, on ? n.watch : undefined])) };
  },
});

// ---- Isolate and the Viewer, as Blender's node editor has them: view state the runtime takes as its input's view
defineCommand({
  name: 'node.isolate_toggle', label: 'Toggle Node Isolate', effect: 'view',
  describe: "Isolate nodes, the opposite of mute: every other node that changes the motion (Latent Synthesis, layers, rules' layers) is left out, the pose starting from rest unless Latent Synthesis is isolated; nodes that carry it run on. Again, or Shift I on an isolated node, ends it. View state, never saved",
  input: z.object({ character: Character, nodes: Nodes, extend: z.boolean().default(false).meta({ description: 'Add them to the nodes isolated (or take them out), as Shift I' }) }),
  run: (ctx, { character, nodes, extend }) => {
    const graph = graphOf(ctx, character); if (graph.group) fail("isolate a Group by its node in the Character's graph");
    const picked = selectedOr(nodes, graph).map((k) => graph.nodes.get(k)).filter(Boolean);
    const isolating = picked.map((n) => ({ node: n.key, keys: isolatesOf(n) })), carried = isolating.filter((n) => !n.keys);
    if (!picked.length || carried.length) fail(picked.length ? `${carried.map((n) => graph.nodes.get(n.node).label).join(', ')} only carry the motion and always run: isolate Latent Synthesis, a layer or rules` : 'select a node to isolate');
    const was = nodeView.character === graph.id ? nodeView.isolated : [], on = !isolating.every((n) => was.some((w) => w.node === n.node));
    const others = extend ? was.filter((w) => !isolating.some((n) => n.node === w.node)) : [];
    Object.assign(nodeView, { character: graph.id, isolated: on ? [...others, ...isolating] : others });
  },
});
defineCommand({
  name: 'node.overlay_toggle', label: 'Toggle Node Overlay', effect: 'view',
  describe: "Show what nodes see in the 3D Viewport while they are not selected, as their eye does: the target and line of an aim, the ground probe of a foot, a ray and its hit, the Body's cloth colliders",
  input: z.object({ character: Character, nodes: Nodes }),
  run: (ctx, { character, nodes }) => {
    const graph = graphOf(ctx, character), picked = selectedOr(nodes, graph).map((k) => graph.nodes.get(k)).filter((n) => n && seesOf(n));
    if (!picked.length) fail('select a node that sees: Latent Synthesis, a layer, rules or the Body');
    const was = nodeView.character === graph.id ? nodeView.eyes : [], on = !picked.every((n) => was.some((w) => w.node === n.key));
    setEyes(graph.id, picked.map((n) => ({ node: n.key, keys: seesOf(n) })), on);
  },
});
defineCommand({
  name: 'node.reset_state', label: 'Reset State', effect: 'view',
  describe: "Start the selected nodes' state afresh as their Character plays, as they would on first running: a spring at rest, a Clip's time and charge from its start. To find a pop: a node whose state resets flashes orange",
  input: z.object({ character: Character, nodes: Nodes }),
  run: (ctx, { character, nodes }) => {
    const graph = graphOf(ctx, character), picked = selectedOr(nodes, graph).map((k) => graph.nodes.get(k)).filter((n) => n && n.kind !== 'stage' && isolatesOf(n));
    if (!picked.length) fail('select a node that keeps state: a layer, rules or a behaviour');
    Object.assign(nodeView, { character: graph.id, reset: picked.flatMap(isolatesOf) });
  },
});
defineCommand({
  name: 'node.viewer_set', label: 'Link to Viewer', effect: 'view',
  describe: "Show a node's output in the 3D Viewport on the Character's own body, the runtime running on as ever after it: a pose as the node gives it (a coefficient node's as synthesis makes it), or its value on the node. The output, the node viewed again, or none, returns",
  input: z.object({ character: Character, node: Key.optional().meta({ description: 'The node to view, the active one when left out; the output (or the node viewed) returns to it' }) }),
  run: (ctx, { character, node }) => viewNode(ctx, character, node),
  // (Ctrl Shift click: the node under the pointer)
  invoke: (ctx, input, event) => { try { viewNode(ctx, input.character, input.node ?? event?.target?.closest?.('[data-node]')?.dataset.node); } catch { /* a click on no node of a graph */ } },
});
function viewNode(ctx, character, asked) {
  const graph = graphOf(ctx, character), key = asked ?? (selection.character === graph.id ? selection.active : null), node = key && graph.nodes.get(key);
  if (key && !node) fail(`no node ${key}`);
  const off = !node || node.kind === 'output' || (nodeView.character === graph.id && nodeView.viewer?.node === key);
  Object.assign(nodeView, { character: graph.id, viewer: off ? null : { node: key, key: graph.group ? null : node.watch ?? null, keys: seesOf(node), label: node.label } });
}
defineCommand({
  name: 'node.viewer_clear', label: 'Return to Output', effect: 'view', describe: 'Stop viewing a node: the 3D Viewport shows the output again',
  input: z.object({}),
  poll: () => !!nodeView.viewer,
  run: () => { nodeView.viewer = null; },
});
