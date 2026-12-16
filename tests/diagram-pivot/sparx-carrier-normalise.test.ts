import { expect, it } from "vitest";
import type { PivotElement, PivotRelation } from "../../src/diagram-pivot/contract-fields.js";
import type { PivotMetadataEntry, PivotMetadataFields } from "../../src/diagram-pivot/metadata-fields.js";
import { sparxRowHash } from "../../src/diagram-pivot/sparx-carrier-tags.js";
import type { SparxCarrierTags } from "../../src/diagram-pivot/sparx-carrier-tags.js";
import { forcedStereotype } from "../../src/diagram-pivot/xmi/xmi-write-helpers.js";
import {
  normaliseCarrierTags, normaliseCarrierText, normaliseEaGuid, normaliseMetadataFields,
  normaliseSparxRecord, normaliseSparxSubject, sparxExportSelfCheck,
} from "../../src/diagram-pivot/sparx-carrier-normalise.js";

const ID_A = `k1${"a".repeat(26)}`;
const ID_B = `k1${"b".repeat(26)}`;
const HASH_A = "a".repeat(64);
const element = (over: Partial<PivotElement> = {}): PivotElement => ({
  entity: "el-1", profile: "archimate@2", type: "application-component", name: "Alpha",
  attributes: {}, parts: [], ...over,
});
const relation = (over: Partial<PivotRelation> = {}): PivotRelation => ({
  relation: "cx-1", profile: "archimate@2", type: "access", name: "reads", attributes: {},
  ends: [{ role: "source", entity: "el-1" }, { role: "target", entity: "el-2" }], ...over,
});
const entry = (fields: PivotMetadataFields): PivotMetadataEntry => ({
  subject: "entity/el-1", kind: "entity", fields, provenance: {},
});
const hashNorm = (input: Parameters<typeof normaliseSparxSubject>[0], forced?: string): string | undefined => {
  const n = normaliseSparxSubject(input, forced === undefined ? undefined : { forcedStereotype: forced });
  return sparxRowHash({ kind: n.kind, engram_id: n.engram_id, record: n.record, ...(n.entry === undefined ? {} : { entry: n.entry }) });
};

it("D4.1 collapses exact doubled carrier tags, never conflicting ones", () => {
  const tags: SparxCarrierTags = {
    ids: [
      { name: "engram_id", value: ID_A, type: "string" }, { name: "engram_id", value: ID_A, type: "string" },
      { name: "engram_id", value: ID_B, type: "string" }, { name: "engram_id", value: ID_A },
    ],
    hashes: [{ name: "engram_hash", value: HASH_A }, { name: "engram_hash", value: HASH_A }],
  };
  const out = normaliseCarrierTags(tags);
  expect(out.ids).toEqual([
    { name: "engram_id", value: ID_A, type: "string" }, { name: "engram_id", value: ID_B, type: "string" },
    { name: "engram_id", value: ID_A },
  ]);
  expect(out.hashes).toEqual([{ name: "engram_hash", value: HASH_A }]);
});
it("D4.2 strips the BOM and folds CRLF and CR in carrier text only", () => {
  expect(normaliseCarrierText("\uFEFFengram-carrier/0.1 x\r\nline\rtail\n")).toBe("engram-carrier/0.1 x\nline\ntail\n");
  expect(normaliseCarrierText("a\uFEFFb  c")).toBe("a\uFEFFb  c");
});

it("D4.3 maps blank names to empty or omitted, and trims no other name", () => {
  expect(normaliseSparxRecord("element", element({ name: "   " })).name).toBe("");
  expect(normaliseSparxRecord("element", element({ name: " Alpha " })).name).toBe(" Alpha ");
  expect(normaliseSparxRecord("connector", relation({ name: "  " }))).not.toHaveProperty("name");
  expect(normaliseSparxRecord("connector", relation({ name: undefined }))).not.toHaveProperty("name");
  expect(normaliseSparxRecord("connector", relation({ name: " reads " })).name).toBe(" reads ");
  const blankEl = { kind: "element" as const, engram_id: ID_A, record: element({ name: " " }) };
  const emptyEl = { kind: "element" as const, engram_id: ID_A, record: element({ name: "" }) };
  expect(hashNorm(blankEl)).toBe(hashNorm(emptyEl));
  const blankRel = { kind: "connector" as const, engram_id: ID_B, record: relation({ name: " " }) };
  const noNameRel = { kind: "connector" as const, engram_id: ID_B, record: relation({ name: undefined }) };
  expect(hashNorm(blankRel)).toBe(hashNorm(noNameRel));
});
it("D4.4 trims only the engram values, never folding their case", () => {
  const out = normaliseCarrierTags({
    ids: [{ name: "engram_id", value: `  ${ID_A}  ` }], hashes: [{ name: "engram_hash", value: ` ${"AB".repeat(32)} ` }],
  });
  expect(out.ids[0]?.value).toBe(ID_A);
  expect(out.hashes[0]?.value).toBe("AB".repeat(32));
  const n = normaliseSparxSubject({
    kind: "element", engram_id: ` ${ID_A} `, record: element(),
    entry: entry({ alias: "  A1  ", description: [{ text: "  hi  " }], taggedValues: [{ key: "note", value: "  v  " }] }),
  });
  expect(n.engram_id).toBe(ID_A);
  expect(n.entry?.fields.alias).toBe("  A1  ");
  expect(n.entry?.fields.description).toEqual([{ text: "  hi  " }]);
  expect(n.entry?.fields.taggedValues).toEqual([{ key: "note", value: "  v  " }]);
});
it("D4.5 folds EA GUID braces and case for join keys only", () => {
  expect(normaliseEaGuid("{EAID_AB12-CD34}")).toBe("eaid_ab12-cd34");
  expect(normaliseEaGuid("EAID_AB12")).toBe("eaid_ab12");
  expect(normaliseEaGuid("{eaid_ab12}")).toBe("eaid_ab12");
  const tags = normaliseCarrierTags({ ids: [{ name: "engram_id", value: ID_A.toUpperCase() }], hashes: [] });
  expect(tags.ids[0]?.value).toBe(ID_A.toUpperCase());
});

it("D4.6 drops the writer-forced stereotype, keeping a facet one of its own", () => {
  const forced = forcedStereotype(() => undefined, element());
  expect(forced).toBe("ArchiMate_ApplicationComponent");
  expect(normaliseMetadataFields({ stereotype: forced }, forced)).toEqual({});
  expect(normaliseMetadataFields({ stereotype: "Custom" }, forced)).toEqual({ stereotype: "Custom" });
  expect(normaliseMetadataFields({ alias: "A1" }, forced)).toEqual({ alias: "A1" });
  expect(normaliseMetadataFields({ stereotype: forced })).toEqual({ stereotype: forced });
  const seen = { kind: "element" as const, engram_id: ID_A, record: element(), entry: entry({ stereotype: forced! }) };
  const sealed = { kind: "element" as const, engram_id: ID_A, record: element() };
  expect(normaliseSparxSubject(seen, { forcedStereotype: forced })).not.toHaveProperty("entry");
  expect(hashNorm(seen, forced)).toBe(hashNorm(sealed, forced));
  const withReal = { ...sealed, entry: entry({ alias: "A1", stereotype: forced! }) };
  expect(normaliseSparxSubject(withReal, { forcedStereotype: forced }).entry?.fields).toEqual({ alias: "A1" });
  expect(hashNorm(withReal, forced)).toBe(hashNorm({ ...sealed, entry: entry({ alias: "A1" }) }, forced));
});
it("D4.7 sorts each facet list in the projection order", () => {
  const fields: PivotMetadataFields = {
    description: [{ lang: "fr", text: "f" }, { text: "u" }, { lang: "en", text: "e" }, { lang: "fr", text: "f2" }],
    keywords: ["b", "a", "B"],
    taggedValues: [
      { key: "k2", value: "2" }, { key: "k1", lang: "en", value: "e" }, { key: "k1", value: "u" },
      { definitionRef: "d1", key: "zz", value: "d" },
    ],
    documents: [{ title: "B", reference: "r2" }, { title: "A", reference: "r9" }, { title: "A", reference: "r1" }],
    constraints: [{ kind: "requirement", text: "b" }, { kind: "constraint", text: "z" }, { kind: "constraint", text: "a" }],
  };
  const out = normaliseMetadataFields(fields)!;
  expect(out.description).toEqual([{ text: "u" }, { lang: "en", text: "e" }, { lang: "fr", text: "f" }, { lang: "fr", text: "f2" }]);
  expect(out.keywords).toEqual(["B", "a", "b"]);
  expect(out.taggedValues?.map((t) => t.value)).toEqual(["d", "u", "e", "2"]);
  expect(out.documents).toEqual([
    { title: "A", reference: "r1" }, { title: "A", reference: "r9" }, { title: "B", reference: "r2" },
  ]);
  expect(out.constraints).toEqual([
    { kind: "constraint", text: "a" }, { kind: "constraint", text: "z" }, { kind: "requirement", text: "b" },
  ]);
  const shuffled = { kind: "element" as const, engram_id: ID_A, record: element(), entry: entry(fields) };
  const ordered = { kind: "element" as const, engram_id: ID_A, record: element(), entry: entry(out) };
  expect(hashNorm(shuffled)).toBe(hashNorm(ordered));
});

it("leaves an unlisted quirk as a mismatch", () => {
  const a = { kind: "element" as const, engram_id: ID_A, record: element(), entry: entry({ description: [{ text: "note" }] }) };
  const b = { kind: "element" as const, engram_id: ID_A, record: element(), entry: entry({ description: [{ text: "note " }] }) };
  expect(hashNorm(a)).not.toBe(hashNorm(b));
  expect(normaliseSparxRecord("element", element({ name: "alpha" })).name).toBe("alpha");
});

it("does not collapse a doubled user tag", () => {
  const fields: PivotMetadataFields = { taggedValues: [{ key: "note", value: "x" }, { key: "note", value: "x" }] };
  expect(normaliseMetadataFields(fields)?.taggedValues).toEqual(fields.taggedValues);
  const one = { kind: "element" as const, engram_id: ID_A, record: element(), entry: entry({ taggedValues: [{ key: "note", value: "x" }] }) };
  const two = { kind: "element" as const, engram_id: ID_A, record: element(), entry: entry(fields) };
  expect(hashNorm(two)).not.toBe(hashNorm(one));
});

it("does not unescape a real doubled apostrophe in a note", () => {
  const doubled = { kind: "element" as const, engram_id: ID_A, record: element(), entry: entry({ description: [{ text: "l''atelier" }] }) };
  const single = { kind: "element" as const, engram_id: ID_A, record: element(), entry: entry({ description: [{ text: "l'atelier" }] }) };
  expect(normaliseSparxSubject(doubled).entry?.fields.description).toEqual([{ text: "l''atelier" }]);
  expect(hashNorm(doubled)).not.toBe(hashNorm(single));
});

it("exposes the export self-check as a signature only", () => {
  expect(typeof sparxExportSelfCheck).toBe("function");
  expect(() => sparxExportSelfCheck({ bytes: new Uint8Array(), envelope: undefined as never })).toThrow();
});
