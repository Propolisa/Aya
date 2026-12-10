// Each cycle's fold of five, spread evenly over the corpus by a multiplicative hash, so held-out tests are the same everywhere
export const folds = (count, k = 5) => Array.from({ length: count }, (_, j) => (j * 2654435761) % 2 ** 32 % k);
