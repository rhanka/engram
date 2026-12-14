// §7 digest preimages and digest functions. Each digest computes its exact
// preimage, then RFC 8785 canonical bytes, then SHA-256. No digest derives
// from another; equal values are never used as a check.
import { toJsonValue } from "../json-value.js";
import type { Sha256Digest } from "../metamodel-contracts.js";
import { canonicalBytes, constantDigest, digestOfPreimage, sha256Hex } from "./canonical.js";
import { isDigest } from "./types.js";
import type { Digest, MappingEntry, Pin } from "./types.js";

export function toInternalDigest(digest: Sha256Digest): Digest {
  const hex = digest.slice("sha256:".length);
  if (!digest.startsWith("sha256:") || !isDigest(hex)) throw new Error("Invalid Sha256Digest");
  return hex;
}

export function fromInternalDigest(digest: Digest): Sha256Digest {
  if (!isDigest(digest)) throw new Error("Invalid SHA-256 digest");
  return `sha256:${digest}`;
}

// --- P-CONTENT-DIAGRAM (§7.2): projection of a diagram profile's declarations ---

export interface DiagramProfileProjection {
  readonly profile: string;
  readonly completeness: "skeleton" | "complete";
  readonly entityTypes: readonly unknown[];
  readonly portTypes: readonly unknown[];
  readonly relationTypes: readonly unknown[];
  readonly constraints: readonly unknown[];
  readonly limits: {
    readonly maxEntities?: number | null;
    readonly maxRelations?: number | null;
    readonly maxEndpointsPerRelation?: number | null;
  };
  /**
   * Excluded from P-CONTENT-DIAGRAM, never hashed (§7.4 FX-DIG-C7):
   * human notes, separately pinned theme, catalog fields, file paths.
   */
  readonly notes?: readonly unknown[];
  readonly themeRef?: string;
  readonly catalogRef?: string;
  readonly filePath?: string;
}

function nullOf(value: number | null | undefined): number | null {
  return value ?? null;
}

/** P-CONTENT-DIAGRAM preimage: omitted limits hash as null (never 0, never dropped). */
export function contentDiagramPreimage(profile: DiagramProfileProjection): Record<string, unknown> {
  return {
    completeness: profile.completeness,
    constraints: [...profile.constraints],
    entityTypes: [...profile.entityTypes],
    limits: {
      maxEntities: nullOf(profile.limits.maxEntities),
      maxRelations: nullOf(profile.limits.maxRelations),
      maxEndpointsPerRelation: nullOf(profile.limits.maxEndpointsPerRelation),
    },
    portTypes: [...profile.portTypes],
    profile: profile.profile,
    relationTypes: [...profile.relationTypes],
  };
}

export function contentDiagramDigest(profile: DiagramProfileProjection): Digest {
  // NB1: the profile id names the constant, so the browser table can re-serialize it before serving.
  return constantDigest(`content:${profile.profile}`, contentDiagramPreimage(profile));
}

// --- P-PINS (§7.2): pin preimage for pinsDigest (all shapes) ---

export interface PinsPreimageInput {
  readonly layers: readonly Pin[];
  readonly ruleSheets?: readonly Pin[];
  readonly deltaDigest?: Digest | null;
  readonly mappingDigest?: Digest | null;
  /** Excluded, never hashed (§7.4 FX-DIG-P6): separately applied theme state. */
  readonly themeState?: unknown;
}

export function pinsPreimage(input: PinsPreimageInput): Record<string, unknown> {
  return {
    deltaDigest: input.deltaDigest ?? null,
    layers: input.layers.map((p) => ({ contentDigest: p.contentDigest, id: p.id, version: p.version })),
    mappingDigest: input.mappingDigest ?? null,
    ruleSheets: (input.ruleSheets ?? []).map((p) => ({
      contentDigest: p.contentDigest,
      id: p.id,
      version: p.version,
    })),
  };
}

/** Name of the pins constant a preimage belongs to: the pinned layers, by id and version (NB1). */
function pinsDigestId(input: PinsPreimageInput): string {
  const pins = [...input.layers, ...(input.ruleSheets ?? [])].map((pin) => `${pin.id}@${pin.version}`);
  return `pins:${pins.join("+")}`;
}

export function pinsDigestOf(input: PinsPreimageInput): Digest {
  return constantDigest(pinsDigestId(input), pinsPreimage(input));
}

// --- P-DELTA (§7.2): single-value declaration digests, never whole profiles ---

function projectForHash(value: unknown, path: string[], mode: "legacy" | "portable-v1" | "semantic-v1"): unknown {
  if (Array.isArray(value)) {
    return value.map((item, index) => projectForHash(item, [...path, String(index)], mode));
  }
  if (typeof value === "object" && value !== null) {
    const entries: [string, unknown][] = [];
    const legacy = mode === "legacy";
    for (const key of Object.keys(value).sort()) {
      // V1 removes runtime metadata only where the profile schema defines it.
      if ((legacy || path.length === 0) && (key === "sourcePath" || key === "profile_hash")) continue;
      if (key === "bound_source_path" && (legacy || (path.length === 2 && path[0] === "registries"))) continue;
      if (key === "fn" && path.at(-1) === "normalize" && path.at(-2) === "linking" &&
          (legacy || (path.length === 4 && path[0] === "node_types"))) continue;
      if (mode === "semantic-v1" && (
        (path.length === 0 && (key === "presentation" || key === "presentation_hash")) ||
        (path.length === 2 && path[0] === "node_types" && key === "visual_encoding")
      )) continue;
      entries.push([key, projectForHash((value as Record<string, unknown>)[key], [...path, key], mode)]);
    }
    return Object.fromEntries(entries);
  }
  return value;
}

/**
 * Portable declaration projection for legacy hashes and complete bundle documents.
 * No persisted document carries `/0.1.0`: the canonical tag is introduced by this migration, so
 * every historical hash preimages the `/v1` spelling and stays byte-identical.
 */
export function stableForHash(value: unknown, path: string[] = []): unknown {
  const tag = path.length === 0 && typeof value === "object" && value !== null ? Object.getOwnPropertyDescriptor(value, "metamodel_version")?.value : undefined;
  return projectForHash(value, path, tag === "engram.metamodel/v1" || tag === "engram.metamodel/0.1.0" ? "portable-v1" : "legacy");
}

export function semanticProfileDigest(profile: unknown): Sha256Digest {
  const authored = toJsonValue(profile);
  if (!authored.ok) throw new Error(`Invalid profile JSON at ${authored.path || "profile"}: ${authored.reason}`);
  return fromInternalDigest(digestOfPreimage(projectForHash(authored.value, [], "semantic-v1")));
}

export type MetamodelDigestVerification =
  | { readonly ok: true; readonly authoredVersion: "engram.metamodel/v1" | "engram.metamodel/0.1.0"; readonly digest: Sha256Digest }
  | { readonly ok: false; readonly code: "invalid-profile" | "unsupported-metamodel-version" | "cross-tag-replay" | "digest-mismatch"; readonly digest?: Sha256Digest };

/** Verifies a metamodel profile digest under its exact authored tag and detects v1/0.1.0 cross-tag replay. */
export function verifyMetamodelDigest(
  profile: unknown,
  expectedDigest: Sha256Digest,
  mode: "semantic" | "portable" = "semantic",
): MetamodelDigestVerification {
  const authored = toJsonValue(profile);
  if (!authored.ok || typeof authored.value !== "object" || authored.value === null || Array.isArray(authored.value)) {
    return { ok: false, code: "invalid-profile" };
  }
  const doc = authored.value as Record<string, unknown>;
  const tag = Object.getOwnPropertyDescriptor(doc, "metamodel_version")?.value;
  if (tag !== "engram.metamodel/v1" && tag !== "engram.metamodel/0.1.0") return { ok: false, code: "unsupported-metamodel-version" };
  const hashMode = mode === "portable" ? "portable-v1" : "semantic-v1";
  const hashOf = (v: Record<string, unknown>) => fromInternalDigest(digestOfPreimage(projectForHash(v, [], hashMode)));
  const digest = hashOf(doc);
  if (digest === expectedDigest) return { ok: true, authoredVersion: tag, digest };
  const other = tag === "engram.metamodel/v1" ? "engram.metamodel/0.1.0" : "engram.metamodel/v1";
  return { ok: false, code: hashOf({ ...doc, metamodel_version: other }) === expectedDigest ? "cross-tag-replay" : "digest-mismatch", digest };
}

/** Single declaration value via diagram canonical bytes (RFC 8785). */
export function declarationDigestDiagram(declaration: unknown): Digest {
  return sha256Hex(canonicalBytes(declaration));
}

/** Single declaration value via engram stable serialization. */
export function declarationDigestEngram(declaration: unknown): Digest {
  return sha256Hex(JSON.stringify(stableForHash(declaration)));
}

/** Single declaration value via owner d2d bytes (already canonical). */
export function declarationDigestOwnerBytes(canonicalDeclarationBytes: string): Digest {
  return sha256Hex(canonicalDeclarationBytes);
}

/**
 * Single rename/deprecate payload digest: rename hashes {from,kind,to};
 * deprecate-term hashes {reason,subject}.
 */
export function declarationDigestRename(from: string, to: string): Digest {
  return sha256Hex(canonicalBytes({ from, kind: "rename", to }));
}

export function declarationDigestDeprecateTerm(subject: string, reason: string): Digest {
  return sha256Hex(canonicalBytes({ reason, subject }));
}

/**
 * P-DELTA operation digest, discriminated by `op` (§7.2): `newName` is
 * required exactly for `rename-with-mapping` and forbidden for every other
 * operation. A rename without `newName`, or an add carrying one, refuses
 * before hashing — the shapes never hash successfully.
 */
export type DeltaOperationDigest =
  | { readonly op: "add"; readonly subject: string; readonly declarationDigest: Digest }
  | { readonly op: "narrow"; readonly subject: string; readonly declarationDigest: Digest }
  | {
      readonly op: "rename-with-mapping";
      readonly subject: string;
      readonly declarationDigest: Digest;
      readonly newName: string;
    }
  | { readonly op: "deprecate-term"; readonly subject: string; readonly declarationDigest: Digest };

export interface DeltaPreimageInput {
  readonly base: Pin;
  readonly mappingRef?: Pin | null;
  readonly operations: readonly DeltaOperationDigest[];
  readonly retiredFixtures: readonly { readonly fixtureRef: string; readonly reason: string }[];
  readonly retiredRules: readonly { readonly ruleId: string; readonly reason: string }[];
}

/**
 * Required/forbidden `newName` discipline, enforced before hashing (§7.2,
 * §3.2): the operation must name its closed `op`, a non-empty subject,
 * `newName` exactly on `rename-with-mapping`, and no other key.
 */
function assertValidDeltaOperationDigest(op: DeltaOperationDigest): void {
  if (
    op.op !== "add" &&
    op.op !== "narrow" &&
    op.op !== "rename-with-mapping" &&
    op.op !== "deprecate-term"
  ) {
    throw new Error(`unknown-delta-operation:${String((op as { op: unknown }).op)}`);
  }
  if (typeof op.subject !== "string" || op.subject === "") {
    throw new Error(`delta-op-invalid:subject:${String(op.op)}`);
  }
  const record = op as unknown as Record<string, unknown>;
  if (op.op === "rename-with-mapping") {
    if (typeof record["newName"] !== "string" || (record["newName"] as string) === "") {
      throw new Error("delta-op-newname-required:rename-with-mapping");
    }
    if (Object.keys(record).sort().join(",") !== "declarationDigest,newName,op,subject") {
      throw new Error("delta-op-forbidden-field:rename-with-mapping");
    }
  } else {
    if (Object.hasOwn(record, "newName")) {
      throw new Error(`delta-op-newname-forbidden:${op.op}`);
    }
    if (Object.keys(record).sort().join(",") !== "declarationDigest,op,subject") {
      throw new Error(`delta-op-forbidden-field:${op.op}`);
    }
  }
}

export function deltaPreimage(input: DeltaPreimageInput): Record<string, unknown> {
  for (const op of input.operations) assertValidDeltaOperationDigest(op);
  return {
    base: { contentDigest: input.base.contentDigest, id: input.base.id, version: input.base.version },
    mappingRef:
      input.mappingRef === undefined || input.mappingRef === null
        ? null
        : {
            contentDigest: input.mappingRef.contentDigest,
            id: input.mappingRef.id,
            version: input.mappingRef.version,
          },
    operations: input.operations.map((op) =>
      op.op === "rename-with-mapping"
        ? { declarationDigest: op.declarationDigest, newName: op.newName, op: op.op, subject: op.subject }
        : { declarationDigest: op.declarationDigest, op: op.op, subject: op.subject },
    ),
    retiredFixtures: input.retiredFixtures.map((r) => ({ fixtureRef: r.fixtureRef, reason: r.reason })),
    retiredRules: input.retiredRules.map((r) => ({ reason: r.reason, ruleId: r.ruleId })),
  };
}

export function deltaDigestOf(input: DeltaPreimageInput): Digest {
  return sha256Hex(canonicalBytes(deltaPreimage(input)));
}

// --- P-MAPPING (§7.2): mapping file preimage (own contentDigest excluded) ---

export interface MappingPreimageInput {
  readonly mappingId: string;
  readonly version: string;
  readonly entries: readonly MappingEntry[];
}

export function mappingPreimage(input: MappingPreimageInput): Record<string, unknown> {
  return {
    entries: input.entries.map((e) => ({ ...e })),
    mappingId: input.mappingId,
    version: input.version,
  };
}

export function mappingDigestOf(input: MappingPreimageInput): Digest {
  return sha256Hex(canonicalBytes(mappingPreimage(input)));
}

// --- P-RESULT (§7.2): resolved-result preimage ---

export interface EffectiveRuleRow {
  readonly classification: string;
  readonly code: string;
  readonly messageKey: string;
  readonly ruleBody: unknown;
  readonly ruleId: string;
  readonly severity: string;
}

export interface ResultPreimageInput {
  /** P-CONTENT-DIAGRAM object (diagram) or stableForHash value (engram). */
  readonly effectiveDeclarations: unknown;
  readonly effectiveRuleSet: readonly EffectiveRuleRow[];
  readonly severityPolicyDigest: Digest | null;
  /** Excluded, never hashed (§7.4 FX-DIG-R5): catalog metadata with identical effective result. */
  readonly catalogMetadata?: unknown;
}

export function resultPreimage(input: ResultPreimageInput): Record<string, unknown> {
  return {
    effectiveDeclarations: input.effectiveDeclarations,
    effectiveRuleSet: input.effectiveRuleSet.map((r) => ({
      classification: r.classification,
      code: r.code,
      messageKey: r.messageKey,
      ruleBody: r.ruleBody,
      ruleId: r.ruleId,
      severity: r.severity,
    })),
    severityPolicyDigest: input.severityPolicyDigest,
  };
}

/** Guardian-computable scopes (diagram/engram): SHA-256 over P-RESULT bytes. */
export function resultDigestOf(input: ResultPreimageInput): Digest {
  return sha256Hex(canonicalBytes(resultPreimage(input)));
}

/** Owner scope (d2d/private): SHA-256 over the complete native document bytes. */
export function ownerResultDigestOfDocument(completeCanonicalBytes: string): Digest {
  return sha256Hex(completeCanonicalBytes);
}

// --- Selection digest: SHA-256 of canonical {phase, readinessPolicy, settings} ---

export function severityPolicyDigestOf(
  phase: string,
  readinessPolicy: string,
  settings: readonly object[],
): Digest {
  return sha256Hex(canonicalBytes({ phase, readinessPolicy, settings: [...settings] }));
}

// --- P-ENTRY (§7.2): whole catalog entry, computed externally, never self-embedded ---

export function entryDigestOf(entry: Record<string, unknown>): Digest {
  if ("entryDigest" in entry) throw new Error("entry-digest-self-embedded");
  return sha256Hex(canonicalBytes(entry));
}
