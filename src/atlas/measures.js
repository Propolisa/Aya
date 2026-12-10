// The quantities the analysis measures on each clip, as an Action's axes name them: a cycle's speeds and period, a
// move's run-up, rise and reach. A clip's value is the mean over its cycles or moves that have one.
import { ROOT } from '../motion/body.js';

// (a move's curves: SAMPLES rows of run-up, SAMPLES of flight, SAMPLES + 1 of run-out, src/corpus/analysis.js)
const SAMPLES = 16;
const meanOf = (rows, c) => rows.reduce((a, r) => a + r[c], 0) / rows.length;
const DEG = 180 / Math.PI;

/** @type {Array<{ id: string, label: string, unit: string, describe: string, of: 'cycle'|'move', value: (item: object) => number|undefined }>} */
export const MEASURES = [
  { id: 'mean forward', label: 'Forward Speed', unit: 'm/s', of: 'cycle', describe: "A cycle's mean forward speed", value: (p) => p.mean[ROOT.forward] },
  { id: 'mean side', label: 'Sideways Speed', unit: 'm/s', of: 'cycle', describe: "A cycle's mean sideways speed", value: (p) => p.mean[ROOT.side] },
  { id: 'mean turn', label: 'Turn Rate', unit: 'deg/s', of: 'cycle', describe: "A cycle's mean turn rate", value: (p) => p.mean[ROOT.turn] * DEG },
  { id: 'period', label: 'Cycle Period', unit: 's', of: 'cycle', describe: 'How long one cycle takes', value: (p) => p.period },
  { id: 'entry', label: 'Approach Speed', unit: 'm/s', of: 'move', describe: 'Forward speed over the run-up before a move', value: (e) => meanOf(e.curves.slice(0, SAMPLES), ROOT.forward) },
  { id: 'exit', label: 'Exit Speed', unit: 'm/s', of: 'move', describe: 'Forward speed over the run-out after a move', value: (e) => meanOf(e.curves.slice(2 * SAMPLES), ROOT.forward) },
  { id: 'rise', label: 'Rise', unit: 'm', of: 'move', describe: 'How far a move lifts the body, up a step or onto a ledge', value: (e) => e.rise },
  { id: 'forward', label: 'Distance', unit: 'm', of: 'move', describe: 'How far a move carries the body forward', value: (e) => e.forward },
  { id: 'turn', label: 'Turn', unit: 'deg', of: 'move', describe: 'How far a move turns the body', value: (e) => (e.turn ?? 0) * DEG },
  { id: 'flight', label: 'Duration', unit: 's', of: 'move', describe: 'From takeoff to landing', value: (e) => e.flight },
  { id: 'obstacle', label: 'Obstacle Height', unit: 'm', of: 'move', describe: 'The height of the box a move clears', value: (e) => (e.box?.distance >= 0 ? e.box.height : undefined) },
  { id: 'reach', label: 'Reach Height', unit: 'm', of: 'move', describe: 'How high a reach goes', value: (e) => e.reach?.at[1] },
];
export const measure = (id) => MEASURES.find((m) => m.id === id);
