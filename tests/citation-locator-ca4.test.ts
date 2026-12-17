// CA4 (§A5.2): the `partial` status and the total precedence as one pure function — every step in order, the half-share
// edge on both sides, the two capture-only steps a document row never takes, and the legacy statuses unchanged.
// CA4 fix r1 (§A0.3, §A2.2): step 3 ranked over step 4 on a quote that holds both, one precedence behind `groundQuote`
// too (with step 5 left off a legacy capture), and `partial` admitted by the record rule as §A2.2 counts it grounded.
import { expect, it } from "vitest";
import { groundPrecedence } from "../src/citation-validator/grounding-precedence.js";
import { carriesSource, groundQuote } from "../src/citation-validator/resolve.js";
import { parseValidationEntity } from "../src/citation-validator/schemas.js";

const UNIT = "Quarterly figure: 41 units shipped from the north depot.", TALK = "The lab reported R&D results.";
const COST = "Cost &amp; margin notes", SHORT = "alpha beta gamma", ROOT = "alpha beta", BLOCK = '{"note": "north units depot"}';
const [a, b] = ["a", "b"].map((x) => x.repeat(64)) as [string, string];
const row = (over: object = {}) => ({ quote: null, unitText: UNIT, snapshot: true, ...over });
const status = (over: object = {}): string => groundPrecedence(row(over)).groundingStatus;
/** An independent restatement of §A5.2's context rule: at most 24 code units each side, omitted when empty. */
const hint = (groundingStatus: string, text: string, start: number, end: number) => ({ groundingStatus, locators: {
  ...(start > 0 ? { prefix: text.slice(Math.max(0, start - 24), start) } : {}), ...(end < text.length ? { suffix: text.slice(end, end + 24) } : {}), textSpan: [start, end] } });
const STATE = { revision: 1, subjectVersion: a, aiRevision: null, aiValidation: null, displayedAiRevisions: [], humanHead: null, effectiveValue: null, trust: "provisional", stale: false, allowedActions: ["confirm"] };
const SOURCE = { sourceId: b, sha256: b, modality: "plain-text", displayLabel: "Document b" };
const record = (over: object = {}) => ({ citationId: "cit-401", sourceId: null, sourceSha256: null, quote: "Synthetic passage", locators: {}, groundingStatus: "unverified", ontologyCitation: null, ...over });
const bundle = (cite: object) => ({ entityId: "e-004", displayLabel: "E 004", subjectVersion: a, sources: [SOURCE],
  slots: [{ slotKey: "s4", groupKey: null, fieldName: "field", subFieldName: null, fieldPath: "field", label: "Field", proposed: null, citations: [cite], currentState: STATE }] });
const round = (cite: object): object => parseValidationEntity(JSON.parse(JSON.stringify(bundle(cite))));

it("followsTheTotalOrderFromTheSnapshotDown", () => {
  // No snapshot: the first step holds even though the quote is an exact substring, and no text test runs.
  expect(groundPrecedence(row({ snapshot: false, quote: "41 units shipped" }))).toEqual({ groundingStatus: "missing-snapshot", locators: {} });
  expect(groundPrecedence(row({ quote: "41 units shipped" }))).toEqual(hint("exact", UNIT, 18, 34));
  expect(groundPrecedence(row({ quote: "41\u00A0units" }))).toEqual(hint("normalized", UNIT, 18, 26));
  expect(groundPrecedence(row({ quote: "Quarterly figure…north depot" }))).toEqual(hint("elided", UNIT, 0, 16));
  expect(groundPrecedence(row({ quote: "north depot tail" }))).toEqual({ groundingStatus: "partial", locators: {} });
  expect(groundPrecedence(row({ quote: "gamma delta" }))).toEqual({ groundingStatus: "unverified", locators: {} });
});

it("ranksTheStepsThatCouldBothHold", () => {
  expect(status({ quote: "north depot" })).toBe("exact");                                         // 1 over 2 and 5
  expect(status({ quote: "north  depot", jsonLdBlocks: [UNIT] })).toBe("normalized");             // 2 over 3
  expect(groundPrecedence(row({ quote: "north units depot", unitText: "depot north units", jsonLdBlocks: ['{"a": 1}', BLOCK] })))
    .toEqual({ groundingStatus: "jsonld", locators: { jsonLd: { blockIndex: 1, start: 10, end: 27 } } });  // 3 over 5
  // 3 over 4: the quote elides the unit text and also sits verbatim in a block, so steps 3 and 4 both hold.
  expect(groundPrecedence(row({ quote: "Quarterly figure…north depot", jsonLdBlocks: ['{"note": "Quarterly figure…north depot"}'] })))
    .toEqual({ groundingStatus: "jsonld", locators: { jsonLd: { blockIndex: 0, start: 10, end: 38 } } });
  expect(status({ quote: "Quarterly figure ... north depot" })).toBe("elided");                    // 4 over 5
  expect(status({ quote: "Quarterly figure…absent tail" })).toBe("partial");                        // 4 falls through
});

it("sharesAtLeastHalfOfTheDistinctQuoteTokens", () => {
  const share = (quote: string, unitText = SHORT): string => status({ quote, unitText });
  expect(share("alpha delta")).toBe("partial");                      // 1 of 2: the edge itself counts
  expect(share("alpha delta epsilon")).toBe("unverified");           // 1 of 3: just below
  expect(share("alpha beta delta epsilon")).toBe("partial");         // 2 of 4: the edge again
  expect(share("alpha beta delta epsilon zeta")).toBe("unverified"); // 2 of 5: just below
  expect(share("alpha delta delta delta", ROOT)).toBe("partial");    // distinct tokens, not occurrences
  expect(share("go up", "go on")).toBe("partial");                   // two code units is a token
  expect(share("a b c", ROOT)).toBe("unverified");                   // one-character words only: no token at all
  expect(groundPrecedence(row({ quote: "alpha delta", unitText: SHORT })).locators).toEqual({});
});

it("neverDecodesAnEntityReferenceOnADocumentRow", () => {
  expect(status({ quote: "R&amp;D results", unitText: TALK })).toBe("partial");     // not the decoded needle
  expect(status({ quote: "Cost & margin", unitText: COST })).toBe("partial");       // the unit text is left alone too
  expect(groundPrecedence(row({ quote: "R&amp;D results", unitText: TALK, decodeEntities: true }))).toEqual(hint("normalized", TALK, 17, 28));
});

it("fallsToUnverifiedWithNoQuoteOrNoUnit", () => {
  for (const over of [{ quote: null }, { quote: "" }, { quote: "   " }, { quote: "41 units shipped", unitText: null }]) {
    expect(groundPrecedence(row(over))).toEqual({ groundingStatus: "unverified", locators: {} });
  }
});

it("reproducesEveryLegacyCaptureStatus", () => {
  const CASES: readonly (readonly [string, string, string, string[]])[] = [
    ["exact", UNIT, "41 units shipped", []], ["normalized", UNIT, "41\u00A0units", []], ["normalized", TALK, "R&amp;D results", []],
    ["jsonld", "Body only.", "north depot", ['{"note": "north depot"}']], ["jsonld", "Body only.", "north  depot", ['{"note": "north depot"}']],
    ["elided", UNIT, "Quarterly figure…north depot", []], ["unverified", "Heading only.", "absent words here", []],
  ];
  for (const [expected, text, quote, blocks] of CASES) {
    const capture = groundQuote({ plainText: text, jsonLdBlocks: blocks }, quote);
    expect(capture.groundingStatus).toBe(expected);
    // The capture is the one caller that takes the decoded needle and the blocks, and the one that leaves step 5 off:
    // the same status and the same locators, through the one precedence.
    expect(groundPrecedence({ quote, unitText: text, snapshot: true, jsonLdBlocks: blocks, decodeEntities: true, partial: false })).toEqual(capture);
  }
});

it("keepsTheFifthStepOffTheLegacyCapture", () => {
  // §A2.2 gives `partial` to a record carrying a `sourceKind`; a legacy capture keeps today's six statuses, so the same
  // half-share quote is `partial` on a document row and `unverified` through `groundQuote`.
  expect(status({ quote: "alpha delta", unitText: SHORT })).toBe("partial");
  expect(groundQuote({ plainText: SHORT, jsonLdBlocks: [] }, "alpha delta")).toEqual({ groundingStatus: "unverified", locators: {} });
});

it("carriesNoSourceOnAPartialStatus", () => {
  // §A0.3: `partial`, `unverified` and `missing-snapshot` have `sourceId`, `sourceSha256` and `ontologyCitation` null.
  for (const groundingStatus of ["partial", "unverified", "missing-snapshot"] as const) expect(carriesSource(groundingStatus)).toBe(false);
  for (const groundingStatus of ["exact", "normalized", "jsonld", "elided"] as const) expect(carriesSource(groundingStatus)).toBe(true);
});

it("roundTripsAPartialRecordOfADocumentKind", () => {
  // §A2.2 counts `partial` as grounded, so its row requires the place keys of the kind and admits no place hint; §A0.3
  // leaves it sourceless, so the record below names no source and no ontology citation.
  const partial = record({ groundingStatus: "partial", sourceKind: "pptx", locators: { slide: 3, shapeId: "7" } });
  expect(JSON.stringify(round(partial))).toBe(JSON.stringify(bundle(partial)));
  expect(() => round({ ...partial, locators: { slide: 3 } })).toThrow(/required place key/);
  expect(() => round(record({ groundingStatus: "partial", sourceKind: "xlsx", locators: { tab: "S1", range: "5:5" } }))).toThrow(/range/);
});

it("keepsTheTextKeysOffAPartialRecord", () => {
  // §A2.2: `textSpan` is present only for `exact`, `normalized` and `elided`; `partial` is grounded, carries none, and
  // §A5.2 gives it no span to name.
  const partial = record({ groundingStatus: "partial", sourceKind: "pptx", locators: { slide: 3, shapeId: "7" } });
  expect(() => round({ ...partial, locators: { slide: 3, shapeId: "7", textSpan: [0, 5] } })).toThrow(/textSpan/);
});

it("keepsEveryLegacyStatusOnItsRecordArm", () => {
  const evidence = { sourceId: b, sourceSha256: b, ontologyCitation: { source_file: "sources/notes.txt", docSha: b } };
  const CASES = [["exact", evidence], ["normalized", evidence], ["elided", evidence],
    ["jsonld", { ...evidence, locators: { jsonLd: { blockIndex: 0, start: 4, end: 20 } } }], ["unverified", {}], ["missing-snapshot", {}]] as const;
  for (const [groundingStatus, extra] of CASES) {
    const cite = record({ groundingStatus, ...extra });
    expect(JSON.stringify(round(cite))).toBe(JSON.stringify(bundle(cite)));
  }
});
