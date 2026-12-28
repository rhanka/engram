# Compare evaluation scores across paired clusters

Pass one set of counts per cluster, such as a document or a duplicate group.
The baseline and each candidate must list the same clusters in the same order.
Engram pools counts before scoring and uses the same resampled cluster indices
for every system.

```ts
import { acceptanceRule, pairedClusterBootstrap } from "@sentropic/engram/evaluation";

const baseline = [{ tp: 2, fp: 1, fn: 1 }, { tp: 1, fp: 0, fn: 1 }];
const candidate = [{ tp: 3, fp: 1, fn: 0 }, { tp: 2, fp: 0, fn: 0 }];
const comparison = pairedClusterBootstrap(baseline, [candidate]).candidates[0]!;
const decision = acceptanceRule(comparison, { recallGain: 0.01, precisionMargin: 0.005 });
```

Each metric includes a point estimate, a 95% interval, the difference from
baseline, and a 95% interval for that paired difference. A zero denominator
returns `null` by default. An undefined point or any undefined replicate makes
the corresponding interval `null`. Set `zeroDenominator: 0` to score those
ratios as zero. The default uses 10,000 repetitions and a fresh fixed-seed
Mulberry32 stream. Pass `next` to supply your own stream and
`percentile: "outer"` to use the floor and ceiling ranks on `n - 1`.

The rule accepts if the F1 difference interval is entirely above zero or
the point recall gain reaches the requested minimum, and the point precision
loss stays within its margin. The result includes all three clause outcomes
and the reasons for any refusal.

For a single confusion tally, call `scores(counts)`. For a proportion with
independent trials, use `clopperPearson(successes, n)` for the two-sided 95%
interval. It also accepts fractional counts and options for confidence and a
one-sided lower or upper bound.
