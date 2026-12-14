// RED-first tests for reference-standard@1 mapping composition (lot N4, r3/r4 §4, erratum r4.1 §3).
import { describe, expect, it } from "vitest";
import { digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import { composeMappings } from "../../src/refstd/compose.js";
import type { MappingMatch, MappingRow } from "../../src/refstd/mapping-types.js";

const CORE_DIGEST = digestOfPreimage({ kind: "synthetic-core", rev: 1 });
const CORE_ALT = digestOfPreimage({ kind: "synthetic-core", rev: 2 });
const REG_DIGEST = digestOfPreimage({ kind: "synthetic-registry", rev: 1 });
const REG_ALT = digestOfPreimage({ kind: "synthetic-registry", rev: 2 });

const oc = (id: string, org: string, core: string, match: MappingMatch): MappingRow => ({
  id, org_ref: org, reference_ref: core, reference_standard: "sector-core", reference_version: "1.0",
  match, basis: "structure", note: "",
});
const br = (id: string, core: string, ref: string, match: MappingMatch, ver = "2.0", std = "std-alpha"): MappingRow => ({
  id, org_ref: core, reference_ref: ref, reference_standard: std, reference_version: ver,
  match, basis: "structure", note: "",
});
const dir = (id: string, org: string, ref: string, match: MappingMatch, ver = "2.0", std = "std-alpha"): MappingRow => ({
  id, org_ref: org, reference_ref: ref, reference_standard: std, reference_version: ver,
  match, basis: "expert", note: "direct",
});

describe("refstd/compose RED suite (N4)", () => {
  it("refuses pin mismatch, missing digests, and unpinned direct releases via C6 (RED: pin mismatch)", () => {
    const mismatch = composeMappings(
      { coreDigest: CORE_DIGEST, rows: [oc("oc-1", "org:a", "core:1", "same")] },
      { coreDigest: CORE_ALT, registryDigest: REG_DIGEST, rows: [br("b-1", "core:1", "ext:1", "same")] },
    );
    expect(mismatch.ok).toBe(false);
    expect(mismatch.rows).toEqual([]);
    expect(mismatch.diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned")).toBe(true);

    const badReg = composeMappings({ coreDigest: CORE_DIGEST, rows: [] }, { coreDigest: CORE_DIGEST, registryDigest: "bad", rows: [] });
    expect(badReg.ok).toBe(false);
    expect(badReg.diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned")).toBe(true);

    const expMismatch = composeMappings(
      { coreDigest: CORE_DIGEST, rows: [oc("oc-1", "org:a", "core:1", "same")] },
      { coreDigest: CORE_DIGEST, registryDigest: REG_DIGEST, rows: [br("b-1", "core:1", "ext:1", "same")] },
      { expectedRegistryDigest: REG_ALT },
    );
    expect(expMismatch.ok).toBe(false);
    expect(expMismatch.diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned")).toBe(true);

    const unpinnedDir = composeMappings(
      { coreDigest: CORE_DIGEST, rows: [oc("oc-1", "org:a", "core:1", "same")] },
      { coreDigest: CORE_DIGEST, registryDigest: REG_DIGEST, rows: [br("b-1", "core:1", "ext:1", "same", "2.0")] },
      [dir("d-1", "org:a", "ext:1", "org-broader", "1.0")],
    );
    expect(unpinnedDir.ok).toBe(false);
    expect(unpinnedDir.diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned")).toBe(true);
    expect(unpinnedDir.rows.some((r) => r.reference_version === "1.0")).toBe(false);
  });

  it("resolves ? yielding to concrete values and refuses multi-path or derived-0 conflicts (RED: conflict)", () => {
    const yielded = composeMappings(
      { coreDigest: CORE_DIGEST, rows: [oc("oc-1", "org:a", "core:1", "org-broader"), oc("oc-2", "org:a", "core:2", "same")] },
      { coreDigest: CORE_DIGEST, registryDigest: REG_DIGEST, rows: [br("b-1", "core:1", "ext:1", "org-narrower"), br("b-2", "core:2", "ext:1", "same")] },
    );
    expect(yielded.ok).toBe(true);
    expect(yielded.rows.map((r) => [r.match, r.coreIds])).toEqual([["same", ["core:1", "core:2"]]]);

    const conflict = composeMappings(
      { coreDigest: CORE_DIGEST, rows: [oc("oc-1", "org:a", "core:1", "same"), oc("oc-2", "org:a", "core:2", "org-broader")] },
      { coreDigest: CORE_DIGEST, registryDigest: REG_DIGEST, rows: [br("b-1", "core:1", "ext:1", "same"), br("b-2", "core:2", "ext:1", "same")] },
    );
    expect(conflict.ok).toBe(false);
    expect(conflict.rows).toEqual([]);
    expect(conflict.diagnostics.some((d) => d.code === "refstd-compose-conflict")).toBe(true);

    const zeroVsPos = composeMappings(
      { coreDigest: CORE_DIGEST, rows: [oc("oc-1", "org:a", "core:1", "same"), oc("oc-2", "org:a", "core:2", "same")] },
      { coreDigest: CORE_DIGEST, registryDigest: REG_DIGEST, rows: [br("b-1", "core:1", "", "no-counterpart"), br("b-2", "core:2", "ext:1", "same")] },
    );
    expect(zeroVsPos.ok).toBe(false);
    expect(zeroVsPos.rows).toEqual([]);
    expect(zeroVsPos.diagnostics.some((d) => d.code === "refstd-compose-conflict")).toBe(true);

    const zeroDropsQ = composeMappings(
      { coreDigest: CORE_DIGEST, rows: [oc("oc-1", "org:a", "core:1", "same"), oc("oc-2", "org:a", "core:2", "org-broader")] },
      { coreDigest: CORE_DIGEST, registryDigest: REG_DIGEST, rows: [br("b-1", "core:1", "", "no-counterpart"), br("b-2", "core:2", "ext:1", "org-narrower")] },
    );
    expect(zeroDropsQ.ok).toBe(true);
    expect(zeroDropsQ.rows.map((r) => [r.match, r.reference_ref])).toEqual([["no-counterpart", ""]]);
  });

  it("enforces rules 3, 4, 6, and 7: org->core 0, undetermined summary, no cardinality, code-point order (RED: rules 3,4,6,7)", () => {
    const rowsOc = [oc("oc-1", "org:z", "core:1", "org-broader"), oc("oc-2", "org:a", "core:2", "same"), oc("oc-3", "org:none", "", "no-counterpart")];
    const rowsBr = [br("b-1", "core:1", "ext:u", "org-narrower"), br("b-2", "core:2", "ext:2", "same"), br("b-3", "core:2", "ext:1", "org-broader")];
    const res1 = composeMappings({ coreDigest: CORE_DIGEST, rows: rowsOc }, { coreDigest: CORE_DIGEST, registryDigest: REG_DIGEST, rows: rowsBr });
    const res2 = composeMappings({ coreDigest: CORE_DIGEST, rows: [...rowsOc].reverse() }, { coreDigest: CORE_DIGEST, registryDigest: REG_DIGEST, rows: [...rowsBr].reverse() });
    expect(res1.ok).toBe(true);
    expect(JSON.stringify(res1)).toBe(JSON.stringify(res2));
    expect(res1.rows.some((r) => r.org_ref === "org:none")).toBe(false);
    expect(res1.rows.map((r) => [r.org_ref, r.reference_ref, r.match])).toEqual([["org:a", "ext:1", "org-broader"], ["org:a", "ext:2", "same"], ["org:z", "ext:u", "undetermined"]]);
    expect(res1.summary).toEqual({ total: 3, covered: 2, absent: 0, undetermined: 1 });
    for (const row of res1.rows) expect("source_multiplicity" in row || "target_multiplicity" in row || "cardinality" in row).toBe(false);

    const badInput = composeMappings(
      { coreDigest: CORE_DIGEST, rows: [oc("oc-bad", "org:a", "core:1", "undetermined" as MappingMatch)] },
      { coreDigest: CORE_DIGEST, registryDigest: REG_DIGEST, rows: [] },
    );
    expect(badInput.ok).toBe(false);
    expect(badInput.diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);
  });

  it("applies rule 5 overrides and erratum r4.1 scope contradictions (RED: rule 5)", () => {
    const derivedZeroPlusDirectPos = composeMappings(
      { coreDigest: CORE_DIGEST, rows: [oc("oc-1", "org:a", "core:1", "same")] },
      { coreDigest: CORE_DIGEST, registryDigest: REG_DIGEST, rows: [br("b-1", "core:1", "", "no-counterpart", "1.0"), br("b-2", "core:1", "ext:2", "partial", "2.0")] },
      [dir("d-1", "org:a", "ext:1", "same", "1.0"), dir("d-2", "org:a", "ext:2", "same", "2.0")],
    );
    expect(derivedZeroPlusDirectPos.ok).toBe(false);
    expect(derivedZeroPlusDirectPos.diagnostics.some((d) => d.code === "refstd-mapping-contradiction")).toBe(true);
    expect(derivedZeroPlusDirectPos.rows.some((r) => r.reference_version === "1.0")).toBe(false);
    expect(derivedZeroPlusDirectPos.rows.filter((r) => r.reference_version === "2.0").map((r) => [r.match, r.origin])).toEqual([["same", "specific-override"]]);

    const directZeroAndPos = composeMappings(
      { coreDigest: CORE_DIGEST, rows: [oc("oc-1", "org:a", "core:1", "same")] },
      { coreDigest: CORE_DIGEST, registryDigest: REG_DIGEST, rows: [br("b-1", "core:1", "ext:1", "same")] },
      [dir("d-1", "org:a", "", "no-counterpart"), dir("d-2", "org:a", "ext:1", "org-narrower")],
    );
    expect(directZeroAndPos.ok).toBe(false);
    expect(directZeroAndPos.rows).toEqual([]);
    expect(directZeroAndPos.diagnostics.some((d) => d.code === "refstd-mapping-contradiction")).toBe(true);

    const directZeroClearsScope = composeMappings(
      { coreDigest: CORE_DIGEST, rows: [oc("oc-1", "org:a", "core:1", "same")] },
      { coreDigest: CORE_DIGEST, registryDigest: REG_DIGEST, rows: [br("b-1", "core:1", "ext:1", "same", "1.0"), br("b-2", "core:1", "ext:2", "same", "2.0")] },
      [dir("d-1", "org:a", "", "no-counterpart", "2.0")],
    );
    expect(directZeroClearsScope.ok).toBe(true);
    expect(directZeroClearsScope.rows.map((r) => [r.reference_version, r.match, r.origin])).toEqual([["2.0", "no-counterpart", "direct"], ["1.0", "same", "derived"]]);
  });

  it("returns closed results and never throws on malformed or prototype-key inputs", () => {
    const bad = composeMappings(null as unknown as { coreDigest: string; rows: [] }, { coreDigest: CORE_DIGEST, registryDigest: REG_DIGEST, rows: [] });
    expect(bad.ok).toBe(false);
    expect(bad.diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);

    const proto = composeMappings(
      { coreDigest: CORE_DIGEST, rows: [oc("oc-1", "toString", "__proto__", "same")] },
      { coreDigest: CORE_DIGEST, registryDigest: REG_DIGEST, rows: [br("b-1", "__proto__", "constructor", "same")] },
    );
    expect(proto.ok).toBe(true);
    expect(proto.rows[0]?.org_ref).toBe("toString");
  });
});
