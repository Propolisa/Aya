// The Node Editor's pointer and key tools, as Blender's: drag from a socket to link (off a linked input to pick its link
// up), drag or G to move nodes (a layer dropped on a link of its chain goes there), Shift A places a new layer the same
// way, Ctrl click links the active node to the one clicked, Shift D and Alt D duplicate and move. Each ends in a node.*
// command, so undo and Info cover it.
import { z } from 'zod';
import { defineCommand, CommandError } from '@/core/commands.js';
import { run } from '@/aya.js';
import { addModal, contextTarget, pointer } from '@/ui/input/events.js';
import { layerKinds } from '@/motion/stages.js';
import { linkEdit, unlinkEdit } from './graph.js';
import { socketPoint, MULTI_GAP } from './layout.js';
import { drag, editorAt, toGraph, linkNear, socketNear, socketOf } from './editor.js';
import { selection } from './state.js';

const attempt = (name, input) => run(name, input).catch(() => {});
const isCancel = (e) => e.value === 'PRESS' && (e.type === 'ESC' || e.type === 'RIGHTMOUSE');
// the event that confirms: the held button's release after a drag, else a left press or Return
const confirms = (e, held) => (held ? e.type === held && e.value === 'RELEASE' : e.value === 'PRESS' && ['LEFTMOUSE', 'RET', 'NUMPAD_ENTER'].includes(e.type));
const hovered = () => !!editorAt(contextTarget());
const interactive = { effect: 'view', poll: hovered, input: z.object({}), run: () => { throw new CommandError('this works with the pointer in the Node Editor'); } };
// the graph a command acts in, as node.* commands name it
const target = (graph) => (graph.group ? { group: graph.group } : { character: graph.id });
const clear = () => Object.assign(drag, { area: null, link: null, grab: null, ghost: null, insert: null });

function modal({ held, hints, update, finish }) {
  const stop = addModal({
    hints: [...hints, { keys: 'Esc', label: 'Cancel' }],
    handle(e) {
      if (e.type === 'MOUSEMOVE') update();
      else if (isCancel(e)) { stop(); clear(); }
      else if (confirms(e, held)) { stop(); finish(); clear(); }
      return true;
    },
  });
  update();
}

// ---- moving nodes, and placing a new layer, onto a link of its chain or anywhere
function grab(ed, keys, { held, kind }) {
  const graph = ed.graph(), boxes = ed.boxes(), start = [pointer.x, pointer.y];
  const moved = [...new Set(keys.flatMap((k) => graph.frames.find((f) => f.key === k)?.nodes ?? [k]))].filter((k) => boxes.has(k));
  const layer = !kind && moved.length === 1 && graph.nodes.get(moved[0])?.kind === 'layer' ? graph.nodes.get(moved[0]) : null, part = kind ? layerKinds.get(kind)?.stage : layer?.part;
  const update = () => {
    const at = toGraph(ed, pointer.x, pointer.y);
    Object.assign(drag, { area: ed.area, grab: { keys: moved, dx: (pointer.x - start[0]) / ed.view.zoom, dy: (pointer.y - start[1]) / ed.view.zoom }, ghost: kind ? { kind, at } : null,
      insert: part ? linkNear(ed, at, part, layer?.key) : null });
  };
  const finish = () => {
    const { dx, dy } = drag.grab, after = drag.insert?.from.node, character = target(graph);
    if (kind) return attempt('node.insert', { ...character, kind, ...(after && { after }) });
    if (after) return attempt('node.insert', { ...character, node: layer.key, after });
    if (Math.hypot(dx, dy) >= 1) attempt('node.move', { ...character, places: Object.fromEntries(moved.map((k) => [k, [Math.round(boxes.get(k).x + dx), Math.round(boxes.get(k).y + dy)]])) });
  };
  modal({ held, update, finish, hints: [{ keys: held ? 'Release' : 'LMB', label: kind ? 'Place' : 'Confirm' }, ...(part ? [{ keys: 'Over a link', label: 'Insert into it' }] : [])] });
}

defineCommand({ name: 'node.translate', label: 'Move', describe: 'Move the selected nodes with the pointer; a layer dropped on a link of its chain goes there', ...interactive,
  invoke: (ctx, input, event) => {
    const ed = editorAt(event?.target ?? contextTarget()); if (!ed) return false;
    if (event?.value !== 'CLICK_DRAG') return selection.selected.length ? (grab(ed, selection.selected, {}), true) : false;
    const key = event.target.closest('[data-key]')?.dataset.key; if (!key) return false;
    if (!selection.selected.includes(key)) run('node.select', { nodes: [key] });
    grab(ed, selection.selected, { held: event.type });
    return true;
  } });

defineCommand({ name: 'node.add_node', label: 'Add Node', describe: 'Add a layer of a kind with the pointer: dropped on a link of its chain it goes there, elsewhere at the end of its part', ...interactive,
  input: z.object({ kind: z.string() }), run: (ctx, { kind }) => run('node.insert', { kind }),
  invoke: (ctx, { kind }) => { const ed = editorAt(contextTarget()); if (!ed || !layerKinds.has(kind)) return false; grab(ed, [], { kind }); return true; } });

// Shift D, Alt D: the selected nodes duplicated, the copies then moved with the pointer (Esc leaves them where they landed)
const duplicateMove = (linked) => (ctx, input, event) => {
  const ed = editorAt(event?.target ?? contextTarget()); if (!ed || !selection.selected.length) return false;
  run('node.duplicate', { ...target(ed.graph()), linked }).then((keys) => keys.length && grab(ed, keys, {})).catch(() => {});
  return true;
};
defineCommand({ name: 'node.duplicate_move', label: 'Duplicate', describe: 'Duplicate the selected nodes and move them: a behaviour a local copy with its rules, a rule or a layer a copy', ...interactive, invoke: duplicateMove(false) });
defineCommand({ name: 'node.duplicate_move_linked', label: 'Linked Duplicate', describe: 'Duplicate the selected nodes and move them, a group layer sharing its Group', ...interactive, invoke: duplicateMove(true) });

// ---- links drawn with the pointer: from an output, from an input, or a link picked up off its input
function drawLink(ed, socketEl, held) {
  const graph = ed.graph(), boxes = ed.boxes(), at = socketOf(socketEl);
  const picked = at.side === 'in' ? graph.links.filter((l) => l.to.node === at.node && l.to.socket === at.socket).at(-1) : null;
  const end = picked ? { node: picked.from.node, socket: picked.from.socket, side: 'out' } : at, type = (graph.nodes.get(end.node)[end.side === 'out' ? 'outputs' : 'inputs']).find((s) => s.id === end.socket).type;
  const fixedPoint = socketPoint(graph, boxes.get(end.node), graph.nodes.get(end.node), end.side, end.socket, picked?.slot);
  let over = null;
  const slotAt = (el) => { const r = el.getBoundingClientRect(); return Math.max(0, Math.floor((pointer.y - r.top) / (MULTI_GAP * ed.view.zoom))); };
  const edgeOf = (el) => { const s = socketOf(el); return { node: s.node, socket: s.socket, ...(graph.nodes.get(s.node)?.inputs.find((i) => i.id === s.socket)?.multi && { slot: slotAt(el) }) }; };
  const linkOf = (el) => (end.side === 'out' ? [end, edgeOf(el)] : [edgeOf(el), end]);
  const same = (el) => picked && socketOf(el).node === picked.to.node && socketOf(el).socket === picked.to.socket && slotAt(el) === picked.slot;
  const update = () => {
    const el = socketNear(ed, pointer.x, pointer.y, end.side === 'out' ? 'in' : 'out'), edit = el && !same(el) ? linkEdit(graph, ...linkOf(el)) : picked && !el ? unlinkEdit(graph, picked) : null;
    over = el;
    const tip = el ? socketPoint(graph, boxes.get(socketOf(el).node), graph.nodes.get(socketOf(el).node), socketOf(el).side, socketOf(el).socket, edgeOf(el).slot) : toGraph(ed, pointer.x, pointer.y);
    drag.area = ed.area;
    drag.link = { a: end.side === 'out' ? fixedPoint : tip, b: end.side === 'out' ? tip : fixedPoint, at: tip, type, refused: edit?.refused ?? '' };
  };
  const finish = () => {
    const character = target(graph);
    if (over && same(over)) return;
    if (over) { const [from, to] = linkOf(over); return attempt('node.link', { ...character, from: from.node, socket: from.socket, to: to.node, into: to.socket, ...(to.slot !== undefined && { slot: to.slot }) }); }
    if (picked) attempt('node.unlink', { ...character, from: picked.from.node, to: picked.to.node });
  };
  modal({ held, update, finish, hints: [{ keys: 'Release', label: 'Link' }] });
}

defineCommand({ name: 'node.link_drag', label: 'Link', describe: 'Drag a link from a socket to another; off a linked input it picks the link up, and dropped in empty space takes it away', ...interactive,
  invoke: (ctx, input, event) => {
    const ed = editorAt(event?.target), el = event?.target?.closest?.('[data-socket]');
    if (!ed || !el || event.value !== 'CLICK_DRAG') return false;
    drawLink(ed, el, event.type);
    return true;
  } });

// Ctrl click: the active node linked to the node clicked, as Node Wrangler's lazy connect; F: the selected two, left to right
defineCommand({ name: 'node.link_make', label: 'Make Links', describe: 'Link the active node to the node clicked, or the two selected nodes from left to right', ...interactive,
  invoke: (ctx, input, event) => {
    const ed = editorAt(event?.target ?? contextTarget()); if (!ed) return false;
    const clicked = event?.type === 'LEFTMOUSE' ? event.target.closest('[data-key]')?.dataset.key : null, boxes = ed.boxes();
    const [from, to] = clicked ? [selection.active, clicked] : [...selection.selected].sort((a, b) => boxes.get(a).x - boxes.get(b).x);
    if (!from || !to || from === to || selection.selected.length > 2 && !clicked) return false;
    attempt('node.link', { ...target(ed.graph()), from, to });
    if (clicked) run('node.select', { nodes: [clicked] });
    return true;
  } });
