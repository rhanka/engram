// RED-first tests for reference-standard@1 gap computation (lot R6).
import { describe, expect, it } from "vitest";
import { REFSTD_RULES_PIN } from "../../src/refstd/rules.js";
import { issueReferenceReceipt, type RefstdCheckInput } from "../../src/refstd/check.js";
import type { LayerRow, NodeRow, RelationRow, StandardRow } from "../../src/refstd/row-types.js";
import type { MappingRow } from "../../src/refstd/mapping-types.js";
import { computeGap, type GapOrganisationInput } from "../../src/refstd/gap.js";

const std = (o: Partial<StandardRow> = {}): StandardRow => ({
  id: "std-synth", label: "Synthetic Standard", kind: "external", sector: "sector-x",
  version: "1.0", source_access: "public", license_status: "open",
  evidence: "read", source_ref: "doc:synth/std", definition: "", ...o,
});
const layer = (o: Partial<LayerRow> = {}): LayerRow => ({
  id: "l-info", label: "Information", standard: "std-synth", kind: "information",
  license_ref: "lic-synth", version: "1.0", source_access: "public",
  license_status: "open", evidence: "read", source_ref: "doc:synth/l", definition: "", ...o,
});
const node = (o: Partial<NodeRow> = {}): NodeRow => ({
  id: "r-info-1", label: "Account Party", type: "InformationClass", layer: "l-info",
  standard: "std-synth", version: "1.0", source_access: "public", license_status: "open",
  evidence: "read", source_ref: "doc:synth/n", definition: "Synthetic account holder", ...o,
});
const rel = (o: Partial<RelationRow> = {}): RelationRow => ({
  id: "rel-1", type: "in_layer", source: "r-info-1", target: "l-info",
  version: "1.0", evidence: "read", source_ref: "doc:synth/r", ...o,
});

function buildFixture() {
  const refInput: RefstdCheckInput = {
    standards: [std()],
    layers: [
      layer({ id: "l-info", kind: "information" }),
      layer({ id: "l-data", label: "Data", kind: "data" }),
    ],
    nodes: [
      node({ id: "r-info-1", label: "Party Core", type: "InformationClass", layer: "l-info" }),
      node({ id: "r-info-2", label: "Contract Core", type: "InformationClass", layer: "l-info" }),
      node({ id: "r-info-3", label: "Ledger Note", type: "InformationClass", layer: "l-info" }),
      node({ id: "r-data-1", label: "Party Record", type: "DataEntity", layer: "l-data" }),
      node({ id: "r-data-nf", label: "Missing Record", type: "DataEntity", layer: "l-data", evidence: "not-found", source_ref: "", definition: "" }),
    ],
    relations: [
      rel({ id: "r-in-1", source: "r-info-1", target: "l-info" }),
      rel({ id: "r-in-2", source: "r-info-2", target: "l-info" }),
      rel({ id: "r-in-3", source: "r-info-3", target: "l-info" }),
      rel({ id: "r-in-4", source: "r-data-1", target: "l-data" }),
      rel({ id: "r-in-5", source: "r-data-nf", target: "l-data" }),
      rel({ id: "r-real-1", type: "realizes", source: "r-data-1", target: "r-info-1" }),
    ],
  };
  const issued = issueReferenceReceipt(refInput);
  if (!issued.ok) throw new Error("Expected clean reference fixture.");
  const org: GapOrganisationInput = {
    profileId: "org-synth",
    profileVersion: "2.1",
    nodes: [
      { id: "o-party", label: "Org Party", node_type: "InformationClass", definition: "Synthetic account holder" },
      { id: "o-contract", label: "Org Contract", node_type: "InformationClass" },
      { id: "o-party-rec", label: "Org Party Record", node_type: "DataEntity" },
      { id: "o-local", label: "Org Local Tag", node_type: "DataEntity" },
      { id: "o-untouched", label: "Org Untouched", node_type: "DataEntity" },
    ],
    edges: [{ id: "oe-1", source: "o-party-rec", target: "o-party", relation: "realizes" }],
  };
  const mappings: MappingRow[] = [
    { id: "m-1", org_ref: "o-party", reference_ref: "r-info-1", reference_standard: "std-synth", reference_version: "1.0", match: "same", basis: "definition", note: "" },
    { id: "m-2", org_ref: "o-contract", reference_ref: "r-info-2", reference_standard: "std-synth", reference_version: "1.0", match: "partial", basis: "label", note: "" },
    { id: "m-3", org_ref: "o-party-rec", reference_ref: "r-data-1", reference_standard: "std-synth", reference_version: "1.0", match: "org-broader", basis: "structure", note: "" },
    { id: "m-4", org_ref: "o-local", reference_ref: "", reference_standard: "std-synth", reference_version: "1.0", match: "no-counterpart", basis: "expert", note: "" },
  ];
  return { refInput, receipt: issued.receipt, org, mappings };
}

describe("refstd/gap core RED suite (R6)", () => {
  it("refuses an unchecked reference without a clean C1-C5 receipt (RED: unchecked reference refused)", () => {
    const { refInput, receipt, org, mappings } = buildFixture();
    const noReceipt = computeGap(refInput, org, mappings);
    expect(noReceipt.ok).toBe(false);
    if (!noReceipt.ok) expect(noReceipt.diagnostics.some((d) => d.code === "refstd-gap-reference-unchecked")).toBe(true);

    const stale = computeGap({ ...refInput, receipt: { ...receipt, referenceDigest: "0".repeat(64) } }, org, mappings);
    expect(stale.ok).toBe(false);
    if (!stale.ok) expect(stale.diagnostics.some((d) => d.code === "refstd-gap-reference-unchecked")).toBe(true);

    const badPin = computeGap({ ...refInput, receipt: { ...receipt, rulesPin: { ...REFSTD_RULES_PIN, contentDigest: "f".repeat(64) } } }, org, mappings);
    expect(badPin.ok).toBe(false);
    if (!badPin.ok) expect(badPin.diagnostics.some((d) => d.code === "refstd-gap-reference-unchecked")).toBe(true);

    const dirtyRef: RefstdCheckInput = { ...refInput, relations: refInput.relations.filter((r) => r.id !== "r-in-1") };
    const dirtyRes = computeGap({ ...dirtyRef, receipt }, org, mappings);
    expect(dirtyRes.ok).toBe(false);
    if (!dirtyRes.ok) expect(dirtyRes.diagnostics.some((d) => d.code === "refstd-gap-reference-unchecked")).toBe(true);
  });

  it("keeps unmapped apart from absent, excludes not-assessable from denominator, and omits definitions (RED: unmapped apart from absent)", () => {
    const { refInput, receipt, org, mappings } = buildFixture();
    const res = computeGap({ ...refInput, receipt }, org, mappings, { reviewedAbsentRefIds: [] });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    expect(res.gap.header.schema).toBe("engram.refstd-gap/1");
    expect(res.gap.header.reference.digest).toBe(receipt.referenceDigest);
    expect(res.gap.header.rules).toEqual(REFSTD_RULES_PIN);
    expect(res.gap.summary.reference).toEqual({
      total: 5, covered: 2, partial: 1, absent: 0, unmapped: 1, notAssessable: 1, assessable: 4,
    });
    expect(res.gap.summary.organisation).toEqual({
      total: 5, aligned: 1, partial: 2, specific: 1, unmapped: 1,
    });
    const infoLayer = res.gap.layers.find((l) => l.layerId === "l-info");
    expect(infoLayer).toMatchObject({ total: 3, covered: 1, partial: 1, absent: 0, unmapped: 1, notAssessable: 0, assessable: 3 });
    const dataLayer = res.gap.layers.find((l) => l.layerId === "l-data");
    expect(dataLayer).toMatchObject({ total: 2, covered: 1, partial: 0, absent: 0, unmapped: 0, notAssessable: 1, assessable: 1 });
    expect(res.canonicalBytes).not.toContain("Synthetic account holder");

    const reviewed = computeGap({ ...refInput, receipt }, org, mappings, { reviewedAbsentRefIds: ["r-info-3", "r-data-nf"] });
    expect(reviewed.ok).toBe(true);
    if (!reviewed.ok) return;
    expect(reviewed.gap.summary.reference.absent).toBe(1);
    expect(reviewed.gap.summary.reference.unmapped).toBe(0);
    expect(reviewed.gap.referenceNodes.find((n) => n.id === "r-data-nf")?.status).toBe("not-assessable");
  });

  it("produces byte-equal outputs across independent runs and shuffled input orders (RED: two runs byte-equal)", () => {
    const { refInput, receipt, org, mappings } = buildFixture();
    const run1 = computeGap({ ...refInput, receipt }, org, mappings);
    const run2 = computeGap(
      {
        standards: [...refInput.standards].reverse(),
        layers: [...refInput.layers].reverse(),
        nodes: [...refInput.nodes].reverse(),
        relations: [...refInput.relations].reverse(),
        receipt,
      },
      { ...org, nodes: [...org.nodes].reverse(), edges: [...(org.edges ?? [])].reverse() },
      [...mappings].reverse(),
    );
    expect(run1.ok).toBe(true);
    expect(run2.ok).toBe(true);
    if (run1.ok && run2.ok) {
      expect(run1.canonicalBytes).toBe(run2.canonicalBytes);
      expect(JSON.stringify(run1.gap)).toBe(JSON.stringify(run2.gap));
    }
  });
});
