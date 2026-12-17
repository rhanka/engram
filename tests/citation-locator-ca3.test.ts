// CA3 (§A3, §A4): the render reference and the native box — the digest arm, the governed box,
// the render-key rows, and the fact that neither key can reach the citation id.
import { expect, it } from "vitest";
import { citationIdPreimage, computeCitationId } from "../src/citation-validator/citation-id.js";
import { parseValidationEntity } from "../src/citation-validator/schemas.js";
import type { CitationLocator } from "../src/citation-validator/types.js";

const [a, b] = ["a", "b"].map((x) => x.repeat(64)) as [string, string];
const RENDER = "c".repeat(64), BOX = [0.25, 0.1, 0.75, 0.9] as const, EMU = [457200, 274320, 1371600, 1828800] as const;
const src = { sourceId: b, sha256: b, modality: "plain-text", displayLabel: "Document b" };
const state = { revision: 1, subjectVersion: a, aiRevision: null, aiValidation: null, displayedAiRevisions: [], humanHead: null, effectiveValue: null, trust: "provisional", stale: false, allowedActions: ["confirm"] };
const wire = { source_file: "sources/deck.pptx", docSha: b, quote: "Synthetic quote", quoteSpan: [0, 15], source_location: "slide 3 · shape 7" };
const entity = (cite: object) => ({ entityId: "e-001", displayLabel: "E 001", subjectVersion: a, sources: [src],
  slots: [{ slotKey: "s1", groupKey: null, fieldName: "field", subFieldName: null, fieldPath: "field", label: "Field", proposed: null, citations: [cite], currentState: state }] });
const grounded = (over: object = {}) => ({ citationId: "cit-003", sourceId: b, sourceSha256: b, quote: "Synthetic quote", locators: {}, groundingStatus: "exact", ontologyCitation: wire, ...over });
const loose = (over: object = {}) => ({ citationId: "cit-004", sourceId: null, sourceSha256: null, quote: "Synthetic quote", locators: {}, groundingStatus: "unverified", ontologyCitation: null, ...over });
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const parse = (cite: object): object => parseValidationEntity(json(entity(cite)));
const refuse = (cite: object, reason: RegExp): void => { expect(() => parse(cite)).toThrow(reason); };
const deck = (locators: object) => grounded({ sourceKind: "pptx", locators: { slide: 3, shapeId: "7", ...locators } });
const sheet = (locators: object) => grounded({ sourceKind: "xlsx", locators: { tab: "S1", cell: "B2", ...locators } });

it("keepsALegacyBoxValidWhateverItsRenderOrOrder", () => {
  for (const locators of [{ page: 2, bbox: BOX }, { page: 2, bbox: [0.4, 0.1, 0.2, 0.3] }, { page: 2, bbox: [0, 0, 1, 1] }]) {
    const legacy = grounded({ locators });
    expect(JSON.stringify(parse(legacy))).toBe(JSON.stringify(json(entity(legacy))));
  }
  for (const locators of [{ page: 2, bbox: BOX, renderRef: RENDER }, { page: 2, nativeBbox: EMU }, { page: 2, renderRef: RENDER }]) {
    refuse(grounded({ locators }), /unexpected or missing/);
  }
});

it("acceptsARenderRefOnBothRowsAndAWorkbookBoxOnlyBesideOne", () => {
  for (const cite of [deck({ bbox: BOX, renderRef: RENDER }), sheet({ bbox: BOX, renderRef: RENDER })]) {
    expect(parse(cite)).toEqual(json(entity(cite)));
  }
  refuse(sheet({ bbox: BOX }), /xlsx bbox without a renderRef/);
  // A slide box needs no render digest: the slide is the frame its own place key already names.
  expect(parse(deck({ bbox: BOX }))).toEqual(json(entity(deck({ bbox: BOX }))));
});

it("refusesTheDigestFormCarryingItsAlgorithmLabel", () => {
  for (const renderRef of [`sha256:${RENDER}`, RENDER.toUpperCase(), RENDER.slice(1), `${RENDER}0`, "", `${RENDER.slice(0, 32)}-${RENDER.slice(32)}`]) {
    refuse(deck({ bbox: BOX, renderRef }), /locators.renderRef malformed/);
  }
});

for (const [kind, row] of [["xlsx", sheet], ["pptx", deck]] as const) {
  it.each([
    { coordinate: "x0", bbox: [-0.01, 0, 1, 1] },
    { coordinate: "y0", bbox: [0, -0.01, 1, 1] },
    { coordinate: "x1", bbox: [0, 0, 1.01, 1] },
    { coordinate: "y1", bbox: [0, 0, 1, 1.01] },
  ])(`refuses ${kind} render boxes with $coordinate outside [0, 1]`, ({ bbox }) => {
    refuse(row({ bbox, renderRef: RENDER }), /^citation-validator: locators\.bbox malformed$/);
  });

  it(`accepts ${kind} boxes spanning the full render`, () => {
    const cite = row({ bbox: [0, 0, 1, 1], renderRef: RENDER });
    expect(parse(cite)).toEqual(json(entity(cite)));
  });
}

it("refusesABoxThatCrossesAnAxisOfItsRender", () => {
  for (const bbox of [[0.4, 0.1, 0.2, 0.3], [0.1, 0.4, 0.3, 0.2], [1, 0, 0, 1]]) {
    refuse(sheet({ bbox, renderRef: RENDER }), /unordered bbox/);
    refuse(deck({ bbox, renderRef: RENDER }), /unordered bbox/);
  }
  const flat = deck({ bbox: [0.5, 0.5, 0.5, 0.5], renderRef: RENDER });
  expect(parse(flat)).toEqual(json(entity(flat)));
});

it("refusesARenderRefWithoutABox", () => {
  for (const cite of [deck({ renderRef: RENDER }), sheet({ renderRef: RENDER }), deck({ nativeBbox: EMU, renderRef: RENDER })]) {
    refuse(cite, /renderRef without a bbox/);
  }
});

it("refusesARenderKeyOnANonGroundedRecord", () => {
  for (const locators of [{ bbox: BOX, renderRef: RENDER }, { nativeBbox: EMU }, { renderRef: RENDER }]) {
    refuse(loose({ sourceKind: "pptx", locators: { slide: 3, ...locators } }), /on a "unverified" record/);
  }
});

it("refusesTheRenderKeysOffTheRowsThatAdmitThem", () => {
  const ok = deck({ nativeBbox: EMU });
  expect(parse(ok)).toEqual(json(entity(ok)));
  refuse(sheet({ nativeBbox: EMU }), /"nativeBbox".*forbidden for sourceKind xlsx/);
  refuse(grounded({ sourceKind: "markdown", locators: { line: 4, nativeBbox: EMU } }), /"nativeBbox".*forbidden for sourceKind markdown/);
  refuse(grounded({ sourceKind: "plain-text", locators: { line: 4, renderRef: RENDER } }), /"renderRef".*forbidden for sourceKind plain-text/);
  refuse(grounded({ locators: { page: 1, nativeBbox: EMU } }), /unexpected or missing/);
});

it("refusesANativeBoxThatIsNotFourOrderedIntegers", () => {
  for (const nativeBbox of [[0, 0, 914400], [0, 0, 914400, 457200.5], [914400, 0, 0, 457200], [0, 457200, 914400, 0], ["0", "0", "9", "9"]]) {
    refuse(deck({ nativeBbox }), /locators.nativeBbox malformed/);
  }
});

it("keepsBothRenderKeysOutOfTheCitationId", () => {
  const at = (locators: CitationLocator): string => computeCitationId({ sourceSha256: b, sourceKind: "pptx", quote: "kv name", locators });
  const bare = at({ slide: 3, shapeId: "7", bbox: BOX });
  expect(at({ slide: 3, shapeId: "7", bbox: BOX, renderRef: RENDER })).toBe(bare);
  expect(at({ slide: 3, shapeId: "7", bbox: BOX, nativeBbox: EMU })).toBe(bare);
  expect(at({ slide: 3, shapeId: "7", bbox: BOX, renderRef: RENDER, nativeBbox: EMU })).toBe(bare);
  expect(at({ slide: 3, shapeId: "7", bbox: BOX, nativeBbox: [1, 2, 3, 4] })).toBe(at({ slide: 3, shapeId: "7", bbox: BOX, nativeBbox: [9, 8, 7, 6] }));
  const preimage = citationIdPreimage({ sourceSha256: b, sourceKind: "pptx", quote: "kv name", locators: { slide: 3, shapeId: "7", bbox: BOX, renderRef: RENDER, nativeBbox: EMU } });
  expect(preimage).toHaveLength(11);
  expect(JSON.stringify(preimage)).toBe(JSON.stringify(citationIdPreimage({ sourceSha256: b, sourceKind: "pptx", quote: "kv name", locators: { slide: 3, shapeId: "7" } })));
});
