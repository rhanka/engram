/**
 * Deterministic identity for the Sparx bridge (§6.1).
 *
 * Every planned GUID is a UUIDv5 over a canonical UTF-8 array encoding rooted in one
 * per-document namespace. Names, geometry, multiplicity and every other mutable field
 * stay out of the derivation: a rename cannot move identity, and one native identifier
 * used by two record kinds cannot share a GUID.
 *
 * The permanent bridge root namespace requires approval before implementation, so the
 * root is an explicit input rather than a constant here (TODO(G0)). EA GUID text
 * normalisation is likewise unspecified and stays outside UUID computation (TODO(G0)).
 */

import { createHash } from "node:crypto";

/** §15 code reused: an identity derivation input is payload data and must be well formed. */
export type IdentityErrorCode = "invalid_payload";

/** Refusal to derive identity from input this module cannot accept without guessing. */
export class IdentityError extends Error {
  constructor(readonly code: IdentityErrorCode, detail: string) {
    super(`${code}: ${detail}`);
    this.name = "IdentityError";
  }
}

/** One bound document: the approved root namespace plus its stable native identifier. */
export type IdentityScopeInput = {
  readonly rootNamespace: string;
  readonly documentId: string;
};

/** Kind-scoped planned-GUID derivation for one bound document (§6.1). */
export type IdentityScope = {
  readonly documentId: string;
  readonly documentNamespace: string;
  entityGuid(entityId: string): string;
  relationGuid(relationId: string): string;
  viewGuid(viewId: string): string;
  columnGuid(entityId: string, columnId: string): string;
};

const UUID_TEXT = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function assertIdentifier(value: unknown, field: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new IdentityError("invalid_payload", `${field} must be a non-empty string`);
  }
  return value;
}

function uuidBytes(uuid: string, field: string): Buffer {
  const text = assertIdentifier(uuid, field).toLowerCase();
  if (!UUID_TEXT.test(text)) {
    throw new IdentityError("invalid_payload", `${field} must be a canonical UUID`);
  }
  return Buffer.from(text.replace(/-/g, ""), "hex");
}

function formatUuid(bytes: Buffer): string {
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** Canonical array encoding (§6.1 `canonical([...])`): explicit field boundaries, no delimiter. */
export function canonicalIdentityName(parts: readonly string[]): string {
  if (!Array.isArray(parts) || parts.length === 0) {
    throw new IdentityError("invalid_payload", "canonical identity array must not be empty");
  }
  for (const part of parts) assertIdentifier(part, "canonical identity array field");
  return JSON.stringify(parts);
}

/** RFC 4122 §4.3 name-based UUIDv5: SHA-1 over namespace bytes followed by the UTF-8 name. */
function uuidV5(namespace: string, name: string): string {
  const sha1 = createHash("sha1").update(uuidBytes(namespace, "namespace")).update(Buffer.from(name, "utf8"));
  const bytes = Buffer.from(sha1.digest().subarray(0, 16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x50;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  return formatUuid(bytes);
}

/** §6.1: `UUIDv5(bridgeRootNamespace, canonical(["document", documentId]))`. */
export function documentNamespace(rootNamespace: string, documentId: string): string {
  const document = assertIdentifier(documentId, "documentId");
  return uuidV5(rootNamespace, canonicalIdentityName(["document", document]));
}

/** Bind derivation to one root namespace and one document; the result is immutable. */
export function createIdentityScope(input: IdentityScopeInput): IdentityScope {
  const documentId = assertIdentifier(input?.documentId, "documentId");
  const namespace = documentNamespace(assertIdentifier(input?.rootNamespace, "root namespace"), documentId);
  const derive = (parts: readonly string[]): string => uuidV5(namespace, canonicalIdentityName(parts));
  return Object.freeze({
    documentId,
    documentNamespace: namespace,
    entityGuid: (entityId: string) => derive(["entity", assertIdentifier(entityId, "entityId")]),
    relationGuid: (relationId: string) => derive(["relation", assertIdentifier(relationId, "relationId")]),
    viewGuid: (viewId: string) => derive(["view", assertIdentifier(viewId, "viewId")]),
    columnGuid: (entityId: string, columnId: string) =>
      derive(["attribute", assertIdentifier(entityId, "entityId"), assertIdentifier(columnId, "columnId")]),
  });
}
