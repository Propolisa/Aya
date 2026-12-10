// Canvases drawn straight to the screen, skipping the compositor's extra frame (desynchronized): every canvas the app
// shows takes its context, or its Babylon engine's options, from here, first, so later getContext calls share it. Not on
// touch screens: phones flicker a desynchronized canvas under the page's other layers.
export const LOW_LATENCY = { desynchronized: !globalThis.matchMedia?.('(pointer: coarse)').matches };
export const context2d = (canvas) => canvas.getContext('2d', LOW_LATENCY);
