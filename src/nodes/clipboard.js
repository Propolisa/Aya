// Copying nodes, as Blender's duplicate and node clipboard: what the selected nodes hold (layers, rules, behaviours and
// their places) copied, then pasted into a graph as new nodes. Copies keep the links between them (a run of layers stays a
// run of its chain); links to nodes left behind are not kept, so a copied rule or behaviour is followed once linked. A
// paste is the datablock writes it makes, [path, value] pairs a command runs as one undo step.
import { formatPath, freeName } from '../core/paths.js';
import { stageOf } from '../motion/stack.js';
import { Behaviour } from '../motion/behaviours.js';
import { nodeOf } from './graph.js';
import { layout } from './layout.js';
import { BEHAVIOURS, OWN, behaviourOf, behavioursIn, orderOf } from './behaviours.js';

// (px a copy lands from its original)
const OFFSET = 40;
const refused = (reason) => ({ refused: reason });
// a project's rules of a behaviour, in the order it lists them
const membersOf = (id, data) => Object.entries(data.rules ?? {}).filter(([r, block]) => behaviourOf(r, block, data).id === id)
  .sort(([a, x], [b, y]) => orderOf(a, x, data) - orderOf(b, y, data)).map(([r]) => r);

// what the nodes of `keys` hold, apart from the project: their layers in stack order, rules, behaviours and places
export function copyNodes(graph, keys, data) {
  const picked = keys.map((k) => nodeOf(graph, k)).filter(Boolean), boxes = layout(graph);
  const at = (key) => { const b = boxes.get(key); return b ? [b.x, b.y] : null; };
  const lists = picked.filter((n) => n.kind === 'behaviour'), behaviours = lists.filter((n) => n.behaviour !== OWN.id).map((n) => n.behaviour);
  const rules = [...new Set([...picked.filter((n) => n.kind === 'rule').map((n) => n.rule), ...lists.filter((n) => n.behaviour === OWN.id).flatMap((n) => n.rules.map((r) => r.id))])];
  const members = Object.fromEntries(behaviours.map((id) => [id, membersOf(id, data)]));
  const groups = picked.filter((n) => n.group && data.groups?.[n.group]).map((n) => n.group);
  return {
    from: graph.id,
    layers: picked.filter((n) => n.kind === 'layer').sort((a, b) => a.index - b.index).map((n) => n.own ?? graph.character.layers[n.index]),
    rules: rules.map((id) => ({ id, at: at(`rule:${id}`) })),
    behaviours: behaviours.map((id) => ({ id, at: at(`behaviour:${id}`), members: members[id] })),
    blocks: {
      rules: Object.fromEntries([...rules, ...Object.values(members).flat()].map((id) => [id, data.rules[id]])),
      behaviours: Object.fromEntries(behaviours.filter((id) => data.behaviours?.[id]).map((id) => [id, data.behaviours[id]])),
      groups: Object.fromEntries(groups.map((id) => [id, data.groups[id]])),
    },
  };
}

// the clipboard pasted into a graph, by mode: duplicate copies every datablock it holds; linked shares the Groups and
// behaviours (a behaviour a Character already shows is refused); paste shares what the graph does not show yet and copies
// the rest. { writes, keys } (the new nodes' keys), or { refused } with the reason
export function pasteNodes(graph, clip, data, mode = 'paste') {
  const main = graph.main ?? graph.full ?? graph, inBehaviour = graph.behaviour, inGroup = graph.group && !inBehaviour && !graph.fold;
  if (!clip.layers.length && !clip.rules.length && !clip.behaviours.length) return refused('nothing to copy: the stages, model, intent, gait and output are the runtime\'s own');
  if (clip.layers.length && inBehaviour) return refused('layers go in a Character\'s or a Group\'s graph: leave the behaviour first (Tab)');
  if ((clip.rules.length || clip.behaviours.length) && inGroup) return refused('rules go in a Character\'s graph: leave the group first (Tab)');
  if (clip.behaviours.length && inBehaviour) return refused('behaviours go in a Character\'s graph: leave the behaviour first (Tab)');

  const writes = new Map(), keys = [], places = { ...main.character.ui?.nodes }, before = JSON.stringify(places);
  const read = (collection, id) => writes.get(formatPath([collection, id])) ?? data[collection]?.[id];
  const write = (collection, id, value) => writes.set(formatPath([collection, id]), value);
  const ids = (collection, extra = []) => new Set([...Object.keys(data[collection] ?? {}), ...extra]);
  const fresh = (taken, id) => { const base = id.replace(/-\d+$/, ''); for (let n = 1; ; n++) if (!taken.has(`${base}-${n}`)) { taken.add(`${base}-${n}`); return `${base}-${n}`; } };
  const names = (collection) => Object.values(data[collection] ?? {}).map((b) => b.name);
  const named = (taken, name) => { const made = freeName(taken, name); taken.push(made); return made; };
  const shifted = (at) => at && [at[0] + OFFSET, at[1] + OFFSET];
  const ruleIds = ids('rules'), ruleNames = names('rules');
  // (a rule from the clipboard of another project is made again under its id)
  const ensure = (collection, id) => { if (!read(collection, id) && clip.blocks[collection][id]) write(collection, id, clip.blocks[collection][id]); };

  // a rule copied under a new id and name: local, or linked to the preset it links to (so it stays in its behaviour)
  const copyRule = (id, local) => {
    const { link, ...own } = read('rules', id) ?? clip.blocks.rules[id], made = fresh(ruleIds, id);
    write('rules', made, { ...own, ...(!local && link && { link }), id: made, name: named(ruleNames, own.name ?? id) });
    return made;
  };
  const insertAfter = (list, id, made) => { const i = list.indexOf(id); return i < 0 ? [...list, made] : [...list.slice(0, i + 1), made, ...list.slice(i + 1)]; };
  const shownRules = new Set([...main.nodes.values()].flatMap((n) => n.rules ?? []).map((r) => r.id));

  for (const { id, at } of clip.rules) {
    ensure('rules', id);
    const owner = behaviourOf(id, read('rules', id), data), into = inBehaviour && behavioursIn(data).find((b) => b.id === inBehaviour && b.local) || (owner.local && owner);
    if (mode === 'paste' && !shownRules.has(id)) {
      if (owner === OWN) places[`rule:${id}`] = [0, 0]; else places[`behaviour:${owner.id}`] ??= shifted(at) ?? [0, 0];
      keys.push(`rule:${id}`); continue;
    }
    const made = copyRule(id, false);
    if (into) write('behaviours', into.id, { ...read('behaviours', into.id), rules: insertAfter(read('behaviours', into.id).rules, id, made) });
    else if (owner === OWN) places[`rule:${made}`] = [0, 0];
    if (inBehaviour && at) places[`${graph.prefix}rule:${made}`] = shifted(at);
    keys.push(`rule:${made}`);
  }

  const behaviourIds = ids('behaviours', BEHAVIOURS.map((b) => b.id)), labels = behavioursIn(data).map((b) => b.label);
  for (const { id, at, members } of clip.behaviours) {
    const shown = main.nodes.has(`behaviour:${id}`), share = mode === 'linked' || (mode === 'paste' && !shown);
    const label = clip.blocks.behaviours[id]?.name ?? behavioursIn(data).find((b) => b.id === id)?.label ?? id;
    if (share && shown) return refused(`${label} shows once in a Character: Alt D shares it with another Character by Ctrl C there and Ctrl V`);
    if (share) {
      ensure('behaviours', id); members.forEach((r) => ensure('rules', r));
      places[`behaviour:${id}`] = shifted(at) ?? [0, 0]; keys.push(`behaviour:${id}`); continue;
    }
    const made = fresh(behaviourIds, id), from = read('behaviours', id) ?? clip.blocks.behaviours[id];
    write('behaviours', made, Behaviour.schema.parse({ id: made, name: named(labels, label), describe: from?.describe ?? behavioursIn(data).find((b) => b.id === id)?.describe ?? '', rules: members.map((r) => copyRule(r, true)) }));
    places[`behaviour:${made}`] = shifted(at) ?? [0, 0]; keys.push(`behaviour:${made}`);
  }

  if (clip.layers.length) {
    const stack = graph.character.layers, layerNames = stack.map((l) => l.name), groupIds = ids('groups'), groupNames = names('groups'), here = clip.from === graph.id;
    const copyGroup = (id) => { const { link, ...own } = read('groups', id) ?? clip.blocks.groups[id], made = fresh(groupIds, id); write('groups', made, { ...own, id: made, name: named(groupNames, own.name ?? id) }); return made; };
    const copies = clip.layers.map((l) => {
      const group = l.kind === 'group' && l.settings.group;
      if (group && mode !== 'duplicate') ensure('groups', group);
      return { ...l, name: named(layerNames, l.name), ...(group && mode === 'duplicate' && { settings: { ...l.settings, group: copyGroup(group) } }) };
    });
    // (each part's copies right after its last original, in a duplicate; at the end, pasted elsewhere)
    const last = (part) => (here ? Math.max(-1, ...clip.layers.filter((l) => stageOf(l) === part).map((l) => stack.findIndex((s) => s.name === l.name))) : stack.length - 1);
    const after = (i) => copies.filter((c) => last(stageOf(c)) === i);
    writes.set(`${graph.path}.layers`, [...after(-1), ...stack.flatMap((l, i) => [l, ...after(i)])]);
    keys.push(...copies.map((c) => `layer:${c.name}`));
  }
  if (!inGroup && JSON.stringify(places) !== before) writes.set(`${main.path}.ui.nodes`, places);
  return { writes: [...writes], keys };
}
