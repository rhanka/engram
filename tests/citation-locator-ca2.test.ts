// CA2 (§A2.3): the versioned citation id — the eleven preimage slots, the null slots, the quote tail
// and the place-key floor. Every expected preimage below was typed by hand and hashed with sha256sum;
// none of them was produced by the module under test.
import { expect, it } from "vitest";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import { citationIdPreimage, computeCitationId, type CitationIdInput } from "../src/citation-validator/citation-id.js";
import type { CitationLocator } from "../src/citation-validator/types.js";

const D = "d".repeat(64), E = "e".repeat(64);
const tail = (input: CitationIdInput): unknown => citationIdPreimage(input)[10];
const VECTORS: readonly Readonly<{ name: string; input: CitationIdInput; preimage: string; id: string }>[] = [
  { name: "deck slide, shape and span", input: { sourceSha256: D, sourceKind: "pptx", quote: "Ignored beside a span", locators: { slide: 4, shapeId: "12", textSpan: [2, 9] } },
    preimage: `["engram.citation-id/v1","${D}","pptx",4,"12",null,null,null,null,null,["s",2,9]]`, id: "cit-715b5a78f4bfecd442fa" },
  { name: "workbook tab, cell and span", input: { sourceSha256: E, sourceKind: "xlsx", quote: "Ignored beside a span", locators: { tab: "S2", cell: "D6", textSpan: [3, 11] } },
    preimage: `["engram.citation-id/v1","${E}","xlsx",null,null,null,"S2","D6",null,null,["s",3,11]]`, id: "cit-86b2297e0b57dd3cdd47" },
  { name: "no digest, tab, range hint, padded quote", input: { sourceSha256: null, sourceKind: "xlsx", quote: "  kv name  ", locators: { tab: "S2", range: "7:7" } },
    preimage: `["engram.citation-id/v1",null,"xlsx",null,null,null,"S2",null,"7:7",null,["t","kv name"]]`, id: "cit-8dc8e941d25384e43aac" },
  { name: "null quote", input: { sourceSha256: D, sourceKind: "pptx", quote: null, locators: { slide: 4 } },
    preimage: `["engram.citation-id/v1","${D}","pptx",4,null,null,null,null,null,null,["n"]]`, id: "cit-52693b0a06c8d1a9d822" },
];

it("matchesTheHandDerivedPreimageAndIdForEveryVector", () => {
  for (const { name, input, preimage, id } of VECTORS) {
    expect(`${name}: ${JSON.stringify(citationIdPreimage(input))}`).toBe(`${name}: ${preimage}`);
    expect(`${name}: ${canonicalBytes(citationIdPreimage(input))}`).toBe(`${name}: ${preimage}`);
    expect(`${name}: ${computeCitationId(input)}`).toBe(`${name}: ${id}`);
  }
  expect(computeCitationId(VECTORS[0]!.input)).toHaveLength("cit-".length + 20);
});

it("keepsTheElevenSlotsInContractOrder", () => {
  const p = citationIdPreimage(VECTORS[0]!.input);
  expect(p).toHaveLength(11);
  expect(p.slice(0, 3)).toEqual(["engram.citation-id/v1", D, "pptx"]);
  expect(p.slice(3, 10)).toEqual([4, "12", null, null, null, null, null]);
  expect(p[10]).toEqual(["s", 2, 9]);
  const ordered = citationIdPreimage({ sourceSha256: D, sourceKind: "markdown", quote: "q", locators: { line: 12, page: 2 } });
  expect(ordered.slice(3, 10)).toEqual([null, null, 2, null, null, null, 12]);
});

it("separatesANullQuoteFromAnEmptyAndABlankQuote", () => {
  const base = { sourceSha256: D, sourceKind: "pptx" as const, locators: { slide: 4 } };
  expect(tail({ ...base, quote: "" })).toEqual(["t", ""]);
  expect(tail({ ...base, quote: "   " })).toEqual(["t", ""]);
  expect(computeCitationId({ ...base, quote: "" })).toBe("cit-8e366817baab1de36b33");
  expect(computeCitationId({ ...base, quote: "   " })).toBe("cit-8e366817baab1de36b33");
  expect(computeCitationId({ ...base, quote: null })).toBe(VECTORS[3]!.id);
  expect(computeCitationId({ ...base, quote: null })).not.toBe(computeCitationId({ ...base, quote: "" }));
});

it("givesTwoIdsForTwoPlaceKeysOfOneDocument", () => {
  const at = (locators: CitationLocator): string => computeCitationId({ sourceSha256: E, sourceKind: "xlsx", quote: "x", locators });
  expect(at({ tab: "S2", cell: "D6", textSpan: [3, 11] })).toBe("cit-86b2297e0b57dd3cdd47");
  expect(at({ tab: "S2", cell: "D7", textSpan: [3, 11] })).toBe("cit-4dccd8136b28c7127ccb");
  expect(new Set([at({ tab: "S2", cell: "D6" }), at({ tab: "S2", cell: "D7" }), at({ tab: "S3", cell: "D6" })]).size).toBe(3);
  expect(new Set([at({ tab: "S2", cell: "D6" }), at({ tab: "S2", cell: "D6", prefix: "p", suffix: "s" })]).size).toBe(1);
});

it("ignoresTheKeyOrderOfTheInput", () => {
  const ordered = { sourceSha256: D, sourceKind: "pptx" as const, quote: "Ignored beside a span", locators: { slide: 4, shapeId: "12", textSpan: [2, 9] as const, prefix: "p" } };
  const reversed = { locators: { prefix: "p", textSpan: [2, 9] as const, shapeId: "12", slide: 4 }, quote: ordered.quote, sourceKind: ordered.sourceKind, sourceSha256: ordered.sourceSha256 };
  expect(JSON.stringify(citationIdPreimage(reversed))).toBe(JSON.stringify(citationIdPreimage(ordered)));
  expect(computeCitationId(reversed)).toBe(VECTORS[0]!.id);
});

it("keepsTheVersionStringInsideThePreimage", () => {
  const p = citationIdPreimage(VECTORS[0]!.input);
  const v2 = `["engram.citation-id/v2","${D}","pptx",4,"12",null,null,null,null,null,["s",2,9]]`;
  expect(p[0]).toBe("engram.citation-id/v1");
  expect(JSON.stringify(p).replace("engram.citation-id/v1", "engram.citation-id/v2")).toBe(v2);
  expect(computeCitationId(VECTORS[0]!.input)).not.toBe("cit-bd9872062bf4d1b452f7");
});

it("normalisesTheQuoteToNfcAfterTrimming", () => {
  const at = (quote: string): string => computeCitationId({ sourceSha256: D, sourceKind: "pptx", quote, locators: { slide: 4 } });
  expect(tail({ sourceSha256: D, sourceKind: "pptx", quote: " cafe\u0301 ", locators: { slide: 4 } })).toEqual(["t", "caf\u00e9"]);
  expect(at("cafe\u0301")).toBe(at("caf\u00e9"));
  expect(at("cafe\u0301")).not.toBe(at("cafe"));
});

it("refusesARecordWhosePlaceSlotsAreAllNull", () => {
  const placeless: readonly CitationLocator[] = [{}, { bbox: [0, 0, 1, 1] }, { textSpan: [0, 4] }, { prefix: "p", jsonLd: { blockIndex: 0, start: 1, end: 2 } }];
  for (const locators of placeless) expect(() => computeCitationId({ sourceSha256: D, sourceKind: "pptx", quote: "q", locators })).toThrow(/no-place-key/);
});

it("refusesALegacyRecordThatCarriesNoSourceKind", () => {
  expect(() => computeCitationId({ sourceSha256: D, quote: "q", locators: { page: 2 } })).toThrow(/no-source-kind/);
  expect(() => computeCitationId({ sourceSha256: D, sourceKind: null, quote: "q", locators: { page: 2 } })).toThrow(/no-source-kind/);
});
