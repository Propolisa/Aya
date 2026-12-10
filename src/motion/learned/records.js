// A cycle as the model file codes it: its record, [log period, each channel's mean, then each basis term's re and im],
// and its contact ranges, each contact point's least and most over the cycle (every harmonic)
import { K } from '../../corpus/analysis.js';
import { contactOf } from '../body.js';

export const cycleRecord = (cy, terms) => [Math.log(cy.period), ...cy.mean, ...terms.flatMap(([k, c]) => [cy.re[k][c], cy.im[k][c]])];

export function cycleRange(cy, C) {
  return [0, 1, 2, 3].flatMap((p) => {
    const c = contactOf(C, p); let lo = Infinity, hi = -Infinity;
    for (let j = 0; j < 32; j++) { const th = 2 * Math.PI * j / 32; let v = cy.mean[c]; for (let k = 0; k < K; k++) v += cy.re[k][c] * Math.cos((k + 1) * th) - cy.im[k][c] * Math.sin((k + 1) * th); lo = Math.min(lo, v); hi = Math.max(hi, v); }
    return [lo, hi];
  });
}
