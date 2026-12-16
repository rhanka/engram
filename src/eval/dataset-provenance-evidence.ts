// EM-M1b2 (L11b fix r1) closed parsers for the T-PROV evidence bundle (NOTE D-L11b §3). Every
// member is a record whose expected digest lives in the manifest, never in the bundle: the custodian
// attestation, the exposure ledger, the R54-4 check, one source-pass row per manifest block and the
// optional T-FIELD rows, predecessor manifest and claimed flags. Unknown, inherited, symbol and
// accessor keys are refused, including the four deleted members of the previous shape.
import { isDigest } from "../ontology-guardian/types.js";
import { closed, closedArray, instantValue, need, text } from "./dataset-closed.js";
import type { Rec } from "./dataset-closed.js";
import { parseItemIds } from "./dataset-blocks.js";
import { parseAttestation } from "./dataset-provenance-attestation.js";
import { closedOpt } from "./dataset-provenance-closed.js";
import { parseCheck } from "./dataset-provenance-check.js";
import type {
  CustodianAttestation, FieldSupportRow, HistoricalExposureEntry, ParsedEvidence, SourcePassEvidenceRow,
} from "./dataset-provenance-types.js";
import type { Sha256Hex } from "./judge-types.js";

const CUSTODIAN_KEYS: readonly string[] = ["frameDefinitionDigest", "exposureLedgerDigest",
  "splitCommitmentsDigest", "splitProvenanceCheckDigest", "sourcePassAttestationDigests"];
const LEDGER_KEYS: readonly string[] = ["itemId", "exposedAt"];
const PASS_KEYS: readonly string[] = ["sourcePassManifestDigest", "passItems", "disagreementItems", "attestation"];
const ROW_KEYS: readonly string[] = ["eventId", "itemId", "eventType", "citedFields"];
const CLAIMED_KEYS: readonly string[] = ["splitProvenanceVerified", "testEligible"];
const EVIDENCE_REQUIRED: readonly string[] = ["custodianAttestation", "historicalExposureLedger",
  "splitProvenanceCheck", "sourcePasses"];
const EVIDENCE_OPTIONAL: readonly string[] = ["fieldSupportRows", "predecessorManifest", "claimed"];

function digestOf(value: unknown, what: string): Sha256Hex {
  need(isDigest(value), "provenance", `${what} must be 64-hex`);
  return value as Sha256Hex;
}

function parseLedger(value: unknown): readonly HistoricalExposureEntry[] {
  const entries: HistoricalExposureEntry[] = [];
  for (const entry of closedArray(value, "historical exposure ledger")) {
    const row = closed(entry, LEDGER_KEYS, "historical exposure entry");
    need(text(row.itemId), "provenance", "exposure ledger itemId must be a trimmed non-empty string");
    const exposedAt = instantValue(row.exposedAt);
    need(!entries.some((previous) => previous.itemId === row.itemId), "provenance",
      `exposure ledger item ${row.itemId} listed twice`);
    const previous = entries.at(-1);
    need(previous === undefined || previous.exposedAt < exposedAt
      || (previous.exposedAt === exposedAt && previous.itemId < row.itemId), "provenance",
    "historical exposure ledger must be sorted by exposedAt then itemId");
    entries.push(Object.freeze({ itemId: row.itemId, exposedAt }));
  }
  return Object.freeze(entries);
}

function parseCustodian(value: unknown): CustodianAttestation {
  const attestation = closed(value, CUSTODIAN_KEYS, "custodian attestation");
  const digests: Sha256Hex[] = [];
  for (const entry of closedArray(attestation.sourcePassAttestationDigests, "sourcePassAttestationDigests")) {
    digests.push(digestOf(entry, "sourcePassAttestationDigests[]"));
  }
  for (const [index, entry] of digests.entries()) {
    need(index === 0 || digests[index - 1]! < entry, "provenance",
      "sourcePassAttestationDigests must be sorted and distinct");
  }
  return Object.freeze({
    frameDefinitionDigest: digestOf(attestation.frameDefinitionDigest, "frameDefinitionDigest"),
    exposureLedgerDigest: digestOf(attestation.exposureLedgerDigest, "exposureLedgerDigest"),
    splitCommitmentsDigest: digestOf(attestation.splitCommitmentsDigest, "splitCommitmentsDigest"),
    splitProvenanceCheckDigest: digestOf(attestation.splitProvenanceCheckDigest, "splitProvenanceCheckDigest"),
    sourcePassAttestationDigests: Object.freeze(digests),
  });
}

function parsePassRow(value: unknown): SourcePassEvidenceRow {
  const row = closed(value, PASS_KEYS, "source pass evidence row");
  return Object.freeze({
    sourcePassManifestDigest: digestOf(row.sourcePassManifestDigest, "sourcePassManifestDigest"),
    passItems: parseItemIds(row.passItems, "source pass evidence passItems"),
    disagreementItems: parseItemIds(row.disagreementItems, "source pass evidence disagreementItems"),
    attestation: parseAttestation(row.attestation),
  });
}

function parseFieldRow(value: unknown): FieldSupportRow {
  const row = closed(value, ROW_KEYS, "field support row");
  for (const member of ["eventId", "itemId", "eventType"]) {
    need(text(row[member]), "field_support", `field support row ${member} must be a trimmed non-empty string`);
  }
  const citedFields: string[] = [];
  for (const field of closedArray(row.citedFields, "field support row citedFields")) {
    need(text(field), "field_support", "field support row cited fields must be trimmed non-empty field names");
    citedFields.push(field);
  }
  return Object.freeze({ eventId: row.eventId as string, itemId: row.itemId as string,
    eventType: row.eventType as string, citedFields: Object.freeze(citedFields) });
}

export function parseEvidence(value: unknown): ParsedEvidence {
  const evidence = closedOpt(value, EVIDENCE_REQUIRED, EVIDENCE_OPTIONAL, "provenance evidence");
  const rows: FieldSupportRow[] = [];
  const hasRows = Object.hasOwn(evidence, "fieldSupportRows");
  if (hasRows) {
    for (const entry of closedArray(evidence.fieldSupportRows, "field support rows")) {
      rows.push(parseFieldRow(entry));
    }
  }
  const passRows: SourcePassEvidenceRow[] = [];
  for (const entry of closedArray(evidence.sourcePasses, "source pass evidence")) {
    passRows.push(parsePassRow(entry));
  }
  const parsed: ParsedEvidence = {
    custodianAttestation: parseCustodian(evidence.custodianAttestation),
    historicalExposureLedger: parseLedger(evidence.historicalExposureLedger),
    splitProvenanceCheck: parseCheck(evidence.splitProvenanceCheck),
    sourcePasses: Object.freeze(passRows),
    ...(hasRows ? { fieldSupportRows: Object.freeze(rows) } : {}),
  };
  const withOptional: Rec = { ...parsed };
  if (Object.hasOwn(evidence, "predecessorManifest")) {
    withOptional.predecessorManifest = evidence.predecessorManifest;
  }
  if (Object.hasOwn(evidence, "claimed")) {
    const claimed = closed(evidence.claimed, CLAIMED_KEYS, "claimed provenance flags");
    need(typeof claimed.splitProvenanceVerified === "boolean", "provenance",
      "claimed.splitProvenanceVerified must be boolean");
    need(typeof claimed.testEligible === "boolean", "provenance", "claimed.testEligible must be boolean");
    withOptional.claimed = Object.freeze({ splitProvenanceVerified: claimed.splitProvenanceVerified as boolean,
      testEligible: claimed.testEligible as boolean });
  }
  return Object.freeze(withOptional) as unknown as ParsedEvidence;
}
