import { describe, expect, it } from "vitest";
import { CODEC_REQUEST_SCHEMA, validateCodecRequest } from "../../src/diagram-pivot/codecs.js";
import { refusalOf, codesOf, refusedPath, validRequest, diagramOf, validState } from "./port-helpers.js";
import { type SchemaNode, schemaAccepts } from "./port-schema-evaluator.js";

describe("codec-port-contract: one explicit request contract", () => {
  it("refuses a malformed prior state by field", () => {
    const cases: Array<[unknown, string, string]> = [
      [null, "codec-input-invalid", "state"],
      [[], "codec-input-invalid", "state"],
      [{ codec: "c", version: "1", payload: "{}" }, "codec-input-missing", "state.digest"],
      [{ ...validState(), digest: "A".repeat(64) }, "codec-input-invalid", "state.digest"],
      [{ ...validState(), run: "r" }, "codec-input-invalid", "state.run"],
    ];
    for (const [state, code, path] of cases) {
      const result = refusalOf(validateCodecRequest({ ...validRequest(), state }));
      expect(result.diagnostics[0]!.code).toBe(code);
      expect(result.diagnostics[0]!.path).toBe(path);
    }
  });

  it("refuses an unknown field at every level", () => {
    const atRequest = { ...validRequest(), strictness: true };
    expect(codesOf(validateCodecRequest(atRequest))).toEqual(["codec-input-invalid"]);
    expect(refusedPath(validateCodecRequest(atRequest))).toBe("strictness");

    const atDiagram = validRequest();
    delete diagramOf(atDiagram).shapes;
    (diagramOf(atDiagram) as unknown as Record<string, unknown>).composition = {};
    expect(codesOf(validateCodecRequest(atDiagram))).toEqual(["codec-input-invalid"]);
    expect(refusedPath(validateCodecRequest(atDiagram))).toBe("diagrams.section-a.composition");

    const atRank = validRequest();
    diagramOf(atRank).ranks = [{ recordRef: "ent-1", live: [0, 2], highWater: 2, retired: true }];
    expect(codesOf(validateCodecRequest(atRank))).toEqual(["codec-input-invalid"]);
    expect(refusedPath(validateCodecRequest(atRank))).toBe("diagrams.section-a.ranks[0].retired");
  });

  it("refuses a field carried with an undefined value, as the schema reads it", () => {
    for (const field of ["strict", "state"] as const) {
      const request = { ...validRequest(), [field]: undefined };
      const result = refusalOf(validateCodecRequest(request));
      expect(result.diagnostics[0]!.path).toBe(field);
      expect(result.diagnostics[0]!.code).toBe("codec-input-invalid");
      expect(schemaAccepts(CODEC_REQUEST_SCHEMA as unknown as SchemaNode, request), field).toBe(false);
    }
  });

  it("refuses a missing required input by name", () => {
    expect(codesOf(validateCodecRequest({ codec: "carrier-json" }))).toEqual(["codec-input-missing"]);
    expect(codesOf(validateCodecRequest({ codec: "carrier-json", diagrams: {} }))).toEqual(["codec-input-missing"]);
    for (const field of ["envelope", "frame", "ranks"] as const) {
      const request = validRequest();
      delete diagramOf(request)[field];
      const result = refusalOf(validateCodecRequest(request));
      expect(result.diagnostics[0]!.code).toBe("codec-input-missing");
      expect(result.diagnostics[0]!.path).toBe(`diagrams.section-a.${field}`);
    }
  });

  it("refuses an incoherent rank set under the declared rules", () => {
    const invalidRanks: unknown[] = [
      [{ recordRef: "ent-1", live: [0, 1], highWater: 0 }],
      [{ recordRef: "ent-1", live: [0, 1], highWater: 1 }, { recordRef: "ent-1", live: [2], highWater: 2 }],
      [{ recordRef: "ent-2", live: [0, 1], highWater: 1 }, { recordRef: "ent-1", live: [0, 1], highWater: 1 }],
      [{ recordRef: "", live: [0, 1], highWater: 1 }],
      [{ recordRef: "ent-1", live: [-1, 0], highWater: 0 }],
      [{ recordRef: "ent-1", live: [1, 0], highWater: 1 }],
      [{ recordRef: "ent-1", live: [0, 0], highWater: 0 }],
      [{ recordRef: "ent-1", live: [0, 1.5], highWater: 2 }],
      [{ recordRef: "ent-1", live: [], highWater: -2 }],
      [{ recordRef: "ent-1", live: [], highWater: 0.5 }],
      [{ recordRef: "ent-1" }],
      ["ent-1"],
    ];
    for (const ranks of invalidRanks) {
      const request = validRequest();
      diagramOf(request).ranks = ranks;
      const result = refusalOf(validateCodecRequest(request));
      expect(result.diagnostics[0]!.code).toBe("codec-input-invalid");
      expect(result.diagnostics[0]!.path).toMatch(/^diagrams\.section-a\.ranks/);
    }
  });

  it("omits the default rank entry (live [0], highWater 0)", () => {
    const request = validRequest();
    diagramOf(request).ranks = [{ recordRef: "ent-1", live: [0], highWater: 0 }];
    expect(codesOf(validateCodecRequest(request))).toEqual(["codec-input-invalid"]);
  });

  it("reports the same diagnostics twice (pure validator)", () => {
    const first = validateCodecRequest({ codec: 42, diagrams: {}, extra: 1 });
    const second = validateCodecRequest({ codec: 42, diagrams: {}, extra: 1 });
    expect(codesOf(first)).toEqual(["codec-input-invalid", "codec-input-missing", "codec-input-invalid"]);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(refusalOf(first).diagnostics.length).toBeGreaterThan(1);
  });
});
