import { describe, expect, it } from "vitest";
import { REFSTD_RULES_PIN } from "../../src/refstd/rules.js";
import type { LayerRow, NodeRow, RelationRow, StandardRow } from "../../src/refstd/row-types.js";
import { checkReferenceStandard, checkReferenceStandardCsv, issueReferenceReceipt, type RefstdCheckInput } from "../../src/refstd/check.js";

const stdRow = (o: Partial<StandardRow> = {}): StandardRow => ({
  id: "std-alpha", label: "Alpha Synthetic", kind: "external", sector: "sector-a",
  version: "1.0", source_access: "public", license_status: "open",
  evidence: "read", source_ref: "doc:alpha/std", definition: "", ...o,
});
const layerRow = (o: Partial<LayerRow> = {}): LayerRow => ({
  id: "l-data", label: "Data", standard: "std-alpha", kind: "data",
  license_ref: "lic-alpha-1", version: "1.0", source_access: "public",
  license_status: "open", evidence: "read", source_ref: "doc:alpha/l-data", definition: "", ...o,
});
const nodeRow = (o: Partial<NodeRow> = {}): NodeRow => ({
  id: "n-ent", label: "Party Record", type: "DataEntity", layer: "l-data",
  standard: "std-alpha", version: "1.0", source_access: "public", license_status: "open",
  evidence: "read", source_ref: "doc:alpha/n-ent", definition: "Entity record", ...o,
});
const relRow = (o: Partial<RelationRow> = {}): RelationRow => ({
  id: "r-1", type: "in_layer", source: "n-ent", target: "l-data",
  version: "1.0", evidence: "read", source_ref: "doc:alpha/r-1", ...o,
});

describe("reference-standard@1 custody, CSV, and closed-result invariants (R4)", () => {
  it("forbids DataAttribute, has_attribute, multiplicity, and out-of-slice edges under unverified", () => {
    const input: RefstdCheckInput = {
      standards: [stdRow()],
      layers: [layerRow({ license_status: "unverified", license_ref: "" })],
      nodes: [
        nodeRow({ license_status: "unverified", definition: "" }),
        nodeRow({ id: "n-attr", type: "DataAttribute", license_status: "unverified", definition: "" }),
      ],
      relations: [
        relRow(),
        relRow({ id: "r-attr", type: "has_attribute", source: "n-ent", target: "n-attr" }),
        relRow({ id: "r-assoc", type: "associates", source: "n-ent", target: "n-ent", source_multiplicity: { raw: "1", min: 1, max: 1 } }),
      ],
      sliceNodeIds: ["n-ent"],
    };
    const diags = checkReferenceStandard(input);
    expect(diags.some((d) => d.code === "refstd-custody-violation" && d.nodeId === "n-attr")).toBe(true);
    expect(diags.filter((d) => d.code === "refstd-custody-violation").length).toBeGreaterThanOrEqual(5);
  });

  it("refuses cross-standard in_layer and duplicate (standard, kind) layers via C5", () => {
    const input: RefstdCheckInput = {
      standards: [stdRow(), stdRow({ id: "std-beta", label: "Beta" })],
      layers: [layerRow(), layerRow({ id: "l-data-dup", standard: "std-alpha", kind: "data" }), layerRow({ id: "l-data-b", standard: "std-beta" })],
      nodes: [nodeRow({ standard: "std-alpha", layer: "l-data-b" })],
      relations: [relRow({ target: "l-data-b" })],
    };
    const codes = checkReferenceStandard(input).map((d) => d.code);
    expect(codes.filter((c) => c === "refstd-layer-membership").length).toBeGreaterThanOrEqual(2);
  });

  it("validates CSV inputs via R3 parsers and reports foreign columns and clean passes", () => {
    const cleanCsv = {
      standardsCsv: "id,label,kind,sector\nstd-alpha,Alpha,external,sector-a",
      layersCsv: "id,label,standard,kind,license_status,license_ref\nl-info,Info,std-alpha,information,open,lic-1",
      nodesCsv: "id,label,type,layer,standard,version,source_access,license_status,evidence,source_ref,definition\nn-1,Item,InformationClass,l-info,std-alpha,1.0,public,open,read,doc:1,Clean def",
      relationsCsv: "id,type,source,target,version,evidence,source_ref,source_multiplicity,target_multiplicity\nr-1,in_layer,n-1,l-info,1.0,read,doc:1,,",
    };
    expect(checkReferenceStandardCsv(cleanCsv)).toEqual([]);

    const foreignCsv = {
      ...cleanCsv,
      nodesCsv: "id,label,type,layer,standard,version,source_access,license_status,evidence,source_ref,definition,notes\nn-1,Item,InformationClass,l-info,std-alpha,1.0,public,open,read,doc:1,Clean def,hidden",
    };
    expect(checkReferenceStandardCsv(foreignCsv).some((d) => d.code === "refstd-column-invalid")).toBe(true);
    expect(checkReferenceStandardCsv(null as unknown as typeof cleanCsv)[0]?.code).toBe("refstd-input-invalid");
  });

  it("returns closed sorted refstd-input-invalid diagnostics on malformed inputs, duplicate ids, bad pins, and dirty receipts", () => {
    expect(checkReferenceStandard(null as unknown as RefstdCheckInput)[0]?.code).toBe("refstd-input-invalid");
    expect(checkReferenceStandard(Symbol("x") as unknown as RefstdCheckInput)[0]?.code).toBe("refstd-input-invalid");

    const dupIds: RefstdCheckInput = {
      standards: [stdRow()],
      layers: [layerRow({ id: "shared" })],
      nodes: [nodeRow({ id: "shared" })],
      relations: [],
    };
    expect(checkReferenceStandard(dupIds).some((d) => d.code === "refstd-input-invalid")).toBe(true);

    const badPin: RefstdCheckInput = {
      standards: [stdRow()], layers: [layerRow()], nodes: [nodeRow()], relations: [relRow()],
      rulesPin: { ...REFSTD_RULES_PIN, contentDigest: "0".repeat(64) },
    };
    expect(checkReferenceStandard(badPin)[0]?.code).toBe("refstd-input-invalid");

    const dirty: RefstdCheckInput = {
      standards: [stdRow()], layers: [layerRow()],
      nodes: [nodeRow({ source_ref: "" })], relations: [relRow()],
    };
    const receipt = issueReferenceReceipt(dirty);
    expect(receipt.ok).toBe(false);
    if (!receipt.ok) expect(receipt.diagnostics[0]?.code).toBe("refstd-source-ref-missing");
  });
});
