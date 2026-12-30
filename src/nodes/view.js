// Isolate and the Viewer, as Blender's node editor has them: view state, never saved into the Character, given to the
// runtime each frame as its input's view (contracts.js Intent), which the Timeline keeps with the frame.
//   isolated: the nodes isolated, each { node, keys }: its key, and the runtime keys of what it runs
//   viewer: the node viewed, { node, key, keys, label }: key, the runtime's key for where its pose leaves it (null: a node
//   with no pose, its value shown on the node), keys as isolated's
//   reset: the runtime keys Reset State asked to start afresh, taken by Play's runtime on its next step.
//   eyes, selected: the nodes whose overlays show by their eye, and those selected in the Node Editor, each as isolated's.
//   The nodes looked at (selected, viewed, isolated or by eye) give what they see (viewport/node-overlays.js).
import { reactive } from 'vue';
import { previewIsolated, previewMuted } from '../clips/preview.js';

export const nodeView = reactive({ character: null, isolated: [], viewer: null, eyes: [], selected: [], reset: [] });

// a node's runtime keys as Isolate takes them: Latent Synthesis by its stage, a layer by its key, a Group's layers by
// the Group's, a behaviour's or a rule's layers by the rules' ids; null for a node that only carries the motion
export function isolatesOf(node) {
  if (node.kind === 'stage') return node.stage === 'synthesis' ? ['synthesis'] : null;
  if (node.kind === 'layer') return [node.runtimeKey];
  if (node.kind === 'behaviour') return node.rules.filter((r) => r.on).map((r) => r.id);
  if (node.kind === 'rule') return [node.rule];
  return null;
}

// a node's runtime keys for what it sees: as Isolate takes them, or none of its own for a node that sees outside the
// runtime (the Body: its cloth colliders)
export const seesOf = (node) => isolatesOf(node) ?? (node.sees ? [] : null);

export const isIsolated = (character, key) => nodeView.character === character && nodeView.isolated.some((n) => n.node === key);
export const isViewed = (character, key) => nodeView.character === character && nodeView.viewer?.node === key;
export const hasEye = (character, key) => nodeView.character === character && nodeView.eyes.some((n) => n.node === key);
// the eyes of `nodes` ({ node, keys }) of a Character's graph turned on or off, the others kept
export function setEyes(character, nodes, on) {
  const others = (nodeView.character === character ? nodeView.eyes : []).filter((w) => !nodes.some((n) => n.node === w.node));
  Object.assign(nodeView, { character, eyes: on ? [...others, ...nodes] : others });
}

// the nodes of a Character's graph looked at, each { node, keys }
const lookedOf = (character) => (nodeView.character === character ? [...nodeView.selected, ...nodeView.eyes, ...nodeView.isolated, ...(nodeView.viewer ? [nodeView.viewer] : [])].filter((n) => n.keys) : []);
// the graph's node keys and the runtime's keys looked at, for overlays given outside the runtime
export const lookedAt = (character) => new Set(lookedOf(character).flatMap((n) => [n.node, ...n.keys]));

// the view a Character's runtime is asked for (none: undefined, as before any was): what the Node Editor isolates and
// views of its graph, a Clip previewed over the Rest Pose isolated, the corrections muted as its preview asks, and while node overlays show (`seeing`), the nodes
// looked at; onCharacter: whether it is Play's runtime or a Clip viewport's
export function viewFor(character, seeing, onCharacter = true) {
  const own = nodeView.character === character, isolate = [...(own ? nodeView.isolated.flatMap((n) => n.keys) : []), ...previewIsolated(onCharacter)];
  const viewer = (own && nodeView.viewer?.key) || null, see = seeing ? [...new Set(lookedOf(character).flatMap((n) => n.keys))] : [];
  const reset = own && onCharacter && nodeView.reset.length ? nodeView.reset.splice(0) : null;
  const mute = previewMuted(onCharacter);
  return isolate.length || mute.length || viewer || see.length || reset ? { isolate, mute, viewer, see, ...(reset && { reset }) } : undefined;
}
