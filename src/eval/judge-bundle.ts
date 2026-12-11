// EM-J3a (SPEC s5.2, s10): the verified citation-bundle reader for J-CITE.
// Only parser-verified bundles are accepted: the inline manifest form (digest
// checked by `parseBundleManifest`) or the payloadRef form with its bulk
// payload (digest checked by `parseBulkPayload`) — never a self-declared digest.
// Provenance is a module-private WeakSet brand: only bundles minted by
// `readVerifiedCiteBundle` (deeply frozen copies of the parsed entities) pass
// `assertVerifiedBundle`; a hand-built lookalike object is refused.
import { parseBulkPayload, parseBundleManifest } from "../citation-validator/schemas.js";
import type { CitationValidatorBundleManifest, ValidationEntityItem } from "../citation-validator/types.js";
import { closedPlainRecord } from "./judge-bundle-closed.js";
import { failCite } from "./judge-bundle-write.js";
import type { JudgeCiteUnit, Sha256Hex } from "./judge-types.js";

export { canonicalFileBytes, failCite, writeImmutable0600, type WriteCleanupDiagnostic } from "./judge-bundle-write.js";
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

const verifiedBundles = new WeakSet<object>();

function frozenDataCopy(value: unknown): unknown {
  if (Array.isArray(value)) {
    const copy = value.map((entry) => frozenDataCopy(entry));
    return Object.freeze(copy);
  }
  if (typeof value === "object" && value !== null) {
    const copy: Record<string, unknown> = {};
    for (const key of Object.keys(value)) {
      copy[key] = frozenDataCopy((value as Record<string, unknown>)[key]);
    }
    return Object.freeze(copy);
  }
  return value;
}

function verifiedBundleOf(digest: Sha256Hex, entities: readonly ValidationEntityItem[]): VerifiedCiteBundle {
  const frozen = frozenDataCopy(entities) as readonly ValidationEntityItem[];
  const bundle = Object.freeze({ sourceBundleDigest: digest, entities: frozen });
  verifiedBundles.add(bundle);
  return bundle;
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
    return verifiedBundleOf(manifest.bundleDigest, payload.entities);
  }
  if (hasPayload) {
    failCite("payload_unexpected", "payload supplied without a manifest payloadRef");
  }
  if (manifest.entities === undefined) {
    failCite("payload_required", "inline manifest carries no entities");
  }
  return verifiedBundleOf(manifest.bundleDigest, manifest.entities);
}

/** Runtime provenance boundary: only a bundle minted above is accepted. */
export function assertVerifiedBundle(value: unknown): VerifiedCiteBundle {
  if (typeof value !== "object" || value === null || !verifiedBundles.has(value)) {
    failCite("verified_bundle", "bundle was not produced by readVerifiedCiteBundle");
  }
  return value as VerifiedCiteBundle;
}
