// The data a socket carries, each type read three ways so it shows even in greyscale: its colour (the theme's
// --socket-<type>), its socket's shape as Blender's (a circle for a value, a diamond for what flows every frame, a square
// for events) and its wire's weight (the pose thickest, values thin, events dashed). Sockets, wires and the legend all
// draw from here.
export const SOCKETS = {
  pose: { label: 'Pose', describe: "The joints' channels and the root's move", shape: 'diamond', weight: 3.5 },
  contacts: { label: 'Contacts', describe: 'What holds the body: feet locked to the ground, hands on their targets', shape: 'diamond', weight: 2.5 },
  coefficients: { label: 'Coefficients', describe: "The motion's coefficients at the latent point, before they make a pose", shape: 'diamond', weight: 2.5 },
  latent: { label: 'Latent', describe: 'A point in the latent space of actions, moving toward what is asked', shape: 'diamond', weight: 2 },
  intent: { label: 'Intent', describe: 'What the character is asked: a velocity, a facing, an action', shape: 'diamond', weight: 2 },
  move: { label: 'Move', describe: 'A move a rule calls for, fitted to the world', shape: 'diamond', weight: 2 },
  model: { label: 'Model', describe: 'What the build stages made: atoms, latent points, covariance and moves', shape: 'circle', weight: 2 },
  state: { label: 'State', describe: 'Where a State Machine goes: from a state through a transition to the next', shape: 'diamond', weight: 2 },
  value: { label: 'Value', describe: 'A number, a point or a flag a node works out each frame', shape: 'circle', weight: 1.25 },
  events: { label: 'Events', describe: "A move's commit and landing, footfalls and contacts, an action's press, a Clip's marker", shape: 'square', weight: 1.5, dash: '5 4' },
};
export const colourOf = (type) => `var(--socket-${type})`;
// a node kind's interface type as the data its socket carries
export const carried = (type) => (type === 'event' ? 'events' : 'value');
