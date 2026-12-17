// CA2 (§A2.3): the versioned citation id of a document-citation record. The preimage is an ordered array and that
// order is the contract: object key order never enters it, so two spellings of one record share one id. A record
// without a `sourceKind` keeps `extractionCitationKey` (§A2.3 migration), so this module refuses it.
import { sha256Hex } from "../ontology-guardian/canonical.js";
import type { CitationModality } from "../types.js";
import type { CitationLocator, Sha256Hex } from "./types.js";

export const CITATION_ID_PREFIX = "cit-";
export const CITATION_ID_VERSION = "engram.citation-id/v1";

/** §A2.3 tail: the span, else the NFC form of the trimmed quote, else the null marker (distinct from `["t", ""]`). */
export type CitationIdTail = readonly ["s", number, number] | readonly ["t", string] | readonly ["n"];

/** §A2.3 preimage: version, digest, kind, slide, shapeId, page, tab, cell, range, line, tail. */
export type CitationIdPreimage = readonly [
  typeof CITATION_ID_VERSION, string | null, string, number | null,
  string | null, number | null, string | null, string | null, string | null, number | null, CitationIdTail,
];

/** The record fields the id reads; every other field, the subject included, is outside it (§A2.3). */
export type CitationIdInput = Readonly<{
  sourceSha256?: Sha256Hex | null;
  sourceKind?: CitationModality | null;
  quote: string | null;
  locators: CitationLocator;
}>;

type PlaceSlots = readonly [
  number | null, string | null, number | null, string | null, string | null, string | null, number | null,
];

/** §A2.3 place slots in contract order; an absent key is JSON null, and the seven may never be all null. */
function placeSlots(locators: CitationLocator): PlaceSlots {
  const slots: PlaceSlots = [
    locators.slide ?? null, locators.shapeId ?? null, locators.page ?? null, locators.tab ?? null,
    locators.cell ?? null, locators.range ?? null, locators.line ?? null,
  ];
  if (slots.every((slot) => slot === null)) throw new Error("invalid-citation-id:no-place-key");
  return slots;
}

/** §A2.3 leaves: a string, an integer or null — the value types whose `JSON.stringify` text is the RFC 8785 text, so the
 *  preimage needs no canonicaliser of its own. */
const canonicalLeaf = (leaf: unknown): boolean => leaf === null || typeof leaf === "string" || Number.isInteger(leaf);

/** §A2.3: the guard that keeps every other value type out of the preimage rather than hashing it. A `NaN` slide, for
 *  one, would stringify as `null` and give the id of a record that carries no slide at all. */
function assertCanonicalSlots(preimage: CitationIdPreimage): void {
  const tail: readonly unknown[] = Array.isArray(preimage[10]) ? preimage[10] : [preimage[10]];
  if (![...preimage.slice(0, 10), ...tail].every(canonicalLeaf)) throw new Error("invalid-citation-id:non-canonical-slot");
}

/** §A2.3: the eleven-slot preimage of one record. Throws on a legacy record, on one carrying no place key, and on one
 *  whose slots hold a value type the preimage does not admit. */
export function citationIdPreimage(input: CitationIdInput): CitationIdPreimage {
  const kind: unknown = input.sourceKind;
  if (typeof kind !== "string" || kind === "") throw new Error("invalid-citation-id:no-source-kind");
  const span = input.locators.textSpan;
  const tail: CitationIdTail = span
    ? ["s", span[0], span[1]]
    : typeof input.quote === "string" ? ["t", input.quote.trim().normalize("NFC")] : ["n"];
  const preimage: CitationIdPreimage = [CITATION_ID_VERSION, input.sourceSha256 ?? null, kind, ...placeSlots(input.locators), tail];
  assertCanonicalSlots(preimage);
  return preimage;
}

/** `cit-` + the first 20 hex of SHA-256 over `JSON.stringify(preimage)` (§A2.3) — literally that text, as the spec
 *  writes it, not a canonicalised form of it. For this preimage, whose leaves are strings, integers, null and arrays
 *  only, `JSON.stringify` and RFC 8785 produce the same bytes, so the two spellings cannot disagree; a null digest
 *  stays null. */
export function computeCitationId(input: CitationIdInput): string {
  return `${CITATION_ID_PREFIX}${sha256Hex(JSON.stringify(citationIdPreimage(input))).slice(0, 20)}`;
}
