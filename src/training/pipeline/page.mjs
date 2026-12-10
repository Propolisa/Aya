// The corpus modules in Node as the page runs them: training's Node host (host.node.mjs) answers the dev server's
// read-only routes (/data/<set>/ listings and files, /feedback) from the checkout, so corpus.js and retarget.js run unchanged.
export { ROOT, DATA } from '../host.node.mjs';
