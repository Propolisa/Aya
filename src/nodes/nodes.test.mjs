// node src/nodes/nodes.test.mjs: a Character's graph built from its datablocks as the runtime runs them, links
// checked against what the runtime can run (refused with a reason), and each graph edit the data path command it maps to
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { activityOf } from './activity.js';
import { liveSockets, liveText } from './live.js';
import { createDoc } from '../core/doc.js';
import { call } from '../core/commands.js';
import '../core/builtins.js';
import '../motion/authoring.commands.js';
import '../motion/motion.commands.js';
import { buildBodyGraph, buildGroupGraph, buildBehaviourGraph, groupEdit, buildGraph, mainGraph, insideGraph, linkEdit, unlinkEdit, insertEdit, deleteEdit, muteEdit, moveEdit, joinEdit, followEdit, toggleEdit, arrangeEdit, addable, bundled } from './graph.js';
import { machineGroupEdit, machineUngroupEdit } from './machine.js';
import { layout, linkGeometry, linkGeometries, frameBox, sizeOf, HEADER, SECTIONS } from './layout.js';
import './nodes.commands.js';
import { driverValue, drivenData, scopeOf } from '../motion/drivers.js';
import { groupLayers } from '../motion/groups.js';
import { applied } from '../motion/stack.js';
import { defineNode } from '../motion/nodes.js';
import '../geometry/cloth/kinds.js';
import { syncScripts } from '../scripts/run.js';
import { schemaOf, rootOf } from '../motion/interface.js';
import { typeWord, socketTip, socketIcon, socketColour, carried } from './types.js';
import { selection, overlays, legendShown, legendSize, LEGEND, CHIP } from './state.js';

const doc = createDoc(), ctx = { doc, selection: [] }, run = (name, input) => call(ctx, name, input);
run('pipeline.new', { id: 'first-cut' });
run('character.new', { id: 'hero' });
run('rule.new', { id: 'ledge' }); run('rule.new', { id: 'hop', situation: 'none' });
const stack = 'characters["hero"].layers';
for (const kind of ['style', 'balance', 'push-out']) run('layer.add', { path: stack, kind });
run('data.set', { path: 'characters["hero"].rules', value: ['ledge'] });
const graph = () => buildGraph('hero', doc.data), names = () => doc.get(['characters', 'hero', 'layers']).map((l) => l.name);
const ok = (edit) => { assert.ok(!edit.refused, edit.refused); return edit; };
// a rule's row in its behaviour's node
const rowOf = (g, id) => [...g.nodes.values()].flatMap((n) => n.rules ?? []).find((r) => r.id === id);
const apply = (edit) => run(ok(edit).command, edit.input);

// ---- the graph: a node per stage, layer and rule, wired as the runtime runs them
const g = graph();
assert.ok(['analysis', 'basis', 'latent', 'covariance', 'moves', 'order', 'travel', 'synthesis', 'warp', 'transition', 'ground', 'flight', 'balance'].every((s) => g.nodes.has(`stage:${s}`)), 'every stage is a node');
assert.ok(['layer:Style', 'layer:Balance', 'layer:Push Out', 'behaviour:rules', 'gait', 'intent', 'model', 'output'].every((k) => g.nodes.has(k)));
assert.deepEqual(g.nodes.get('behaviour:rules').rules.map((r) => [r.id, r.on]), [['ledge', true]], 'a rule of its own is a row of Rules');
assert.ok(!rowOf(g, 'hop'), 'a rule the character neither follows nor shows is not in its graph');
const chain = (part) => g.links.filter((l) => l.part === part && l.from.socket === (part === 'pose' ? 'pose' : 'coefficients')).map((l) => `${l.from.node}>${l.to.node}`);
assert.deepEqual(chain('coefficients'), ['stage:synthesis>layer:Style', 'layer:Style>stage:transition'], 'coefficient layers run between synthesis and the transition');
assert.deepEqual(chain('pose'), ['stage:flight>layer:Balance', 'layer:Balance>layer:Push Out', 'layer:Push Out>stage:balance'], 'pose layers run between flight and balance, in stack order');
assert.deepEqual(g.links.filter((l) => l.to.socket === 'rules').map((l) => l.from.node), ['behaviour:rules', 'gait'], 'the rules feed the warp, the gait\'s last');
assert.deepEqual(g.nodes.get('layer:Style').path, 'characters["hero"].layers[0]');
assert.equal(g.nodes.get('stage:synthesis').path, 'pipelines["first-cut"].stages.synthesis');
// (node kinds come from the registries)
const kinds = addable();
assert.ok(kinds.layers.some((k) => k.kind === 'reach' && k.part === 'pose') && kinds.situations.some((s) => s.situation === 'gap') && kinds.stages.find((s) => s.stage === 'synthesis').methods.length > 1);

// ---- layout: sections in columns left to right (Gameplay above the spine), no node or frame over another, no link
// running more than half its height; the pipeline's stages and layers along one spine in the order they run
function checkLayout(g, name) {
  const boxes = layout(g), frames = g.frames.filter((f) => f.part).map((f) => frameBox(f, boxes)).filter(Boolean);
  assert.equal(boxes.size, g.nodes.size, `${name}: every node placed`);
  const sections = SECTIONS.filter((s) => s.label !== 'Gameplay'), columns = sections.map((s) => [...g.nodes.values()].filter(s.has).map((n) => boxes.get(n.key))).filter((c) => c.length);
  columns.slice(1).forEach((c, i) => assert.ok(Math.min(...c.map((b) => b.x)) > Math.max(...columns[i].map((b) => b.x + b.w)), `${name}: ${sections[i + 1].label} runs right of the section before it`));
  const spine = ['stage:travel', 'stage:synthesis', ...g.links.filter((l) => l.part).map((l) => l.to.node), 'output'].filter((k, i, all) => g.nodes.has(k) && all.indexOf(k) === i && !g.nodes.get(k).hidden).map((k) => boxes.get(k));
  if (!g.group && !g.behaviour) spine.slice(1).forEach((b, i) => assert.ok(b.y === spine[0].y && b.x > spine[i].x + spine[i].w, `${name}: the spine runs on one row in the order it runs`));
  const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
  for (const list of [[...boxes.values()], frames]) list.forEach((a, i) => list.slice(i + 1).forEach((b) => assert.ok(apart(a, b), `${name}: nothing overlaps (${JSON.stringify(a)} ${JSON.stringify(b)})`)));
  const all = [...boxes.values(), ...frames], w = Math.max(...all.map((b) => b.x + b.w)) - Math.min(...all.map((b) => b.x)), h = Math.max(...all.map((b) => b.y + b.h)) - Math.min(...all.map((b) => b.y));
  for (const l of g.links.filter((k) => !k.driver && k.from.node !== 'input')) {
    const ys = linkGeometry(g, boxes, l).points.map((p) => p[1]);
    assert.ok(Math.max(...ys) - Math.min(...ys) <= h / 2, `${name}: ${l.from.node} > ${l.to.node} runs ${Math.round(Math.max(...ys) - Math.min(...ys))} px of ${Math.round(h)} high`);
  }
  return { boxes, w, h };
}
checkLayout(g, 'hero');

// ---- links: what the runtime can run, else refused with the reason
const refusal = (edit) => edit.refused ?? '';
assert.match(refusal(linkEdit(g, { node: 'stage:travel', socket: 'latent' }, { node: 'stage:balance', socket: 'pose' })), /Latent cannot feed Pose/);
assert.match(refusal(linkEdit(g, { node: 'layer:Style', socket: 'coefficients' }, { node: 'layer:Balance', socket: 'pose' })), /cannot feed/);
assert.match(refusal(linkEdit(g, { node: 'stage:ground', socket: 'pose' }, { node: 'stage:balance', socket: 'pose' })), /fixed order/);
assert.match(refusal(linkEdit(g, { node: 'stage:flight', socket: 'pose' }, { node: 'layer:Balance', socket: 'pose' })), /already feeds/);
assert.match(refusal(unlinkEdit(g, g.links.find((l) => l.to.node === 'layer:Balance'))), /mute it \(M\) or delete it \(X\)/);
assert.match(refusal(deleteEdit(g, ['stage:travel'])), /a stage always runs/);
assert.match(refusal(muteEdit(g, ['stage:ground'])), /only layers, rules and Latent Synthesis mute/);
assert.match(refusal(insertEdit(g, g.links.find((l) => l.part === 'coefficients'), { kind: 'reach' })), /a pose layer runs between Flight and Balance/);
assert.match(refusal(insertEdit(g, g.links.find((l) => l.to.node === 'stage:travel'), { kind: 'reach' })), /coefficient chain or the pose chain/);

// ---- each edit is a command on the datablocks' data paths, and undoes as one step
// (relinking reorders: Push Out placed right after Flight)
assert.deepEqual(linkEdit(g, { node: 'stage:flight', socket: 'pose' }, { node: 'layer:Push Out', socket: 'pose' }), { command: 'layer.move', input: { path: stack, from: 2, to: 1 } });
apply(linkEdit(g, { node: 'stage:flight', socket: 'pose' }, { node: 'layer:Push Out', socket: 'pose' }));
assert.deepEqual(names(), ['Style', 'Push Out', 'Balance']);
doc.undo(); assert.deepEqual(names(), ['Style', 'Balance', 'Push Out'], 'undo takes a relink back');
// (a reach dropped on the link between Balance and Push Out goes between them)
const between = graph().links.find((l) => l.from.node === 'layer:Balance' && l.to.node === 'layer:Push Out');
assert.deepEqual(insertEdit(graph(), between, { kind: 'reach' }), { command: 'layer.add', input: { path: stack, kind: 'reach', at: 2 } });
apply(insertEdit(graph(), between, { kind: 'reach' }));
assert.deepEqual(names(), ['Style', 'Balance', 'Reach', 'Push Out']);
// (an existing layer dropped on a link moves there)
apply(insertEdit(graph(), graph().links.find((l) => l.to.node === 'stage:balance' && l.part), { node: 'layer:Balance' }));
assert.deepEqual(names(), ['Style', 'Reach', 'Push Out', 'Balance']);
// (mute is the layer's enable)
assert.deepEqual(muteEdit(graph(), ['layer:Style']), { command: 'data.set', input: { path: `${stack}[0].enabled`, value: false } });
apply(muteEdit(graph(), ['layer:Style', 'stage:travel']));
assert.equal(doc.get(['characters', 'hero', 'layers', 0, 'enabled']), false);
// (a rule linked to the warp's rules is followed, at the slot it was dropped on; unlinked it is not)
run('node.add_rule', { character: 'hero', rule: 'hop' });
assert.equal(rowOf(graph(), 'hop').on, false, 'a rule added from the Add menu shows turned off');
assert.deepEqual(linkEdit(graph(), { node: 'rule:hop', socket: 'move' }, { node: 'stage:warp', socket: 'rules', slot: 0 }), { command: 'data.set', input: { path: 'characters["hero"].rules', value: ['hop', 'ledge'] } });
apply(linkEdit(graph(), { node: 'rule:hop', socket: 'move' }, { node: 'stage:warp', socket: 'rules', slot: 0 }));
assert.deepEqual(doc.get(['characters', 'hero', 'rules']), ['hop', 'ledge'], 'first match first');
assert.match(refusal(linkEdit(graph(), { node: 'rule:hop', socket: 'move' }, { node: 'stage:transition', socket: 'move' })), /Warp stage's Rules/);
apply(unlinkEdit(graph(), { from: { node: 'rule:ledge' }, to: { node: 'stage:warp' } }));
assert.deepEqual(doc.get(['characters', 'hero', 'rules']), ['hop']);
assert.equal(rowOf(graph(), 'ledge').on, false, 'a rule of its own no longer followed stays a row, turned off');
// (delete: layers leave the stack, rules the character; the Rule datablock stays)
apply(deleteEdit(graph(), ['layer:Reach', 'rule:hop', 'stage:ground']));
assert.deepEqual(names(), ['Style', 'Push Out', 'Balance']);
assert.deepEqual(doc.get(['characters', 'hero', 'rules']), []);
assert.ok(doc.get(['rules', 'hop']) && !rowOf(graph(), 'hop'));
// (places and frames are interface data on the Character)
assert.deepEqual(moveEdit(graph(), { 'stage:travel': [10, 20] }), { command: 'data.set', input: { path: 'characters["hero"].ui.nodes', value: { 'rule:ledge': [0, 0], 'stage:travel': [10, 20] } } });
apply(moveEdit(graph(), { 'stage:travel': [10, 20] }));
assert.deepEqual(layout(graph()).get('stage:travel'), { ...layout(graph()).get('stage:travel'), x: 10, y: 20 });
apply(joinEdit(graph(), ['stage:travel', 'stage:synthesis'], 'Locomotion'));
{ const { colour, ...frame } = graph().frames.at(-1); assert.deepEqual(frame, { key: 'frame:0', label: 'Locomotion', index: 0, path: 'characters["hero"].ui.frames[0]', nodes: ['stage:travel', 'stage:synthesis'] }); assert.match(colour, /^var\(--node-tint-\d\)$/, 'a frame is tinted from the palette'); }

// ---- the commands the editor, a script and the assistant run
run('node.link', { character: 'hero', from: 'stage:flight', to: 'layer:Balance' });
assert.deepEqual(names(), ['Style', 'Balance', 'Push Out']);
assert.throws(() => run('node.link', { character: 'hero', from: 'stage:travel', to: 'stage:balance' }), /Balance takes no Latent/);
run('node.insert', { character: 'hero', kind: 'reach', after: 'layer:Balance' });
assert.deepEqual(names(), ['Style', 'Balance', 'Reach', 'Push Out']);
run('node.mute_toggle', { character: 'hero', nodes: ['layer:Reach'] });
assert.equal(doc.get(['characters', 'hero', 'layers', 2, 'enabled']), false);
run('node.add_rule', { character: 'hero', situation: 'gap' });
assert.equal(doc.get(['rules', 'gap', 'situation']), 'gap', 'a rule made from a preset');
run('node.link', { character: 'hero', from: 'rule:gap', to: 'stage:warp' });
assert.deepEqual(doc.get(['characters', 'hero', 'rules']), ['gap']);
run('node.delete', { character: 'hero', nodes: ['layer:Reach'] });
assert.deepEqual(names(), ['Style', 'Balance', 'Push Out']);
const steps = doc.history.length; run('node.move', { character: 'hero', places: { 'stage:ground': [0, 900] } }); assert.equal(doc.history.length, steps + 1, 'a move is one step');

// ---- drivers: data on the Character, each a node feeding what it drives, its value eased toward its expression
run('driver.add', { path: `${stack}[1].weight`, expr: 'clamp(speed / 4)', smooth: 0 });
assert.ok(graph().links.some((l) => l.from.node === 'driver:0' && l.to.node === 'layer:Balance' && l.to.socket === 'driver:0'), 'a driver feeds the node it drives');
const driver = doc.get(['characters', 'hero', 'drivers', 0]);
assert.equal(driverValue(driver, scopeOf(driver, { speed: 2 }, doc.data), null, 1 / 60), 0.5);
assert.equal(drivenData(doc.data, [driver], [0.5]).characters.hero.layers[1].weight, 0.5);
const eased = driverValue({ ...driver, smooth: 0.2 }, { speed: 4 }, 0, 0.1); assert.ok(eased > 0 && eased < 1, 'a driver eases over its smooth time');
assert.equal(driverValue({ ...driver, expr: 'speed +' }, {}, 0.3, 0.1), 0.3, 'an expression that fails keeps the value');
assert.throws(() => run('driver.add', { path: `${stack}[9].weight`, expr: '1' }), /nothing at/);
run('node.delete', { character: 'hero', nodes: ['driver:0'] });
assert.equal(doc.get(['characters', 'hero', 'drivers']).length, 0);

// ---- groups: layers made a Group any Character can use, played in their place, edited inside, ungrouped
assert.match(refusal(groupEdit(graph(), ['layer:Style', 'stage:travel'], 'x')), /select layer nodes/);
assert.match(refusal(groupEdit(graph(), ['layer:Style', 'layer:Balance'], 'x')), /one part/);
run('node.group_make', { character: 'hero', nodes: ['layer:Balance', 'layer:Push Out'] });
assert.deepEqual(names(), ['Style', 'Group']);
assert.deepEqual(doc.get(['groups', 'group', 'layers']).map((l) => l.name), ['Balance', 'Push Out']);
const inside = buildGroupGraph('group', doc.data);
apply(linkEdit(inside, { node: 'input', socket: 'pose' }, { node: 'layer:Push Out', socket: 'pose' }));
assert.deepEqual(doc.get(['groups', 'group', 'layers']).map((l) => l.name), ['Push Out', 'Balance'], 'relinked inside the group');
assert.deepEqual(groupLayers(applied(doc.get(['characters', 'hero', 'layers'])), { groups: doc.get(['groups']) }).map((l) => l.name), ['Style', 'Group/Push Out', 'Group/Balance'], 'a group layer plays its layers in its place');
run('node.group_ungroup', { character: 'hero', nodes: ['layer:Group'] });
assert.deepEqual(names(), ['Style', 'Push Out', 'Balance']);

// ---- pose watch: what the runtime calls where each node's pose leaves it
assert.deepEqual(['stage:transition', 'layer:Style', 'output', 'stage:travel'].map((k) => graph().nodes.get(k).watch), ['transition', '/Style', 'output', undefined]);
// ---- the Default Character: its rules by behaviour, a node each in the order it follows them, the pipeline it runs the same
run('character.from_preset', { preset: 'default' });
const def = () => buildGraph('default', doc.data), d = def(), rules = doc.get(['characters', 'default', 'rules']);
const lists = d.links.filter((l) => l.to.socket === 'rules').map((l) => l.from.node);
assert.deepEqual(lists, ['behaviour:traversal', 'behaviour:sit', 'behaviour:touch', 'behaviour:high-five', 'behaviour:carry', 'behaviour:sneak', 'behaviour:wade', 'gait'], 'a node per behaviour into the warp, first match first');
assert.deepEqual(d.slots.flat(), rules, 'the warp takes the rules in the order the runtime follows them');
assert.ok(![...d.nodes.keys()].some((k) => k.startsWith('rule:')), 'no rule stands alone');
assert.deepEqual(d.nodes.get('behaviour:sit').rules.map((r) => [r.id, r.input, r.value]), [['sit', 'Use', '0.3-0.6 m'], ['stand', 'Use', 'Seated'], ['stand-to-walk', 'Stick', 'Seated']]);
checkLayout(d, 'Default');
// (linked, its rules turn off and on as overrides, no local copy needed; then made local)
apply(followEdit(def(), ['stand'], false));
assert.equal(rowOf(def(), 'stand').on, false, 'a linked Character turns a rule off without a local copy');
apply(followEdit(def(), ['stand'], true));
assert.deepEqual(doc.get(['characters', 'default', 'rules']), rules, 'and on again in its place');
run('data.make_local', { path: 'characters["default"]' });
// (a rule turned off stays a row and takes its place again turned on; a behaviour with none on stays shown)
apply(followEdit(def(), ['stand'], false));
assert.equal(rowOf(def(), 'stand').on, false);
apply(followEdit(def(), ['stand'], true));
assert.deepEqual(doc.get(['characters', 'default', 'rules']), rules, 'turned on, a rule takes its place among its behaviour\'s');
apply(muteEdit(def(), ['behaviour:sneak']));
assert.ok(def().nodes.get('behaviour:sneak').rules.every((r) => !r.on), 'a behaviour muted stays, its rules off');
checkLayout(def(), 'Default with a behaviour off');
apply(muteEdit(def(), ['behaviour:sneak']));
assert.deepEqual(doc.get(['characters', 'default', 'rules']), rules);
apply(arrangeEdit(def()));
// (a behaviour linked at the warp's first slot goes first)
assert.deepEqual(linkEdit(def(), { node: 'behaviour:wade' }, { node: 'stage:warp', socket: 'rules', slot: 0 }).input.value.slice(0, 2), ['wade', 'vault']);
// (entered, its rules are nodes into its output, first match first; linked at a slot they reorder among themselves)
const sit = buildBehaviourGraph('default', doc.data, 'behaviour:sit');
assert.deepEqual(sit.links.map((l) => [l.from.node, l.slot]), [['rule:sit', 0], ['rule:stand', 1], ['rule:stand-to-walk', 2]]);
apply(linkEdit(sit, { node: 'rule:stand-to-walk' }, { node: 'output', socket: 'rules', slot: 0 }));
assert.deepEqual(doc.get(['characters', 'default', 'rules']).filter((r) => ['sit', 'stand', 'stand-to-walk'].includes(r)), ['stand-to-walk', 'sit', 'stand']);
checkLayout(buildBehaviourGraph('default', doc.data, 'behaviour:traversal'), 'Traversal entered');
doc.undo();
assert.deepEqual(doc.get(['characters', 'default', 'rules']), rules);
// (collapsed, a node is its header, its sockets on its ends)
apply(toggleEdit(def(), ['stage:ground'], 'hidden'));
assert.equal(sizeOf(def().nodes.get('stage:ground'), def())[1], HEADER);
checkLayout(def(), 'Default with a node collapsed');
// ---- folds: the Pipeline, Behaviours and Finishing one node each in the graph the editor shows, entered by Tab
const main = () => mainGraph('default', doc.data), ends = (g) => g.links.map((l) => `${l.from.node}>${l.to.node}`);
assert.ok(['pipeline', 'behaviours', 'finishing'].every((k) => main().nodes.has(k)) && !main().nodes.has('stage:warp') && !main().nodes.has('stage:balance'));
assert.ok(['behaviours>pipeline', 'intent>pipeline', 'pipeline>finishing', 'finishing>output'].every((e) => ends(main()).includes(e)), 'a fold takes and gives what its nodes do outside it');
checkLayout(main(), 'Default folded');
const inPipeline = insideGraph('pipeline', 'default', doc.data);
assert.ok(['input>stage:travel', 'stage:flight>output', 'input>stage:warp'].every((e) => ends(inPipeline).includes(e)), 'entered, its input and output stand for what is outside');
checkLayout(inPipeline, 'Pipeline entered');
run('node.fold_toggle', { character: 'default', fold: 'finishing' });
assert.ok(!main().nodes.has('finishing') && ends(main()).includes('pipeline>layer:Foot Placement'), 'opened, its nodes show in the graph');
checkLayout(main(), 'Default, Finishing open');
run('node.insert', { character: 'default', kind: 'reach', after: 'pipeline' });
assert.equal(doc.get(['characters', 'default', 'layers', 0]).kind, 'reach', 'a layer put after a fold goes first after what it gives');
doc.undo(); doc.undo();

// ---- copies: duplicate (Shift D), linked duplicate (Alt D), copy and paste (Ctrl C, Ctrl V): data equal apart from
// ids and names, links between the copies kept, each one undo step
const kept = () => JSON.stringify(Object.fromEntries(Object.entries(doc.stored).filter(([, v]) => Object.keys(v).length)));
const bare = ({ id, name, link, ...rest }) => rest;
const undone = (was, what) => { doc.undo(); assert.equal(kept(), was, `undo restores ${what}`); };
let was = kept();
assert.deepEqual(run('node.duplicate', { character: 'default', nodes: ['behaviour:touch'] }), ['behaviour:touch-1']);
assert.deepEqual(doc.get(['behaviours', 'touch-1']), { id: 'touch-1', name: 'Touch Things.001', describe: doc.get(['behaviours', 'touch-1']).describe, rules: ['touch-1'] });
assert.deepEqual(bare(doc.get(['rules', 'touch-1'])), bare(doc.get(['rules', 'touch'])), 'a behaviour copied: its rules equal apart from ids');
assert.ok(!doc.stored.rules['touch-1'].link && def().nodes.get('behaviour:touch-1').rules.every((r) => !r.on), 'its rules local, shown and not followed until linked');
run('data.set', { path: 'rules["touch-1"].height', value: [1.2, 2] });
assert.deepEqual(doc.get(['rules', 'touch', 'height']), [0.3, 2.4], 'the copy edits on its own');
run('node.link', { character: 'default', from: 'behaviour:touch-1', to: 'stage:warp' });
assert.ok(doc.get(['characters', 'default', 'rules']).includes('touch-1'), 'linked to the warp, it is followed');
doc.undo(); doc.undo(); undone(was, 'a duplicated behaviour');
assert.throws(() => run('node.duplicate', { character: 'default', nodes: ['behaviour:touch'], linked: true }), /shows once/);
// (a rule row copied stays in its behaviour, linked to its preset with the same overrides)
run('node.duplicate', { character: 'default', nodes: ['rule:sit'] });
assert.deepEqual(bare(doc.get(['rules', 'sit-1'])), bare(doc.get(['rules', 'sit'])));
assert.deepEqual(def().nodes.get('behaviour:sit').rules.map((r) => [r.id, r.on]), [['sit', true], ['sit-1', false], ['stand', true], ['stand-to-walk', true]]);
undone(was, 'a duplicated rule');
// (layers copied after their originals, the link between them kept)
run('node.duplicate', { character: 'hero', nodes: ['layer:Push Out', 'layer:Balance'] });
assert.deepEqual(names(), ['Style', 'Push Out', 'Balance', 'Push Out.001', 'Balance.001']);
assert.deepEqual(bare(doc.get(['characters', 'hero', 'layers', 3])), bare(doc.get(['characters', 'hero', 'layers', 1])));
assert.ok(graph().links.some((l) => l.from.node === 'layer:Push Out.001' && l.to.node === 'layer:Balance.001'), 'the copies keep the link between them');
// (a group layer duplicated copies its Group; linked, shares it)
run('node.group_make', { character: 'hero', nodes: ['layer:Push Out.001', 'layer:Balance.001'] });
const groupKey = () => graph().nodes.get(`layer:${doc.get(['characters', 'hero', 'layers']).at(-1).name}`).key;
const linkedKey = run('node.duplicate', { character: 'hero', nodes: [groupKey()], linked: true })[0];
const groupsOf = () => doc.get(['characters', 'hero', 'layers']).filter((l) => l.kind === 'group').map((l) => l.settings.group);
assert.equal(new Set(groupsOf()).size, 1, 'a linked duplicate shares its Group');
run('node.duplicate', { character: 'hero', nodes: [linkedKey] });
const [g1, , g2] = groupsOf();
assert.ok(g1 !== g2 && JSON.stringify(doc.get(['groups', g2]).layers) === JSON.stringify(doc.get(['groups', g1]).layers), 'a duplicate copies its Group');
was = kept();
// (pasted into another Character: shown sharing its data; pasted where shown already, copied)
run('node.clipboard_copy', { character: 'default', nodes: ['behaviour:sneak', 'layer:Sprint Lean'] });
assert.deepEqual(run('node.clipboard_paste', { character: 'hero' }), ['behaviour:sneak', 'layer:Sprint Lean']);
assert.ok(graph().nodes.has('behaviour:sneak') && !doc.get(['behaviours', 'sneak-1']), 'a behaviour pasted into another Character shares it');
assert.deepEqual(bare(doc.get(['characters', 'hero', 'layers']).at(-1)), bare(doc.get(['characters', 'default', 'layers']).find((l) => l.name === 'Sprint Lean')));
const pasted = kept();
assert.deepEqual(run('node.clipboard_paste', { character: 'hero' }), ['behaviour:sneak-1', 'layer:Sprint Lean.001'], 'pasted again, copied');
undone(pasted, 'a second paste'); undone(was, 'a paste');

// ---- a State Machine: its inputs wired outside from the Character and Action nodes, a name nothing gives broken; inside,
// a node per state and transition, a condition's row fed by its parameter; edits on its settings
run('layer.add', { path: stack, kind: 'state-machine', settings: { states: [{ name: 'Idle' }, { name: 'Jump' }], transitions: [{ from: 'Idle', to: 'Jump', when: [{ if: 'jump', is: 'pressed' }, { if: 'grounded', is: 'true' }, { if: 'nowhere', is: 'true' }] }] } });
const sm = doc.get(['characters', 'hero', 'layers']).at(-1).name, outside = graph().nodes.get(`layer:${sm}`);
assert.deepEqual(outside.inputs.filter((s) => s.type === 'value').map((s) => [s.id, !!s.broken]), [['jump', false], ['grounded', false], ['nowhere', true]]);
assert.ok(graph().links.some((l) => l.from.node === 'action:jump' && l.to.socket === 'jump') && graph().links.some((l) => l.from.node === 'character' && l.to.socket === 'grounded'));
const machine = () => insideGraph(`machine:${sm}`, 'hero', doc.data);
assert.ok(['parameters', 'entry', 'state:Idle', 'state:Jump', 'transition:Idle-Jump'].every((k) => machine().nodes.has(k)));
assert.ok(machine().links.some((l) => l.from.node === 'parameters' && l.from.socket === 'grounded' && l.to.socket === 'when:1'));
apply(linkEdit(machine(), { node: 'state:Jump', socket: 'state' }, { node: 'state:Idle', socket: 'state' }));
assert.equal(doc.get(['characters', 'hero', 'layers']).at(-1).settings.transitions[1].to, 'Idle', 'a wire from a state to a state is a transition');
run('node.state_rename', { group: `machine:${sm}`, node: 'state:Jump', name: 'Leap' });
assert.deepEqual(doc.get(['characters', 'hero', 'layers']).at(-1).settings.transitions.map((t) => `${t.from}>${t.to}`), ['Idle>Leap', 'Leap>Idle'], 'a rename follows into the transitions');
// (states grouped for the view alone, a frame of ui.frames: a node outside, Up inside; renamed, then ungrouped as it was)
const ui = () => doc.get(['characters', 'hero', 'ui', 'frames']) ?? [], settings = () => JSON.stringify(doc.get(['characters', 'hero', 'layers']).at(-1).settings), before = [JSON.stringify(ui()), settings()];
apply(machineGroupEdit(machine(), ['state:Leap']));
assert.ok(machine().nodes.has('group:Group') && !machine().nodes.has('state:Leap') && machine().links.some((l) => l.from.node === 'transition:Idle-Jump' && l.to.node === 'group:Group'), 'a group is one node outside');
const group = () => insideGraph(`machine:${sm}/Group`, 'hero', doc.data);
assert.ok(group().nodes.has('state:Leap') && group().links.some((l) => l.from.node === 'up' && l.to.node === 'state:Leap'), 'inside, Up stands for what is outside');
run('node.state_rename', { group: `machine:${sm}`, node: 'group:Group', name: 'Air' });
apply(machineUngroupEdit(machine(), ['group:Air']));
assert.deepEqual([JSON.stringify(ui()), settings()], before, 'grouping and ungrouping round-trip the data');
apply(deleteEdit(machine(), ['state:Leap']));
assert.equal(doc.get(['characters', 'hero', 'layers']).at(-1).settings.transitions.length, 0, 'a state deleted takes its transitions');

// a value read from a layer running at or after the one reading it is the step before's; frames of value nodes are lanes
// above the spine, each in the order its nodes run, none over another
defineNode({ kind: 'relay', label: 'Relay', interface: { inputs: [{ name: 'x', type: 'number' }], outputs: [{ name: 'y', type: 'number' }] }, impl: { js: () => ({ y: 0 }) } });
run('character.new', { id: 'relay' });
const relay = (name, from) => ({ kind: 'relay', name, enabled: true, weight: 1, settings: { inputs: { x: { input: `${from}.y` } } } });
run('data.set', { path: 'characters["relay"].layers', value: [relay('A', 'C'), relay('B', 'A'), relay('C', 'B'), relay('D', 'C')] });
run('data.set', { path: 'characters["relay"].ui.frames', value: [{ label: 'First', nodes: ['layer:A', 'layer:B'] }, { label: 'Second', nodes: ['layer:C', 'layer:D'] }] });
const relayed = buildGraph('relay', doc.data), relayBoxes = layout(relayed);
assert.deepEqual(relayed.links.filter((l) => l.last).map((l) => `${l.from.node}>${l.to.node}`), ['layer:C>layer:A'], 'only C read by A, which runs before it, is the step before\'s');
const lanes = relayed.frames.filter((f) => f.path).map((f) => frameBox(f, relayBoxes)), at = (k) => relayBoxes.get(`layer:${k}`);
assert.ok(lanes[0].y + lanes[0].h <= lanes[1].y || lanes[1].y + lanes[1].h <= lanes[0].y, 'lanes do not overlap');
assert.ok(at('A').y === at('B').y && at('A').x + at('A').w < at('B').x && at('C').x + at('C').w < at('D').x, 'each lane in the order its nodes run');
// (a wire over two of its lane's nodes is a stub, and its name's pill has room before the node it feeds)
run('data.set', { path: 'characters["relay"].layers', value: [relay('A', 'D'), relay('B', 'A'), relay('C', 'B'), relay('D', 'A')] });
run('data.set', { path: 'characters["relay"].ui.frames', value: [{ label: 'All', nodes: ['layer:A', 'layer:B', 'layer:C', 'layer:D'] }] });
const one = buildGraph('relay', doc.data), oneBoxes = layout(one), stubs = linkGeometries(one, oneBoxes).flatMap((geo, i) => (geo.stub ? [`${one.links[i].from.node}>${one.links[i].to.node}`] : []));
assert.deepEqual(stubs.sort(), ['layer:A>layer:D', 'layer:D>layer:A'], 'the step before\'s and the one over its lane are stubs');
assert.ok(oneBoxes.get('layer:D').x - oneBoxes.get('layer:C').x - oneBoxes.get('layer:C').w > 60, 'room for the pill before D');
// (a Skillset's frame folds to one node inside its Slot, tinted, Tab entering it; its own colour kept)
run('data.new', { collection: 'skillsets', id: 'kit', values: { fills: [{ slot: 'Arms', layers: [relay('P', 'R'), relay('Q', 'P'), relay('R', 'Q')] }], ui: { frames: [{ label: 'Kit', nodes: ['layer:P', 'layer:Q'], colour: '#336699' }] } } });
run('data.set', { path: 'characters["relay"].layers', value: [relay('A', 'B'), relay('B', 'A'), { kind: 'slot', name: 'Arms', enabled: true, weight: 1, settings: {} }] });
run('data.set', { path: 'characters["relay"].skillsets', value: ['kit'] });
const arms = insideGraph('slot:Arms', 'relay', doc.data), kit = arms.nodes.get('skillset:kit:frame:0');
assert.deepEqual([kit?.kind, kit?.members, kit?.colour, arms.nodes.has('layer:kit/P')], ['fold', ['layer:kit/P', 'layer:kit/Q'], '#336699', false], 'the frame folds to one node in its colour');
assert.ok(arms.links.some((l) => l.from.node === 'skillset:kit:frame:0' && l.to.node === 'layer:kit/R'), 'what crosses its border is wired');
const entered = insideGraph('skillset:kit:frame:0', 'relay', doc.data);
assert.deepEqual([...entered.nodes.keys()].sort(), ['input', 'layer:kit/P', 'layer:kit/Q', 'output'], 'entered, its nodes and what they take and give');
// (folded, a socket for each neighbour, named by it, the step before's a bus of its own; a layer it feeds most wears its tint)
const related = bundled(arms), named = (k, side) => related.nodes.get(k)[side].filter((s) => s.relation).flatMap((s) => [s.label, s.of]);
assert.deepEqual([named('skillset:kit:frame:0', 'outputs'), named('skillset:kit:frame:0', 'inputs'), named('layer:kit/R', 'inputs')], [['R', 'Relay'], ['R', 'Relay'], ['Kit', 'Lane']], 'a fold shows its neighbours by name and kind');
assert.ok(related.links.some((l) => l.bus && l.last && l.to.node === 'skillset:kit:frame:0'), 'what it reads as the step before left it is a bus of its own');
assert.equal(arms.nodes.get('layer:kit/R').owner, '#336699', 'R, fed by the fold alone, wears its tint');
const armsBoxes = layout(related), feeding = related.links.filter((l) => l.to.node === 'output' && !l.last).map((l) => armsBoxes.get(l.from.node));
assert.ok(feeding.length && feeding.every((b) => armsBoxes.get('output').x > b.x + b.w), 'the spine stands right of the values feeding it');
// (each node says what kind of thing it is, each socket what it carries)
assert.deepEqual([arms.nodes.get('layer:kit/R').subtitle, kit.subtitle, mainGraph('relay', doc.data).nodes.get('slot:Arms').subtitle], ['Relay', 'Lane of 2 nodes', 'Slot'], 'subtitles name each kind');
assert.equal(socketTip(arms.nodes.get('layer:kit/R').inputs.find((s) => s.id === 'x')).description.split('.')[0], 'Number', 'a socket names its type in words');
const bus = related.nodes.get('layer:kit/R').inputs.find((s) => s.relation);
assert.deepEqual([bus.count, socketTip(bus).description, socketIcon(bus)], [1, '1 carried: Q Y (Number)', 'hash'], 'a relation socket lists what it carries, its shared type its icon');
Object.assign(selection, { inside: 'slot:Arms' });
assert.ok(legendShown(), 'the legend shows inside a Slot');
Object.assign(selection, { inside: null });
// (a project's own socket type, as a Script's data: made of fields, named, drawn and wired where a value is)
syncScripts({ hit: { id: 'hit', contract: 'type', name: 'Hit', socketType: { icon: 'crosshair', colour: '#e05050', fields: [{ name: 'at', type: 'point' }, { name: 'strength', type: 'number' }] } },
  aimer: { id: 'aimer', contract: 'node', name: 'Aimer', interface: { inputs: [], outputs: [{ name: 'hit', type: 'hit', description: 'Where it strikes' }] }, sources: { js: 'export function step() { return {}; }' } },
  struck: { id: 'struck', contract: 'node', name: 'Struck', interface: { inputs: [{ name: 'hit', type: 'hit' }], outputs: [] }, sources: { js: 'export function step() { return {}; }' } } });
run('data.set', { path: 'characters["relay"].layers', value: [{ kind: 'aimer', name: 'Aim', enabled: true, weight: 1, settings: {} }, { kind: 'struck', name: 'Struck', enabled: true, weight: 1, settings: { inputs: { hit: { input: 'Aim.hit' } } } }] });
const typed = buildGraph('relay', doc.data), hit = typed.nodes.get('layer:Aim').outputs.find((s) => s.id === 'hit');
assert.deepEqual([typeWord(hit), socketIcon(hit), socketColour(hit), hit.type, typed.nodes.get('layer:Aim').subtitle], ['Hit', 'crosshair', '#e05050', 'value', 'Script'], 'a custom type names, draws and wires its sockets');
assert.deepEqual(schemaOf({ type: 'hit' }).parse({ strength: 2 }), { at: [0, 0, 0], strength: 2 }, 'its schema derives from its fields');
assert.ok(typed.links.some((l) => l.from.node === 'layer:Aim' && l.to.node === 'layer:Struck'), 'it wires to a socket of its type');
syncScripts({ trail: { id: 'trail', contract: 'type', socketType: { base: 'event' } } });
assert.deepEqual([rootOf('trail'), carried('trail'), typeWord({ data: 'hit', type: 'value' })], ['event', 'events', 'Value'], 'one on a base is wired where its base is; the others are gone with their Scripts');
assert.ok([...relayBoxes].every(([k, b]) => ['A', 'B', 'C', 'D'].some((n) => k === `layer:${n}`) || lanes.every((f) => b.y >= f.y + f.h || b.y + b.h <= f.y || b.x >= f.x + f.w || b.x + b.w <= f.x)), 'no other node in a lane');

// lit as it plays: a layer by what it changes, a value node while what it gives changes, both fading once they stop
const lit = { nodes: new Map([['layer:Lean', { key: 'layer:Lean', kind: 'layer', runtimeKey: '/Lean', outputs: [] }], ['layer:Aim', { key: 'layer:Aim', kind: 'layer', value: true, label: 'Aim', outputs: [{ id: 'value' }] }]]) };
const first = activityOf(lit, { effects: { '/Lean': 5 }, values: { 'Aim.value': 1 } }, { values: { 'Aim.value': 0 } }, new Map());
assert.ok(first.get('layer:Lean') > 0.8 && first.get('layer:Aim') === 1, 'a layer changing the pose and a value changing light');
const after = activityOf(lit, { effects: {}, values: { 'Aim.value': 1 } }, { values: { 'Aim.value': 1 } }, new Map(), first, 0.4);
assert.ok(after.get('layer:Aim') > 0.3 && after.get('layer:Aim') < 0.4, 'and fade once they stop');

// Live Values: a socket changing shows its value, a folded node's bus how many change, and fades once they stop
const wired = { ...lit, links: [{ from: { node: 'layer:Aim', socket: 'value' }, to: { node: 'fold:F', socket: 'layer:Aim.value' } }, { from: { node: 'layer:Aim', socket: 'value' }, to: { node: 'fold:G', socket: 'bus:x' }, bus: [{ from: { node: 'layer:Aim', socket: 'value' } }] }] };
const shown = liveSockets(wired, { values: { 'Aim.value': 0.5 } }, { values: { 'Aim.value': 0 } });
assert.deepEqual([shown.get('layer:Aim|out|value').text, shown.get('fold:F|in|layer:Aim.value').text, shown.get('fold:G|in|bus:x').count], ['0.50', '0.50', 1], 'a changing value shows at both ends, a bus counts it');
const still = liveSockets(wired, { values: { 'Aim.value': 0.5 } }, { values: { 'Aim.value': 0.5 } }, shown, 0.4);
assert.ok(still.get('layer:Aim|out|value').level < 0.4 && still.get('layer:Aim|out|value').text === '0.50' && !liveSockets(wired, { values: { 'Aim.value': 0.5 } }, { values: { 'Aim.value': 0.5 } }).size, 'and fades once it stops');
assert.deepEqual([true, 3, [3, 4], [{}, {}, {}, {}, {}], undefined].map(liveText), ['on', '3.00', '↗5.00', '5 items', 'fired'], 'each value in a few characters');
// the legend a chip in the corner until pinned open, framing keeping either clear
assert.deepEqual([legendSize(), (overlays.legendOpen = true, legendSize())], [CHIP, LEGEND], 'the legend folds to a chip'); overlays.legendOpen = false;

// the Body after the Output, the pose its one wire in from the motion; entered, its geometry in stack order, a coat lying on
// what its `on` names; a wire drawn from a cloth to another makes it lie on it, and nothing goes from the Body into motion
run('character.new', { id: 'dressed' });
run('data.set', { path: 'bodies["akai"].geometry', value: [{ kind: 'cloth', name: 'Shirt' }, { kind: 'cloth', name: 'Coat', settings: { on: ['Shirt'] } }] });
run('data.set', { path: 'characters["dressed"].body.id', value: 'akai' });
const dressed = buildGraph('dressed', doc.data);
assert.deepEqual(dressed.links.filter((l) => l.to.node === 'body').map((l) => `${l.from.node}.${l.from.socket}`), ['output.pose'], 'the pose alone crosses into the Body');
assert.deepEqual(dressed.nodes.get('body').items.map((i) => i.label), ['Shirt', 'Coat']);
assert.ok(linkEdit(dressed, { node: 'body', socket: 'pose' }, { node: 'layer:Balance', socket: 'pose' }).refused, 'nothing from the Body feeds the motion');
const worn = buildBodyGraph('dressed', doc.data);
assert.deepEqual([...worn.nodes.keys()], ['input', 'retarget', 'skin', 'entry:0', 'entry:1', 'output'], 'retargeted, skinned, then its stack');
assert.deepEqual(worn.links.filter((l) => l.from.socket === 'surface').map((l) => `${l.from.node}>${l.to.node}`), ['entry:0>entry:1'], 'the coat lies on the shirt');
assert.deepEqual(linkEdit(worn, { node: 'entry:1', socket: 'surface' }, { node: 'entry:0', socket: 'on' }).input, { path: 'bodies["akai"].geometry[0].settings.on', value: ['Coat'] });
assert.ok(linkEdit(worn, { node: 'skin', socket: 'mesh' }, { node: 'entry:1', socket: 'mesh' }).refused, 'its stack runs in order');

// each concept the editor names opens a glossary term
for (const id of ['lane', 'slot', 'fold', 'bus', 'last-step-wire', 'relation-socket', 'group-input', 'skillset', 'script', 'layer', 'rule', 'state-machine']) assert.ok(existsSync(new URL(`../../docs/terms/${id}.md`, import.meta.url)), `a glossary term ${id}`);
console.log('nodes: ok');
