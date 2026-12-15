// RED-first regression tests for refstd R5 fix r3 (review r2: hostile outer catch, set encapsulation).
import { describe, expect, it } from "vitest";
import type { EngramDiagnostic } from "../../src/ontology-guardian/diagnostics.js";
import * as mappingNs from "../../src/refstd/mapping.js";
import * as parseNs from "../../src/refstd/mapping-parse.js";
import { snapshotMappingRow } from "../../src/refstd/mapping-snapshot.js";
import type { NodeRow } from "../../src/refstd/rows.js";
import type { MappingReferenceInput, MappingRow } from "../../src/refstd/mapping.js";

const NODE_2: NodeRow = {
  id: "ref-1", label: "Party", type: "InformationClass", layer: "l-info", standard: "std-alpha", version: "2.0",
  source_access: "public", license_status: "open", evidence: "read", source_ref: "doc:a/1", definition: "Party def.",
};
const BASE_ROW: MappingRow = {
  id: "m-1", org_ref: "org:party", reference_ref: "ref-1", reference_standard: "std-alpha",
  reference_version: "2.0", match: "same", basis: "label", note: "",
};
const FALLBACK = "Invalid mappings input.";

const hostileMessageError = (): Error => {
  const err = new Error("hostile");
  Object.defineProperty(err, "message", { configurable: true, get(): never { throw new Error("message tripwire"); } });
  return err;
};
const hostilePrototypeError = (): unknown => new Proxy({}, { getPrototypeOf(): never { throw new Error("prototype tripwire"); } });

const asRow = (value: object): MappingRow => value as MappingRow;
const probe = (ns: object, key: string): unknown => (ns as Record<string, unknown>)[key];

describe("refstd/mapping fix r3 regressions (R5)", () => {
  it("r3_outer_catch_returns_a_constant_diagnostic_for_hostile_thrown_errors", () => {
    for (const thrown of [hostileMessageError(), hostilePrototypeError(), "plain-text", 42]) {
      const input = new Proxy([BASE_ROW], { ownKeys(): never { throw thrown; } });
      const res = mappingNs.checkMappings(input, [NODE_2]);
      expect(res.ok).toBe(false);
      expect(res.rows).toEqual([]);
      expect(res.diagnostics).toHaveLength(1);
      expect(res.diagnostics[0]?.code).toBe("refstd-input-invalid");
      expect(res.diagnostics[0]?.message).toBe(FALLBACK);
    }
    const hostileRef = new Proxy({}, { ownKeys(): never { throw hostileMessageError(); } });
    const refRes = mappingNs.checkMappings([BASE_ROW], hostileRef as unknown as MappingReferenceInput);
    expect(refRes.ok).toBe(false);
    expect(refRes.rows).toEqual([]);
    expect(refRes.diagnostics).toHaveLength(1);
    expect(refRes.diagnostics[0]?.message).not.toContain("tripwire");
  });

  it("r3_row_snapshot_catch_returns_a_constant_diagnostic_for_hostile_rows", () => {
    const diags: EngramDiagnostic[] = [];
    const hostileKeys = new Proxy({ ...BASE_ROW }, { ownKeys(): never { throw hostileMessageError(); } });
    expect(snapshotMappingRow(hostileKeys, 0, diags)).toBeNull();
    expect(diags).toHaveLength(1);
    expect(diags[0]?.code).toBe("refstd-input-invalid");
    expect(diags[0]?.message).toBe("Invalid mapping row.");

    const diags2: EngramDiagnostic[] = [];
    const hostileGetter = { ...BASE_ROW, get id(): never { throw hostilePrototypeError(); } };
    expect(snapshotMappingRow(hostileGetter, 1, diags2)).toBeNull();
    expect(diags2).toHaveLength(1);
    expect(diags2[0]?.message).toBe("Invalid mapping row.");
  });

  it("r3_exports_membership_predicates_only_never_a_mutable_set", () => {
    expect(Object.values(parseNs).filter((v) => v instanceof Set)).toEqual([]);
    expect(Object.values(parseNs).every((v) => typeof v === "function")).toBe(true);
    expect(probe(parseNs, "ALLOWED_SET")).toBeUndefined();
    expect(probe(parseNs, "MATCH_SET")).toBeUndefined();
    expect(probe(parseNs, "BASIS_SET")).toBeUndefined();
    expect(Object.values(mappingNs).filter((v) => v instanceof Set)).toEqual([]);

    expect(parseNs.isMappingColumn("note")).toBe(true);
    expect(parseNs.isMappingColumn("extra")).toBe(false);
    expect(parseNs.isMappingMatch("no-counterpart")).toBe(true);
    expect(parseNs.isMappingMatch("extra")).toBe(false);
    expect(parseNs.isMappingBasis("definition")).toBe(true);
    expect(parseNs.isMappingBasis("extra")).toBe(false);
  });

  it("r3_no_exported_collection_can_widen_row_acceptance", () => {
    const poison = (ns: object): void => {
      for (const v of Object.values(ns)) {
        if (v instanceof Set) (v as Set<string>).add("extra");
        if (Array.isArray(v)) { try { (v as string[]).push("extra"); } catch { /* frozen */ } }
      }
    };
    poison(parseNs);
    poison(mappingNs);

    const widened = mappingNs.checkMappings([asRow({ ...BASE_ROW, extra: "x" })], [NODE_2]);
    expect(widened.ok).toBe(false);
    expect(widened.rows).toEqual([]);
    expect(widened.diagnostics.some((d) => d.code === "refstd-column-invalid")).toBe(true);
    const foreignHeader = "id,org_ref,reference_ref,reference_standard,reference_version,match,basis,extra";
    const widenedCsv = mappingNs.checkMappings(`${foreignHeader}\nm-1,org:party,ref-1,std-alpha,2.0,same,label,x`, [NODE_2]);
    expect(widenedCsv.ok).toBe(false);
    expect(widenedCsv.diagnostics.some((d) => d.code === "refstd-column-invalid")).toBe(true);

    const badMatch = mappingNs.checkMappings([asRow({ ...BASE_ROW, match: "extra" })], [NODE_2]);
    expect(badMatch.ok).toBe(false);
    expect(badMatch.diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);
    const badBasis = mappingNs.checkMappings([asRow({ ...BASE_ROW, basis: "extra" })], [NODE_2]);
    expect(badBasis.ok).toBe(false);
    expect(badBasis.diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);

    expect(mappingNs.MAPPING_COLUMNS).toHaveLength(8);
    expect(mappingNs.MAPPING_MATCH_VALUES).not.toContain("extra");
    expect(mappingNs.MAPPING_BASIS_VALUES).not.toContain("extra");
  });
});
