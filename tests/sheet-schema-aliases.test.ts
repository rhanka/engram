import { describe, expect, it } from "vitest";
import { DIAGRAM_SEMANTIC_SCHEMA, DIAGRAM_VIEW_SCHEMA, DIAGRAM_VIEW_SCHEMA_V2 } from "../src/ontology-guardian/diagram-schemas.js";
import { resolveSheetSelector, SHEET_SCHEMA_ALIASES, SHEET_SCHEMA_FAMILY, type SheetSelector } from "../src/sheet-ontology/sheet-schema-aliases.js";

const admit = (selector: SheetSelector) => {
  const res = resolveSheetSelector(selector);
  if (!res.ok) throw new Error(`expected ${selector.family}:${selector.spelling} to resolve, got ${res.code}`);
  return res;
};
const okView = (spelling: string) => admit({ family: "view", spelling });

describe("sheet-schema-aliases selector resolution (P3)", () => {
  it("resolves the baseline semantic pair and both view selectors independently of the format marker", () => {
    // The format marker is never an input: the same pair and view string under `/1` and under `/0.1.0`.
    const under = (format: string) => {
      const marker = `format: ${format}\ndocumentId: document:demo\nschemaVersion:\n  major: 1\n  minor: 1\nrevision: 1\nviewSchemaVersion: "2"`;
      const pair = /major: (\d+)\n {2}minor: (\d+)/.exec(marker)!;
      return [admit({ family: "semantic", spelling: `${pair[1]}.${pair[2]}` }), admit({ family: "view", spelling: /viewSchemaVersion: "(\d+)"/.exec(marker)![1]! })];
    };
    const legacy = under("engram.sheet-diagram/1"), canonical = under("engram.sheet-diagram/0.1.0");
    expect(legacy).toEqual(canonical);
    expect(legacy.map((b) => [b.spelling, b.coordinate])).toEqual([["1.1", "0.1.0"], ["2", "0.2.0"]]);
    expect(["1", "2", "0.1.0", "0.2.0"].map((s) => okView(s).coordinate)).toEqual(["0.1.0", "0.2.0", "0.1.0", "0.2.0"]);
  });

  it("carries the exact source schema digest and original identity of the governed schemas", () => {
    expect(SHEET_SCHEMA_ALIASES.bindings.map((b) => b.digest)).toEqual([DIAGRAM_SEMANTIC_SCHEMA.digest, DIAGRAM_VIEW_SCHEMA.digest, DIAGRAM_VIEW_SCHEMA_V2.digest]);
    expect(["1", "2"].map((s) => okView(s).original)).toEqual(["engram:diagram-view-schema/1", "engram:diagram-view-schema/2"]);
    expect(admit({ family: "semantic", spelling: "1.1" })).toMatchObject({ spelling: "1.1", coordinate: "0.1.0", version: "0.1.0" });
    expect([Object.isFrozen(SHEET_SCHEMA_ALIASES), Object.isFrozen(SHEET_SCHEMA_ALIASES.bindings)]).toEqual([true, true]);
  });

  it("refuses an embedded digest that is not the exact source view-schema digest", () => {
    expect(resolveSheetSelector({ family: "view", spelling: "2", digest: DIAGRAM_VIEW_SCHEMA.digest })).toEqual({ ok: false, code: "pin-mismatch" });
  });

  it("refuses unknown selectors with a closed code", () => {
    expect(["3", "0.3.0", "", "1.1", "2.0"].map((spelling) => resolveSheetSelector({ family: "view", spelling }))).toEqual(Array(5).fill({ ok: false, code: "unknown-alias" }));
    expect(["2.0", "1.2", "1.5", "0.1.0.0", "1"].map((spelling) => resolveSheetSelector({ family: "semantic", spelling }))).toEqual(Array(5).fill({ ok: false, code: "unknown-alias" }));
  });

  it("refuses conflicting selectors: the tuple says 1.1 while the canonical spelling says 0.2.0", () => {
    const ports = { checkGrammar: () => true, verifyPin: () => true };
    expect(SHEET_SCHEMA_ALIASES.resolve({ family: SHEET_SCHEMA_FAMILY, namespace: "semantic", legacy: "1.1", tuple: [0, 2, 0] }, ports)).toEqual({ ok: false, code: "conflicting-fields" });
    expect(SHEET_SCHEMA_ALIASES.resolve({ family: SHEET_SCHEMA_FAMILY, namespace: "view", legacy: "2", tuple: [0, 2, 0] }, ports)).toMatchObject({ ok: true, coordinate: "0.2.0" });
    expect(resolveSheetSelector({ family: "semantic", spelling: "1.1", canonical: "0.2.0" })).toEqual({ ok: false, code: "conflicting-fields" });
    expect(resolveSheetSelector({ family: "semantic", spelling: "1.1", canonical: "0.1.0" })).toMatchObject({ ok: true, coordinate: "0.1.0" });
  });
});
