// The order a step runs the kernels in, as data both backends walk: each stage is a kernel over a domain (a scalar
// count, the colours, or a single invocation), run only when its `when` scalar is set (asked each step where `each`,
// else as the step is planned) and planned only where its `needs` scalar is; `iterate` repeats its stages
// for the solver's iterations. A backend may run a stage its own stronger or weaker way (WebGL 2 builds the grid
// without atomics), its results within tolerance of these.
export const STEP = [
  { kernel: "keep", when: "keeping", each: true, over: "pointCount" },
  { kernel: "aim", over: "pointCount" },
  { kernel: "water", when: "watering", each: true, over: "pointCount" },
  { kernel: "drag", needs: "rodCount", when: "roding", each: true, over: "pointCount" },
  { kernel: "predict", over: "pointCount" },
  { kernel: "gridClear", when: "touching", over: "cells" },
  { kernel: "gridCount", when: "touching", over: "pointCount" },
  { kernel: "gridOffsets", when: "touching", over: "cells" },
  { kernel: "gridFill", when: "touching", over: "pointCount" },
  { kernel: "frictionPenalty", over: "slotCount" },
  { kernel: "colliderPoints", over: "pointCount" },
  { kernel: "slots", over: "slotCount" },
  { kernel: "pointSlots", when: "touching", over: "slotCount" },
  { kernel: "colliderSlots", over: "slotCount" },
  {
    iterate: [
      { kernel: "orient", needs: "rodCount", when: "roding", each: true, over: "rodColours" },
      { kernel: "twists", needs: "rodCount", when: "roding", each: true, over: "strandCount" },
      { kernel: "orient", needs: "rodCount", when: "roding", each: true, over: "rodColours" },
      { kernel: "strands", needs: "rodCount", when: "roding", each: true, over: "strandCount" },
      { kernel: "primal", over: "colours" },
      { kernel: "slotDual", over: "slotCount" },
    ],
  },
  { kernel: "finalize", over: "pointCount" },
  { kernel: "measure", when: "measuring", each: true, over: "pointCount" },
];

/** The kernels a step uses, each once. */
export const KERNELS = [
  ...new Set(
    STEP.flatMap((s) => (s.iterate ? s.iterate : [s]).map((t) => t.kernel)),
  ),
];

/** The step as a flat list of dispatches: each kernel with its count and its colour's offset, where it runs over the points' or the rods' colours. */
export function plan(W, colourStart, iterations, rodStart = [0], rodIterations = iterations) {
  const out = [];
  let sweep = 0;
  const add = (stage) => {
    if ((stage.when && !stage.each && !W[stage.when]) || (stage.needs && !W[stage.needs])) return;
    const when = stage.each ? stage.when : "";
    if (stage.over === "rodColours") {
      for (let c = 0; c + 1 < rodStart.length; c++)
        out.push({ kernel: stage.kernel, count: rodStart[c + 1] - rodStart[c], colourOffset: rodStart[c], when });
      return;
    }
    if (stage.over === "colours") {
      // (forward and back by turns: a symmetric Gauss-Seidel, so no colour's order biases the motion)
      const colours = colourStart.length - 1;
      for (let k = 0; k < colours; k++) {
        const c = sweep % 2 ? colours - 1 - k : k;
        out.push({
          kernel: stage.kernel,
          count: colourStart[c + 1] - colourStart[c],
          colourOffset: colourStart[c],
          when: "",
        });
      }
      sweep++;
    } else
      out.push({
        kernel: stage.kernel,
        count: stage.over === "one" ? 1 : W[stage.over],
        colourOffset: 0,
        when,
      });
  };
  for (const stage of STEP) {
    if (stage.iterate)
      // (a strand is solved whole each time, so it may do with only the last few)
      for (let it = 0; it < iterations; it++) stage.iterate.forEach((s) => { if (s.needs !== "rodCount" || it >= iterations - rodIterations) add(s); });
    else add(stage);
  }
  return out;
}
