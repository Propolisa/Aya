// The data a socket carries, each type read three ways so it shows even in greyscale: its colour (the theme's
// --socket-<type>), its socket's shape as Blender's (a circle for a value, a diamond for what flows every frame, a square
// for events) and its wire's weight (the pose thickest, values thin, events dashed). Sockets, wires and the legend all
// draw from here, each with an icon drawn in place of its socket zoomed in; a value's own interface type (motion/interface.js)
// names and draws it more closely.
import { rootOf, socketTypes } from '../motion/interface.js';

export const SOCKETS = {
  pose: { icon: 'person-standing', label: 'Pose', describe: "The joints' channels and the root's move", shape: 'diamond', weight: 3.5 },
  contacts: { icon: 'footprints', label: 'Contacts', describe: 'What holds the body: feet locked to the ground, hands on their targets', shape: 'diamond', weight: 2.5 },
  coefficients: { icon: 'sigma', label: 'Coefficients', describe: "The motion's coefficients at the latent point, before they make a pose", shape: 'diamond', weight: 2.5 },
  latent: { icon: 'orbit', label: 'Latent', describe: 'A point in the latent space of actions, moving toward what is asked', shape: 'diamond', weight: 2 },
  intent: { icon: 'gamepad-2', label: 'Intent', describe: 'What the character is asked: a velocity, a facing, an action', shape: 'diamond', weight: 2 },
  move: { icon: 'route', label: 'Move', describe: 'A move a rule calls for, fitted to the world', shape: 'diamond', weight: 2 },
  model: { icon: 'box', label: 'Model', describe: 'What the build stages made: atoms, latent points, covariance and moves', shape: 'circle', weight: 2 },
  state: { icon: 'git-branch', label: 'State', describe: 'Where a State Machine goes: from a state through a transition to the next', shape: 'diamond', weight: 2 },
  mesh: { icon: 'shapes', label: 'Mesh', describe: "The Body's surface as its stack leaves it, skinned then changed by each entry", shape: 'diamond', weight: 2.5 },
  surface: { icon: 'spline', label: 'Surface', describe: 'A solved surface another entry lies on, kept on its outside', shape: 'circle', weight: 1.5 },
  value: { icon: 'circle-dot', label: 'Value', describe: 'A number, a point or a flag a node works out each frame', shape: 'circle', weight: 1.25 },
  events: { icon: 'zap', label: 'Events', describe: "A move's commit and landing, footfalls and contacts, an action's press, a Clip's marker", shape: 'square', weight: 1.5, dash: '5 4' },
};
export const colourOf = (type) => `var(--socket-${type})`;
// what a socket carries: its interface type's words, icon and colour ("Number", "Point", a project's own), else its wire
// type's; a bus's icon its values' shared one, else a bundle's
const typeOf = (s) => socketTypes.get(s.data);
export const typeWord = (s) => typeOf(s)?.label ?? SOCKETS[s.type].label;
export const socketColour = (s) => typeOf(s)?.colour ?? colourOf(s.type);
export const socketIcon = (s) => (s.items ? (new Set(s.items.map((i) => i.data)).size === 1 && typeOf(s.items[0])?.icon) || 'boxes' : typeOf(s)?.icon ?? SOCKETS[s.type].icon);
// a socket's tooltip: its name, what it carries and what that is; a bus's, each value it carries
export const socketTip = (s) => ({ label: `${s.label ?? SOCKETS[s.type].label}${s.of ? ` (${s.of})` : ''}`, description: s.items
  ? `${s.last ? 'Read as the step before left it. ' : ''}${s.items.length} carried: ${s.items.map((i) => `${i.label} (${typeWord(i)})`).join(', ')}`
  : `${typeWord(s)}${s.describe ? `. ${s.describe}` : s.data ? '' : `. ${SOCKETS[s.type].describe}`}` });
// a node kind's interface type as the data its socket carries
export const carried = (type) => (rootOf(type) === 'event' ? 'events' : 'value');
