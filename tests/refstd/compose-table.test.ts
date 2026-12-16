// RED-first tests for reference-standard@1 composition table (lot N4, r4 §4).
import { describe, expect, it } from "vitest";
import {
  COMPOSITION_TABLE,
  COMPOSED_LEFT_MATCHES,
  DERIVED_MATCH_VALUES,
  composeMatch,
  type DerivedMatch,
  type PositiveMatch,
} from "../../src/refstd/compose-table.js";
import type { MappingMatch } from "../../src/refstd/mapping-types.js";

const EXPECTED_CELLS: readonly (readonly [PositiveMatch, MappingMatch, DerivedMatch])[] = [
  ["same", "same", "same"],
  ["same", "org-broader", "org-broader"],
  ["same", "org-narrower", "org-narrower"],
  ["same", "partial", "partial"],
  ["same", "no-counterpart", "no-counterpart"],
  ["org-broader", "same", "org-broader"],
  ["org-broader", "org-broader", "org-broader"],
  ["org-broader", "org-narrower", "undetermined"],
  ["org-broader", "partial", "undetermined"],
  ["org-broader", "no-counterpart", "undetermined"],
  ["org-narrower", "same", "org-narrower"],
  ["org-narrower", "org-broader", "undetermined"],
  ["org-narrower", "org-narrower", "org-narrower"],
  ["org-narrower", "partial", "undetermined"],
  ["org-narrower", "no-counterpart", "no-counterpart"],
  ["partial", "same", "partial"],
  ["partial", "org-broader", "undetermined"],
  ["partial", "org-narrower", "undetermined"],
  ["partial", "partial", "undetermined"],
  ["partial", "no-counterpart", "undetermined"],
];

describe("refstd/compose-table RED suite (N4)", () => {
  it("evaluates all 20 cells of the r4 composition table including the three r4 amendments (RED: 20 cells)", () => {
    expect(EXPECTED_CELLS).toHaveLength(20);
    expect(COMPOSED_LEFT_MATCHES).toEqual(["same", "org-broader", "org-narrower", "partial"]);
    expect(DERIVED_MATCH_VALUES).toEqual([
      "same", "org-broader", "org-narrower", "partial", "no-counterpart", "undetermined",
    ]);
    for (const [orgToCore, bridge, expected] of EXPECTED_CELLS) {
      expect(COMPOSITION_TABLE[orgToCore][bridge]).toBe(expected);
      expect(composeMatch(orgToCore, bridge)).toEqual({ ok: true, match: expected });
    }
    expect(composeMatch("org-broader", "org-narrower")).toEqual({ ok: true, match: "undetermined" });
    expect(composeMatch("org-broader", "partial")).toEqual({ ok: true, match: "undetermined" });
    expect(composeMatch("partial", "org-narrower")).toEqual({ ok: true, match: "undetermined" });
  });

  it("refuses no-counterpart on org->core, undetermined inputs, non-strings, and prototype keys without throwing", () => {
    const invalidInputs: readonly [unknown, unknown][] = [
      ["no-counterpart", "same"],
      ["no-counterpart", "org-broader"],
      ["no-counterpart", "org-narrower"],
      ["no-counterpart", "partial"],
      ["no-counterpart", "no-counterpart"],
      ["undetermined", "same"],
      ["same", "undetermined"],
      ["unknown", "same"],
      ["same", "unknown"],
      ["toString", "same"],
      ["same", "__proto__"],
      [null, "same"],
      ["same", 42],
    ];
    for (const [left, right] of invalidInputs) {
      const res = composeMatch(left, right);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.code).toBe("refstd-input-invalid");
    }
  });
});
