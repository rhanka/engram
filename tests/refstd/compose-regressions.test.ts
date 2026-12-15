// Regression tests for reference-standard@1 mapping composition (lot N4 fix r1: B1, B2, M1-M4).
import { describe, expect, it } from "vitest";
import { digestOfPreimage } from "../../src/ontology-guardian/canonical.js";
import { composeMappings } from "../../src/refstd/compose.js";
import type { MappingMatch, MappingRow } from "../../src/refstd/mapping-types.js";

const CORE = digestOfPreimage({ kind: "synthetic-core", rev: 1 });
const CORE_ALT = digestOfPreimage({ kind: "synthetic-core", rev: 2 });
const REG = digestOfPreimage({ kind: "synthetic-registry", rev: 1 });

const oc = (id: string, org: string, core: string, match: MappingMatch): MappingRow => ({
  id, org_ref: org, reference_ref: core, reference_standard: "sector-core", reference_version: "1.0",
  match, basis: "structure", note: "",
});
const br = (id: string, core: string, ref: string, match: MappingMatch, ver = "2.0", std = "std-alpha"): MappingRow => ({
  id, org_ref: core, reference_ref: ref, reference_standard: std, reference_version: ver,
  match, basis: "structure", note: "",
});
const dir = (id: string, org: string, ref: string, match: MappingMatch, note = "direct", ver = "2.0"): MappingRow => ({
  id, org_ref: org, reference_ref: ref, reference_standard: "std-alpha", reference_version: ver,
  match, basis: "expert", note,
});

describe("refstd/compose fix r1 regressions (N4)", () => {
  it("B1: classifies org-broader x no-counterpart and partial x no-counterpart as undetermined without false conflicts", () => {
    for (const left of ["org-broader", "partial"] as const) {
      const solo = composeMappings(
        { coreDigest: CORE, rows: [oc("oc-1", "org:a", "core:1", left)] },
        { coreDigest: CORE, registryDigest: REG, rows: [br("b-1", "core:1", "", "no-counterpart")] },
      );
      expect(solo.ok).toBe(true);
      expect(solo.rows.map((r) => [r.reference_ref, r.match, r.coreIds])).toEqual([["", "undetermined", ["core:1"]]]);
      expect(solo.summary).toEqual({ total: 1, covered: 0, absent: 0, undetermined: 1 });

      const withPos = composeMappings(
        { coreDigest: CORE, rows: [oc("oc-1", "org:a", "core:1", left), oc("oc-2", "org:a", "core:2", "same")] },
        { coreDigest: CORE, registryDigest: REG, rows: [br("b-1", "core:1", "", "no-counterpart"), br("b-2", "core:2", "ext:1", "same")] },
      );
      expect(withPos.ok).toBe(true);
      expect(withPos.diagnostics).toEqual([]);
      expect(withPos.rows.map((r) => [r.reference_ref, r.match])).toEqual([["", "undetermined"], ["ext:1", "same"]]);
      expect(withPos.summary).toEqual({ total: 2, covered: 1, absent: 0, undetermined: 1 });
    }
  });

  it("B2: catches throwing getters even when the thrown Error has a throwing message getter", () => {
    const badErr = new Error();
    Object.defineProperty(badErr, "message", { get() { throw new Error("boom"); } });
    const hostileOc = { get coreDigest(): string { throw badErr; }, rows: [] };
    const res = composeMappings(
      hostileOc as unknown as { coreDigest: string; rows: [] },
      { coreDigest: CORE, registryDigest: REG, rows: [] },
    );
    expect(res.ok).toBe(false);
    expect(res.rows).toEqual([]);
    expect(res.diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);
  });

  it("M1: fails closed on explicit pinnedReleases mismatch without leaking derived rows or summary", () => {
    const res = composeMappings(
      { coreDigest: CORE, rows: [oc("oc-1", "org:a", "core:1", "same")] },
      { coreDigest: CORE, registryDigest: REG, pinnedReleases: [{ standard: "std-alpha", version: "1.0" }], rows: [br("b-1", "core:1", "ext:1", "same", "2.0")] },
    );
    expect(res.ok).toBe(false);
    expect(res.rows).toEqual([]);
    expect(res.summary).toEqual({ total: 0, covered: 0, absent: 0, undetermined: 0 });
    expect(res.diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned")).toBe(true);
  });

  it("M2: selects a deterministic canonical representative for equivalent positive and zero direct duplicates under reversal", () => {
    const baseOc = { coreDigest: CORE, rows: [oc("oc-1", "org:a", "core:1", "same")] };
    const baseBr = { coreDigest: CORE, registryDigest: REG, rows: [br("b-1", "core:1", "ext:1", "same")] };
    const posDup = [dir("d-b", "org:a", "ext:1", "same", "second"), dir("d-a", "org:a", "ext:1", "same", "first")];
    const p1 = composeMappings(baseOc, baseBr, posDup);
    const p2 = composeMappings(baseOc, baseBr, [...posDup].reverse());
    expect(p1.ok).toBe(true);
    expect(JSON.stringify(p1)).toBe(JSON.stringify(p2));
    expect([p1.rows[0]?.id, p1.rows[0]?.note]).toEqual(["d-a", "first"]);

    const zeroDup = [dir("d-b", "org:a", "", "no-counterpart", "second"), dir("d-a", "org:a", "", "no-counterpart", "first")];
    const z1 = composeMappings(baseOc, baseBr, zeroDup);
    const z2 = composeMappings(baseOc, baseBr, [...zeroDup].reverse());
    expect(z1.ok).toBe(true);
    expect(JSON.stringify(z1)).toBe(JSON.stringify(z2));
    expect([z1.rows[0]?.id, z1.rows[0]?.note]).toEqual(["d-a", "first"]);
  });

  it("M3: enforces Rule 3 preconditions and Rule 7 code-point order (U+E000 before U+10000)", () => {
    const withDirect = composeMappings(
      { coreDigest: CORE, rows: [oc("oc-0", "org:none", "", "no-counterpart")] },
      { coreDigest: CORE, registryDigest: REG, rows: [br("b-1", "core:1", "", "no-counterpart")] },
      [dir("d-1", "org:none", "ext:1", "same")],
    );
    expect(withDirect.ok).toBe(true);
    expect(withDirect.rows.map((r) => [r.org_ref, r.match, r.origin])).toEqual([["org:none", "same", "direct"]]);
    expect(withDirect.summary).toEqual({ total: 1, covered: 1, absent: 0, undetermined: 0 });

    expect(composeMappings({ coreDigest: CORE, rows: [oc("oc-0", "org:none", "core:1", "no-counterpart")] }, { coreDigest: CORE, registryDigest: REG, rows: [br("b-1", "core:1", "ext:1", "same")] }).ok).toBe(false);
    expect(composeMappings({ coreDigest: CORE, rows: [oc("oc-0", "org:none", "", "no-counterpart")] }, { coreDigest: CORE, registryDigest: REG, rows: [br("b-0", "", "ext:1", "same")] }).ok).toBe(false);

    const e000 = "\uE000";
    const u10000 = "\u{10000}";
    const rowsOc = [oc("oc-1", `org:${u10000}`, `core:${u10000}`, "same"), oc("oc-2", `org:${e000}`, `core:${u10000}`, "same"), oc("oc-3", `org:${e000}`, `core:${e000}`, "same")];
    const rowsBr = [br("b-1", `core:${u10000}`, `ext:${u10000}`, "same"), br("b-2", `core:${u10000}`, `ext:${e000}`, "same"), br("b-3", `core:${e000}`, `ext:${e000}`, "same")];
    const r1 = composeMappings({ coreDigest: CORE, rows: rowsOc }, { coreDigest: CORE, registryDigest: REG, rows: rowsBr });
    const r2 = composeMappings({ coreDigest: CORE, rows: [...rowsOc].reverse() }, { coreDigest: CORE, registryDigest: REG, rows: [...rowsBr].reverse() });
    expect(r1.ok).toBe(true);
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
    expect(r1.rows.map((r) => [r.org_ref, r.reference_ref, r.coreIds])).toEqual([
      [`org:${e000}`, `ext:${e000}`, [`core:${e000}`, `core:${u10000}`]],
      [`org:${e000}`, `ext:${u10000}`, [`core:${u10000}`]],
      [`org:${u10000}`, `ext:${e000}`, [`core:${u10000}`]],
      [`org:${u10000}`, `ext:${u10000}`, [`core:${u10000}`]],
    ]);
  });

  it("M4: refuses expectedCoreDigest mismatch and conflicting direct matches targeting the same reference", () => {
    const coreMis = composeMappings(
      { coreDigest: CORE, rows: [oc("oc-1", "org:a", "core:1", "same")] },
      { coreDigest: CORE, registryDigest: REG, rows: [br("b-1", "core:1", "ext:1", "same")] },
      { expectedCoreDigest: CORE_ALT },
    );
    expect(coreMis.ok).toBe(false);
    expect(coreMis.rows).toEqual([]);
    expect(coreMis.diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned" && d.path === "/expectedCoreDigest")).toBe(true);

    const conflictDir = [dir("d-1", "org:a", "ext:1", "same"), dir("d-2", "org:a", "ext:1", "org-broader")];
    const c1 = composeMappings({ coreDigest: CORE, rows: [oc("oc-1", "org:a", "core:1", "same")] }, { coreDigest: CORE, registryDigest: REG, rows: [br("b-1", "core:1", "ext:1", "same")] }, conflictDir);
    const c2 = composeMappings({ coreDigest: CORE, rows: [oc("oc-1", "org:a", "core:1", "same")] }, { coreDigest: CORE, registryDigest: REG, rows: [br("b-1", "core:1", "ext:1", "same")] }, [...conflictDir].reverse());
    expect(c1.ok).toBe(false);
    expect(c1.rows).toEqual([]);
    expect(c1.diagnostics.some((d) => d.code === "refstd-compose-conflict")).toBe(true);
    expect(JSON.stringify(c1)).toBe(JSON.stringify(c2));
  });
});
