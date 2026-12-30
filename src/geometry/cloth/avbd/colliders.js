// The kernels' externals on the CPU (layout.js EXTERNALS): a collider program's near lanes at two points, by its host's
// evaluator of the program at texel first, made on first use after each upload
// (world.js setColliders).
const evaluatorOf = (W, first) => W.programs[first] ?? W.programs.load(first);
export const colliderNear = (W, first, x, y, z, qx, qy, qz, reach, lane) => evaluatorOf(W, first).near(x, y, z, qx, qy, qz, reach, lane);
// (what a backend's code for the programs as laid depends on: each one's first texel and structure)
export const keyOf = (programs) => programs.map(([first, p]) => `${first}:${p.structure}`).join(";");
