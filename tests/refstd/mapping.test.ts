// RED-first tests for reference-standard@1 mapping validation (lot R5).
import { describe, expect, it } from "vitest";
import type { NodeRow, StandardRow } from "../../src/refstd/rows.js";
import {
  MAPPING_BASIS_VALUES,
  MAPPING_COLUMNS,
  MAPPING_MATCH_VALUES,
  checkMappings,
  parseMappingRows,
  type MappingRow,
} from "../../src/refstd/mapping.js";

const MAP_HEADER = "id,org_ref,reference_ref,reference_standard,reference_version,match,basis,note";

const REF_STANDARDS: readonly StandardRow[] = [
  { id: "std-alpha", label: "Alpha", kind: "external", sector: "sec-1", version: "2.0", source_access: "public", license_status: "open", evidence: "read", source_ref: "doc:alpha/std", definition: "Alpha root" },
];

const REF_NODES: readonly NodeRow[] = [
  { id: "ref-1", label: "Party Core", type: "InformationClass", layer: "l-info", standard: "std-alpha", version: "2.0", source_access: "public", license_status: "open", evidence: "read", source_ref: "doc:alpha/1", definition: "Synthetic party definition." },
  { id: "ref-2", label: "Account Role", type: "InformationClass", layer: "l-info", standard: "std-alpha", version: "2.0", source_access: "public", license_status: "unverified", evidence: "snippet", source_ref: "doc:alpha/2", definition: "" },
  { id: "ref-unk", label: "Unversioned Node", type: "InformationClass", layer: "l-info", standard: "std-alpha", version: "unknown", source_access: "public", license_status: "unverified", evidence: "snippet", source_ref: "doc:alpha/3", definition: "" },
];

describe("refstd/mapping RED suite (R5)", () => {
  it("accepts clean tenant mappings with BOM, optional note omission, label basis on unverified, and no-counterpart", () => {
    const csv = [
      `\uFEFF${MAP_HEADER}`,
      'm-1,org:party,ref-1,std-alpha,2.0,same,definition,"Exact synthetic match"',
      "m-2,org:role,ref-2,std-alpha,2.0,org-broader,label,",
      "m-3,org:legacy,,std-alpha,2.0,no-counterpart,expert,Reviewed absence",
    ].join("\r\n");
    const parsed = parseMappingRows(csv);
    expect(parsed.ok).toBe(true);
    expect(parsed.rows).toHaveLength(3);
    expect(parsed.rows[0]?.note).toBe("Exact synthetic match");

    const checked = checkMappings(csv, { nodes: REF_NODES, standards: REF_STANDARDS });
    expect(checked.ok).toBe(true);
    expect(checked.diagnostics).toEqual([]);
    expect(checked.rows).toHaveLength(3);

    const noNoteCsv = [
      "id,org_ref,reference_ref,reference_standard,reference_version,match,basis",
      "m-4,org:role,ref-2,std-alpha,2.0,partial,structure",
    ].join("\n");
    expect(checkMappings(noNoteCsv, REF_NODES).ok).toBe(true);
    expect(MAPPING_COLUMNS).toHaveLength(8);
    expect(MAPPING_MATCH_VALUES).toEqual(["same", "org-broader", "org-narrower", "partial", "no-counterpart"]);
    expect(MAPPING_BASIS_VALUES).toEqual(["label", "definition", "structure", "expert"]);
  });

  it("refuses missing, unknown, header-omitted, or stale reference_version and mismatched reference_standard (RED: version missing or stale)", () => {
    const missingVer = `${MAP_HEADER}\nm-1,org:party,ref-1,std-alpha,,same,label,`;
    const unknownVer = `${MAP_HEADER}\nm-1,org:party,ref-1,std-alpha,unknown,same,label,`;
    const noVerCol = "id,org_ref,reference_ref,reference_standard,match,basis\nm-1,org:party,ref-1,std-alpha,same,label";
    for (const csv of [missingVer, unknownVer, noVerCol]) {
      const p = parseMappingRows(csv);
      expect(p.ok).toBe(false);
      expect(p.diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned")).toBe(true);
      const c = checkMappings(csv, REF_NODES);
      expect(c.ok).toBe(false);
      expect(c.diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned")).toBe(true);
    }
    expect(parseMappingRows("id,org_ref,reference_ref,reference_standard,match,basis").diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned" && d.path === "/header/reference_version")).toBe(true);

    const staleVer = `${MAP_HEADER}\nm-1,org:party,ref-1,std-alpha,1.0,same,label,`;
    const staleRes = checkMappings(staleVer, REF_NODES);
    expect(staleRes.ok).toBe(false);
    expect(staleRes.rows).toEqual([]);
    expect(staleRes.diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned" && d.subjectRef === "m-1")).toBe(true);

    const wrongStd = `${MAP_HEADER}\nm-1,org:party,ref-1,std-beta,2.0,same,label,`;
    expect(checkMappings(wrongStd, REF_NODES).diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned")).toBe(true);

    const nodeUnkVer = `${MAP_HEADER}\nm-1,org:unk,ref-unk,std-alpha,2.0,same,label,`;
    expect(checkMappings(nodeUnkVer, REF_NODES).diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned")).toBe(true);

    const staleNoCounterpart = `${MAP_HEADER}\nm-1,org:legacy,,std-alpha,1.0,no-counterpart,expert,`;
    expect(checkMappings(staleNoCounterpart, { nodes: REF_NODES, standards: REF_STANDARDS }).diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned")).toBe(true);
  });

  it("refuses definition basis when the reference node has no definition (RED: definition basis without definition)", () => {
    const noDefCsv = `${MAP_HEADER}\nm-1,org:role,ref-2,std-alpha,2.0,same,definition,`;
    const res = checkMappings(noDefCsv, REF_NODES);
    expect(res.ok).toBe(false);
    expect(res.rows).toEqual([]);
    expect(res.diagnostics.some((d) => d.code === "refstd-input-invalid" && d.subjectRef === "m-1")).toBe(true);

    const blankDefNode: NodeRow = { ...REF_NODES[0]!, id: "ref-blank", definition: "   " };
    const blankRow: MappingRow = {
      id: "m-2", org_ref: "org:blank", reference_ref: "ref-blank", reference_standard: "std-alpha",
      reference_version: "2.0", match: "same", basis: "definition", note: "",
    };
    const resObj = checkMappings([blankRow], [blankDefNode]);
    expect(resObj.ok).toBe(false);
    expect(resObj.diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);

    const ncDefCsv = `${MAP_HEADER}\nm-3,org:legacy,,std-alpha,2.0,no-counterpart,definition,`;
    expect(checkMappings(ncDefCsv, REF_NODES).diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);
  });

  it("refuses foreign columns, duplicate ids, invalid match/basis, and reference_ref mismatches", () => {
    const foreignCol = `${MAP_HEADER},extra\nm-1,org:party,ref-1,std-alpha,2.0,same,label,,x`;
    expect(parseMappingRows(foreignCol).diagnostics.some((d) => d.code === "refstd-column-invalid")).toBe(true);

    const dupId = `${MAP_HEADER}\nm-1,org:a,ref-1,std-alpha,2.0,same,label,\nm-1,org:b,ref-2,std-alpha,2.0,partial,label,`;
    expect(parseMappingRows(dupId).diagnostics.some((d) => d.code === "refstd-input-invalid" && d.subjectRef === "m-1")).toBe(true);

    const derivedMatch = `${MAP_HEADER}\nm-1,org:a,ref-1,std-alpha,2.0,undetermined,label,`;
    expect(parseMappingRows(derivedMatch).diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);

    const badBasis = `${MAP_HEADER}\nm-1,org:a,ref-1,std-alpha,2.0,same,guess,`;
    expect(parseMappingRows(badBasis).diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);

    const ncWithRef = `${MAP_HEADER}\nm-1,org:a,ref-1,std-alpha,2.0,no-counterpart,expert,`;
    expect(parseMappingRows(ncWithRef).diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);

    const posNoRef = `${MAP_HEADER}\nm-1,org:a,,std-alpha,2.0,same,label,`;
    expect(parseMappingRows(posNoRef).diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);

    const unknownRef = `${MAP_HEADER}\nm-1,org:a,ref-missing,std-alpha,2.0,same,label,`;
    expect(checkMappings(unknownRef, REF_NODES).diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);
  });

  it("returns closed results and never throws on malformed or prototype-key inputs", () => {
    for (const bad of [null, undefined, 42, "", '"unclosed', "id,id\na,b"]) {
      const p = parseMappingRows(bad);
      expect(p.ok).toBe(false);
      expect(p.rows).toEqual([]);
      expect(p.diagnostics.length).toBeGreaterThan(0);

      const c = checkMappings(bad as unknown as string, REF_NODES);
      expect(c.ok).toBe(false);
      expect(c.rows).toEqual([]);
      expect(c.diagnostics.length).toBeGreaterThan(0);
    }
    const protoRef = `${MAP_HEADER}\nm-1,org:a,toString,std-alpha,2.0,same,label,`;
    expect(checkMappings(protoRef, REF_NODES).diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);
    const badRefInput = checkMappings([], null as unknown as readonly NodeRow[]);
    expect(badRefInput.ok).toBe(false);
    expect(badRefInput.diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);
  });
});
