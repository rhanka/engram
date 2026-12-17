// CA5 (§A0.2 "Capture unchanged", §A2.3 wording): the record rule on a citation set — one record at a time, the same
// diagnostics plus the record index, with no entity to wrap and no capture to fake — and the preimage guard that keeps
// the id text canonical without moving a single CA2 vector.
import { expect, it } from "vitest";
import { citationIdPreimage, type CitationIdInput } from "../src/citation-validator/citation-id.js";
import { parseCitationSet, type CitationSetCollection } from "../src/citation-validator/index.js";
import { parseValidationEntity } from "../src/citation-validator/schemas.js";
import type { CitationLocator } from "../src/citation-validator/types.js";

const [a, b] = ["a", "b"].map((x) => x.repeat(64)) as [string, string];
const RENDER = "c".repeat(64), BOX = [0.25, 0.1, 0.75, 0.9], EMU = [457200, 274320, 1371600, 1828800];
const src = { sourceId: b, sha256: b, modality: "plain-text", displayLabel: "Document b" };
const state = { revision: 1, subjectVersion: a, aiRevision: null, aiValidation: null, displayedAiRevisions: [], humanHead: null, effectiveValue: null, trust: "provisional", stale: false, allowedActions: ["confirm"] };
const wire = (over: object = {}) => ({ source_file: "sources/deck.pptx", docSha: b, quote: "Synthetic quote", quoteSpan: [0, 15], source_location: "slide 3 · shape 7", ...over });
const entity = (cite: object) => ({ entityId: "e-005", displayLabel: "E 005", subjectVersion: a, sources: [src],
  slots: [{ slotKey: "s5", groupKey: null, fieldName: "field", subFieldName: null, fieldPath: "field", label: "Field", proposed: null, citations: [cite], currentState: state }] });
const grounded = (over: object = {}) => ({ citationId: "cit-501", sourceId: b, sourceSha256: b, quote: "Synthetic quote", locators: {}, groundingStatus: "exact", ontologyCitation: wire(), ...over });
const loose = (over: object = {}) => ({ citationId: "cit-502", sourceId: null, sourceSha256: null, quote: "Synthetic quote", locators: {}, groundingStatus: "unverified", ontologyCitation: null, ...over });
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
/** An acceptance shows the record byte for byte; a refusal shows the one diagnostic the record rule produced. */
const viaSet = (record: object, ids: readonly string[] = [b]): string => {
  try { return `accepted ${JSON.stringify(parseCitationSet(json([record]), ids))}`; } catch (e) { return `refused ${(e as Error).message}`; }
};
const viaEntity = (record: object): string => {
  try { return `accepted ${JSON.stringify(parseValidationEntity(json(entity(record))).slots[0]!.citations)}`; } catch (e) { return `refused ${(e as Error).message}`; }
};
/** The wrapper reports the record diagnostic alone; the set reports it under the index of the record it refuses. */
const withoutIndex = (outcome: string): string => outcome.replace(/citation-validator: citations\[\d+\]: /, "citation-validator: ");
/** What the stopping door says about one record on its own — the diagnostic collect mode must report for it. */
const ruleMessage = (record: object): string => { try { parseCitationSet(json([record]), [b]); return "accepted"; } catch (e) { return withoutIndex((e as Error).message); } };
const D = "d".repeat(64);

/** The CA1–CA4 fixtures, each a record the rule decides on its own: the parity corpus of this lot. */
const RECORDS: readonly Readonly<{ name: string; record: object }>[] = [
  { name: "legacy exact", record: grounded({ locators: { page: 2, bbox: BOX, section: "Summary", paragraphId: "p-7", sourceLocation: "page 2", prefix: "before ", suffix: " after", textSpan: [0, 15] } }) },
  { name: "legacy jsonld", record: grounded({ groundingStatus: "jsonld", locators: { jsonLd: { blockIndex: 0, start: 4, end: 20 } } }) },
  { name: "legacy missing-snapshot", record: loose({ groundingStatus: "missing-snapshot" }) },
  { name: "legacy paired with modality", record: grounded({ ontologyCitation: wire({ modality: "plain-text" }) }) },
  { name: "pptx grounded", record: grounded({ sourceKind: "pptx", locators: { slide: 3, shapeId: "7" } }) },
  { name: "pptx partial", record: grounded({ groundingStatus: "partial", sourceKind: "pptx", locators: { slide: 3, shapeId: "7" } }) },
  { name: "pptx with render keys", record: grounded({ sourceKind: "pptx", locators: { slide: 3, shapeId: "7", cell: "R2C1", bbox: BOX, renderRef: RENDER, nativeBbox: EMU } }) },
  { name: "xlsx grounded", record: grounded({ sourceKind: "xlsx", locators: { tab: "S1", cell: "B2", bbox: BOX, renderRef: RENDER } }) },
  { name: "xlsx place hint", record: loose({ sourceKind: "xlsx", locators: { tab: "S1", range: "5:5" } }) },
  { name: "markdown grounded", record: grounded({ sourceKind: "markdown", locators: { line: 12 } }) },
  { name: "pptx missing shapeId", record: grounded({ sourceKind: "pptx", locators: { slide: 3 } }) },
  { name: "xlsx cell and range", record: grounded({ sourceKind: "xlsx", locators: { tab: "S1", cell: "B2", range: "A1:B2" } }) },
  { name: "unverified with textSpan", record: loose({ sourceKind: "pptx", locators: { slide: 3, textSpan: [0, 15] } }) },
  { name: "jsonld on a document row", record: grounded({ sourceKind: "pptx", groundingStatus: "jsonld", locators: { slide: 3, shapeId: "7" } }) },
  { name: "renderRef without a box", record: grounded({ sourceKind: "pptx", locators: { slide: 3, shapeId: "7", renderRef: RENDER } }) },
  { name: "xlsx box without a renderRef", record: grounded({ sourceKind: "xlsx", locators: { tab: "S1", cell: "B2", bbox: BOX } }) },
  { name: "nativeBbox on a workbook", record: grounded({ sourceKind: "xlsx", locators: { tab: "S1", cell: "B2", nativeBbox: EMU } }) },
  { name: "a kind with no unit extraction", record: grounded({ sourceKind: "pdf", locators: { slide: 3 } }) },
  { name: "a legacy place key on a document row", record: grounded({ locators: { page: 1, slide: 3 } }) },
];

it("decidesEveryFixtureAsTheEntityWrapperDoes", () => {
  for (const { name, record } of RECORDS) expect(`${name}: ${withoutIndex(viaSet(record))}`).toBe(`${name}: ${viaEntity(record)}`);
  // Both doors refuse as often as they accept: a corpus that only ever accepted would prove nothing about parity.
  const refused = RECORDS.filter(({ record }) => viaSet(record).startsWith("refused")).length;
  expect(refused).toBeGreaterThanOrEqual(6);
  expect(RECORDS.length - refused).toBeGreaterThanOrEqual(6);
});

it("refusesASourceDigestThatTheSetDoesNotAdmit", () => {
  const record = grounded();
  expect(parseCitationSet(json([record]), [b])).toEqual(json([record]));
  expect(() => parseCitationSet(json([record]), [a])).toThrow(/citation source malformed/);
  expect(() => parseCitationSet(json([record]), [])).toThrow(/citation source malformed/);
  const sourceless = loose();
  expect(parseCitationSet(json([sourceless]), [])).toEqual(json([sourceless]));
});

it("namesTheRecordIndexInItsDiagnostics", () => {
  const documents = [grounded(), loose({ groundingStatus: "missing-snapshot" }), grounded({ sourceKind: "pptx", locators: { slide: 3 } })];
  expect(() => parseCitationSet(json(documents), [b])).toThrow(/^citation-validator: citations\[2\]: citation locators miss the required place key "shapeId" for sourceKind pptx$/);
  const legacy = [grounded(), loose(), grounded({ locators: { line: 12 } })];
  expect(() => parseCitationSet(json(legacy), [b])).toThrow(/^citation-validator: citations\[2\]: locators has an unexpected or missing property$/);
  expect(() => parseCitationSet({}, [b])).toThrow(/citation set must be an array/);
  expect(parseCitationSet(json([grounded(), loose()]), [b]).map((r) => r.citationId)).toEqual(["cit-501", "cit-502"]);
});

/** A consumer counting refusals by reason over a whole set asks for every one, not the first one. */
it("collectsEveryRefusalUnderItsOwnIndex", () => {
  const [good, sourceless, noShape, cellRange] = [grounded(), loose({ groundingStatus: "missing-snapshot" }), grounded({ sourceKind: "pptx", locators: { slide: 3 } }), grounded({ sourceKind: "xlsx", locators: { tab: "S1", cell: "B2", range: "A1:B2" } })];
  const out: CitationSetCollection = parseCitationSet(json([good, sourceless, noShape, cellRange]), [b], { collect: true });
  // Both refused records are reported, each under the index it holds in the set — not renumbered by the refusals before it.
  expect(out.refusals).toEqual([{ index: 2, message: ruleMessage(noShape) }, { index: 3, message: ruleMessage(cellRange) }]);
  // The message is the rule's own diagnostic, spelled exactly as the stopping door spells it minus the index marker.
  expect(out.refusals[0]!.message).toBe('citation-validator: citation locators miss the required place key "shapeId" for sourceKind pptx');
  // The admitted records are the records themselves, untouched and still in set order.
  expect(out.admitted).toEqual(json([good, sourceless]));
  expect(parseCitationSet(json([grounded()]), [a], { collect: true }).refusals).toEqual([{ index: 0, message: "citation-validator: citation source malformed" }]);
});

it("keepsTheDefaultModeStoppingAtTheFirstRefusal", () => {
  const [good, sourceless, noShape, cellRange] = [grounded(), loose(), grounded({ sourceKind: "pptx", locators: { slide: 3 } }), grounded({ sourceKind: "xlsx", locators: { tab: "S1", cell: "B2", range: "A1:B2" } })];
  const walk = (set: readonly object[], options?: Readonly<{ collect?: false }>): string => { try { return JSON.stringify(parseCitationSet(json(set), [b], options)); } catch (e) { return (e as Error).message; } };
  expect(walk([good, sourceless])).toBe(JSON.stringify(json([good, sourceless])));
  expect(walk([good, sourceless], { collect: false })).toBe(walk([good, sourceless]));
  // Two records are refused, but the stopping door still reports the first one alone, under its index, and never the second.
  expect(walk([good, sourceless, noShape, cellRange])).toBe('citation-validator: citations[2]: citation locators miss the required place key "shapeId" for sourceKind pptx');
  expect(walk([good, sourceless, noShape, cellRange], { collect: false })).toBe(walk([good, sourceless, noShape, cellRange]));
});

it("keepsEveryOtherValueTypeOutOfThePreimage", () => {
  const at = (locators: CitationLocator, sourceSha256: unknown = D): unknown => citationIdPreimage({ sourceSha256, sourceKind: "pptx", quote: "q", locators } as CitationIdInput);
  // A float, a NaN or an infinity writes JSON text §A2.3 does not declare — and `NaN` writes the `null` of a record with
  // no slide at all, so it would collide with that record's citation id.
  for (const locators of [{ slide: 4.5 }, { slide: Number.NaN }, { line: Number.POSITIVE_INFINITY }, { slide: 4, textSpan: [2, 9.5] as unknown as CitationLocator["textSpan"] }]) {
    expect(() => at(locators)).toThrow(/non-canonical-slot/);
  }
  // Nor does an object, an array or a boolean stand in for a string or an integer leaf.
  for (const locators of [{ slide: { at: 4 } as unknown as number }, { slide: ["4"] as unknown as number }, { slide: 4, shapeId: false as unknown as string }]) {
    expect(() => at(locators)).toThrow(/non-canonical-slot/);
  }
  for (const sourceSha256 of [{ hex: D }, [D], true]) expect(() => at({ slide: 4 }, sourceSha256)).toThrow(/non-canonical-slot/);
  // The guard keeps the admitted space exactly: a null quote still writes the `null` slot a digestless record owns.
  expect(citationIdPreimage({ sourceSha256: D, sourceKind: "pptx", quote: null, locators: { slide: 4 } })[3]).toBe(4);
});
