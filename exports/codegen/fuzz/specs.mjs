// Hand-written argument makers where shape discovery cannot guess (module -> export -> (rng, seed) => args); null for
// an export no tagged case can call
export const SPECS = {
  // (its ground is a function, which a tagged case cannot carry)
  'src/motion/route.js': { routeAround: null },
};
