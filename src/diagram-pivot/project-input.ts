// engram.diagram-pivot/0.1.0 — reads the §7.2 envelope parts a projection needs (P2).
// `toPivot` is a pure function of `semanticSubgraph` and `viewDocument` (r2 §3
// "Status"); the provenance the pivot pins is copied, never recomputed (r5 §3):
// `documentDigest` from `pin.sourcePin.sourceGraphDigestSha256`, which a
// `live-git-generation` pin does not carry, so such an envelope is refused
// rather than handed an invented digest.
import type { CodecDiagnostic } from "./port.js";
import { invalid, isRecord, join, missing } from "./check-internal.js";
import { DIGEST_PATTERN } from "./keys.js";
import { nonBlankField } from "./project-shared.js";
import { migrateArchiNesting } from "./archi-nesting-migration.js";

export interface ProjectionInput {
  readonly entry: string;
  readonly fingerprint: string;
  readonly documentDigest: string;
  readonly projectionDigest: string;
  readonly documentId: string;
  readonly revision: number;
  readonly label: string;
  readonly kind: string;
  readonly viewId: string;
  readonly entities: Readonly<Record<string, unknown>>;
  readonly relations: Readonly<Record<string, unknown>>;
  readonly ports: Readonly<Record<string, unknown>>;
  readonly typeDefinitions: Readonly<Record<string, unknown>>;
  readonly entityOccurrences: Readonly<Record<string, unknown>>;
  readonly relationOccurrences: Readonly<Record<string, unknown>>;
  readonly groups: Readonly<Record<string, unknown>>;
  readonly zones?: readonly unknown[];
}

type FieldMap = Readonly<Record<string, unknown>>;

function recordOf(value: unknown, path: string, diagnostics: CodecDiagnostic[]): Record<string, unknown> | undefined {
  if (isRecord(value)) return value;
  diagnostics.push(invalid(path, `${path === "" ? "the envelope" : path} is an object`));
  return undefined;
}

function mapOf(value: unknown, path: string, diagnostics: CodecDiagnostic[], required = true): FieldMap | undefined {
  if (isRecord(value)) return value;
  if (value === undefined && !required) return Object.freeze({});
  diagnostics.push(required && value === undefined
    ? missing(path, `${path} is an object`)
    : invalid(path, `${path} is an object`));
  return undefined;
}

function digestField(value: unknown, path: string, diagnostics: CodecDiagnostic[]): value is string {
  if (typeof value !== "string" || !DIGEST_PATTERN.test(value)) {
    diagnostics.push(invalid(path, `${path} is 64 lower-case hex characters`));
    return false;
  }
  return true;
}

/** Reads the envelope, or reports why no projection is possible. */
export function readProjectionInput(
  envelope: unknown,
  diagnostics: CodecDiagnostic[],
): ProjectionInput | undefined {
  const root = recordOf(envelope, "", diagnostics);
  const pin = root && recordOf(root.pin, "pin", diagnostics);
  const sourcePin = pin && recordOf(pin.sourcePin, "pin.sourcePin", diagnostics);
  const metadata = root && recordOf(root.metadata, "metadata", diagnostics);
  const semantic = root && recordOf(root.semanticSubgraph, "semanticSubgraph", diagnostics);
  const view = root && recordOf(root.viewDocument, "viewDocument", diagnostics);
  if (!root || !pin || !sourcePin || !metadata || !semantic || !view) return undefined;

  if (!nonBlankField(sourcePin.commitOid, "pin.sourcePin.commitOid", diagnostics)) return undefined;
  const digest = sourcePin.sourceGraphDigestSha256;
  if (digest === undefined) {
    diagnostics.push(missing(
      "pin.sourcePin.sourceGraphDigestSha256",
      "documentDigest is pinned from sourceGraphDigestSha256 (r5 §3)",
    ));
    return undefined;
  }
  if (!digestField(digest, "pin.sourcePin.sourceGraphDigestSha256", diagnostics)) return undefined;
  if (!digestField(root.projectionDigestSha256, "projectionDigestSha256", diagnostics)) return undefined;
  if (!nonBlankField(semantic.documentId, "semanticSubgraph.documentId", diagnostics)) return undefined;
  const revision = semantic.revision;
  if (typeof revision !== "number" || !Number.isInteger(revision) || revision < 0) {
    diagnostics.push(invalid("semanticSubgraph.revision", "semanticSubgraph.revision is an integer from 0"));
    return undefined;
  }
  if (!nonBlankField(metadata.label, "metadata.label", diagnostics)) return undefined;
  if (!nonBlankField(metadata.kind, "metadata.kind", diagnostics)) return undefined;
  if (!nonBlankField(view.viewId, "viewDocument.viewId", diagnostics)) return undefined;

  const entities = mapOf(semantic.entities, "semanticSubgraph.entities", diagnostics);
  const relations = mapOf(semantic.relations, "semanticSubgraph.relations", diagnostics);
  const ports = mapOf(semantic.ports, "semanticSubgraph.ports", diagnostics, false);
  const typeDefinitions = mapOf(semantic.typeDefinitions, "semanticSubgraph.typeDefinitions", diagnostics);
  const entityOccurrences = mapOf(view.entityOccurrences, "viewDocument.entityOccurrences", diagnostics);
  const relationOccurrences = mapOf(view.relationOccurrences, "viewDocument.relationOccurrences", diagnostics);
  const groups = mapOf(view.groups, "viewDocument.groups", diagnostics, false);
  if (!entities || !relations || !ports || !typeDefinitions) return undefined;
  if (!entityOccurrences || !relationOccurrences || !groups) return undefined;
  let zones: readonly unknown[] | undefined;
  if (view.zones !== undefined) {
    if (!Array.isArray(view.zones)) {
      diagnostics.push(invalid("viewDocument.zones", "viewDocument.zones is an array"));
      return undefined;
    }
    zones = view.zones;
  }
  const migrated = migrateArchiNesting({ entities, relations, entityOccurrences, groups }, diagnostics);
  if (migrated === undefined) return undefined;
  return {
    entry: sourcePin.commitOid,
    fingerprint: digest,
    documentDigest: digest,
    projectionDigest: root.projectionDigestSha256,
    documentId: semantic.documentId,
    revision,
    label: metadata.label,
    kind: metadata.kind,
    viewId: view.viewId,
    entities: migrated.entities,
    relations: migrated.relations,
    ports,
    typeDefinitions,
    entityOccurrences,
    relationOccurrences,
    groups,
    ...(zones !== undefined ? { zones } : {}),
  };
}
