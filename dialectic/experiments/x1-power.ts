#!/usr/bin/env bun
/** The smallest one-arm imbalance X1 could have called at its realised margins. */
import { fisherExact, toDecimal, parseRational, less } from "../../packages/dialectic-core/src/experiment.js";
const alpha = parseRational("0.15");
for (const [nA, nB] of [[18, 12] as const, [21, 17] as const]) {
  for (let k = 0; k <= nB; k += 1) {
    const f = fisherExact(nA, 0, nB - k, k);
    if (less(f.p, alpha)) { process.stdout.write(`A ${nA}/0 vs B ${nB - k}/${k}: p = ${f.p.num}/${f.p.den} = ${toDecimal(f.p, 6)} < 0.15  (smallest detectable at n=${nA}/${nB}: ${k} of ${nB} failing in B alone)\n`); break; }
  }
}
