// CA1 (§A0, §A1, §A2.1–A2.2): the document-citation record — `sourceKind`, the new place keys and the closed row table.
import { expect, it } from "vitest";
import { parseValidationEntity } from "../src/citation-validator/schemas.js";

const [a, b] = ["a", "b"].map((x) => x.repeat(64)) as [string, string];
const src = { sourceId: b, sha256: b, modality: "plain-text", displayLabel: "Document b" };
const state = { revision: 1, subjectVersion: a, aiRevision: null, aiValidation: null, displayedAiRevisions: [], humanHead: null, effectiveValue: null, trust: "provisional", stale: false, allowedActions: ["confirm"] };
const wire = (over: object = {}) => ({ source_file: "sources/deck.pptx", docSha: b, quote: "Synthetic quote", quoteSpan: [0, 15], source_location: "slide 3 · shape 7", ...over });
const entity = (cite: object, sources: readonly object[] = [src]) => ({ entityId: "e-001", displayLabel: "E 001", subjectVersion: a, sources,
  slots: [{ slotKey: "s1", groupKey: null, fieldName: "field", subFieldName: null, fieldPath: "field", label: "Field", proposed: null, citations: [cite], currentState: state }] });
const grounded = (over: object = {}) => ({ citationId: "cit-001", sourceId: b, sourceSha256: b, quote: "Synthetic quote", locators: {}, groundingStatus: "exact", ontologyCitation: wire(), ...over });
const loose = (over: object = {}) => ({ citationId: "cit-002", sourceId: null, sourceSha256: null, quote: "Synthetic quote", locators: {}, groundingStatus: "unverified", ontologyCitation: null, ...over });
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const parse = (cite: object, sources?: readonly object[]): object => parseValidationEntity(json(entity(cite, sources)));
const refuse = (cite: object, reason: RegExp): void => { expect(() => parse(cite)).toThrow(reason); };

const ROWS = [
  { kind: "pptx", place: { slide: 3, shapeId: "7" }, required: ["slide", "shapeId"], foreign: { tab: "S1" } },
  { kind: "xlsx", place: { tab: "S1", cell: "B2" }, required: ["tab", "cell"], foreign: { slide: 3 } },
  { kind: "markdown", place: { line: 12 }, required: ["line"], foreign: { tab: "S1" } },
  { kind: "plain-text", place: { line: 12 }, required: ["line"], foreign: { range: "5:5" } },
  { kind: "csv", place: { line: 12 }, required: ["line"], foreign: { cell: "B2" } },
] as const;

it("keepsEveryLegacyRecordValidByteForByte", () => {
  const legacy = grounded({ locators: { page: 2, bbox: [0.1, 0.2, 0.3, 0.4], section: "Summary", paragraphId: "p-7", sourceLocation: "page 2", prefix: "before ", suffix: " after", textSpan: [0, 15] } });
  expect(JSON.stringify(parse(legacy))).toBe(JSON.stringify(json(entity(legacy))));
  const jsonLd = grounded({ groundingStatus: "jsonld", locators: { jsonLd: { blockIndex: 0, start: 4, end: 20 } } });
  expect(parse(jsonLd)).toEqual(json(entity(jsonLd)));
  expect(parse(loose({ groundingStatus: "missing-snapshot" }))).toEqual(json(entity(loose({ groundingStatus: "missing-snapshot" }))));
  const paired = grounded({ ontologyCitation: wire({ modality: "plain-text" }) });
  expect(JSON.stringify(parse(paired))).toBe(JSON.stringify(json(entity(paired))));
});

it("refusesTheNewPlaceKeysOnALegacyRecord", () => {
  for (const locators of [{ page: 1, slide: 3 }, { section: "Summary", tab: "S1" }, { line: 12 }]) refuse(grounded({ locators }), /unexpected or missing/);
});

for (const row of ROWS) {
  it(`acceptsAGrounded${row.kind}RecordThatCarriesItsRequiredPlaceKeys`, () => {
    const cite = grounded({ sourceKind: row.kind, locators: row.place });
    expect(parse(cite)).toEqual(json(entity(cite)));
  });
  it(`refusesA${row.kind}RecordMissingARequiredPlaceKey`, () => {
    for (const key of row.required) {
      const kept = Object.entries(row.place).filter(([k]) => k !== key);
      refuse(grounded({ sourceKind: row.kind, locators: Object.fromEntries(kept) }), new RegExp(`place key "${key}"`));
    }
  });
  it(`refusesA${row.kind}RecordCarryingAForeignPlaceKey`, () => {
    refuse(grounded({ sourceKind: row.kind, locators: { ...row.place, ...row.foreign } }), /forbidden for sourceKind/);
  });
}

it("refusesAnXlsxRecordCarryingBothCellAndRange", () => {
  refuse(grounded({ sourceKind: "xlsx", locators: { tab: "S1", cell: "B2", range: "A1:B2" } }), /more than one of cell, range/);
});

it("refusesARangeOnAGroundedRecord", () => {
  refuse(grounded({ sourceKind: "xlsx", locators: { tab: "S1", range: "5:5" } }), /range/);
  refuse(grounded({ sourceKind: "xlsx", locators: { tab: "S1", cell: "B2", range: "A1:B2" } }), /range/);
});

it("acceptsAPlaceHintRangeOnAnUnverifiedRecord", () => {
  for (const locators of [{ tab: "S1", range: "5:5" }, { tab: "S1" }, { range: "A1:B2" }]) {
    expect(parse(loose({ sourceKind: "xlsx", locators }))).toEqual(json(entity(loose({ sourceKind: "xlsx", locators }))));
  }
});

it("acceptsTheOptionalCellOnAPptxRecord", () => {
  const cite = grounded({ sourceKind: "pptx", locators: { slide: 3, shapeId: "7", cell: "R2C1" } });
  expect(parse(cite)).toEqual(json(entity(cite)));
});

it("refusesASourceKindRecordCarryingNoPlaceKey", () => {
  for (const kind of ["pptx", "xlsx", "markdown"]) refuse(loose({ sourceKind: kind, locators: {} }), /place key/);
});

it("refusesTheKindsWithNoUnitExtraction", () => {
  for (const kind of ["pdf", "image", "docx", "web"]) refuse(grounded({ sourceKind: kind, locators: { slide: 3 } }), /sourceKind ".*" is refused/);
});

it("refusesACaptureWhoseModalityIsADocumentKind", () => {
  for (const modality of ["pptx", "xlsx"]) {
    expect(() => parse(grounded({ sourceKind: modality, locators: ROWS[0].place }), [{ ...src, modality }])).toThrow(/malformed/);
  }
});

it("refusesAPairedCitationCarryingModalityBesideSourceKind", () => {
  refuse(grounded({ sourceKind: "pptx", locators: { slide: 3, shapeId: "7" }, ontologyCitation: wire({ modality: "plain-text" }) }), /modality/);
});

it("refusesTheTextLocatorRulesThatHoldOnlyForGroundedRecords", () => {
  refuse(loose({ sourceKind: "pptx", locators: { slide: 3, textSpan: [0, 15] } }), /textSpan/);
  refuse(loose({ sourceKind: "pptx", locators: { slide: 3, prefix: "before " } }), /prefix/);
  refuse(grounded({ sourceKind: "pptx", locators: { slide: 3, shapeId: "7", prefix: "before " } }), /textSpan/);
  refuse(grounded({ sourceKind: "pptx", groundingStatus: "jsonld", locators: { slide: 3, shapeId: "7" } }), /jsonld/);
  refuse(grounded({ sourceKind: "markdown", locators: { line: 12, bbox: [0, 0, 1, 1] } }), /bbox/);
});
