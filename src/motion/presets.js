// Layer stacks out of the box, as plain data: each preset is the layer.add inputs that make it, so a preset is a list of
// modifiers anyone can read, change and extend, and layer.preset adds one to a stack in one step.
export const PRESETS = {
  'grounded-walker': {
    label: 'Grounded Walker', describe: 'Feet set onto uneven ground, the hips lowered to let them, and the body leaning into turns and speed changes',
    layers: [{ kind: 'foot-placement' }, { kind: 'lean' }],
  },
  'looks-around': {
    label: 'Looks Around', describe: 'The head and spine turn toward a point of interest ahead and to the side, within a head\'s limits',
    layers: [{ kind: 'look-at', settings: { target: [1.5, 1.5, 2.5] } }],
  },
  carries: {
    label: 'Carries', describe: 'Both hands on a box carried before the chest: two-bone IK to sockets on the chest, the centre of mass kept over the feet',
    layers: [
      { kind: 'two-bone-ik', name: 'Right Hand', settings: { chain: 'right_arm', space: 'socket', socket: 'spine', target: [0.2, -0.15, 0.35], pole: [1, -1, -0.5] } },
      { kind: 'two-bone-ik', name: 'Left Hand', settings: { chain: 'left_arm', space: 'socket', socket: 'spine', target: [-0.2, -0.15, 0.35], pole: [-1, -1, -0.5] } },
      { kind: 'balance' },
    ],
  },
  lively: {
    label: 'Lively', describe: 'Secondary motion: the head springs after starts, stops and steps, and the body leans into its motion',
    layers: [{ kind: 'spring-bones' }, { kind: 'lean' }],
  },
  'hill-walker': {
    label: 'Hill Walker', describe: 'Feet onto slopes as the ground\'s plane has them, then onto each bump, strides kept to the body\'s speed',
    layers: [{ kind: 'slope-warp' }, { kind: 'foot-placement' }, { kind: 'stride-warp' }],
  },
};
