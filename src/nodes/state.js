// The Node Editor's view state: the graph whose nodes are selected (a Character's, or a Group's while inside it), the
// selected node keys and the active one, the last picked; the nodes whose poses are watched, each by the runtime's key
// for where its pose leaves it. View state, so never undone.
import { reactive } from 'vue';

export const selection = reactive({ character: null, selected: [], active: null, inside: null, outside: null, watches: {} });
// the overlays shown over every Node Editor: the legend of the wire and node types, shown or hidden by hand, else shown
// inside a Slot or a lane, where kinds mix most; the values changing as the Character plays (live.js)
export const overlays = reactive({ wireTypes: null, legendOpen: false, liveValues: false });
// (the legend's size in the corner, a chip until pinned open, which framing keeps clear)
export const LEGEND = [236, 284], CHIP = [84, 30];
export const legendSize = () => (overlays.legendOpen ? LEGEND : CHIP);
export const legendShown = () => overlays.wireTypes ?? /^(slot:|frame:|skillset:.+:frame:)/.test(selection.inside ?? '');
// what Ctrl C copied, for Ctrl V into any Character's graph
export const clipboard = { nodes: null };
