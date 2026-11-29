import type { BenchResultRecord, BenchResultsFile } from "./results-types.js";
import { sameInterval, sameNum } from "./invariants-checks.js";
import {
  PR_AUTO_PADDING, PR_BOUNDS_MAX, PR_BOUNDS_MIN, failPr,
  type PrecisionRecallBounds, type PrecisionRecallViewport,
} from "./chart-pr-types.js";

const roundBound = (value: number): number => Number(value.toFixed(12));

/** Extract primary records for field, enforce N3 estimator pairing, and split numeric vs null arms. */
export function extractFieldRecords(results: BenchResultsFile, field: string) {
  if (!results.corpus.fields.includes(field)) failPr("UNKNOWN_FIELD", "$.field", field);
  const estimator = results.corpus.primaryEstimator;
  const byArm = new Map<string, { firstIdx: number; primaryCount: number }>();
  const primaryRecords: BenchResultRecord[] = [];
  results.records.forEach((record, index) => {
    if (record.field !== field) return;
    const seen = byArm.get(record.armId) ?? { firstIdx: index, primaryCount: 0 };
    if (record.isPrimaryComparator) {
      if (++seen.primaryCount > 1) failPr("PRIMARY_COMPARATOR", `$.records[${index}].isPrimaryComparator`);
      if (estimator === "weighted" && record.weighted === null) {
        failPr("ESTIMATOR_MISMATCH", `$.records[${index}].weighted`);
      }
      const source = estimator === "weighted" ? record.weighted! : record.unweighted;
      for (const metric of ["precision", "recall", "f1"] as const) {
        if (!sameNum(record[metric], source[metric])) failPr("ESTIMATOR_MISMATCH", `$.records[${index}].${metric}`);
      }
      for (const key of ["precisionInterval", "recallInterval"] as const) {
        if (record[key].estimator !== estimator) failPr("ESTIMATOR_MISMATCH", `$.records[${index}].${key}.estimator`);
        if (!sameInterval(record[key], source[key])) failPr("ESTIMATOR_MISMATCH", `$.records[${index}].${key}`);
      }
      primaryRecords.push(record);
    }
    byArm.set(record.armId, seen);
  });
  for (const entry of byArm.values()) {
    if (entry.primaryCount !== 1) failPr("PRIMARY_COMPARATOR", `$.records[${entry.firstIdx}].isPrimaryComparator`);
  }
  const numericArms = primaryRecords.filter((rec) => rec.precision !== null && rec.recall !== null);
  const nullMetricArms = primaryRecords.filter((rec) => rec.precision === null || rec.recall === null);
  return { primaryRecords, numericArms, nullMetricArms } as const;
}

/** Compute auto-ranged or explicit viewport bounds and partition out-of-viewport numeric arms. */
export function computePrecisionRecallBounds(
  numericArms: readonly BenchResultRecord[],
  viewport: PrecisionRecallViewport | null,
): {
  readonly bounds: PrecisionRecallBounds;
  readonly inViewportArms: readonly BenchResultRecord[];
  readonly outOfViewportArms: readonly BenchResultRecord[];
} {
  if (viewport !== null) {
    const inside = (rec: BenchResultRecord) => rec.recall! >= viewport.rMin && rec.recall! <= viewport.rMax
      && rec.precision! >= viewport.pMin && rec.precision! <= viewport.pMax;
    return {
      bounds: { xMin: viewport.rMin, xMax: viewport.rMax, yMin: viewport.pMin, yMax: viewport.pMax, explicit: true },
      inViewportArms: numericArms.filter(inside),
      outOfViewportArms: numericArms.filter((rec) => !inside(rec)),
    };
  }
  if (numericArms.length === 0) {
    return {
      bounds: { xMin: PR_BOUNDS_MIN, xMax: PR_BOUNDS_MAX, yMin: PR_BOUNDS_MIN, yMax: PR_BOUNDS_MAX, explicit: false },
      inViewportArms: [],
      outOfViewportArms: [],
    };
  }
  const recalls = numericArms.map((rec) => rec.recall!);
  const precisions = numericArms.map((rec) => rec.precision!);
  return {
    bounds: {
      xMin: roundBound(Math.max(PR_BOUNDS_MIN, Math.min(...recalls) - PR_AUTO_PADDING)),
      xMax: roundBound(Math.min(PR_BOUNDS_MAX, Math.max(...recalls) + PR_AUTO_PADDING)),
      yMin: roundBound(Math.max(PR_BOUNDS_MIN, Math.min(...precisions) - PR_AUTO_PADDING)),
      yMax: roundBound(Math.min(PR_BOUNDS_MAX, Math.max(...precisions) + PR_AUTO_PADDING)),
      explicit: false,
    },
    inViewportArms: numericArms,
    outOfViewportArms: [],
  };
}
