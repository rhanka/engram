// Gap report with an unknown standard version (lot R6, after R5 version pinning).
import { describe, expect, it } from "vitest";
import { issueReferenceReceipt, type ReferenceReceipt, type RefstdCheckInput } from "../../src/refstd/check.js";
import type { LayerRow, NodeRow, RelationRow, StandardRow } from "../../src/refstd/row-types.js";
import type { MappingRow } from "../../src/refstd/mapping-types.js";
import { computeGap, type GapOrganisationInput } from "../../src/refstd/gap.js";

const std = (version = "1.0"): StandardRow => ({
  id: "std-synth", label: "Synth", kind: "external", sector: "sec-1",
  version, source_access: "public", license_status: "open",
  evidence: "read", source_ref: "doc:s/std", definition: "",
});
const layer = (id: string, kind: string): LayerRow => ({
  id, label: kind, standard: "std-synth", kind, license_ref: "lic-1",
  version: "1.0", source_access: "public", license_status: "open",
  evidence: "read", source_ref: `doc:s/${id}`, definition: "",
});
const node = (id: string, type: string, lyr: string, def = ""): NodeRow => ({
  id, label: id, type, layer: lyr, standard: "std-synth", version: "1.0",
  source_access: "public", license_status: "open", evidence: "read",
  source_ref: `doc:s/${id}`, definition: def,
});
const rel = (id: string, type: string, source: string, target: string, extra: Partial<RelationRow> = {}): RelationRow => ({
  id, type, source, target, version: "1.0", evidence: "read", source_ref: `doc:s/${id}`, ...extra,
});

function baseRef(): { ref: RefstdCheckInput; receipt: ReferenceReceipt } {
  const ref: RefstdCheckInput = {
    standards: [std()],
    layers: [layer("l-info", "information"), layer("l-data", "data")],
    nodes: [
      node("r-info", "InformationClass", "l-info", "Ref info definition"),
      node("r-data", "DataEntity", "l-data", "Ref data definition"),
    ],
    relations: [
      rel("r-in-1", "in_layer", "r-info", "l-info"),
      rel("r-in-2", "in_layer", "r-data", "l-data"),
      rel("r-real", "realizes", "r-data", "r-info"),
      rel("r-assoc", "associates", "r-data", "r-data", { source_multiplicity: { raw: "1", min: 1, max: 1 } }),
    ],
  };
  const issued = issueReferenceReceipt(ref);
  if (!issued.ok) throw new Error("Bad base fixture");
  return { ref, receipt: issued.receipt };
}

describe("refstd/gap unknown standard version (R6)", () => {
  it("shows an unknown standard version in the header; mappings to it are refused (R5 pinning)", () => {
    const ref: RefstdCheckInput = { ...baseRef().ref, standards: [std("unknown")] };
    const issued = issueReferenceReceipt(ref);
    if (!issued.ok) throw new Error("Bad unknown-version fixture");
    const org: GapOrganisationInput = { nodes: [{ id: "o-1", label: "O", type: "InformationClass" }], edges: [] };
    const res = computeGap(ref, org, [], { receipt: issued.receipt });
    expect(res.ok && res.gap.header.reference.standards[0]?.version).toBe("unknown");
    const pinned: MappingRow = { id: "m-1", org_ref: "o-1", reference_ref: "r-info", reference_standard: "std-synth", reference_version: "1.0", match: "same", basis: "label", note: "" };
    const refused = computeGap(ref, org, [pinned], { receipt: issued.receipt });
    expect(!refused.ok && refused.diagnostics.map((d) => d.code)).toEqual(["refstd-mapping-version-unpinned"]);
  });
});
