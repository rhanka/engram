// RED-first tests for gap findings F1-F6 and closed-result guards (lot R6).
import { describe, expect, it } from "vitest";
import { issueReferenceReceipt, type ReferenceReceipt, type RefstdCheckInput } from "../../src/refstd/check.js";
import type { LayerRow, NodeRow, RelationRow, StandardRow } from "../../src/refstd/row-types.js";
import type { MappingRow } from "../../src/refstd/mapping-types.js";
import { computeGap, type GapOrganisationInput } from "../../src/refstd/gap.js";

const std = (): StandardRow => ({
  id: "std-synth", label: "Synth", kind: "external", sector: "sec-1",
  version: "unknown", source_access: "public", license_status: "open",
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

describe("refstd/gap F1-F6 findings and closed guards (R6)", () => {
  it("reports findings F1-F6 without exposing definition text and shows unknown standard version", () => {
    const { ref, receipt } = baseRef();
    const org: GapOrganisationInput = {
      nodes: [
        { id: "o-info-a", label: "Info A", type: "InformationClass", definition: "Different org definition" },
        { id: "o-info-b", label: "Info B", type: "InformationClass", layer: "l-data" },
        { id: "o-data", label: "Data", type: "DataEntity" },
      ],
      edges: [
        { id: "e-assoc", type: "associates", source: "o-data", target: "o-data", source_multiplicity: "0..*" },
        { id: "e-bad-rng", type: "realizes", source: "o-data", target: "o-data" },
        { id: "e-ghost", type: "associates", source: "o-z", target: "o-missing" },
      ],
    };
    const mappings: MappingRow[] = [
      { id: "m-1", org_ref: "o-info-a", reference_ref: "r-info", reference_standard: "std-synth", reference_version: "1.0", match: "same", basis: "definition", note: "" },
      { id: "m-2", org_ref: "o-info-b", reference_ref: "r-info", reference_standard: "std-synth", reference_version: "1.0", match: "same", basis: "label", note: "" },
      { id: "m-3", org_ref: "o-data", reference_ref: "r-data", reference_standard: "std-synth", reference_version: "1.0", match: "same", basis: "label", note: "" },
      { id: "m-4", org_ref: "o-unknown", reference_ref: "r-data", reference_standard: "std-synth", reference_version: "1.0", match: "partial", basis: "label", note: "" },
    ];
    const res = computeGap(ref, org, mappings, { receipt });
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    const codes = new Set(res.gap.findings.map((f) => f.code));
    expect(codes).toEqual(new Set(["F1", "F2", "F3", "F4", "F5", "F6"]));
    expect(res.gap.findings.map(({ code, kind, subjectRef, relatedRefs }) => [code, kind, subjectRef, relatedRefs])).toEqual([
      ["F1", "unknown-org-id", "e-ghost", ["o-missing"]],
      ["F1", "unknown-org-id", "e-ghost", ["o-z"]],
      ["F1", "unknown-org-id", "m-4", ["o-unknown"]],
      ["F2", "diverging-definitions", "m-1", ["o-info-a", "r-info"]],
      ["F3", "multiplicity-conflict", "r-assoc", ["e-assoc", "o-data", "o-data"]],
      ["F4", "relation-domain-range-conflict", "e-bad-rng", ["o-data", "o-data"]],
      ["F4", "relation-missing", "r-real", ["o-data", "o-info-a"]],
      ["F4", "relation-missing", "r-real", ["o-data", "o-info-b"]],
      ["F5", "duplicate-same-mapping", "r-info", ["o-info-a", "o-info-b"]],
      ["F6", "type-layer-disallowed", "o-info-b", ["data"]],
    ]);
    const permuted = computeGap({ ...ref, nodes: [...ref.nodes].reverse(), relations: [...ref.relations].reverse() },
      { nodes: [...org.nodes].reverse(), edges: [...org.edges!].reverse() }, [...mappings].reverse(), { receipt });
    expect(permuted.ok && permuted.canonicalBytes).toBe(res.canonicalBytes);
    expect(res.gap.header.reference.standards[0]?.version).toBe("unknown");
    expect(res.canonicalBytes).not.toContain("Ref info definition");
    expect(res.canonicalBytes).not.toContain("Different org definition");

    const csvMap = [
      "id,org_ref,reference_ref,reference_standard,reference_version,match,basis,note",
      "m-1,o-info-a,r-info,std-synth,1.0,same,definition,",
      "m-2,o-info-b,r-info,std-synth,1.0,partial,label,",
    ].join("\n");
    const orgClean: GapOrganisationInput = {
      nodes: [
        { id: "o-info-a", label: "Info A", type: "InformationClass", definition: "Ref  info   definition" },
        { id: "o-info-b", label: "Info B", type: "Capability" },
      ],
    };
    const csvRes = computeGap(ref, orgClean, csvMap, { receipt, reviewedRefLayerIds: ["l-data"] });
    expect(csvRes.ok).toBe(true);
    if (!csvRes.ok) return;
    expect(csvRes.gap.findings.some((f) => f.code === "F5")).toBe(false);
    expect(csvRes.gap.findings.some((f) => f.code === "F2")).toBe(false);
    expect(csvRes.gap.findings.some((f) => f.code === "F6")).toBe(true);
    expect(csvRes.gap.referenceNodes.find((n) => n.id === "r-data")?.status).toBe("absent");
  });

  it.each(["id", "version", "contentDigest", "referenceDigest"] as const)("refuses a conflicting receipt %s", (key) => {
    const { ref, receipt } = baseRef();
    const conflicting = key === "referenceDigest" ? { ...receipt, referenceDigest: "0".repeat(64) }
      : { ...receipt, rulesPin: { ...receipt.rulesPin, [key]: "different" } };
    const res = computeGap({ ...ref, receipt: conflicting }, { nodes: [] }, [], { receipt });
    expect(!res.ok && res.diagnostics.map((d) => d.code)).toEqual(["refstd-gap-reference-unchecked"]);
  });
  it("closes the result even when a thrown value refuses inspection", () => {
    const { ref, receipt } = baseRef();
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    expect(computeGap({ ...ref, receipt }, { get nodes(): never { throw proxy; } }, []).ok).toBe(false);
  });
  it.each(["hidden", Symbol("extra")])("rejects extra property %s on an organisation node", (key) => {
    const { ref, receipt } = baseRef();
    const row = Object.defineProperty({ id: "o-local" }, key, { value: true, enumerable: typeof key === "symbol" });
    expect(computeGap({ ...ref, receipt }, { nodes: [row] }, []).ok).toBe(false);
  });
  it("refuses unpinned C6 mappings and returns closed results on malformed inputs without throwing", () => {
    const { ref, receipt } = baseRef();
    const org: GapOrganisationInput = { nodes: [{ id: "o-1", label: "O1", type: "InformationClass" }] };
    const staleMap: MappingRow[] = [
      { id: "m-1", org_ref: "o-1", reference_ref: "r-info", reference_standard: "std-synth", reference_version: "0.9", match: "same", basis: "label", note: "" },
    ];
    const c6Res = computeGap({ ...ref, receipt }, org, staleMap);
    expect(c6Res.ok).toBe(false);
    if (!c6Res.ok) expect(c6Res.diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned")).toBe(true);

    for (const bad of [null, undefined, 42, "bad", { notAnArray: true }]) {
      const r1 = computeGap(bad as unknown as RefstdCheckInput, org, []);
      expect(r1.ok).toBe(false);
      const r2 = computeGap({ ...ref, receipt }, bad as unknown as GapOrganisationInput, []);
      expect(r2.ok).toBe(false);
      const r3 = computeGap({ ...ref, receipt }, org, bad as unknown as MappingRow[]);
      expect(r3.ok).toBe(false);
    }
    const emptyMap = computeGap({ ...ref, receipt }, org, []);
    expect(emptyMap.ok).toBe(true);
    if (emptyMap.ok) {
      expect(emptyMap.gap.summary.reference.unmapped).toBe(2);
      expect(emptyMap.gap.summary.reference.absent).toBe(0);
      expect(emptyMap.gap.summary.organisation.unmapped).toBe(1);
    }
  });
});
