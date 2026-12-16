import { describe, expect, it } from "vitest";
import { REFSTD_RULES_PIN } from "../../src/refstd/rules.js";
import type { LayerRow, NodeRow, RelationRow, StandardRow } from "../../src/refstd/row-types.js";
import { checkReferenceStandard, issueReferenceReceipt, type RefstdCheckInput } from "../../src/refstd/check.js";

const stdRow = (o: Partial<StandardRow> = {}): StandardRow => ({
  id: "std-alpha", label: "Alpha Synthetic", kind: "external", sector: "sector-a",
  version: "1.0", source_access: "public", license_status: "open",
  evidence: "read", source_ref: "doc:alpha/std", definition: "", ...o,
});
const layerRow = (o: Partial<LayerRow> = {}): LayerRow => ({
  id: "l-info", label: "Information", standard: "std-alpha", kind: "information",
  license_ref: "lic-alpha-1", version: "1.0", source_access: "public",
  license_status: "open", evidence: "read", source_ref: "doc:alpha/l-info", definition: "", ...o,
});
const nodeRow = (o: Partial<NodeRow> = {}): NodeRow => ({
  id: "n-info", label: "Account Holder", type: "InformationClass", layer: "l-info",
  standard: "std-alpha", version: "1.0", source_access: "public", license_status: "open",
  evidence: "read", source_ref: "doc:alpha/n-info", definition: "Synthetic account party", ...o,
});
const relRow = (o: Partial<RelationRow> = {}): RelationRow => ({
  id: "r-in-info", type: "in_layer", source: "n-info", target: "l-info",
  version: "1.0", evidence: "read", source_ref: "doc:alpha/r-1", ...o,
});

function cleanFixture(patch: Partial<RefstdCheckInput> = {}): RefstdCheckInput {
  return {
    standards: [stdRow()],
    layers: [
      layerRow({ id: "l-info", kind: "information" }),
      layerRow({ id: "l-data", label: "Data", kind: "data" }),
      layerRow({ id: "l-cap", label: "Capability", kind: "capability" }),
    ],
    nodes: [
      nodeRow(),
      nodeRow({ id: "n-ent", label: "Party Record", type: "DataEntity", layer: "l-data", definition: "Entity record" }),
      nodeRow({ id: "n-attr", label: "Party Code", type: "DataAttribute", layer: "l-data", definition: "Attr code" }),
      nodeRow({ id: "n-cap", label: "Verify Party", type: "Capability", layer: "l-cap", evidence: "not-found", source_ref: "", definition: "" }),
    ],
    relations: [
      relRow({ id: "r-1", type: "in_layer", source: "n-info", target: "l-info" }),
      relRow({ id: "r-2", type: "in_layer", source: "n-ent", target: "l-data" }),
      relRow({ id: "r-3", type: "in_layer", source: "n-cap", target: "l-cap" }),
      relRow({ id: "r-4", type: "has_attribute", source: "n-ent", target: "n-attr" }),
      relRow({ id: "r-5", type: "realizes", source: "n-ent", target: "n-info" }),
      relRow({ id: "r-6", type: "associates", source: "n-ent", target: "n-ent", source_multiplicity: { raw: "1", min: 1, max: 1 } }),
    ],
    ...patch,
  };
}

const codesOf = (input: RefstdCheckInput): readonly string[] => checkReferenceStandard(input).map((d) => d.code);

describe("reference-standard@1 C1-C5 check engine (R4)", () => {
  it("returns no diagnostics and a stable receipt for a clean fixture", () => {
    const clean = cleanFixture();
    expect(checkReferenceStandard(clean)).toEqual([]);
    const receiptA = issueReferenceReceipt(clean);
    const receiptB = issueReferenceReceipt({
      standards: [...clean.standards],
      layers: [...clean.layers].reverse(),
      nodes: [...clean.nodes].reverse(),
      relations: [...clean.relations].reverse(),
    });
    expect(receiptA.ok).toBe(true);
    expect(receiptB.ok).toBe(true);
    if (receiptA.ok && receiptB.ok) {
      expect(receiptA.receipt.rulesPin).toEqual(REFSTD_RULES_PIN);
      expect(receiptA.receipt.referenceDigest).toMatch(/^[0-9a-f]{64}$/);
      expect(receiptA.receipt.referenceDigest).toBe(receiptB.receipt.referenceDigest);
    }
  });

  it("refuses C1 refstd-column-invalid for bad first-five values and foreign columns", () => {
    const base = cleanFixture();
    const badStd = cleanFixture({ nodes: [{ ...base.nodes[0]!, standard: "std-missing" }, ...base.nodes.slice(1)] });
    expect(codesOf(badStd)).toContain("refstd-column-invalid");

    const badCols = cleanFixture({
      nodes: [
        { ...base.nodes[0]!, source_access: "mirror" },
        { ...base.nodes[1]!, evidence: "guessed" },
        { ...base.nodes[2]!, version: "" },
        { ...base.nodes[3]!, notes: "smuggled prose" } as NodeRow,
      ],
    });
    expect(checkReferenceStandard(badCols).filter((d) => d.code === "refstd-column-invalid").length).toBe(4);
  });

  it("refuses C2 refstd-custody-violation for definition custody, layer width, and license_ref", () => {
    const base = cleanFixture();
    const badDefEv = cleanFixture({ nodes: [{ ...base.nodes[0]!, evidence: "snippet" }, ...base.nodes.slice(1)] });
    expect(codesOf(badDefEv)).toContain("refstd-custody-violation");

    const badInterface = cleanFixture({ nodes: [{ ...base.nodes[0]!, license_status: "interface" }, ...base.nodes.slice(1)] });
    expect(codesOf(badInterface)).toContain("refstd-custody-violation");

    const widerLayer = cleanFixture({ layers: [{ ...base.layers[0]!, license_status: "licensed" }, ...base.layers.slice(1)] });
    expect(codesOf(widerLayer)).toContain("refstd-custody-violation");

    const noLicRef = cleanFixture({ layers: [{ ...base.layers[0]!, license_ref: "" }, ...base.layers.slice(1)] });
    expect(codesOf(noLicRef)).toContain("refstd-custody-violation");
  });

  it("refuses C3 refstd-source-ref-missing unless evidence is not-found", () => {
    const base = cleanFixture();
    expect(codesOf(cleanFixture({ nodes: [{ ...base.nodes[0]!, source_ref: "" }, ...base.nodes.slice(1)] }))).toContain("refstd-source-ref-missing");
    expect(codesOf(cleanFixture({ relations: base.relations.map((r, i) => (i === 4 ? { ...r, source_ref: "  " } : r)) }))).toContain("refstd-source-ref-missing");
  });

  it("refuses C4 refstd-relation-layer-disallowed on matrix violations and cross-standard edges", () => {
    const base = cleanFixture();
    const badRealizes = cleanFixture({ relations: base.relations.map((r, i) => (i === 4 ? { ...r, source: "n-cap" } : r)) });
    expect(codesOf(badRealizes)).toContain("refstd-relation-layer-disallowed");

    const crossStd = cleanFixture({
      standards: [...base.standards, stdRow({ id: "std-beta", label: "Beta" })],
      layers: [...base.layers, layerRow({ id: "l-info-b", standard: "std-beta", kind: "information" })],
      nodes: [...base.nodes, nodeRow({ id: "n-info-b", standard: "std-beta", layer: "l-info-b" })],
      relations: [
        ...base.relations,
        relRow({ id: "r-in-b", type: "in_layer", source: "n-info-b", target: "l-info-b" }),
        relRow({ id: "r-cross", type: "specializes", source: "n-info", target: "n-info-b" }),
      ],
    });
    expect(codesOf(crossStd)).toContain("refstd-relation-layer-disallowed");
  });

  it("refuses C5 refstd-layer-membership for in_layer, layer kind, standard mismatch, and DataAttribute owner", () => {
    const base = cleanFixture();
    expect(codesOf(cleanFixture({ relations: base.relations.filter((r) => r.id !== "r-1") }))).toContain("refstd-layer-membership");
    expect(codesOf(cleanFixture({ relations: [...base.relations, relRow({ id: "r-dup-l", type: "in_layer", source: "n-info", target: "l-info" })] }))).toContain("refstd-layer-membership");
    expect(codesOf(cleanFixture({ relations: base.relations.map((r, i) => (i === 1 ? { ...r, target: "l-info" } : r)) }))).toContain("refstd-layer-membership");
    expect(codesOf(cleanFixture({ relations: base.relations.filter((r) => r.id !== "r-4") }))).toContain("refstd-layer-membership");
    const twoOwners = cleanFixture({
      nodes: [...base.nodes, nodeRow({ id: "n-ent-2", type: "DataEntity", layer: "l-data" })],
      relations: [
        ...base.relations,
        relRow({ id: "r-in-e2", type: "in_layer", source: "n-ent-2", target: "l-data" }),
        relRow({ id: "r-attr-2", type: "has_attribute", source: "n-ent-2", target: "n-attr" }),
      ],
    });
    expect(codesOf(twoOwners)).toContain("refstd-layer-membership");
  });
});
