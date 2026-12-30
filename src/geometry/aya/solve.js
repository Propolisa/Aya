// SPDX-License-Identifier: CC0-1.0
/** A x = g, by elimination: A a step of damped least squares', so no pivots are sought */
export function solve(A, g) {
  const n = g.length, M = A.map((r, i) => Float64Array.from([...r, g[i]])), x = new Array(n).fill(0);
  for (let i = 0; i < n; i++) for (let k = i + 1; k < n; k++) { const f = M[k][i] / M[i][i]; if (f) for (let j = i; j <= n; j++) M[k][j] -= f * M[i][j]; }
  for (let i = n - 1; i >= 0; i--) { let s = M[i][n]; for (let j = i + 1; j < n; j++) s -= M[i][j] * x[j]; x[i] = s / M[i][i]; }
  return x;
}
