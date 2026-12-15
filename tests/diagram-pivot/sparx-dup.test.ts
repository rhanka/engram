// RED SH2: the duplicate-identifier law of plan section 2, owned here. One
// diagnostic `codec-duplicate-id` carries every location of the identifier —
// its part and its position in that part — and each row asserts its own
// binding outcome. Only D2 binds, and only when there is exactly one
// occurrence in each part. Erratum E1: derivation proves recomputability, not
// uniqueness, so two correctly derived equal identifiers refuse like any two
// declared ones.
import { describe, expect, it } from "vitest";
import type { SparxDuplicate, SparxIdentifier } from "../../src/diagram-pivot/sparx-ids.js";
import { checkDuplicateIds, deriveSourceId } from "../../src/diagram-pivot/sparx-ids.js";

const bindingRef = (sourceId: string) =>
  ({ dialect: "xmi-2.5.1", tool: "Sparx", extender: "ea", sourceId } as const);
const at = (sourceId: string, part: "model" | "extension", pivotKey: string, extra: Partial<SparxIdentifier> = {}): SparxIdentifier =>
  ({ ref: bindingRef(sourceId), part, pivotKey, ...extra });

// D1–D6 as the section 2 table states them: occurrences per part, outcome.
const ROWS = [
  { row: "D1", model: 2, extension: 0, binding: "none" },
  { row: "D2", model: 1, extension: 1, binding: "bound" },
  { row: "D3", model: 0, extension: 2, binding: "none" },
  { row: "D4", model: 1, extension: 2, binding: "none" },
  { row: "D5", model: 0, extension: 1, binding: "unbound" },
  { row: "D6", model: 2, extension: 2, binding: "none" },
] as const;

function occurrences(model: number, extension: number): SparxIdentifier[] {
  const ids: SparxIdentifier[] = [];
  for (let index = 0; index < model; index += 1) ids.push(at("ID-01", "model", `rec-${index}`));
  for (let index = 0; index < extension; index += 1) ids.push(at("ID-01", "extension", `ext-${index}`));
  return ids;
}

describe("sparx duplicate-identifier law (SH2)", () => {
  for (const row of ROWS) {
    it(`${row.row} with ${row.model} model and ${row.extension} extension occurrences: ${row.binding}`, () => {
      const result = checkDuplicateIds(occurrences(row.model, row.extension));
      if (result.status !== "ok") throw new Error(`law refused its input: ${JSON.stringify(result.diagnostics)}`);
      expect(result.verdicts).toHaveLength(1);
      const verdict = result.verdicts[0] as { row: string; binding: string; pivotKey?: string; diagnostic?: SparxDuplicate };
      expect(verdict.row).toBe(row.row);
      expect(verdict.binding).toBe(row.binding);
      expect(verdict.diagnostic?.code).toBe("codec-duplicate-id");
      expect(verdict.diagnostic?.kind).toBe("unverified");
      expect(verdict.diagnostic?.path).toBe("identifiers[0]");
      const locations = verdict.diagnostic?.locations ?? [];
      expect(locations).toHaveLength(row.model + row.extension);
      expect(locations).toEqual([
        ...Array.from({ length: row.model }, (_, position) => ({ part: "model", position })),
        ...Array.from({ length: row.extension }, (_, position) => ({ part: "extension", position })),
      ]);
      // Only D2 binds, and it binds the single model occurrence's pivot item.
      expect(verdict.pivotKey).toBe(row.row === "D2" ? "rec-0" : undefined);
    });
  }

  it("E1 refuses two correctly derived equal identifiers with the duplicate code", () => {
    const derivedFrom = ["archimate:element:e1", "login"];
    const sourceId = deriveSourceId("xmi-2.5.1", derivedFrom);
    const first = at(sourceId, "model", "rec-1", { derivedFrom });
    const second = at(sourceId, "model", "rec-2", { derivedFrom });
    // Both are correctly derived: each recomputes to the value it presents.
    expect([first, second].map((id) => deriveSourceId("xmi-2.5.1", id.derivedFrom ?? []))).toEqual([sourceId, sourceId]);
    const result = checkDuplicateIds([first, second]);
    if (result.status !== "ok") throw new Error(`law refused its input: ${JSON.stringify(result.diagnostics)}`);
    const verdict = result.verdicts[0] as { row: string; binding: string; diagnostic: SparxDuplicate };
    expect(verdict.row).toBe("D1");
    expect(verdict.binding).toBe("none");
    expect(verdict.diagnostic.code).toBe("codec-duplicate-id");
    expect(verdict.diagnostic.locations).toEqual([
      { part: "model", position: 0 },
      { part: "model", position: 1 },
    ]);
  });

  it("D2 binds the model-part subject whichever part is presented first", () => {
    const result = checkDuplicateIds([at("ID-01", "extension", "ext-1"), at("ID-01", "model", "rec-7")]);
    if (result.status !== "ok") throw new Error(`law refused its input: ${JSON.stringify(result.diagnostics)}`);
    const verdict = result.verdicts[0] as { row: string; binding: string; pivotKey?: string; diagnostic: SparxDuplicate };
    expect(verdict.row).toBe("D2");
    expect(verdict.binding).toBe("bound");
    expect(verdict.pivotKey).toBe("rec-7");
    expect(verdict.diagnostic.locations).toEqual([
      { part: "extension", position: 0 },
      { part: "model", position: 0 },
    ]);
  });

  it("keeps a unique identifier out of the table: no diagnostic, no bind", () => {
    const result = checkDuplicateIds([at("ID-01", "model", "rec-7"), at("ID-02", "model", "rec-8")]);
    if (result.status !== "ok") throw new Error(`law refused its input: ${JSON.stringify(result.diagnostics)}`);
    expect(result.verdicts.map(({ row }) => row)).toEqual(["unique", "unique"]);
  });
});
