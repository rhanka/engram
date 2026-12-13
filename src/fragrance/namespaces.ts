// fragrance@0.1.0 namespaces and term grammar (design note r3 §5.1–5.2).
// Term IRI = prefix + case-sensitive term id, so the mapping is injective by
// construction; entity and assertion ids live in their own namespaces and never
// appear as context terms.
export const FRAGRANCE_TERM_PREFIX = "urn:engram:fragrance:term:";
export const FRAGRANCE_ENTITY_PREFIX = "urn:engram:fragrance:entity:";
export const FRAGRANCE_ASSERTION_PREFIX = "urn:engram:fragrance:assertion:";

/** Proposal term-id grammar (r3 §5.2): unique, never reused, case-sensitive. */
const TERM_ID = /^[A-Za-z][A-Za-z0-9_]{0,63}$/;

export function isFragranceTermId(termId: string): boolean {
  return TERM_ID.test(termId);
}

export function fragranceTermIri(termId: string): string {
  if (!isFragranceTermId(termId)) {
    throw new Error(`invalid fragrance term id: ${JSON.stringify(termId)}`);
  }
  return `${FRAGRANCE_TERM_PREFIX}${termId}`;
}

export function fragranceEntityIri(entityId: string): string {
  return `${FRAGRANCE_ENTITY_PREFIX}${entityId}`;
}

export function fragranceAssertionIri(assertionId: string): string {
  return `${FRAGRANCE_ASSERTION_PREFIX}${assertionId}`;
}
