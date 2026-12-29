/**
 * Canonical, Unicode-safe node identity.
 *
 * Normalize to NFKC, collapse runs of characters outside letters, digits,
 * and underscores to a single underscore, trim boundary underscores, and
 * lowercase. Lowercasing leaves distinctions that full case folding would
 * erase, such as German ß versus SS and Greek ς versus σ.
 *
 * NFKC is what makes composed and decomposed spellings of the same word agree:
 * without it `café` (U+00E9) and `café` (`e` + U+0301) are two different nodes.
 *
 * Combining marks (Unicode M*) are excluded, which can remove meaningful
 * marks such as Devanagari matras and Thai vowel signs.
 */

/** Everything that is not a Unicode letter, digit, or underscore. */
const NON_ID_WORD = /[^\p{L}\p{N}_]+/gu;

/**
 * NFKC-normalize, collapse non-word runs to a single `_`, and trim separators.
 * Case-preserving: callers that need a case-folded id use {@link makeNodeId}.
 *
 * For pure-ASCII input this is byte-for-byte identical to the previous
 * `[^A-Za-z0-9]+` behaviour, so existing ASCII node ids never move.
 */
export function normalizeIdPart(value: string): string {
  return value
    .trim()
    .normalize("NFKC")
    .replace(NON_ID_WORD, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
}

/**
 * Build a stable node ID from one or more name parts.
 *
 * Preserves Unicode letters/digits (CJK, Cyrillic, Greek, Arabic, accented
 * Latin) so non-ASCII identifiers produce distinct ids instead of collapsing
 * onto a single per-file node.
 */
export function makeNodeId(...parts: string[]): string {
  const combined = parts
    .filter(Boolean)
    .map((p) => p.replace(/^[_.]+|[_.]+$/g, ""))
    .join("_");
  return normalizeIdPart(combined).toLowerCase();
}

export function registrySeedNodeId(registryId: string, recordId: string): string {
  return `registry_${normalizeIdPart(registryId)}_${normalizeIdPart(recordId)}`;
}
