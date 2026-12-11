// EM-M1b2 (L11b) closed parsers for the T-PROV evidence bundle: custodian attestation,
// historical exposure ledger, dev freeze record, R54-4 split-provenance check, and the
// optional claimed flags plus nested field, source-pass and replay evidence (parsed by
// their own modules). Unknown, inherited, symbol and accessor keys are refused.
import { isDigest } from "../ontology-guardian/types.js";
import { closed, closedArray, nat, need, text } from "./dataset-closed.js";
import type { Rec } from "./dataset-closed.js";
import { closedOpt, fail, instantText } from "./dataset-provenance-closed.js";
import type { CustodianAttestation, HistoricalExposureEntry, ParsedEvidence, SplitProvenanceCheck } from "./dataset-provenance-types.js";
import type { Sha256Hex } from "./judge-types.js";
import { ALL_PARTITIONS } from "./task-card-types.js";
import type { CardPartition } from "./task-card-types.js";

const LEDGER_KEYS: readonly string[] = ["itemId", "exposedAt"];
const CHECK_REQUIRED: readonly string[] = ["digestMismatches", "duplicateIds", "cardinalityMismatches",
  "crossPartitionIds", "exposedOutsideDev", "listLengths", "passed"];
const CHECK_OPTIONAL: readonly string[] = ["reason"];
const CHECK_REASONS: readonly string[] = ["list_missing", "list_unreadable", "list_unregistered"];
const CUSTODIAN_KEYS: readonly string[] = ["frameDefinitionDigest", "exposureLedgerDigest",
  "splitCommitmentsDigest", "splitProvenanceCheckDigest", "sourcePassAttestationDigests"];
const FREEZE_KEYS: readonly string[] = ["frozenAt", "cardFrozenDevItemDigest"];
const CLAIMED_KEYS: readonly string[] = ["splitProvenanceVerified", "testEligible"];
const EVIDENCE_REQUIRED: readonly string[] = ["custodianAttestation", "custodianAttestationDigest",
  "historicalExposureLedger", "devFreeze", "splitProvenanceCheck"];
const EVIDENCE_OPTIONAL: readonly string[] = ["claimed", "fieldEvidence", "sourcePassEvidence", "replayPredecessor"];
const SOURCEPASS_KEYS: readonly string[] = ["blocks", "lists", "attestations"];
const REPLAY_EVIDENCE_KEYS: readonly string[] = ["manifest", "blocks"];

function digestOf(value: unknown, what: string): Sha256Hex {
  need(isDigest(value), "provenance", `${what} must be 64-hex`);
  return value as Sha256Hex;
}

function parseLedger(value: unknown): readonly HistoricalExposureEntry[] {
  const entries: HistoricalExposureEntry[] = [];
  for (const entry of closedArray(value, "historical exposure ledger")) {
    const row = closed(entry, LEDGER_KEYS, "historical exposure entry");
    need(text(row.itemId), "provenance", "exposure ledger itemId must be a trimmed non-empty string");
    const exposedAt = instantText(row.exposedAt, "exposure ledger exposedAt");
    need(!entries.some((previous) => previous.itemId === row.itemId), "provenance",
      `exposure ledger item ${row.itemId} listed twice`);
    entries.push(Object.freeze({ itemId: row.itemId, exposedAt }));
  }
  for (const [index, entry] of entries.entries()) {
    if (index === 0) {
      continue;
    }
    const previous = entries[index - 1]!;
    need(previous.exposedAt < entry.exposedAt
      || (previous.exposedAt === entry.exposedAt && previous.itemId < entry.itemId), "provenance",
    "historical exposure ledger must be sorted by exposedAt then itemId");
  }
  return Object.freeze(entries);
}

function parseCheck(value: unknown): SplitProvenanceCheck {
  const check = closedOpt(value, CHECK_REQUIRED, CHECK_OPTIONAL, "split provenance check");
  need(nat(check.digestMismatches), "provenance", "splitProvenanceCheck.digestMismatches must be a non-negative integer");
  need(nat(check.duplicateIds), "provenance", "splitProvenanceCheck.duplicateIds must be a non-negative integer");
  need(nat(check.cardinalityMismatches), "provenance", "splitProvenanceCheck.cardinalityMismatches must be a non-negative integer");
  need(nat(check.crossPartitionIds), "provenance", "splitProvenanceCheck.crossPartitionIds must be a non-negative integer");
  need(nat(check.exposedOutsideDev), "provenance", "splitProvenanceCheck.exposedOutsideDev must be a non-negative integer");
  need(typeof check.passed === "boolean", "provenance", "splitProvenanceCheck.passed must be boolean");
  const lengths = closed(check.listLengths, [...ALL_PARTITIONS], "split provenance check listLengths");
  const listLengths = {} as Record<CardPartition, number>;
  for (const partition of ALL_PARTITIONS) {
    need(nat(lengths[partition]), "provenance",
      `splitProvenanceCheck.listLengths.${partition} must be a non-negative integer`);
    listLengths[partition] = lengths[partition] as number;
  }
  const totals = [check.digestMismatches, check.duplicateIds, check.cardinalityMismatches,
    check.crossPartitionIds, check.exposedOutsideDev] as number[];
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
    digestMismatches: check.digestMismatches as number,
    duplicateIds: check.duplicateIds as number,
    cardinalityMismatches: check.cardinalityMismatches as number,
    crossPartitionIds: check.crossPartitionIds as number,
    exposedOutsideDev: check.exposedOutsideDev as number,
    listLengths: Object.freeze(listLengths),
    passed: check.passed as boolean,
  };
  if (hasReason) {
    return Object.freeze({ ...base, reason: check.reason as string });
  }
  return Object.freeze(base);
}

function parseCustodian(value: unknown): CustodianAttestation {
  const attestation = closed(value, CUSTODIAN_KEYS, "custodian attestation");
  const digests: Sha256Hex[] = [];
  for (const entry of closedArray(attestation.sourcePassAttestationDigests, "sourcePassAttestationDigests")) {
    digests.push(digestOf(entry, "sourcePassAttestationDigests[]"));
  }
  for (const [index, entry] of digests.entries()) {
    if (index > 0) {
      need(digests[index - 1]! < entry, "provenance",
        "sourcePassAttestationDigests must be sorted and distinct");
    }
  }
  return Object.freeze({
    frameDefinitionDigest: digestOf(attestation.frameDefinitionDigest, "frameDefinitionDigest"),
    exposureLedgerDigest: digestOf(attestation.exposureLedgerDigest, "exposureLedgerDigest"),
    splitCommitmentsDigest: digestOf(attestation.splitCommitmentsDigest, "splitCommitmentsDigest"),
    splitProvenanceCheckDigest: digestOf(attestation.splitProvenanceCheckDigest, "splitProvenanceCheckDigest"),
    sourcePassAttestationDigests: Object.freeze(digests),
  });
}

export function parseEvidence(value: unknown): ParsedEvidence {
  const evidence = closedOpt(value, EVIDENCE_REQUIRED, EVIDENCE_OPTIONAL, "provenance evidence");
  const custodianAttestation = parseCustodian(evidence.custodianAttestation);
  const historicalExposureLedger = parseLedger(evidence.historicalExposureLedger);
  const freeze = closed(evidence.devFreeze, FREEZE_KEYS, "dev freeze");
  const devFrozenAt = instantText(freeze.frozenAt, "devFreeze.frozenAt");
  const cardFrozenDevItemDigest = digestOf(freeze.cardFrozenDevItemDigest, "devFreeze.cardFrozenDevItemDigest");
  const parsed: ParsedEvidence = {
    custodianAttestation,
    custodianAttestationDigest: digestOf(evidence.custodianAttestationDigest, "custodianAttestationDigest"),
    historicalExposureLedger,
    devFrozenAt,
    cardFrozenDevItemDigest,
    splitProvenanceCheck: parseCheck(evidence.splitProvenanceCheck),
  };
  const withClaimed: ParsedEvidence = { ...parsed };
  if (Object.hasOwn(evidence, "claimed")) {
    const claimed = closed(evidence.claimed, CLAIMED_KEYS, "claimed provenance flags");
    need(typeof claimed.splitProvenanceVerified === "boolean", "provenance",
      "claimed.splitProvenanceVerified must be boolean");
    need(typeof claimed.testEligible === "boolean", "provenance", "claimed.testEligible must be boolean");
    (withClaimed as { claimed?: ParsedEvidence["claimed"] }).claimed = Object.freeze({
      splitProvenanceVerified: claimed.splitProvenanceVerified as boolean,
      testEligible: claimed.testEligible as boolean,
    });
  }
  if (Object.hasOwn(evidence, "fieldEvidence")) {
    (withClaimed as { fieldEvidence?: unknown }).fieldEvidence = evidence.fieldEvidence;
  }
  if (Object.hasOwn(evidence, "sourcePassEvidence")) {
    (withClaimed as { sourcePassEvidence?: Rec }).sourcePassEvidence =
      closed(evidence.sourcePassEvidence, SOURCEPASS_KEYS, "source pass evidence");
  }
  if (Object.hasOwn(evidence, "replayPredecessor")) {
    (withClaimed as { replayPredecessor?: Rec }).replayPredecessor =
      closed(evidence.replayPredecessor, REPLAY_EVIDENCE_KEYS, "replay predecessor evidence");
  }
  return Object.freeze(withClaimed);
}
