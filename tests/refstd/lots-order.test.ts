import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { checkLotsCsv, checkLotTable, parseLots } from "../../src/refstd/lots.js";
import type { LotRow } from "../../src/refstd/lots.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const PROJECT = join(HERE, "..", "..");
const TABLE = readFileSync(join(PROJECT, "tests", "fixtures", "refstd", "lots.csv"), "utf8");

describe("the edge table", () => {
  it("transcribes every code lot and its external prerequisites", () => {
    const rows = parseLots(TABLE);
    const code = rows.filter((row) => row.kind === "code");
    expect(rows).toHaveLength(29);
    expect(code).toHaveLength(23);
    expect(rows.filter((row) => row.kind === "external").map((row) => row.node)).toEqual([
      "P1",
      "P2",
      "P3",
      "C6",
      "E4",
      "OD-5",
    ]);
    expect(rows.find((row) => row.node === "R7")?.prerequisites).toEqual(["NC", "R4", "P1", "P2", "P3", "C6"]);
    expect(rows.find((row) => row.node === "N6b")?.prerequisites).toEqual(["NC", "N4", "N5b", "N5d", "N6o"]);
  });

  it("marks the lots that add files only", () => {
    const rows = parseLots(TABLE);
    expect(rows.filter((row) => row.filesOnly).map((row) => row.node)).toEqual([
      "NC",
      "R1",
      "R2",
      "R3",
      "R4",
      "R5",
      "R6",
      "R8",
      "N0",
      "N1",
      "N2",
      "N3",
      "N4",
      "N5a",
      "N5b",
      "N5c",
      "N5d",
      "N6a",
      "N6b",
      "N6o",
      "N7",
    ]);
  });

  it("admits the transcribed table", () => {
    const check = checkLotsCsv(TABLE);
    expect(check.refusals).toEqual([]);
    expect(check.ok).toBe(true);
  });
});

describe("the NC prerequisite", () => {
  it("refuses a code lot other than NC that lacks NC", () => {
    const csv = ["node,kind,files_only,prerequisites", "NC,code,yes,", "R1,code,yes,NC", "R2,code,yes,R1"].join("\n");
    const check = checkLotsCsv(csv);
    expect(check.ok).toBe(false);
    expect(check.refusals).toEqual([{ code: "refstd-lot-prerequisite-missing", node: "R2", chain: ["R2"] }]);
  });

  it("refuses NC holding a prerequisite", () => {
    const csv = ["node,kind,files_only,prerequisites", "NC,code,yes,S9", "R1,code,yes,NC"].join("\n");
    const check = checkLotsCsv(csv);
    expect(check.ok).toBe(false);
    expect(check.refusals).toEqual([{ code: "refstd-lot-nc-prerequisite", node: "NC", chain: ["NC"] }]);
  });

  it("refuses a cycle", () => {
    const csv = ["node,kind,files_only,prerequisites", "NC,code,yes,", "R1,code,yes,NC;R2", "R2,code,yes,NC;R1"].join(
      "\n",
    );
    const check = checkLotsCsv(csv);
    expect(check.ok).toBe(false);
    expect(check.refusals).toEqual([{ code: "refstd-lot-cycle", node: "R1", chain: ["R1", "R2", "R1"] }]);
  });

  it("accepts a code lot that depends on NC alone", () => {
    const csv = ["node,kind,files_only,prerequisites", "NC,code,yes,", "R1,code,yes,NC"].join("\n");
    expect(checkLotsCsv(csv).ok).toBe(true);
  });

  it("r1_duplicate_node_does_not_conceal_cycle_and_is_refused", () => {
    const csv = [
      "node,kind,files_only,prerequisites",
      "NC,code,yes,",
      "A,code,yes,NC;B",
      "B,code,yes,NC;A",
      "A,code,yes,NC",
    ].join("\n");
    const check = checkLotsCsv(csv);
    expect(check.ok).toBe(false);
    expect(check.refusals).toEqual([
      { code: "refstd-lot-cycle", node: "A", chain: ["A", "B", "A"] },
      { code: "refstd-lot-duplicate", node: "A", chain: ["A"] },
    ]);
    const dupOnly = ["node,kind,files_only,prerequisites", "NC,code,yes,", "A,code,yes,NC", "A,code,yes,NC"].join("\n");
    const dupCheck = checkLotsCsv(dupOnly);
    expect(dupCheck.ok).toBe(false);
    expect(dupCheck.refusals).toEqual([{ code: "refstd-lot-duplicate", node: "A", chain: ["A"] }]);
  });

  it("r1_deep_dependency_chain_does_not_overflow_stack", () => {
    const depth = 20000;
    const rows: LotRow[] = [];
    for (let i = depth - 1; i >= 1; i -= 1) {
      rows.push({ node: `L${i}`, kind: "code", filesOnly: true, prerequisites: ["NC", `L${i - 1}`] });
    }
    rows.push({ node: "L0", kind: "code", filesOnly: true, prerequisites: ["NC"] });
    rows.push({ node: "NC", kind: "code", filesOnly: true, prerequisites: [] });
    const check = checkLotTable(rows);
    expect(check.ok).toBe(true);
    expect(check.refusals).toEqual([]);
  });
});
