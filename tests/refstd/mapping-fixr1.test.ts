// RED-first regression and hostile-input tests for refstd R5 fix r1.
import { describe, expect, it } from "vitest";
import type { NodeRow, StandardRow } from "../../src/refstd/rows.js";
import { checkMappings, parseMappingRows, type MappingReferenceInput, type MappingRow } from "../../src/refstd/mapping.js";

const HDR = "id,org_ref,reference_ref,reference_standard,reference_version,match,basis,note";
const STD_2: StandardRow = {
  id: "std-alpha", label: "Alpha", kind: "external", sector: "sec-1", version: "2.0",
  source_access: "public", license_status: "open", evidence: "read", source_ref: "doc:a/s", definition: "Alpha",
};
const NODE_2: NodeRow = {
  id: "ref-1", label: "Party", type: "InformationClass", layer: "l-info", standard: "std-alpha", version: "2.0",
  source_access: "public", license_status: "open", evidence: "read", source_ref: "doc:a/1", definition: "Party def.",
};
const NODE_2_NODEF: NodeRow = { ...NODE_2, id: "ref-2", definition: "" };
const NODE_1: NodeRow = { ...NODE_2, id: "ref-old", version: "1.0" };
const BASE_ROW: MappingRow = {
  id: "m-1", org_ref: "org:party", reference_ref: "ref-1", reference_standard: "std-alpha",
  reference_version: "2.0", match: "same", basis: "definition", note: "",
};

describe("refstd/mapping fix r1 regressions (R5)", () => {
  it("BLOCKING1 rejects object rows with unknown, non-enumerable, or symbol own keys", () => {
    const r1 = checkMappings([{ ...BASE_ROW, extra: "x" } as unknown as MappingRow], [NODE_2]);
    expect(r1.ok).toBe(false);
    expect(r1.rows).toEqual([]);
    expect(r1.diagnostics.some((d) => d.code === "refstd-column-invalid")).toBe(true);

    const hiddenExtra = Object.defineProperty({ ...BASE_ROW }, "hidden", { value: "x", enumerable: false });
    const r2 = checkMappings([hiddenExtra as MappingRow], [NODE_2]);
    expect(r2.ok).toBe(false);
    expect(r2.rows).toEqual([]);
    expect(r2.diagnostics.some((d) => d.code === "refstd-column-invalid")).toBe(true);

    const r3 = checkMappings([{ ...BASE_ROW, [Symbol("k")]: "x" } as unknown as MappingRow], [NODE_2]);
    expect(r3.ok).toBe(false);
    expect(r3.rows).toEqual([]);

    const hiddenKnown = Object.defineProperty({ ...BASE_ROW }, "note", { value: "", enumerable: false });
    expect(checkMappings([hiddenKnown as MappingRow], [NODE_2]).ok).toBe(false);
  });

  it("BLOCKING2 enforces authoritative standard version on ordinary mappings", () => {
    const oldRow: MappingRow = { ...BASE_ROW, reference_ref: "ref-old", reference_version: "1.0", basis: "label" };
    const rStd = checkMappings([oldRow], { nodes: [NODE_1, NODE_2], standards: [STD_2] });
    expect(rStd.ok).toBe(false);
    expect(rStd.rows).toEqual([]);
    expect(rStd.diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned" && d.subjectRef === "m-1")).toBe(true);

    const rMap = checkMappings([oldRow], { nodes: [NODE_1], standardVersions: { "std-alpha": "2.0" } });
    expect(rMap.ok).toBe(false);
    expect(rMap.rows).toEqual([]);
    expect(rMap.diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned")).toBe(true);

    const rUnk = checkMappings([BASE_ROW], { nodes: [NODE_2], standards: [{ ...STD_2, version: "unknown" }] });
    expect(rUnk.ok).toBe(false);
    expect(rUnk.diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned")).toBe(true);
  });

  it("MAJOR1 never throws on throwing getters or proxies in reference or mappings", () => {
    const boom = (): never => { throw new Error("boom"); };
    const badRef = { get nodes() { return boom(); } } as unknown as MappingReferenceInput;
    const badNode = { ...NODE_2, get version() { return boom(); } } as unknown as NodeRow;
    const badRefProxy = new Proxy({}, { ownKeys: boom, get: boom }) as unknown as MappingReferenceInput;
    for (const ref of [badRef, [badNode], badRefProxy]) {
      const res = checkMappings([BASE_ROW], ref);
      expect(res.ok).toBe(false);
      expect(res.rows).toEqual([]);
      expect(res.diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);
    }
    const badRow = { ...BASE_ROW, get id() { return boom(); } } as unknown as MappingRow;
    for (const input of [[badRow], [new Proxy(BASE_ROW, { get: boom })], new Proxy([BASE_ROW], { get: boom })]) {
      const res = checkMappings(input, [NODE_2]);
      expect(res.ok).toBe(false);
      expect(res.rows).toEqual([]);
      expect(res.diagnostics.some((d) => d.code === "refstd-input-invalid")).toBe(true);
    }
  });

  it("MAJOR2 handles large duplicate-ID inputs without RangeError", () => {
    const count = 135_000;
    const resObj = checkMappings(Array.from({ length: count }, () => ({ ...BASE_ROW, basis: "label" as const })), [NODE_2]);
    expect(resObj.ok).toBe(false);
    expect(resObj.rows).toEqual([]);
    expect(resObj.diagnostics.length).toBeGreaterThanOrEqual(count - 1);
    expect(resObj.diagnostics[0]?.code).toBe("refstd-input-invalid");

    const bigCsv = `${HDR}\n${Array.from({ length: count }, () => "m-1,org:party,ref-1,std-alpha,2.0,same,label,").join("\n")}`;
    const resCsv = parseMappingRows(bigCsv);
    expect(resCsv.ok).toBe(false);
    expect(resCsv.rows).toEqual([]);
    expect(resCsv.diagnostics.length).toBeGreaterThanOrEqual(count - 1);
  });

  it("MAJOR3 refuses no-counterpart on ambiguous mixed node versions unless authoritative standard resolves it", () => {
    const nc1: MappingRow = { ...BASE_ROW, reference_ref: "", reference_version: "1.0", match: "no-counterpart", basis: "expert" };
    const nc2: MappingRow = { ...nc1, reference_version: "2.0" };
    for (const row of [nc1, nc2]) {
      const res = checkMappings([row], [NODE_1, NODE_2]);
      expect(res.ok).toBe(false);
      expect(res.rows).toEqual([]);
      expect(res.diagnostics.some((d) => d.code === "refstd-mapping-version-unpinned")).toBe(true);
    }
    expect(checkMappings([nc2], { nodes: [NODE_1, NODE_2], standards: [STD_2] }).ok).toBe(true);
    expect(checkMappings([nc1], { nodes: [NODE_1, NODE_2], standards: [STD_2] }).ok).toBe(false);
  });

  it("MAJOR4 isolates duplicate-header rejection on an otherwise valid header", () => {
    const dupHeader = `${HDR},note\nm-1,org:party,ref-1,std-alpha,2.0,same,label,ok,dup`;
    const parsed = parseMappingRows(dupHeader);
    expect(parsed.ok).toBe(false);
    expect(parsed.rows).toEqual([]);
    expect(parsed.diagnostics).toHaveLength(1);
    expect(parsed.diagnostics[0]?.code).toBe("refstd-input-invalid");
    expect(parsed.diagnostics[0]?.path).toBe("/header/note");
    expect(checkMappings(dupHeader, [NODE_2]).diagnostics.some((d) => d.path === "/header/note")).toBe(true);
  });

  it("MINOR preserves original source indices after skipped malformed rows for CSV and objects", () => {
    const rCsv = checkMappings(`${HDR}\nbad,short\nm-2,org:role,ref-2,std-alpha,2.0,same,definition,`, [NODE_2_NODEF]);
    expect(rCsv.ok).toBe(false);
    expect(rCsv.diagnostics.some((d) => d.path === "/mappings/2/basis")).toBe(true);
    expect(rCsv.diagnostics.some((d) => d.path === "/mappings/1/basis")).toBe(false);

    const badObj = { ...BASE_ROW, id: 99 } as unknown as MappingRow;
    const rObj = checkMappings([badObj, { ...BASE_ROW, id: "m-2", reference_ref: "ref-2", basis: "definition" }], [NODE_2_NODEF]);
    expect(rObj.ok).toBe(false);
    expect(rObj.diagnostics.some((d) => d.path === "/mappings/1/basis")).toBe(true);
    expect(rObj.diagnostics.some((d) => d.path === "/mappings/0/basis")).toBe(false);
  });

  it("reads each field once, rejects hostile extras/inherited rows, and returns detached copies", () => {
    let rowReads = 0; let nodeReads = 0; let stdReads = 0;
    const row = { ...BASE_ROW, get reference_version() { rowReads++; return rowReads === 1 ? "2.0" : "1.0"; } };
    const node = { ...NODE_2, get version() { nodeReads++; return "2.0"; } };
    const std = { ...STD_2, get version() { stdReads++; return "2.0"; } };
    const ok = checkMappings([row], { nodes: [node], standards: [std] });
    expect(ok.ok).toBe(true);
    expect([rowReads, nodeReads, stdReads]).toEqual([1, 1, 1]);
    expect(ok.rows[0]?.reference_version).toBe("2.0");

    const mutable: MappingRow = { ...BASE_ROW };
    const res = checkMappings([mutable], [NODE_2]);
    (res.rows[0] as { note: string }).note = "mutated";
    expect(mutable.note).toBe("");
    expect(checkMappings([Object.create(BASE_ROW) as MappingRow], [NODE_2]).ok).toBe(false);
    expect(checkMappings([BASE_ROW], { nodes: [NODE_2], [Symbol("x")]: 1 } as unknown as MappingReferenceInput).ok).toBe(false);
    expect(checkMappings([BASE_ROW], [{ ...NODE_2, [Symbol("x")]: 1 } as unknown as NodeRow]).ok).toBe(false);
    expect(checkMappings(Object.assign([BASE_ROW], { extra: 1 }), [NODE_2]).ok).toBe(false);
  });
});
