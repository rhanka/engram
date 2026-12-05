import { expect, it } from "vitest";
import { PROFILE_PIN, TEMPLATE_REF, UNVERIFIED_RULE_SHEET_PIN } from "../src/annotation-trust/profile.js";
import { REJECT_REASONS } from "../src/annotation-trust/types.js";
import { bundleDigestOf, parseBulkPayload, parseBundleManifest, parseValidationEntity } from "../src/citation-validator/schemas.js";
import type { BundleDigestPreimage } from "../src/citation-validator/types.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";

const [a, b, c] = ["a", "b", "c"].map((x) => x.repeat(64)) as [string, string, string];
const cite = { source_file: `snapshots/${b}.html`, docSha: b, modality: "html", quote: "100 Rue Synthétique", quoteSpan: [142, 161], confidence: "EXTRACTED" };
const src = { sourceId: b, sha256: b, modality: "html", displayLabel: "Document 1 (sha256:bbbbbbbb)", capturedAt: "2026-11-28T10:00:00.000Z", truncated: false, provenance: { sourceFile: `snapshots/${b}.html`, docSha: b } };
const state = { revision: 1, subjectVersion: a, aiRevision: 1, aiValidation: "unreviewed", displayedAiRevisions: [1], humanHead: null, effectiveValue: "100 Rue Synthétique", trust: "provisional", stale: false, allowedActions: ["confirm", "correct", "reject", "uncertain", "needs-elicitation"] };
const slot = { slotKey: "record[0].line1", groupKey: "record[0]", groupRole: "member", fieldName: "record", subFieldName: "line1", fieldPath: "record.line1", label: "Primary line", currentState: state, proposed: { aiRevision: 1, valueRef: { revision: 1, contentDigest: c }, value: "100 Rue Synthétique", ambiguous: false },
  citations: [{ citationId: "cit:bbbbbbbb:001", sourceId: b, sourceSha256: b, quote: "100 Rue Synthétique", locators: { prefix: "Correspondence: ", textSpan: [142, 161] }, groundingStatus: "exact", confidence: "EXTRACTED", ontologyCitation: cite }] };
const entity = { entityId: "item-synth-001", displayLabel: "Item 001 / 001", subjectVersion: a, sources: [src], slots: [slot] };
const core = { profile: { id: "generic-register", version: "1.0.0", label: "Register" }, mode: "review-proposed", partitionScope: "all", ontology: { profileId: "annotation-trust-feedback", profileVersion: "0.2.3", templateRef: TEMPLATE_REF, profilePin: PROFILE_PIN, ruleSheetPin: UNVERIFIED_RULE_SHEET_PIN, fieldSchemaPin: { id: "synthetic-field-schema", version: "1.0.0", contentDigest: c }, scopeRef: "local:citation-validator:generic-register" },
  fieldSchema: [{ name: "record", kind: "record", maxValues: 1, label: "Record", subFields: [{ name: "line1", label: "Primary line" }] }], sources: { [b]: { kind: "html", sourceId: b, sha256: b, sanitizedHtml: "<p>100 Rue Synthétique</p>", plainText: "100 Rue Synthétique", jsonLdBlocks: [] } }, entities: [entity] } as unknown as BundleDigestPreimage;
const reasons = REJECT_REASONS.map((code) => ({ code, label: code, description: `Synthetic ${code}` }));
const inline = (over: object = {}) => { const m = { schema: "engram.citation-validator.bundle/v1", createdAt: "2026-11-28T10:00:00.000Z", ...core, rejectReasons: reasons, streams: [], ...over }; return { ...m, bundleDigest: bundleDigestOf(m) }; };
const json = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

it("roundTripsAnInlineManifestWithItsRfc8785BundleDigest", () => {
  const m = inline(); expect(m.bundleDigest).toBe(digestOfPreimage(core));
  expect(bundleDigestOf({ ...m, entities: [Object.fromEntries(Object.entries(entity).reverse())] } as never)).toBe(m.bundleDigest);
  expect(parseBundleManifest(json(m))).toEqual(m); expect(parseValidationEntity(json(entity))).toEqual(entity);
});

it("roundTripsAManifestWithAnExternalBulkPayload", () => {
  const { sources, entities, streams, ...head } = inline({ streams: [{ stream: { scopeRef: "local:citation-validator:generic-register", subjectRef: "item-synth-001", slot: "record[0].line1" }, subjectVersion: a, entries: [{ revision: 1 }] }] });
  const manifest = parseBundleManifest(json({ ...head, payloadRef: { islandId: "engram-cv-payload", encoding: "gzip+base64", compressedBytes: 512, uncompressedSha256: c } }));
  const payload = { schema: "engram.citation-validator.payload/v1", bundleDigest: head.bundleDigest, sources, entities, streams }; expect(parseBulkPayload(json(payload), manifest)).toEqual(payload);
  expect(() => parseBulkPayload({ ...payload, bundleDigest: a }, manifest)).toThrow(/bundleDigest/);
  expect(() => parseBulkPayload({ ...payload, entities: [{ ...entity, displayLabel: "Item 002 / 002" }] }, manifest)).toThrow(/bundleDigest/);
  expect(() => parseBundleManifest({ ...manifest, entities })).toThrow(/payloadRef/);
});

it("enforcesSourceIdEqualsSha256OnCaptures", () => {
  expect(() => parseValidationEntity({ ...entity, sources: [{ ...src, sha256: a }] })).toThrow(/sha256/);
  expect(() => parseValidationEntity({ ...entity, sources: [{ ...src, sourceId: "corpus/casebook.pdf", sha256: "corpus/casebook.pdf" }] })).toThrow(/sha256/);
  const { sha256: _omitted, ...unhashed } = src; expect(() => parseValidationEntity({ ...entity, sources: [unhashed] })).toThrow(/unexpected or missing/);
  expect(() => parseBundleManifest(inline({ sources: { [b]: { ...(core.sources[b] as object), sourceId: a, sha256: a } } }))).toThrow(/source payload/);
  expect(() => parseBundleManifest(inline({ sources: {} }))).toThrow(/missing from bundle sources/);
});

it("rejectsUnknownKeysBadDigestsAndNonClosedRejectReasons", () => {
  expect(() => parseBundleManifest({ ...inline(), sourceUrl: "x" })).toThrow(/unexpected or missing/);
  expect(() => parseValidationEntity({ ...entity, url: "x" })).toThrow(/unexpected or missing/);
  expect(() => parseValidationEntity({ ...entity, slots: [{ ...slot, currentState: { ...state, note: "x" } }] })).toThrow(/unexpected or missing/);
  expect(() => parseBundleManifest({ ...inline(), bundleDigest: a })).toThrow(/bundleDigest/); expect(() => parseValidationEntity({ ...entity, subjectVersion: "A".repeat(64) })).toThrow(/subjectVersion/);
  expect(() => parseValidationEntity({ ...entity, slots: [{ ...slot, proposed: { ...slot.proposed, valueRef: { revision: 1, contentDigest: "c" } } }] })).toThrow(/contentDigest/);
  expect(() => parseBundleManifest(inline({ rejectReasons: [...reasons, { code: "spam", label: "Spam", description: "x" }] }))).toThrow(/rejectReason/);
  expect(() => parseBundleManifest(inline({ rejectReasons: [reasons[0], reasons[0]] }))).toThrow(/rejectReason/);
});
