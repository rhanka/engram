// EM-M1b2 (L11b fix r1) the R54-4 split-provenance check object: five totals, four list lengths,
// `passed` and an optional closed reason. It is consumed as one T-PROV evidence record — the only
// path by which a custody list reaches a verifier (R54-4.5) — so this module reads totals and
// counts, never an item id. A self-contradicting record throws; a record that merely reports a
// failure is a valid negative result and is left to the criteria (NOTE D-L11b §4, M2).
import { closed, nat, need } from "./dataset-closed.js";
import { fail, closedOpt } from "./dataset-provenance-closed.js";
import { ALL_PARTITIONS } from "./task-card-types.js";
import type { CardPartition } from "./task-card-types.js";
import type { SplitProvenanceCheck } from "./dataset-provenance-types.js";

const CHECK_REQUIRED: readonly string[] = ["digestMismatches", "duplicateIds", "cardinalityMismatches",
  "crossPartitionIds", "exposedOutsideDev", "listLengths", "passed"];
const CHECK_OPTIONAL: readonly string[] = ["reason"];
const CHECK_REASONS: readonly string[] = ["list_missing", "list_unreadable", "list_unregistered"];

export function parseCheck(value: unknown): SplitProvenanceCheck {
  const check = closedOpt(value, CHECK_REQUIRED, CHECK_OPTIONAL, "split provenance check");
  for (const total of ["digestMismatches", "duplicateIds", "cardinalityMismatches", "crossPartitionIds",
    "exposedOutsideDev"]) {
    need(nat(check[total]), "provenance", `splitProvenanceCheck.${total} must be a non-negative integer`);
  }
  need(typeof check.passed === "boolean", "provenance", "splitProvenanceCheck.passed must be boolean");
  const lengths = closed(check.listLengths, [...ALL_PARTITIONS], "split provenance check listLengths");
  const listLengths = {} as Record<CardPartition, number>;
  for (const partition of ALL_PARTITIONS) {
    need(nat(lengths[partition]), "provenance",
      `splitProvenanceCheck.listLengths.${partition} must be a non-negative integer`);
    listLengths[partition] = lengths[partition] as number;
  }
  const totals = ["digestMismatches", "duplicateIds", "cardinalityMismatches", "crossPartitionIds",
    "exposedOutsideDev"].map((total) => check[total] as number);
  const allZero = totals.every((total) => total === 0);
  const hasReason = Object.hasOwn(check, "reason");
  if (hasReason) {
    need(typeof check.reason === "string" && CHECK_REASONS.includes(check.reason), "provenance",
      "splitProvenanceCheck.reason must be a closed literal");
  }
  if (check.passed && (!allZero || hasReason)) {
    fail("SPLIT_PROVENANCE_CHECK", "splitProvenanceCheck passed requires every total 0 and no reason");
  }
  if (!check.passed && allZero && !hasReason) {
    fail("SPLIT_PROVENANCE_CHECK", "splitProvenanceCheck failure with zero totals requires a closed reason");
  }
  const base: SplitProvenanceCheck = {
    digestMismatches: totals[0]!,
    duplicateIds: totals[1]!,
    cardinalityMismatches: totals[2]!,
    crossPartitionIds: totals[3]!,
    exposedOutsideDev: totals[4]!,
    listLengths: Object.freeze(listLengths),
    passed: check.passed,
  };
  return hasReason ? Object.freeze({ ...base, reason: check.reason as string }) : Object.freeze(base);
}

