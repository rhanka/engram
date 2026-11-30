import { parseBenchResultsFile } from "./results-contract.js";
import { validateClosedObject } from "./results-guards.js";
import { sameInterval, sameNum } from "./invariants-checks.js";
import { requireEnum, requireNonEmptyText, requirePositiveNum } from "./svg-primitives.js";
import type { BenchResultRecord, BenchResultsFile } from "./results-types.js";
import {
  BAR_LANGUAGES, BAR_LABEL_FONT_SIZE, failBar, type BarChartInput, type BarChartLanguage,
} from "./charts-bars-types.js";

const LANGUAGE_SET = new Set<string>(BAR_LANGUAGES);
const INPUT_REQUIRED = { results: () => {}, field: () => {} };
const INPUT_OPTIONAL = { fontSize: () => {}, language: () => {}, title: () => {} };

const cmpDescNullLast = (a: number | null, b: number | null): number =>
  (a === b ? 0 : a === null ? 1 : b === null ? -1 : b - a);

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

/** Sort Chart 3 records by !incomplete desc, recall desc (null last), f1 desc, precision desc. */
export function sortRecallRecords(records: readonly BenchResultRecord[]): BenchResultRecord[] {
  return records.map((record, idx) => ({ record, idx })).sort((a, b) =>
    (Number(a.record.incomplete) - Number(b.record.incomplete))
    || cmpDescNullLast(a.record.recall, b.record.recall)
    || cmpDescNullLast(a.record.f1, b.record.f1)
    || cmpDescNullLast(a.record.precision, b.record.precision)
    || (a.idx - b.idx),
  ).map((entry) => entry.record);
}

/** Sort Chart 4 records by !incomplete desc, acceptance rate desc, accepted desc, failed asc, nulled asc. */
export function sortAcceptanceRecords(records: readonly BenchResultRecord[]): BenchResultRecord[] {
  const rate = (r: BenchResultRecord): number => (r.attempted > 0 ? r.accepted / r.attempted : 0);
  return records.map((record, idx) => ({ record, idx })).sort((a, b) =>
    (Number(a.record.incomplete) - Number(b.record.incomplete))
    || (rate(b.record) - rate(a.record))
    || (b.record.accepted - a.record.accepted)
    || (a.record.failed - b.record.failed)
    || (a.record.unverifiedQuotesNulled - b.record.unverifiedQuotesNulled)
    || ((a.record.unverifiedWholeRecordsDropped ?? 0) - (b.record.unverifiedWholeRecordsDropped ?? 0))
    || (a.idx - b.idx),
  ).map((entry) => entry.record);
}

/** Validate closed bar-chart input, parse BenchResultsFile, and extract primary field records. */
export function parseBarChartInput(raw: BarChartInput, opts?: { readonly requireCounts?: boolean }) {
  validateClosedObject(raw, "$", INPUT_REQUIRED, INPUT_OPTIONAL);
  const results = parseBenchResultsFile(raw.results);
  const field = requireNonEmptyText(raw.field, "$.field");
  const fontSize = raw.fontSize === undefined ? BAR_LABEL_FONT_SIZE : requirePositiveNum(raw.fontSize, "$.fontSize");
  const language: BarChartLanguage = raw.language === undefined
    ? "en" : requireEnum<BarChartLanguage>(raw.language, LANGUAGE_SET, "$.language");
  const title = raw.title === undefined ? null : requireNonEmptyText(raw.title, "$.title");
  const primaryRecords = extractBarFieldRecords(results, field, opts);
  return { results, field, fontSize, language, title, primaryRecords } as const;
}
