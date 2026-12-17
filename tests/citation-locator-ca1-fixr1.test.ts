// CA1 fix r1 (§A1a, §A2.1–§A2.2): the per-kind cell form, the render keys kept off non-grounded records (CA3 re-admits
// them beside the digest that governs them, §A3), the §A1a derivation through `validateCitedSourceRef` and the corpus
// enumeration, and one isolated case per table rule still untested.
import { expect, it } from "vitest";
import { parseValidationEntity } from "../src/citation-validator/schemas.js";
import { validateCitedSourceRef } from "../src/cited-source-refs.js";
import { checkNativeRecords } from "../src/corpus/fragment-typed.js";

const [a, b] = ["a", "b"].map((x) => x.repeat(64)) as [string, string];
const src = { sourceId: b, sha256: b, modality: "plain-text", displayLabel: "Document b" };
const state = { revision: 1, subjectVersion: a, aiRevision: null, aiValidation: null, displayedAiRevisions: [], humanHead: null, effectiveValue: null, trust: "provisional", stale: false, allowedActions: ["confirm"] };
const wire = () => ({ source_file: "sources/deck.pptx", docSha: b, quote: "Synthetic quote", quoteSpan: [0, 15], source_location: "slide 3 · shape 7" });
const entity = (cite: object) => ({ entityId: "e-001", displayLabel: "E 001", subjectVersion: a, sources: [src],
  slots: [{ slotKey: "s1", groupKey: null, fieldName: "field", subFieldName: null, fieldPath: "field", label: "Field", proposed: null, citations: [cite], currentState: state }] });
const grounded = (over: object = {}) => ({ citationId: "cit-001", sourceId: b, sourceSha256: b, quote: "Synthetic quote", locators: {}, groundingStatus: "exact", ontologyCitation: wire(), ...over });
const loose = (over: object = {}) => ({ citationId: "cit-002", sourceId: null, sourceSha256: null, quote: "Synthetic quote", locators: {}, groundingStatus: "unverified", ontologyCitation: null, ...over });
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const parse = (cite: object): object => parseValidationEntity(json(entity(cite)));
const refuse = (cite: object, reason: RegExp): void => { expect(() => parse(cite)).toThrow(reason); };
const BOX = [0.1, 0.2, 0.3, 0.4], PPTX = { slide: 3, shapeId: "7" }, XLSX = { tab: "S1", cell: "B2" };
/** The corpus refusal text, or null when the node citation is admitted. */
const corpus = (modality: string): string | null => {
  try { checkNativeRecords([{ citations: [{ source_file: "sources/sheet.xlsx", modality }] }], [], {}, (code, detail): never => { throw new Error(`${code}: ${detail}`); }); return null; } catch (e) { return (e as Error).message; }
};

it("derivesXlsxFromAnXlsOrAnXlsxLocatorAndAnchorsItBySectionOrParagraph", () => {
  for (const rawRef of ["sources/sheet.xls", "sources/sheet.xlsx", "sources/sheet.XLSX?rev=2"]) {
    expect(validateCitedSourceRef({ rawRef, section: "Tab 1", excerpt: "Synthetic cell text" })).toEqual({ ok: true, errors: [] });
    expect(validateCitedSourceRef({ rawRef, paragraph_id: "B2", citation: "Synthetic cell text" }).ok).toBe(true);
    expect(validateCitedSourceRef({ rawRef, excerpt: "Synthetic cell text" }).errors).toContain("missing anchor: expected section or paragraph_id for non-page modalities");
  }
});

it("admitsXlsxAsACorpusCitationModalityAndRefusesAnUnknownOne", () => {
  expect(corpus("xlsx")).toBeNull();
  expect(corpus("numbers")).toMatch(/invalid node citations/);
});

it("refusesACellOfTheOtherKindsForm", () => {
  refuse(grounded({ sourceKind: "pptx", locators: { ...PPTX, cell: "B2" } }), /not the pptx cell form/);
  refuse(grounded({ sourceKind: "pptx", locators: { ...PPTX, cell: "AA10" } }), /not the pptx cell form/);
  refuse(grounded({ sourceKind: "xlsx", locators: { tab: "S1", cell: "R2C1" } }), /not the xlsx cell form/);
  refuse(loose({ sourceKind: "xlsx", locators: { tab: "S1", cell: "R2C1" } }), /not the xlsx cell form/);
});

it("admitsEachKindsOwnCellForm", () => {
  for (const cite of [grounded({ sourceKind: "pptx", locators: { ...PPTX, cell: "R2C1" } }), grounded({ sourceKind: "xlsx", locators: XLSX })])
    expect(parse(cite)).toEqual(json(entity(cite)));
});

it("refusesAPlaceKeyThatBreaksItsOwnGrammar", () => {
  const cases: readonly [string, object][] = [["pptx", { slide: 0, shapeId: "7" }], ["pptx", { slide: 3, shapeId: "01" }],
    ["pptx", { slide: 3, shapeId: 7 }], ["pptx", { slide: 3, shapeId: "7", cell: "R2C0" }], ["pptx", { slide: 3, shapeId: "7", cell: "R0C1" }],
    ["pptx", { slide: 3, shapeId: "7", cell: "r2c1" }], ["pptx", { slide: 3, shapeId: "7", cell: "A1:B2" }],
    ["xlsx", { tab: "S1", cell: "b2" }], ["xlsx", { tab: "S1", cell: "B" }], ["xlsx", { tab: "S1", cell: "B02" }],
    ["xlsx", { tab: "S1", range: "B2" }], ["xlsx", { tab: "S1", range: "0:5" }], ["xlsx", { tab: "S1", range: "B2:C0" }],
    ["xlsx", { tab: "", cell: "B2" }], ["xlsx", { tab: "S".repeat(32), cell: "B2" }], ["xlsx", { tab: "S:1", cell: "B2" }],
    ["xlsx", { tab: "'S1", cell: "B2" }], ["xlsx", { tab: "S1'", cell: "B2" }], ["markdown", { line: 0 }]];
  for (const [kind, locators] of cases) refuse(grounded({ sourceKind: kind, locators: locators }), /malformed|cell form/);
});

it("admitsShapeIdZeroAndAFullLengthTabName", () => {
  for (const locators of [{ slide: 3, shapeId: "0" }, { slide: 3, shapeId: "70" }, { slide: 3, shapeId: "7", cell: "R12C3" }]) {
    const cite = grounded({ sourceKind: "pptx", locators });
    expect(parse(cite)).toEqual(json(entity(cite)));
  }
  const cite = grounded({ sourceKind: "xlsx", locators: { tab: "S".repeat(31), cell: "AA10" } });
  expect(parse(cite)).toEqual(json(entity(cite)));
});

it("keepsEveryRenderKeyOffANonGroundedSourceKindRecord", () => {
  // CA3 re-admits `bbox`, `renderRef` and `nativeBbox` on the rows that name them; a grounded slide box and its governed
  // pairs are pinned in citation-locator-ca3.test.ts. What CA1 fix r1 fixes here is the ban off grounded records.
  refuse(loose({ sourceKind: "pptx", locators: { slide: 3, bbox: BOX } }), /bbox/);
  refuse(loose({ sourceKind: "xlsx", locators: { tab: "S1", range: "5:5", bbox: BOX } }), /bbox/);
  refuse(loose({ sourceKind: "pptx", groundingStatus: "missing-snapshot", locators: { slide: 3, bbox: BOX } }), /bbox/);
});

it("refusesTheLegacyPageKeyOnEveryDocumentKind", () => {
  for (const [kind, locators] of [["pptx", { ...PPTX, page: 3 }], ["xlsx", { ...XLSX, page: 3 }], ["markdown", { line: 12, page: 3 }]] as const)
    refuse(grounded({ sourceKind: kind, locators }), new RegExp(`"page".*forbidden for sourceKind ${kind}`));
});

it("enforcesTheRequiredPlaceKeysOnEveryGroundedStatus", () => {
  for (const groundingStatus of ["exact", "normalized", "elided"]) {
    const cite = grounded({ sourceKind: "pptx", groundingStatus, locators: PPTX });
    expect(parse(cite)).toEqual(json(entity(cite)));
    refuse(grounded({ sourceKind: "pptx", groundingStatus, locators: { slide: 3 } }), /required place key "shapeId"/);
    refuse(grounded({ sourceKind: "xlsx", groundingStatus, locators: { cell: "B2" } }), /required place key "tab"/);
  }
});

it("refusesTextKeysOnAMissingSnapshotRecord", () => {
  for (const extra of [{ textSpan: [0, 15] }, { prefix: "before " }, { suffix: " after" }])
    refuse(loose({ sourceKind: "pptx", groundingStatus: "missing-snapshot", locators: { slide: 3, ...extra } }), /missing-snapshot/);
});
