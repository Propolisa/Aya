// The Node Editor's view state: the graph whose nodes are selected (a Character's, or a Group's while inside it), the
// selected node keys and the active one, the last picked; the nodes whose poses are watched, each by the runtime's key
// for where its pose leaves it. View state, so never undone.
import { reactive } from 'vue';

export const selection = reactive({ character: null, selected: [], active: null, inside: null, outside: null, watches: {} });
// the overlays shown over every Node Editor: the legend of the wire types
export const overlays = reactive({ wireTypes: false });
// what Ctrl C copied, for Ctrl V into any Character's graph
export const clipboard = { nodes: null };
