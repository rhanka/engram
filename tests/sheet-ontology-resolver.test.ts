import { describe, expect, it } from "vitest";
import { ARCHIMATE_CONCEPT_NAMES, ARCHIMATE_MATRIX_CELLS, RELATION_KEY } from "../src/ontology-guardian/diagram-matrix-data.js";
import { expandMatrixEncoding, NATIVE_DIAGRAM_PROFILE_PINS } from "../src/sheet-ontology/metamodel-pins.js";
import { NODE_SHEET_CRYPTO_PORT } from "../src/sheet-ontology/node-crypto.js";
import {
  classifyMetamodelRow,
  contentPreimage,
  createMetamodelResolver,
  parseMetamodelRows,
} from "../src/sheet-ontology/metamodel-rows.js";
import type { NativeProfilePin } from "../src/sheet-ontology/types.js";
import { canonicalJsonBytes } from "../src/sheet-ontology/yaml-cell.js";
import { stringifyYamlCell } from "../src/sheet-ontology/yaml-emit.js";

// S3b2 RED: classifyMetamodelRow + createMetamodelResolver populating the §3.1
// ResolvedMetamodel carriage (§2.2 classification, invalid stubs, §2.3 candidate).

const HEX64 = "ab".repeat(32);
const CRYPTO = NODE_SHEET_CRYPTO_PORT;

function miniValue(over: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    format: "engram.sheet-metamodel/1",
    id: "mini@1",
    name: "mini",
    version: "1.0.0",
    completeness: "complete",
    contentDigest: HEX64,
    entityTypes: [],
    portTypes: [],
    relationTypes: [],
    constraints: [],
    limits: {},
    ...over,
  };
}

function sheetOf(rows: readonly (readonly [string, string, Record<string, unknown>])[]): string[][] {
  return [["metamodel", "ref", "value"], ...rows.map(([mm, ref, v]) => [mm, ref, stringifyYamlCell(v)])];
}

function miniPin(contentDigest: string, lifecycle: NativeProfilePin["lifecycle"] = "draft"): NativeProfilePin {
  return Object.freeze({
    metamodel: "mini",
    ref: "1.0.0",
    profileId: "mini@1",
    lifecycle,
    contentDigest,
    artifactDigest: HEX64,
    engramPackageVersion: "0.0.0-test",
  });
}

/** The digest `classifyMetamodelRow` must recompute: pure expansion of the native encoding. */
function nativeDigest(): string {
  return CRYPTO.sha256Hex(canonicalJsonBytes({
    completeness: "complete",
    constraints: [{ kind: "relationship-matrix", tuples: expandMatrixEncoding({ relationKey: RELATION_KEY, conceptNames: ARCHIMATE_CONCEPT_NAMES, rows: ARCHIMATE_MATRIX_CELLS }) }],
    entityTypes: [],
    limits: { maxEntities: null, maxRelations: null, maxEndpointsPerRelation: null },
    portTypes: [],
    profile: "mini@1",
    relationTypes: [],
  }));
}

function archimateCell(id = "mini@1"): Record<string, unknown> {
  return miniValue({
    id,
    entityTypes: [],
    constraints: [{ kind: "relationship-matrix", matrixEncoding: { format: "archimate-compact-v1", relationKey: RELATION_KEY, conceptNames: [...ARCHIMATE_CONCEPT_NAMES], rows: [...ARCHIMATE_MATRIX_CELLS] } }],
  });
}

function classifyOne(value: Record<string, unknown>, pins: readonly NativeProfilePin[], ref = "1.0.0") {
  const parsed = parseMetamodelRows(sheetOf([["mini", ref, value]]));
  return { parsed, classified: classifyMetamodelRow(parsed.entries[0]!, pins, CRYPTO) };
}

describe("sheet-ontology S3b2 classifyMetamodelRow (§2.2 closed table)", () => {
  it("returns native with the recomputed digest when the pin digest matches (lifecycle published)", () => {
    const dig = nativeDigest();
    expect(dig).toMatch(/^[0-9a-f]{64}$/);
    const { classified } = classifyOne(archimateCell(), [miniPin(dig, "published")]);
    expect(classified.ok).toBe(true);
    expect(classified.nativeStatus).toBe("native");
    expect(classified.digest).toBe(dig);
    expect(classified.diagnostics).toEqual([]);
  });

  it("returns native-draft (draft pin) and native-superseded (deprecated/superseded pin)", () => {
    const dig = nativeDigest();
    expect(classifyOne(archimateCell(), [miniPin(dig, "draft")]).classified.nativeStatus).toBe("native-draft");
    expect(classifyOne(archimateCell(), [miniPin(dig, "superseded")]).classified.nativeStatus).toBe("native-superseded");
    expect(classifyOne(archimateCell(), [miniPin(dig, "deprecated")]).classified.nativeStatus).toBe("native-superseded");
  });

  it("returns modified on a matched (metamodel, ref) with a diverging digest, plus a mismatch diagnostic", () => {
    const { classified } = classifyOne(archimateCell(), [miniPin(HEX64)]);
    expect(classified.ok).toBe(false);
    expect(classified.nativeStatus).toBe("modified");
    expect(classified.digest).toBe(nativeDigest());
    expect(classified.diagnostics.map((d) => d.code)).toEqual(["sheet-metamodel-digest-mismatch"]);
    const d = classified.diagnostics[0]!;
    expect(d.severity).toBe("error");
    expect(d.path).toBe("/contentDigest");
    expect(d.subjectRef).toBe("mini|1.0.0");
  });

  it("returns custom-derived when an absent pair declares a native baseRef, custom-unlinked otherwise", () => {
    const dig = nativeDigest();
    const pins = [miniPin(dig)];
    const other = parseMetamodelRows(sheetOf([["mini", "2.0.0-carb.1", miniValue({ id: "mini@2", version: "2.0.0-carb.1", contentDigest: "23f148fadd8aa34863acdd44fdfa743ef2407690e6ceaf4cc4e07963c231f20f" })]]));
    const derived = classifyMetamodelRow(other.entries[0]!, pins, CRYPTO);
    expect(derived.nativeStatus).toBe("custom-unlinked");
    expect(derived.digest).toBe("23f148fadd8aa34863acdd44fdfa743ef2407690e6ceaf4cc4e07963c231f20f");
    expect(derived.digest).not.toBe(HEX64);
    expect(derived.diagnostics).toEqual([]);
    const base = { metamodel: "mini", ref: "1.0.0", contentDigest: dig };
    const honest = miniValue({ id: "mini@2", version: "2.0.0-org.1", contentDigest: derived.digest, baseRef: base });
    const unlinked = parseMetamodelRows(sheetOf([["mini", "2.0.0-org.1", honest]]));
    const cls = classifyMetamodelRow(unlinked.entries[0]!, pins, CRYPTO);
    expect(cls.nativeStatus).toBe("custom-derived");
    expect(cls.digest).toBe(derived.digest);
    expect(cls.diagnostics).toEqual([]);
  });

  it("returns invalid without running the crypto when the row did not parse", () => {
    const parsed = parseMetamodelRows([["metamodel", "ref", "value"], ["mini", "1.0.0", "{ id: [unclosed"]]);
    expect(parsed.entries).toHaveLength(1);
    expect(parsed.entries[0]!.projection).toBeNull();
    expect(parsed.entries[0]!.value).toEqual({});
    const throwing = { sha256Hex: (): string => { throw new Error("crypto must not run on an invalid row"); } };
    const cls = classifyMetamodelRow(parsed.entries[0]!, [miniPin(HEX64)], throwing);
    expect(cls.ok).toBe(false);
    expect(cls.nativeStatus).toBe("invalid");
    expect(cls.pin).toEqual(miniPin(HEX64));
    expect(cls.diagnostics.map((d) => d.code)).toEqual(["sheet-yaml-syntax"]);
    expect(cls.diagnostics[0]!.path).toBe("/value");
  });
});

describe("sheet-ontology S3b2 createMetamodelResolver (§3.1 carriage)", () => {
  it("populates identity, recomputed digest, projection and carriage siblings", () => {
    const dig = nativeDigest();
    const sheet = sheetOf([["mini", "1.0.0", archimateCell()]]);
    const base = { metamodel: "mini", ref: "1.0.0", contentDigest: dig };
    const sheet2 = sheetOf([["mini", "1.0.0", { ...archimateCell(), baseRef: base, mapping: [{ kind: "rename", from: "a", to: "b" }],
      sheetColumns: [{ header: "owner", appliesTo: ["entity"], yamlPath: "/owner", mode: "promoted" }], docs: { summary: "s" } }]]);
    const res = createMetamodelResolver(sheet2, [miniPin(dig)], CRYPTO);
    expect(res.ok).toBe(true);
    expect(res.rows).toBe(1);
    const m = res.resolver.resolve("mini", "1.0.0")!;
    expect(m.metamodel).toBe("mini");
    expect(m.ref).toBe("1.0.0");
    expect(m.profileId).toBe("mini@1");
    expect(m.contentDigest).toBe(dig);
    expect(m.contentDigest).not.toBe(HEX64);
    expect(m.nativeStatus).toBe("native-draft");
    expect(m.pin?.contentDigest).toBe(dig);
    expect(m.projection!.profile).toBe("mini@1");
    expect(m.projection!.constraints).toHaveLength(1);
    expect((m.projection!.constraints[0] as Record<string, unknown>)["matrixEncoding"]).toBeUndefined();
    expect((m.projection!.constraints[0] as Record<string, unknown>)["tuples"]).toHaveLength(expandMatrixEncoding({ relationKey: RELATION_KEY, conceptNames: ARCHIMATE_CONCEPT_NAMES, rows: ARCHIMATE_MATRIX_CELLS }).length);
    expect(m.sheetColumns).toEqual([{ header: "owner", appliesTo: ["entity"], yamlPath: "/owner", mode: "promoted" }]);
    expect(m.mapping).toEqual([{ kind: "rename", from: "a", to: "b" }]);
    expect(m.baseRef).toEqual(base);
    expect("docs" in m).toBe(false);
    expect(res.resolver.resolve("mini", "9.9.9")).toBeNull();
    expect(res.resolver.resolve("mini", "1.0.0")).toBe(m);
    expect(createMetamodelResolver(sheet, [miniPin(dig)], CRYPTO).resolver.resolve("mini", "1.0.0")!.contentDigest).toBe(dig);
  });

  it("defaults to the native pins and the Node crypto port, and lists them unchanged", () => {
    const res = createMetamodelResolver([["metamodel", "ref", "value"]]);
    expect(res.ok).toBe(true);
    expect(res.rows).toBe(0);
    expect(res.diagnostics).toEqual([]);
    expect(res.resolver.listPins()).toEqual(NATIVE_DIAGRAM_PROFILE_PINS);
    expect(res.resolver.listPins()).toBe(NATIVE_DIAGRAM_PROFILE_PINS);
    expect(res.resolver.resolve("mini", "1.0.0")).toBeNull();
    expect(res.resolver.resolveByProfileId("generic@2")).toEqual([]);
  });

  it("resolves by profileId in (metamodel, ref) order, keeping the invalid stub in place", () => {
    const rows = sheetOf([
      ["mini", "1.0.0", miniValue({ completeness: "banana" })],
      ["mini", "2.0.0", miniValue({ id: "mini@2", version: "2.0.0", contentDigest: nativeDigest() })],
    ]);
    const res = createMetamodelResolver(rows, [miniPin(HEX64)], CRYPTO);
    expect(res.ok).toBe(false);
    expect(res.rows).toBe(2);
    expect(res.resolver.resolve("mini", "1.0.0")).toMatchObject({ profileId: "mini@1", nativeStatus: "invalid", projection: null });
    expect(res.resolver.resolveByProfileId("mini@1").map((e) => e.nativeStatus)).toEqual(["invalid"]);
    expect(res.resolver.resolveByProfileId("mini@2").map((e) => e.nativeStatus)).toEqual(["custom-unlinked"]);
    expect(res.resolver.resolveByProfileId("mini@3")).toEqual([]);
    expect(res.diagnostics.map((d) => d.code)).toContain("sheet-meta-field-invalid");
  });

  it("keeps a parser-invalid row as an invalid stub, not a skipped group", () => {
    const rows = [["metamodel", "ref", "value"], ["mini", "1.0.0", stringifyYamlCell(miniValue({ completeness: "banana" }))]];
    const res = createMetamodelResolver(rows, [miniPin(HEX64)], CRYPTO);
    expect(res.ok).toBe(false);
    expect(res.rows).toBe(1);
    const stub = res.resolver.resolve("mini", "1.0.0")!;
    expect(stub).not.toBeNull();
    expect(stub.nativeStatus).toBe("invalid");
    expect(stub.projection).toBeNull();
    expect(stub.profileId).toBe("mini@1");
    expect(stub.contentDigest).toBe(HEX64);
    expect(stub.sheetColumns).toEqual([]);
    expect(stub.mapping).toEqual([]);
    expect(stub.baseRef).toBeNull();
    expect(stub.pin).toEqual(miniPin(HEX64));
    expect(res.resolver.resolveByProfileId("mini@1").map((e) => e.nativeStatus)).toEqual(["invalid"]);
    // finding 1: the parser already published this row's diagnostic once — never twice.
    expect(res.diagnostics.map((d) => [d.code, d.path])).toEqual([["sheet-meta-field-invalid", "/completeness"]]);
  });

  it("keeps the parser invalid stub with identity, projection null and its own diagnostic", () => {
    const rows = [["metamodel", "ref", "value"], ["mini", "1.0.0", stringifyYamlCell(miniValue({ completeness: "banana" }))]];
    const res = createMetamodelResolver(rows, [], CRYPTO);
    expect(res.ok).toBe(false);
    const m = classifyMetamodelRow(parseMetamodelRows(rows).entries[0]!, [], CRYPTO);
    expect(m.nativeStatus).toBe("invalid");
    expect(parseMetamodelRows(rows).entries[0]).toMatchObject({ metamodel: "mini", ref: "1.0.0", projection: null, baseRef: null });
    expect(m.diagnostics[0]!.path).toBe("/completeness");
    const pin = miniPin(nativeDigest());
    expect(classifyMetamodelRow(parseMetamodelRows(rows).entries[0]!, [pin], CRYPTO).pin).toEqual(pin);

    expect(res.rows).toBe(1);
    expect(res.resolver.resolve("mini", "1.0.0")).toMatchObject({ nativeStatus: "invalid", projection: null });
    expect(res.diagnostics.map((d) => d.code)).toContain("sheet-meta-field-invalid");
    expect(res.diagnostics.map((d) => d.code)).not.toContain("sheet-metamodel-unresolved");
  });

  it("derives profileId by the major-extraction rule when value.id is unreadable", () => {
    const rows = [["metamodel", "ref", "value"], ["mini", "2.0.0-org.1", stringifyYamlCell(miniValue({ id: 42, version: "2.0.0-org.1" }))]];
    const res = createMetamodelResolver(rows, [], CRYPTO);
    expect(res.ok).toBe(false);
    expect(res.rows).toBe(1);
    expect(res.resolver.resolve("mini", "2.0.0-org.1")).toMatchObject({ profileId: "mini@2", nativeStatus: "invalid" });
    expect(res.diagnostics[0]!.path).toBe("/id");
    expect(res.diagnostics[0]!.subjectRef).toBe("mini|2.0.0-org.1");
  });

  it("excludes a group whose profileId is unestablishable, with a diagnostic", () => {
    const mislabelled = miniValue({ id: 42, name: "mini", version: "custom-alpha" });
    const rows = [["metamodel", "ref", "value"], ["mini", "custom-alpha", stringifyYamlCell(mislabelled)]];
    const res = createMetamodelResolver(rows, [], CRYPTO);
    expect(res.ok).toBe(false);
    expect(res.rows).toBe(0);
    expect(res.resolver.resolve("mini", "custom-alpha")).toBeNull();
    const codes = res.diagnostics.map((d) => [d.code, d.path]);
    expect(codes[0]).toEqual(["sheet-meta-field-invalid", "/id"]);
    expect(codes[codes.length - 1]).toEqual(["sheet-meta-field-invalid", "/id"]);
    expect(res.diagnostics[res.diagnostics.length - 1]!.subjectRef).toBe("mini|custom-alpha");
  });

  it("accepts custom non-numeric refs carrying an explicit <metamodel>@<int> id", () => {
    const custom = miniValue({ id: "mini@7", version: "custom-alpha" });
    custom["contentDigest"] = CRYPTO.sha256Hex(canonicalJsonBytes(contentPreimage(parseMetamodelRows(sheetOf([["mini", "custom-alpha", custom]])).entries[0]!.projection!)));
    const rows = [["metamodel", "ref", "value"], ["mini", "custom-alpha", stringifyYamlCell(custom)]];
    const res = createMetamodelResolver(rows, [], CRYPTO);
    expect(res.ok).toBe(true);
    const m = res.resolver.resolve("mini", "custom-alpha")!;
    expect(m.profileId).toBe("mini@7");
    expect(m.nativeStatus).toBe("custom-unlinked");
    expect(m.projection).not.toBeNull();
  });

  it("returns a failing resolver on tab-level refusal without throwing", () => {
    const res = createMetamodelResolver([["metamodel", "value"], ["mini", "{}"]]);
    expect(res.ok).toBe(false);
    expect(res.rows).toBe(0);
    expect(res.resolver.resolve("mini", "1.0.0")).toBeNull();
    expect(res.resolver.resolveByProfileId("mini@1")).toEqual([]);
    expect(res.resolver.listPins()).toEqual(NATIVE_DIAGRAM_PROFILE_PINS);
    expect(res.diagnostics.map((d) => d.code)).toEqual(["sheet-header-invalid"]);
  });

  it("does one entry per distinct (metamodel, ref) NUL-separated pair", () => {
    const rows = [["metamodel", "ref", "value"]];
    const ab = miniValue({ id: "ab@1", name: "ab", version: "1" });
    const a = miniValue({ id: "a@1", name: "a", version: "b1" });
    rows.push(["ab", "1", stringifyYamlCell(ab)], ["a", "b1", stringifyYamlCell(a)]);
    const res = createMetamodelResolver(rows, [], CRYPTO);
    expect(res.rows).toBe(2);
    expect(res.resolver.resolve("ab", "1")).not.toBeNull();
    expect(res.resolver.resolve("a", "b1")).not.toBeNull();
    expect(res.resolver.resolveByProfileId("ab@1")).toHaveLength(1);
    expect(res.diagnostics.filter((d) => d.code === "sheet-duplicate-key")).toEqual([]);
  });

  it("stubs a numeric-ref row whose value.id is a malformed string, deriving the profileId", () => {
    const rows = [["metamodel", "ref", "value"], ["mini", "1.0.0", stringifyYamlCell(miniValue({ id: "banana" }))]];
    const res = createMetamodelResolver(rows, [], CRYPTO);
    expect(res.ok).toBe(false);
    expect(res.rows).toBe(1);
    expect(res.resolver.resolve("mini", "1.0.0")).toMatchObject({ profileId: "mini@1", nativeStatus: "invalid", projection: null });
    expect(res.diagnostics.map((d) => [d.code, d.path])).toEqual([["sheet-meta-field-invalid", "/id"]]);
  });

  it("flags a declared digest that lies on a pin-less custom row (declared vs recomputed)", () => {
    const lying = parseMetamodelRows(sheetOf([["mini", "2.0.0-org.1", miniValue({ id: "mini@2", version: "2.0.0-org.1", baseRef: { metamodel: "mini", ref: "1.0.0", contentDigest: HEX64 } })]]));
    const cls = classifyMetamodelRow(lying.entries[0]!, [], CRYPTO);
    expect(cls.nativeStatus).toBe("custom-derived");
    expect(cls.ok).toBe(false);
    expect(cls.diagnostics.map((d) => [d.code, d.path, d.subjectRef])).toEqual([["sheet-metamodel-digest-mismatch", "/contentDigest", "mini|2.0.0-org.1"]]);
    const honest = parseMetamodelRows(sheetOf([["mini", "2.0.0-org.2", miniValue({ id: "mini@2", version: "2.0.0-org.2", contentDigest: cls.digest })]]));
    expect(classifyMetamodelRow(honest.entries[0]!, [], CRYPTO)).toMatchObject({ ok: true, nativeStatus: "custom-unlinked", diagnostics: [] });
  });

  it("carries only a 64-hex declared digest on an invalid stub, else the empty string", () => {
    const sheet = (digest: string): string[][] => [["metamodel", "ref", "value"], ["mini", "1.0.0", stringifyYamlCell(miniValue({ contentDigest: digest, completeness: "banana" }))]];
    const bad = createMetamodelResolver(sheet("zz"), [], CRYPTO).resolver.resolve("mini", "1.0.0")!;
    expect(bad).toMatchObject({ nativeStatus: "invalid", projection: null, contentDigest: "" });
    expect(parseMetamodelRows(sheet("zz")).entries[0]!.value["contentDigest"]).toBe("zz");
    expect(createMetamodelResolver(sheet(HEX64), [], CRYPTO).resolver.resolve("mini", "1.0.0")!.contentDigest).toBe(HEX64);
  });
});
