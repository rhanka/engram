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

## Scores

`scores(counts, options?)` returns `precision`, `recall`, and `f1`.
Supply nonnegative safe integers for `tp`, `fp`, and `fn`. Precision is
`tp / (tp + fp)` and recall is `tp / (tp + fn)`. F1 uses the harmonic mean
`2 * precision * recall / (precision + recall)` when `tp > 0`. Floating-point
rounding can differ from the equivalent formula based directly on counts.
F1 is zero when `tp` is zero and either `fp` or `fn` is positive.
Both `scores` and the paired bootstrap accept `zeroDenominator`.
Its default is `null`. Pass `0` to score undefined ratios as zero.

## Paired bootstrap

`pairedClusterBootstrap(baseline, candidates, options?)` returns `baseline`
and `candidates` in input order. Each system has `precision`, `recall`, and
`f1` comparisons. Each comparison includes `point` (pooled score), `ci` (95%
percentile interval), `diff` (point minus baseline), and `diffCi` (95% interval
of the replicate-by-replicate differences). An undefined point yields a
`null` interval. A difference is `null` when either point is undefined.
An undefined replicate makes the corresponding interval `null`.

Each repetition draws as many clusters as there are in the input, with
replacement. The number of `repetitions` defaults to 10,000 and must be a
positive safe integer. Each call starts a fresh Mulberry32 stream with seed
zero, so repeated calls with the same input reuse the same sequence of draws.
For a different stream, pass `next`, a function returning numbers in `[0, 1)`.

The `percentile` option selects zero-based indices into the sorted replicates.
With `n` replicates, the 95% bounds use these ranks without interpolation.

| Rule | Lower rank | Upper rank |
| --- | --- | --- |
| `"sampleSize"` (default) | `floor(0.025 * n)` | `ceil(0.975 * n) - 1` |
| `"sampleSizeMinusOne"` | `floor(0.025 * (n - 1))` | `ceil(0.975 * (n - 1))` |

Use the second rule to match analyses that compute percentiles on the index
range from 0 to `n - 1`. A single input cluster yields degenerate intervals
with both endpoints equal. A positive F1 difference can then satisfy the F1
clause even though the bootstrap has no between-cluster variation to estimate.

The bootstrap requires at least one cluster and one candidate, with the same
cluster count in every system. Cluster totals for each count field must stay
within the safe integer range, including in repetitions that draw a cluster
multiple times. Invalid inputs and unknown option values raise `RangeError`.

## Acceptance rule

`acceptanceRule(comparison, { recallGain, precisionMargin })` checks whether
the lower end of the F1 difference interval is above zero
(`f1Significant`) or the point recall difference is at least `recallGain`
(`recallGainOk`). It also requires a point precision difference of at least
`-precisionMargin` (`precisionOk`). Undefined values fail their clauses.
Both margins must be in `[0, 1]`.

The result contains `accepted`, the three clause flags, and `reasons`.
The reasons include `"improvement"` when both improvement clauses fail
and `"precision"` when the precision clause fails.

## Clopper–Pearson interval

`clopperPearson(successes, n, options?)` returns `[low, high]` or `null`
when `n` is zero. It accepts finite, possibly fractional counts with
`0 <= successes <= n`. The beta quantile implementation supports
`n <= 1,000,000`.

`confidence` defaults to `0.95` and must be in `(0, 1)`. The `side` option
accepts `"two-sided"` (default), `"lower"`, and `"upper"`. Let `s = successes`
and let `tail` be `1 - confidence`, halved for the two-sided interval.
The lower bound is the beta quantile at `tail` with shapes `s` and `n - s + 1`.
The upper bound is the beta quantile at `1 - tail` with shapes `s + 1` and
`n - s`. The lower endpoint is 0 for `s = 0` or `side: "upper"`. The upper
endpoint is 1 for `s = n` or `side: "lower"`. Invalid counts, confidence,
or side raise `RangeError`.

## Weighted recall for one system

```ts
import { weightedRecallBootstrap } from "@sentropic/engram/evaluation";

const result = weightedRecallBootstrap([
  { cluster: "a", weight: 2, kept: true },
  { cluster: "a", weight: 1, kept: false },
  { cluster: "b", weight: 3, kept: true },
]);
```

The point estimate is the sum of kept item weights divided by the sum of all
item weights. Every weight must be positive and finite, and the input must
contain at least one item. Clusters follow the order of their first appearance.
Each repetition draws that many whole clusters with replacement and computes
the ratio from the sampled totals.

The result contains `point`, the 95% percentile interval `ci`, and `lower`
equal to `ci[0]`. The `repetitions`, `next`, and `percentile` options work as
in the paired bootstrap, including the same defaults and percentile ranks.
With one cluster, both endpoints equal the point estimate.
