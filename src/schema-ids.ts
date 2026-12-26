/**
 * Schema-id compat contract for the engram → Engram rename.
 *
 * Writers emit `engram_*_vN` ids. Every validator/reader accepts both the
 * `engram_*_vN` id and its legacy `engram_*_vN` counterpart indefinitely;
 * persisted artifacts are never rewritten. Reads stay quiet (no deprecation
 * warning — artifact re-read must not spam); only explicit generation of a
 * legacy id warns, and no such flag exists.
 */

export const ENGRAM_SCHEMA_PREFIX = "engram_";
export const LEGACY_SCHEMA_PREFIX = "engram_";

/**
 * Versioned IDs use `<prefix>_<name>_v<digits>` or `<prefix>.<name>/v<digits>`.
 * Anything else maps to itself.
 */
const VERSIONED_SCHEMA_ID = /^(engram|engram)(_.+_v\d+|\.[\w-]+\/v\d+)$/;

function swapSchemaPrefix(schemaId: string, from: string, to: string): string {
  const match = VERSIONED_SCHEMA_ID.exec(schemaId);
  if (match?.[1] !== from) return schemaId;
  return `${to}${match[2]}`;
}

/**
 * Map an `engram_*_vN` schema id to its legacy `engram_*_vN` counterpart.
 * Non-Engram ids (or malformed ones) map to themselves.
 */
export function legacySchemaId(engramId: string): string {
  return swapSchemaPrefix(engramId, "engram", "engram");
}

/**
 * Map a legacy `engram_*_vN` schema id to its `engram_*_vN` counterpart.
 * Non-legacy ids map to themselves.
 */
export function engramSchemaId(schemaId: string): string {
  return swapSchemaPrefix(schemaId, "engram", "engram");
}

/**
 * True when `actual` equals the expected `engram_*_vN` id or its legacy
 * `engram_*_vN` counterpart. Use in every schema validator.
 */
export function schemaIdAccepted(actual: unknown, expectedEngramId: string): boolean {
  return actual === expectedEngramId || actual === legacySchemaId(expectedEngramId);
}
