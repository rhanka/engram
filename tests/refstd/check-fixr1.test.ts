import { describe, expect, it } from "vitest";
import { REFSTD_RULES_PIN } from "../../src/refstd/rules.js";
import type { LayerRow, NodeRow, RelationRow, StandardRow } from "../../src/refstd/row-types.js";
import { checkReferenceStandard, issueReferenceReceipt, type RefstdCheckInput } from "../../src/refstd/check.js";

const stdRow = (o: Partial<StandardRow> = {}): StandardRow => ({ id: "std-alpha", label: "Alpha", kind: "external", sector: "sector-a", version: "1.0", source_access: "public", license_status: "open", evidence: "read", source_ref: "doc:std", definition: "", ...o });
const layerRow = (o: Partial<LayerRow> = {}): LayerRow => ({ id: "l-info", label: "Info", standard: "std-alpha", kind: "information", license_ref: "lic-1", version: "1.0", source_access: "public", license_status: "open", evidence: "read", source_ref: "doc:l-info", definition: "", ...o });
const nodeRow = (o: Partial<NodeRow> = {}): NodeRow => ({ id: "n-info", label: "Item", type: "InformationClass", layer: "l-info", standard: "std-alpha", version: "1.0", source_access: "public", license_status: "open", evidence: "read", source_ref: "doc:n-info", definition: "Item def", ...o });
const relRow = (o: Partial<RelationRow> = {}): RelationRow => ({ id: "r-1", type: "in_layer", source: "n-info", target: "l-info", version: "1.0", evidence: "read", source_ref: "doc:r-1", ...o });

function cleanFixture(patch: Partial<RefstdCheckInput> = {}): RefstdCheckInput {
  return {
    standards: [stdRow()],
    layers: [layerRow(), layerRow({ id: "l-data", label: "Data", kind: "data" }), layerRow({ id: "l-cap", label: "Capability", kind: "capability" })],
    nodes: [
      nodeRow(), nodeRow({ id: "n-ent", type: "DataEntity", layer: "l-data", definition: "Entity def" }),
      nodeRow({ id: "n-attr", type: "DataAttribute", layer: "l-data", definition: "Attr def" }), nodeRow({ id: "n-cap", type: "Capability", layer: "l-cap", evidence: "not-found", source_ref: "", definition: "" }),
    ],
    relations: [
      relRow({ id: "r-1", source: "n-info", target: "l-info" }), relRow({ id: "r-2", source: "n-ent", target: "l-data" }), relRow({ id: "r-3", source: "n-cap", target: "l-cap" }),
      relRow({ id: "r-4", type: "has_attribute", source: "n-ent", target: "n-attr" }), relRow({ id: "r-5", type: "realizes", source: "n-ent", target: "n-info" }), relRow({ id: "r-6", type: "associates", source: "n-ent", target: "n-ent", source_multiplicity: { raw: "1", min: 1, max: 1 } }),
    ],
    ...patch,
  };
}

const codesOf = (i: RefstdCheckInput): readonly string[] => checkReferenceStandard(i).map((d) => d.code);
const tuplesOf = (i: RefstdCheckInput): readonly (readonly string[])[] => checkReferenceStandard(i).map((d) => [d.code, d.subjectRef, d.path ?? ""]);

describe("R4 fixr1 regressions", () => {
  it("BLOCKING1 rejects dangling has_attribute, has_layer, and in_layer endpoints", () => {
    const base = cleanFixture();
    const danglingAttr = cleanFixture({ relations: [...base.relations, relRow({ id: "r-dangle-a", type: "has_attribute", source: "n-ent", target: "n-missing" })] });
    expect(codesOf(danglingAttr)).toEqual(["refstd-input-invalid"]);
    expect(issueReferenceReceipt(danglingAttr).ok).toBe(false);
    const danglingLayer = cleanFixture({ relations: [...base.relations, relRow({ id: "r-dangle-l", type: "has_layer", source: "std-alpha", target: "l-missing" })] });
    expect(codesOf(danglingLayer)).toEqual(["refstd-input-invalid"]);
    const danglingIn = cleanFixture({ relations: base.relations.map((r, i) => (i === 0 ? { ...r, target: "l-missing" } : r)) });
    expect(codesOf(danglingIn)).toEqual(["refstd-input-invalid", "refstd-layer-membership"]);
  });

  it("BLOCKING2 closes a throwing label getter in check and receipt without throwing", () => {
    const evil = nodeRow();
    let reads = 0;
    Object.defineProperty(evil, "label", { enumerable: true, get() { reads += 1; throw new Error("boom-label"); } });
    const input = cleanFixture({ nodes: cleanFixture().nodes.map((n, i) => (i === 0 ? evil : n)) });
    expect(() => checkReferenceStandard(input)).not.toThrow();
    expect(codesOf(input)).toEqual(["refstd-input-invalid"]);
    const receipt = issueReferenceReceipt(input);
    expect(receipt.ok).toBe(false);
    if (!receipt.ok) expect(receipt.diagnostics.map((d) => d.code)).toEqual(["refstd-input-invalid"]);
    expect(reads).toBe(0);
  });

  it("BLOCKING2 closes unhashable label values at the receipt boundary", () => {
    const input = cleanFixture({ nodes: cleanFixture().nodes.map((n, i) => (i === 0 ? { ...n, label: 10n as unknown as string } : n)) });
    expect(codesOf(input)).toEqual([]);
    const receipt = issueReferenceReceipt(input);
    expect(receipt.ok).toBe(false);
    if (!receipt.ok) expect(receipt.diagnostics[0]?.code).toBe("refstd-input-invalid");
  });

  it("hostile symbol, non-enumerable, inherited, and array extras refuse closed", () => {
    const base = cleanFixture();
    const withSymbol = { ...base.nodes[0]!, [Symbol("extra")]: "x" } as unknown as NodeRow;
    expect(codesOf(cleanFixture({ nodes: [withSymbol, ...base.nodes.slice(1)] }))).toEqual(["refstd-input-invalid"]);
    const hidden = nodeRow();
    Object.defineProperty(hidden, "notes", { value: "x", enumerable: false });
    expect(codesOf(cleanFixture({ nodes: [hidden, ...base.nodes.slice(1)] }))).toEqual(["refstd-input-invalid"]);
    const inherited = Object.assign(Object.create(nodeRow()) as NodeRow, { id: "n-info" });
    const inheritedInput = cleanFixture({ nodes: [inherited, ...base.nodes.slice(1)] });
    expect(codesOf(inheritedInput)).toContain("refstd-column-invalid");
    expect(issueReferenceReceipt(inheritedInput).ok).toBe(false);
    const topSymbol = { ...cleanFixture(), [Symbol("top")]: 1 } as unknown as RefstdCheckInput;
    expect(codesOf(topSymbol)).toEqual(["refstd-input-invalid"]);
    const arrSym = cleanFixture();
    (arrSym.standards as unknown as Record<symbol, unknown>)[Symbol("a")] = 1;
    expect(codesOf(arrSym)).toEqual(["refstd-input-invalid"]);
  });

  it("receipts return detached copies", () => {
    const receipt = issueReferenceReceipt(cleanFixture());
    expect(receipt.ok).toBe(true);
    if (receipt.ok) {
      expect(receipt.receipt.rulesPin).not.toBe(REFSTD_RULES_PIN);
      expect(receipt.receipt.rulesPin).toEqual(REFSTD_RULES_PIN);
      (receipt.receipt.rulesPin as { id: string }).id = "tampered";
      const again = issueReferenceReceipt(cleanFixture());
      if (again.ok) expect(again.receipt.rulesPin.id).toBe(REFSTD_RULES_PIN.id);
    }
  });

  it("MAJOR1 C1-C5 isolated fixtures each yield exactly one code", () => {
    const base = cleanFixture();
    const cases: readonly (readonly [RefstdCheckInput, string, string])[] = [
      [cleanFixture({ nodes: base.nodes.map((n, i) => (i === 0 ? { ...n, source_access: "mirror" } : n)) }), "refstd-column-invalid", "/nodes/0/source_access"],
      [cleanFixture({ nodes: base.nodes.map((n, i) => (i === 0 ? { ...n, evidence: "snippet" } : n)) }), "refstd-custody-violation", "/nodes/0/definition"],
      [cleanFixture({ nodes: base.nodes.map((n, i) => (i === 0 ? { ...n, source_ref: "" } : n)) }), "refstd-source-ref-missing", "/nodes/0/source_ref"],
      [cleanFixture({ relations: base.relations.map((r, i) => (i === 4 ? { ...r, source: "n-cap" } : r)) }), "refstd-relation-layer-disallowed", "/relations/4"],
      [cleanFixture({ relations: base.relations.filter((r) => r.id !== "r-1") }), "refstd-layer-membership", "/nodes/0"],
    ];
    for (const [input, code, path] of cases) {
      expect(codesOf(input)).toEqual([code]);
      expect(checkReferenceStandard(input)[0]?.path).toBe(path);
    }
  });

  it("MAJOR2 wrong-layer sub-violations isolate kind compatibility and declared agreement", () => {
    const base = cleanFixture();
    const kindOnly = cleanFixture({
      nodes: base.nodes.map((n, i) => (i === 1 || i === 2 ? { ...n, layer: "l-info" } : n)),
      relations: base.relations.map((r, i) => (i === 1 ? { ...r, target: "l-info" } : r)),
    });
    expect(codesOf(kindOnly)).toEqual(["refstd-layer-membership"]);
    expect(checkReferenceStandard(kindOnly)[0]?.path).toBe("/nodes/1");
    const declaredOnly = cleanFixture({ nodes: base.nodes.map((n, i) => (i === 1 ? { ...n, layer: "l-info" } : n)) });
    expect(codesOf(declaredOnly)).toEqual(["refstd-layer-membership"]);
    expect(checkReferenceStandard(declaredOnly)[0]?.path).toBe("/nodes/1/layer");
  });

  it("MAJOR3 diagnostic ordering is the independently specified sorted sequence on repeated runs", () => {
    const base = cleanFixture();
    const unordered = cleanFixture({
      standards: [stdRow({ kind: "bogus-kind" })],
      layers: base.layers.map((l, i) => (i === 1 ? { ...l, license_status: "bogus-status" } : l)),
      nodes: base.nodes.map((n, i) => (i === 0 ? { ...n, source_ref: "" } : i === 3 ? { ...n, evidence: "snippet", source_ref: "doc:n-cap", definition: "Capability def" } : n)),
      relations: base.relations.filter((r) => r.id !== "r-3").map((r) => (r.id === "r-5" ? { ...r, source: "n-cap" } : r)),
    });
    expect(tuplesOf(unordered)).toEqual([
      ["refstd-column-invalid", "l-data", "/layers/1/license_status"],
      ["refstd-column-invalid", "std-alpha", "/standards/0/kind"],
      ["refstd-custody-violation", "n-cap", "/nodes/3/definition"],
      ["refstd-layer-membership", "n-cap", "/nodes/3"],
      ["refstd-relation-layer-disallowed", "r-5", "/relations/3"],
      ["refstd-source-ref-missing", "n-info", "/nodes/0/source_ref"],
    ]);
    expect(tuplesOf(unordered)).toEqual(tuplesOf(unordered));
    expect(issueReferenceReceipt(unordered)).toEqual(issueReferenceReceipt(unordered));
  });

  it("MAJOR3 duplicate-id early return is exact and deterministic", () => {
    const dupInput: RefstdCheckInput = {
      standards: [stdRow()],
      layers: [layerRow({ id: "shared" })],
      nodes: [nodeRow({ id: "shared", source_ref: "" }), nodeRow({ id: "n-other", source_ref: "" })],
      relations: [],
    };
    expect(tuplesOf(dupInput)).toEqual([["refstd-input-invalid", "shared", "/registry/3/id"]]);
    expect(tuplesOf(dupInput)).toEqual(tuplesOf(dupInput));
    const emptyInput: RefstdCheckInput = { standards: [stdRow()], layers: [layerRow()], nodes: [nodeRow({ id: "" })], relations: [] };
    expect(tuplesOf(emptyInput)).toEqual([["refstd-input-invalid", "registry[3]", "/registry/3/id"]]);
  });

  it("MAJOR4 invalid nonempty layer license_status yields exactly one finding", () => {
    const base = cleanFixture();
    const input = cleanFixture({ layers: base.layers.map((l, i) => (i === 0 ? { ...l, license_status: "bogus-status" } : l)) });
    const diags = checkReferenceStandard(input);
    expect(diags.map((d) => d.code)).toEqual(["refstd-column-invalid"]);
    expect(diags[0]?.path).toBe("/layers/0/license_status");
  });
});
