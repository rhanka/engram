// RED SH1: the R01 to R28 coverage catalogue (plan section 3.3). An entry
// for an unknown R id is refused, and a claimed row without a witness path
// is refused. No row is claimed in advance: a claim needs its witness.
import { describe, expect, it } from "vitest";
import { ONTOLOGY_ROWS } from "../../src/diagram-pivot/codec-registry.js";
import { SPARX_COVERAGE_ENTRIES, validateSparxCoverage } from "../../src/diagram-pivot/sparx-coverage.js";

describe("sparx coverage catalogue (SH1)", () => {
  it("r1_refuses a numeric witness on unclaimed R01", () => {
    expect(validateSparxCoverage([{ row: "R01", claimed: false, witness: 42 }])).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-input-invalid", path: "coverage[0].witness" }],
    });
  });

  it("records every R01 to R28 row, none claimed in advance", () => {
    expect(SPARX_COVERAGE_ENTRIES).toHaveLength(28);
    expect(SPARX_COVERAGE_ENTRIES.map((e) => e.row)).toEqual([...ONTOLOGY_ROWS]);
    expect(SPARX_COVERAGE_ENTRIES.every((e) => e.claimed === false)).toBe(true);
    expect(Object.isFrozen(SPARX_COVERAGE_ENTRIES)).toBe(true);
    expect(SPARX_COVERAGE_ENTRIES.every((e) => Object.isFrozen(e))).toBe(true);
    expect(validateSparxCoverage(SPARX_COVERAGE_ENTRIES)).toMatchObject({ status: "ok" });
  });

  it("refuses a coverage entry for an unknown R id", () => {
    const result = validateSparxCoverage([
      { row: "R29", claimed: false },
      { row: "r01", claimed: false },
    ]);
    expect(result).toMatchObject({ status: "refused", diagnostics: [
      { code: "codec-input-invalid", path: "coverage[0].row" },
      { code: "codec-input-invalid", path: "coverage[1].row" },
    ] });
  });

  it("refuses a claimed R row without a witness path", () => {
    expect(validateSparxCoverage([{ row: "R01", claimed: true }])).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-input-invalid", path: "coverage[0].witness" }],
    });
    expect(validateSparxCoverage([{ row: "R01", claimed: true, witness: "  " }])).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-input-invalid", path: "coverage[0].witness" }],
    });
    const claimed = validateSparxCoverage([
      { row: "R01", claimed: true, witness: "tests/diagram-pivot/fixtures/oef/coverage/r01/model.oef" },
    ]);
    expect(claimed).toMatchObject({ status: "ok", entries: [{ row: "R01", claimed: true }] });
    expect(validateSparxCoverage([
      { row: "R01", claimed: false }, { row: "R01", claimed: false },
    ])).toMatchObject({ status: "refused", diagnostics: [{ code: "codec-input-invalid", path: "coverage[1].row" }] });
  });
});
