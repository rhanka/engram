// EM-J3a (SPEC s5.2, s10): the verified citation-bundle reader for J-CITE.
// Only parser-verified bundles are accepted: the inline manifest form (digest
// checked by `parseBundleManifest`) or the payloadRef form with its bulk
// payload (digest checked by `parseBulkPayload`) — never a self-declared digest.
import { parseBulkPayload, parseBundleManifest } from "../citation-validator/schemas.js";
import type { CitationValidatorBundleManifest, ValidationEntityItem } from "../citation-validator/types.js";
import { isDigest } from "../ontology-guardian/types.js";
import { closedPlainRecord } from "./judge-bundle-closed.js";
import { failCite } from "./judge-bundle-write.js";
import type { JudgeCiteUnit, Sha256Hex } from "./judge-types.js";

export { canonicalFileBytes, failCite, writeImmutable0600 } from "./judge-bundle-write.js";
export { enumerateCiteJudgeUnits } from "./judge-bundle-enumerate.js";
export { closedPlainRecord } from "./judge-bundle-closed.js";

export interface CiteBundleInput {
  readonly manifest: unknown;
  readonly payload?: unknown;
}
export interface VerifiedCiteBundle {
  readonly sourceBundleDigest: Sha256Hex;
  readonly entities: readonly ValidationEntityItem[];
}
export interface CiteJudgeUnit {
  readonly unitId: string;
  readonly entityId: string;
  readonly slotKey: string;
  readonly citation: JudgeCiteUnit;
  readonly isAudit: boolean;
}

/** Verify a citation bundle through the closed v0.3.5 parsers and digest binding. */
export function readVerifiedCiteBundle(input: CiteBundleInput): VerifiedCiteBundle {
  const record = closedPlainRecord(input, ["manifest"], ["payload"], "cite bundle input");
  const manifest: CitationValidatorBundleManifest = parseBundleManifest(record.manifest);
  const hasPayload = Object.hasOwn(record, "payload");
  if (manifest.payloadRef !== undefined) {
    if (!hasPayload) {
      failCite("payload_required", "payload is required when the manifest carries payloadRef");
    }
    const payload = parseBulkPayload(record.payload, manifest);
    return Object.freeze({ sourceBundleDigest: manifest.bundleDigest, entities: payload.entities });
  }
  if (hasPayload) {
    failCite("payload_unexpected", "payload supplied without a manifest payloadRef");
  }
  if (manifest.entities === undefined) {
    failCite("payload_required", "inline manifest carries no entities");
  }
  return Object.freeze({ sourceBundleDigest: manifest.bundleDigest, entities: manifest.entities });
}

export function assertVerifiedBundle(value: unknown): VerifiedCiteBundle {
  const record = closedPlainRecord(value, ["sourceBundleDigest", "entities"], [], "verified cite bundle");
  if (!isDigest(record.sourceBundleDigest)) {
    failCite("verified_bundle", "sourceBundleDigest must be 64-hex");
  }
  if (!Array.isArray(record.entities)) {
    failCite("verified_bundle", "entities must be an array");
  }
  return value as VerifiedCiteBundle;
}
