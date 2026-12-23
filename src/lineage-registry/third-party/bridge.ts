import type { Sha256Digest } from "../../metamodel-contracts.js";
import type { MetamodelDiagnosticCode } from "../../metamodel/diagnostics.js";
import { isMetamodelV1Tag, type MetamodelV1Tag } from "../../metamodel/metamodel-version-tag.js";
import { verifyMetamodelDigest } from "../../ontology-guardian/digests.js";
import { INVALID_RELATION_CARDINALITY, isRecord, validateRelationCardinality } from "../../profile-validate.js";
import type { AnyLineageId, CoReviewSignoff, TemplateLifecycleState } from "./contracts.js";
import { THIRD_PARTY_DIAGNOSTIC_SEVERITY, createThirdPartyDiagnostic, type ThirdPartyDiagnostic, type ThirdPartyDiagnosticCode } from "./diagnostics.js";
import { checkImportAliasShadow, isBuiltinLineageId, isThirdPartyLineageId } from "./identity.js";

/** Plain string error emitted by `validateOntologyProfile` for empty `node_types` (§0.3 item 2, §4.7). */
export const BRIDGE_EMPTY_NODE_TYPES_PROFILE_ERROR = "node_types must contain at least one node type";

const IDENTIFIER_RE = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
const SHA256_RE = /^sha256:[0-9a-f]{64}$/;
const UTC_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const FORBIDDEN_SECTIONS = [["registries", "MM_NODE_INVALID_REGISTRY_REF"], ["file_projections", "MM_FILE_SHAPE_LINEAGE_FORBIDDEN"], ["domain_policies", "MM_DOMAIN_POLICY_INVALID"]] as const;

export type MetamodelTagDigestResult =
  | { readonly ok: true; readonly authoredVersion: MetamodelV1Tag; readonly digest: Sha256Digest }
  | { readonly ok: false; readonly diagnostic: ThirdPartyDiagnostic };

/** `expectedOwnerByLineage` is the co-review owner evidence: a pinned lineage without an own, matching entry refuses (fail closed). */
export interface BridgeCoReviewOptions { readonly expectedOwnerByLineage?: Readonly<Partial<Record<string, string>>>; readonly subject?: string; }

export interface BridgeValidationOptions extends BridgeCoReviewOptions {
  /** Only an explicit pre-publication `"draft"` skips the co-review gate; an omitted or any other lifecycle runs it (fail closed). */
  readonly lifecycle?: TemplateLifecycleState;
  readonly coReviewSignoffs?: readonly CoReviewSignoff[];
  readonly knownTypesByAlias?: Readonly<Record<string, readonly string[]>>;
  readonly expectedDigest?: Sha256Digest;
  readonly digestMode?: "semantic" | "portable";
}

export type BridgeValidationResult =
  | { readonly ok: true; readonly pinnedLineages: readonly AnyLineageId[]; readonly relationIds: readonly string[] }
  | { readonly ok: false; readonly diagnostics: readonly ThirdPartyDiagnostic[] };

const isAnyLineage = (value: unknown): value is AnyLineageId => isBuiltinLineageId(value) || isThirdPartyLineageId(value);
const isNonEmptyStringArray = (value: unknown): value is readonly string[] =>
  Array.isArray(value) && value.length > 0 && value.every((v) => typeof v === "string" && v.trim().length > 0);
const isStrictUtcIso = (value: unknown): value is string => {
  if (typeof value !== "string" || !UTC_ISO_RE.test(value)) return false;
  const parsed = new Date(value);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString() === value;
};

function diag(code: ThirdPartyDiagnosticCode | MetamodelDiagnosticCode, path: string, lineage: AnyLineageId | null, subject: string, message: string): ThirdPartyDiagnostic {
  const severity = code in THIRD_PARTY_DIAGNOSTIC_SEVERITY ? THIRD_PARTY_DIAGNOSTIC_SEVERITY[code as ThirdPartyDiagnosticCode] : "error";
  return createThirdPartyDiagnostic({ code, severity, path, lineage, subject, message });
}

/** Returns true when `doc` declares `profile_role: "bridge"`. */
export const isBridgeProfileRole = (doc: unknown): boolean => isRecord(doc) && doc.profile_role === "bridge";

/**
 * Dual-site empty-`node_types` carve-out site 1 (`src/ontology-profile.ts:384-386`, §4.7 item 1). The role is read from
 * `doc` — the very document whose `errors` are filtered — never from a caller-supplied role string.
 */
export const filterBridgeEmptyNodeTypesProfileErrors = (errors: readonly string[], doc: object): readonly string[] =>
  isBridgeProfileRole(doc) ? errors.filter((err) => err !== BRIDGE_EMPTY_NODE_TYPES_PROFILE_ERROR) : [...errors];

/**
 * Dual-site empty-`node_types` carve-out site 2 (`validate-nodes.ts:390` & `semver-gate.ts:538`, §4.7 item 1). Exempts
 * only when `doc` — the very document whose `diagnostics` are filtered — itself declares `profile_role: "bridge"`.
 */
export const filterBridgeEmptyNodeTypesDiagnostics = <T extends { readonly code: string }>(diagnostics: readonly T[], doc: object): readonly T[] =>
  isBridgeProfileRole(doc) ? diagnostics.filter((item) => item.code !== "MM_NODE_EMPTY_SET") : [...diagnostics];

/** Verifies a profile digest under its exact `v1`/`0.1.0` tag and maps cross-tag replay to `MM_TP_TAG_MISMATCH` (§4.3). */
export function verifyMetamodelTagDigest(profile: unknown, expectedDigest: Sha256Digest, options: { readonly mode?: "semantic" | "portable" } = {}): MetamodelTagDigestResult {
  const mode = options.mode ?? "semantic";
  const lineage = isRecord(profile) && isAnyLineage(profile.lineage) ? profile.lineage : null;
  const subject = isRecord(profile) && typeof profile.id === "string" && profile.id.length > 0 ? profile.id : "template";
  const verdict = verifyMetamodelDigest(profile, expectedDigest, mode);
  if (verdict.ok) return Object.freeze({ ok: true, authoredVersion: verdict.authoredVersion, digest: verdict.digest });
  const portable = verdict.code === "digest-mismatch" && mode === "semantic" ? verifyMetamodelDigest(profile, expectedDigest, "portable") : null;
  if (verdict.code === "cross-tag-replay" || (portable !== null && !portable.ok && portable.code === "cross-tag-replay")) {
    return Object.freeze({ ok: false, diagnostic: diag("MM_TP_TAG_MISMATCH", "metamodel_version", lineage, subject, "Digest replays alternate v1/0.1.0 metamodel tag") });
  }
  const [code, path, msg] = verdict.code === "unsupported-metamodel-version"
    ? (["MM_IDENTITY_UNKNOWN_METAMODEL_VERSION", "metamodel_version", "Unsupported metamodel_version tag"] as const)
    : verdict.code === "invalid-profile"
      ? (["MM_SYNTAX_NON_PLAIN_OBJECT", "template", "Profile must be a plain JSON-serializable object"] as const)
      : (["MM_DIGEST_MISMATCH", "templateDigestSha256", "Digest disagrees with recomputed RFC 8785 digest"] as const);
  return Object.freeze({ ok: false, diagnostic: diag(code, path, lineage, subject, msg) });
}

/**
 * Requires a valid `CoReviewSignoff` from every distinct pinned lineage owner before publication (§4.7 item 2).
 * Fail closed: a signoff counts only if its `reviewerProvider` equals the own-property owner evidence
 * `expectedOwnerByLineage[lineage]`; a pinned lineage without such evidence refuses (`MM_TP_BRIDGE_COREVIEW_MISSING`).
 */
export function validateBridgeCoReview(pinnedLineages: readonly AnyLineageId[], signoffs: readonly CoReviewSignoff[] | undefined, options: BridgeCoReviewOptions = {}): readonly ThirdPartyDiagnostic[] {
  const subject = options.subject ?? "bridge";
  const owners: unknown = options.expectedOwnerByLineage;
  const validByLineage = new Set<AnyLineageId>();
  for (const item of Array.isArray(signoffs) ? signoffs : []) {
    if (!isRecord(item) || !isAnyLineage(item.lineage)) continue;
    if (typeof item.reviewerProvider !== "string" || item.reviewerProvider.trim().length === 0) continue;
    if (typeof item.envelopeDigest !== "string" || !SHA256_RE.test(item.envelopeDigest) || !isStrictUtcIso(item.signedAtIso)) continue;
    if (isRecord(owners) && Object.hasOwn(owners, item.lineage) && owners[item.lineage] === item.reviewerProvider) validByLineage.add(item.lineage);
  }
  return Object.freeze([...new Set(pinnedLineages)].filter((l) => !validByLineage.has(l)).map((l) => diag("MM_TP_BRIDGE_COREVIEW_MISSING", "coReviewSignoffs", l, subject, `Missing owner-verified co-review signoff for pinned lineage ${l}`)));
}

/** Validates a relation-only bridge profile (§4.7, OD-3 Option A). */
export function validateBridgeProfile(doc: unknown, options: BridgeValidationOptions = {}): BridgeValidationResult {
  if (!isRecord(doc)) return Object.freeze({ ok: false, diagnostics: Object.freeze([diag("MM_SYNTAX_NON_PLAIN_OBJECT", "template", null, "bridge", "Bridge profile must be a plain object")]) });
  const lineage = isAnyLineage(doc.lineage) ? doc.lineage : null;
  const subject = typeof doc.id === "string" && doc.id.length > 0 ? doc.id : options.subject ?? "bridge";
  const diagnostics: ThirdPartyDiagnostic[] = [];
  const push = (code: ThirdPartyDiagnosticCode | MetamodelDiagnosticCode, path: string, msg: string) => diagnostics.push(diag(code, path, lineage, subject, msg));
  if (doc.profile_role !== "bridge") push("MM_IDENTITY_MISSING_REQUIRED", "profile_role", 'Bridge profile requires profile_role: "bridge"');
  if (typeof doc.metamodel_version !== "string" || doc.metamodel_version.length === 0) push("MM_IDENTITY_MISSING_REQUIRED", "metamodel_version", "metamodel_version is required");
  else if (!isMetamodelV1Tag(doc.metamodel_version)) push("MM_IDENTITY_UNKNOWN_METAMODEL_VERSION", "metamodel_version", `Unsupported metamodel_version ${doc.metamodel_version}`);
  if (options.expectedDigest !== undefined) {
    const tagCheck = verifyMetamodelTagDigest(doc, options.expectedDigest, { mode: options.digestMode });
    if (!tagCheck.ok) diagnostics.push(tagCheck.diagnostic);
  }
  if (!isRecord(doc.node_types) || Object.keys(doc.node_types).length > 0) push("MM_TP_BRIDGE_DECLARES_NODE_TYPES", "node_types", "Bridge profiles must declare empty node_types: {}");
  for (const [field, code] of FORBIDDEN_SECTIONS) {
    if (doc[field] !== undefined && (!isRecord(doc[field]) || Object.keys(doc[field]).length > 0)) push(code, field, `Bridge profiles must not declare ${field}`);
  }
  const aliasToLineage = new Map<string, AnyLineageId>();
  const pinnedLineages = new Set<AnyLineageId>();
  for (const [idx, rawPin] of (Array.isArray(doc.composed_lineage_pins) ? doc.composed_lineage_pins : []).entries()) {
    const pinPath = `composed_lineage_pins[${idx}]`;
    if (!isRecord(rawPin)) { push("MM_COMPOSE_TARGET_NOT_REGISTERED", pinPath, "Pin must be a plain object"); continue; }
    const aliasOk = typeof rawPin.importAlias === "string" && IDENTIFIER_RE.test(rawPin.importAlias) && !aliasToLineage.has(rawPin.importAlias);
    if (!aliasOk) push("MM_COMPOSE_UNKNOWN_EXTERNAL_TYPE", `${pinPath}.importAlias`, "Invalid or duplicate importAlias");
    const pinLineage = isAnyLineage(rawPin.lineage) ? rawPin.lineage : null;
    if (!pinLineage) push("MM_COMPOSE_TARGET_NOT_REGISTERED", `${pinPath}.lineage`, "Invalid composition pin lineage");
    if (aliasOk && pinLineage) {
      const shadow = checkImportAliasShadow(rawPin.importAlias as string, pinLineage, idx);
      if (shadow) diagnostics.push(shadow);
      aliasToLineage.set(rawPin.importAlias as string, pinLineage);
      pinnedLineages.add(pinLineage);
    }
  }
  if (pinnedLineages.size < 2) push("MM_TP_BRIDGE_REQUIRES_TWO_LINEAGES", "composed_lineage_pins", "Bridge profiles must pin at least 2 distinct lineages");
  if (!lineage) push("MM_IDENTITY_MISSING_REQUIRED", "lineage", "Bridge profile requires a valid lineage");
  else if ([...pinnedLineages].some((l) => isBuiltinLineageId(l)) && [...pinnedLineages].some((l) => isThirdPartyLineageId(l)) && lineage !== "engram") {
    push("MM_AUTH_LINEAGE_SOLE_AUTHOR_VIOLATION", "lineage", 'Built-in to third-party bridges must live in lineage "engram"');
  }
  const relationIds: string[] = [];
  if (!isRecord(doc.relation_types) || Object.keys(doc.relation_types).length === 0) push("MM_REL_MISSING_ENDPOINTS", "relation_types", "Bridge profiles must declare at least one relation_type");
  else for (const [relId, rawRel] of Object.entries(doc.relation_types)) {
    const relPath = `relation_types.${relId}`;
    if (!IDENTIFIER_RE.test(relId)) push("MM_NODE_INVALID_IDENTIFIER", relPath, `Invalid relation identifier ${relId}`);
    if (!isRecord(rawRel)) { push("MM_REL_MISSING_ENDPOINTS", relPath, "Relation declaration must be a plain object"); continue; }
    relationIds.push(relId);
    for (const field of ["source_types", "target_types"] as const) {
      const eps = rawRel[field];
      if (!isNonEmptyStringArray(eps)) { push("MM_REL_MISSING_ENDPOINTS", `${relPath}.${field}`, `Bridge relation requires non-empty ${field}`); continue; }
      eps.forEach((ep, idx) => {
        const epPath = `${relPath}.${field}[${idx}]`;
        if (!ep.includes(":")) { push("MM_REL_UNKNOWN_ENDPOINT_TYPE", epPath, `Bridge endpoint ${ep} must use <importAlias>:<TypeId>`); return; }
        const [alias, typeId, extra] = ep.split(":");
        const known = alias ? options.knownTypesByAlias?.[alias] : undefined;
        if (extra !== undefined || !alias || !typeId || !aliasToLineage.has(alias) || !IDENTIFIER_RE.test(typeId) || (known && !known.includes(typeId))) push("MM_COMPOSE_UNKNOWN_EXTERNAL_TYPE", epPath, `Unknown or malformed external endpoint ${ep}`);
      });
    }
    if (rawRel.requires_evidence !== true) push("MM_ATTR_INVALID_DECLARATION", `${relPath}.requires_evidence`, "Bridge relations require requires_evidence: true");
    if (!isNonEmptyStringArray(rawRel.assertion_basis)) push("MM_ATTR_INVALID_DECLARATION", `${relPath}.assertion_basis`, "Bridge relations require non-empty assertion_basis");
    for (const msg of validateRelationCardinality(rawRel.cardinality, `${relPath}.cardinality`)) {
      const at = msg.lastIndexOf(` ${INVALID_RELATION_CARDINALITY}:`);
      push("MM_REL_INVALID_CARDINALITY", at >= 0 ? msg.slice(0, at) : `${relPath}.cardinality`, msg);
    }
  }
  // Fail closed (§4.7 item 2): only an explicit pre-publication "draft" skips co-review; omitted or any other lifecycle runs it.
  if (options.lifecycle !== "draft") diagnostics.push(...validateBridgeCoReview([...pinnedLineages], options.coReviewSignoffs, { expectedOwnerByLineage: options.expectedOwnerByLineage, subject }));
  return diagnostics.length === 0
    ? Object.freeze({ ok: true, pinnedLineages: Object.freeze([...pinnedLineages]), relationIds: Object.freeze(relationIds) })
    : Object.freeze({ ok: false, diagnostics: Object.freeze(diagnostics) });
}
