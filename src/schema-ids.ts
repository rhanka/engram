import { oldName } from "./legacy-state-names.js";

export const ENGRAM_SCHEMA_PREFIX = "engram_";
export const LEGACY_SCHEMA_PREFIX = `${oldName}_` as const;

/**
 * Versioned IDs use `<prefix>_<name>_v<digits>` or `<prefix>.<name>/v<digits>`.
 * Anything else maps to itself.
 */
const VERSIONED_SCHEMA_SUFFIX = /^(?:_.+_v\d+|\.[\w-]+\/v\d+)$/;

function swapSchemaPrefix(schemaId: string, from: string, to: string): string {
  const suffix = schemaId.slice(from.length);
  return schemaId.startsWith(from) && VERSIONED_SCHEMA_SUFFIX.test(suffix) ? to + suffix : schemaId;
}

/**
 * Map an `engram_*_vN` schema id to its legacy `graphify_*_vN` counterpart.
 * Non-Engram ids (or malformed ones) map to themselves.
 */
export function legacySchemaId(engramId: string): string {
  return swapSchemaPrefix(engramId, "engram", oldName);
}

/**
 * Map a legacy `graphify_*_vN` schema id to its `engram_*_vN` counterpart.
 * Non-legacy ids map to themselves.
 */
export function engramSchemaId(schemaId: string): string {
  return swapSchemaPrefix(schemaId, oldName, "engram");
}

/**
 * Compatibility check for artifacts whose published or digest-bound IDs are
 * retained. Project-owned convertible artifacts use currentSchemaIdAccepted.
 */
export function schemaIdAccepted(actual: unknown, expectedEngramId: string): boolean {
  return actual === expectedEngramId || actual === legacySchemaId(expectedEngramId);
}

/** Validate a local artifact whose legacy spelling can be converted on disk. */
export function currentSchemaIdAccepted(actual: unknown, expectedEngramId: string): boolean {
  if (actual === expectedEngramId) return true;
  if (actual === legacySchemaId(expectedEngramId)) {
    throw new Error(`Legacy schema ${actual}. Run engram migrate-state to convert the project artifact.`);
  }
  return false;
}
