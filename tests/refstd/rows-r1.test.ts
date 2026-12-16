import { describe, expect, it } from "vitest";
import { checkUniqueIds, parseMultiplicity, parseNodeRows, parseRelationRows } from "../../src/refstd/rows.js";

const NODE_HEADER = "id,label,type,layer,standard,version,source_access,license_status,evidence,source_ref,definition";
const REL_HEADER = "id,type,source,target,version,evidence,source_ref,source_multiplicity,target_multiplicity";
const nrow = (id: string, label: string): string => `${id},${label},Capability,cap,std-alpha,1.0,public,open,read,doc:${label},,x`;

describe("refstd/rows review fix r1", () => {
  it("r1_large_duplicate_ids_do_not_throw_range_error", () => {
    const res = parseNodeRows(`id\n${"x\n".repeat(200000)}`);
    expect(res.ok).toBe(false);
    expect(res.diagnostics).toHaveLength(199999);
    expect(res.diagnostics.every((d) => d.code === "refstd-input-invalid" && d.subjectRef === "x")).toBe(true);
    expect(res.diagnostics.some((d) => d.path === "/rows/200000/id")).toBe(true);
  });

  it("r1_checkUniqueIds_rejects_malformed_runtime_inputs_without_throwing", () => {
    for (const bad of [null, undefined, 42, "nope", {}]) {
      const d = checkUniqueIds(bad as unknown, "rows");
      expect(d).toHaveLength(1);
      expect(d[0]).toMatchObject({ code: "refstd-input-invalid", path: "/rows", subjectRef: "rows", message: "Rows must be an array." });
    }
    const mixed = checkUniqueIds([{ id: "a" }, null, { id: 42 }, {}, { id: "a" }, { id: undefined }, "row", []] as unknown, "reg");
    expect(mixed.map((d) => [d.subjectRef, d.path, d.message])).toEqual([
      ["a", "/reg/5/id", 'Duplicate id "a".'],
      ["reg[2]", "/reg/2/id", "Row id must be a string."],
      ["reg[3]", "/reg/3/id", "Row id must be a string."],
      ["reg[4]", "/reg/4/id", "Row id must be a string."],
      ["reg[6]", "/reg/6/id", "Row id must be a string."],
      ["reg[7]", "/reg/7/id", "Row id must be a string."],
      ["reg[8]", "/reg/8/id", "Row id must be a string."],
    ]);
    expect(checkUniqueIds([], "rows")).toEqual([]);
    expect(checkUniqueIds([null] as unknown, "" as unknown)[0]?.path).toBe("/rows/1/id");
  });

  it("r1_bare_star_multiplicity_uses_dedicated_refusal_reason", () => {
    const bare = { ok: false, reason: 'Bare "*" multiplicity is refused; use "0..*" or "1..*".' };
    expect(parseMultiplicity("*")).toEqual(bare);
    expect(parseMultiplicity(" * ")).toEqual(bare);
    expect(parseMultiplicity("many")).toEqual({ ok: false, reason: 'Invalid multiplicity "many".' });
    const res = parseRelationRows(`${REL_HEADER}\nr-1,associates,n-1,n-2,1.0,read,doc:alpha/1,1,*`);
    expect(res.diagnostics.some((d) => d.message.includes('Bare "*" multiplicity is refused'))).toBe(true);
  });

  it("r1_diagnostics_sorted_exact_sequence_and_csv_row_positions_despite_skipped_rows", () => {
    const csv = [`${NODE_HEADER},notes`, "onlyone", nrow("n-2", "B"), nrow("n-1", "A"), nrow("n-1", "A2"), nrow("", "Empty")].join("\n");
    const res = parseNodeRows(csv);
    expect(res.ok).toBe(false);
    expect(res.diagnostics.map((d) => [d.code, d.subjectRef, d.path])).toEqual([
      ["refstd-column-invalid", "notes", "/header/notes"],
      ["refstd-input-invalid", "n-1", "/rows/4/id"],
      ["refstd-input-invalid", "row_1", "/rows/1"],
      ["refstd-input-invalid", "rows[5]", "/rows/5/id"],
    ]);
    const direct = checkUniqueIds([{ id: "a" }, { id: "b" }, { id: "a" }], "rows", [2, 3, 4]);
    expect(direct.map((d) => [d.subjectRef, d.path])).toEqual([["a", "/rows/4/id"]]);
  });
});
