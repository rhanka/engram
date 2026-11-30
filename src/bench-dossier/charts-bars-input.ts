import { sameInterval, sameNum } from "./invariants-checks.js";
import type { BenchResultRecord, BenchResultsFile } from "./results-types.js";
import { failBar } from "./charts-bars-types.js";

function validatePrimaryBarRecord(
  record: BenchResultRecord, index: number, results: BenchResultsFile, requireCounts: boolean,
): void {
  const est = results.corpus.primaryEstimator;
  if (est === "weighted" && record.weighted === null) failBar("ESTIMATOR_MISMATCH", `$.records[${index}].weighted`);
  const source = est === "weighted" ? record.weighted! : record.unweighted;
  for (const metric of ["precision", "recall", "f1"] as const) {
    if (!sameNum(record[metric], source[metric])) failBar("ESTIMATOR_MISMATCH", `$.records[${index}].${metric}`);
  }
  for (const key of ["precisionInterval", "recallInterval"] as const) {
    if (record[key].estimator !== est) failBar("ESTIMATOR_MISMATCH", `$.records[${index}].${key}.estimator`);
    if (!sameInterval(record[key], source[key])) failBar("ESTIMATOR_MISMATCH", `$.records[${index}].${key}`);
  }
  if (!requireCounts) return;
  if (record.attempted !== results.corpus.goldenIds) failBar("ATTEMPTED_MISMATCH", `$.records[${index}].attempted`);
  if (record.attempted <= 0 || record.accepted + record.failed !== record.attempted) {
    failBar("COUNT_IDENTITY", `$.records[${index}].accepted`);
  }
}

/** Extract primary comparator records for field and enforce N3 estimator pairing and optional counts. */
export function extractBarFieldRecords(
  results: BenchResultsFile, field: string, opts?: { readonly requireCounts?: boolean },
): BenchResultRecord[] {
  if (!results.corpus.fields.includes(field)) failBar("UNKNOWN_FIELD", "$.field", field);
  const byArm = new Map<string, { firstIdx: number; primaryCount: number }>();
  const primaryRecords: BenchResultRecord[] = [];
  results.records.forEach((record, index) => {
    if (record.field !== field) return;
    const seen = byArm.get(record.armId) ?? { firstIdx: index, primaryCount: 0 };
    if (record.isPrimaryComparator) {
      if (++seen.primaryCount > 1) failBar("PRIMARY_COMPARATOR", `$.records[${index}].isPrimaryComparator`);
      validatePrimaryBarRecord(record, index, results, opts?.requireCounts === true);
      primaryRecords.push(record);
    }
    byArm.set(record.armId, seen);
  });
  for (const entry of byArm.values()) {
    if (entry.primaryCount !== 1) failBar("PRIMARY_COMPARATOR", `$.records[${entry.firstIdx}].isPrimaryComparator`);
  }
  return primaryRecords;
}
