// Lot SC1: closed diagnostic vocabulary and the §0 `Result` union of the status/confidence plan.
import { describe, expect, it } from "vitest";
import {
  ok,
  refuse,
  refusal,
  type Result,
  type ScDiagCode,
  type ScDiagnostic,
} from "../src/status-confidence/diagnostics.js";
import * as diagnosticsModule from "../src/status-confidence/diagnostics.js";

const diagOf = (code: ScDiagCode, path: string, detail: string): ScDiagnostic => {
  const built = refusal<never>(code, path, detail);
  if (built.ok) throw new Error("a refusal must not be a success");
  return built.diagnostics[0]!;
};
const CLOSED = {
  SC_VOCAB_FORMAT: true,
  SC_VOCAB_UNKNOWN_AXIS: true,
  SC_VOCAB_UNKNOWN_CODE: true,
  SC_VOCAB_BASIS_MISMATCH: true,
  SC_VOCAB_DUPLICATE_KEY: true,
  SC_VOCAB_MALFORMED: true,
  SC_ANN_FORMAT: true,
  SC_ANN_UNKNOWN_CODE: true,
  SC_ANN_DUPLICATE_AXIS: true,
  SC_ANN_DUPLICATE_RECORD: true,
  SC_ANN_DUPLICATE_KEY: true,
  SC_ANN_NON_JCS_CONTEXT: true,
  SC_ANN_BAD_REVISION: true,
  SC_ANN_BAD_SUBJECT_KEY: true,
  SC_ANN_MALFORMED: true,
  SC_LINK_REL_UNKNOWN: true,
  SC_LINK_SCHEME: true,
  SC_LINK_HOST: true,
  SC_LINK_USERINFO: true,
  SC_LINK_TOKEN_QUERY: true,
  SC_LINK_SOURCE_MISSING: true,
  SC_LINK_SOURCE_ID_REQUIRED: true,
  SC_LINK_CITATION_ID_FORBIDDEN: true,
  SC_LINK_ID_MISMATCH: true,
  SC_LINK_MALFORMED: true,
  SC_LINK_DUPLICATE_KEY: true,
  SC_RES_DUPLICATE_EDGE: true,
  SC_RES_MULTI_PARENT: true,
  SC_RES_CYCLE: true,
  SC_RES_DUPLICATE_RECORD: true,
  SC_RES_COVERAGE_MISMATCH: true,
  SC_RES_MALFORMED: true,
  SC_LEGACY_UNMAPPED: true,
  SC_LEGACY_DUPLICATE_KEY: true,
  SC_LEGACY_MALFORMED: true,
  SC_REALITY_INSUFFICIENT_ONLY: true,
  SC_REALITY_CONFLICT: true,
  SC_REALITY_CONTRARY: true,
  SC_REALITY_INCOMPATIBLE: true,
  SC_REALITY_MALFORMED: true,
  SC_FORMULA_UNPINNED: true,
  SC_FORMULA_PIN_MISMATCH: true,
  SC_FORMULA_COMPONENT_MISMATCH: true,
  SC_FORMULA_WEIGHT_MISSING: true,
  SC_FORMULA_UNKNOWN_CODE: true,
  SC_FORMULA_NUMERIC_DOMAIN: true,
  SC_FORMULA_INVALID_RESULT: true,
  SC_FORMULA_DUPLICATE_KEY: true,
  SC_FORMULA_MALFORMED: true,
  SC_CSV_HEADER: true,
  SC_CSV_DUPLICATE_KEY: true,
  SC_CSV_ROW: true,
  SC_CSV_CTX_MISMATCH: true,
  SC_CSV_ID_MISMATCH: true,
  SC_CSV_MALFORMED: true,
} as const satisfies Record<ScDiagCode, true>;

describe("diagnostics", () => {
  it("r1_diagnostic-is-not-exported", () => {
    expect((diagnosticsModule as Record<string, unknown>).diagnostic).toBeUndefined();
  });

  it("result-discriminates", () => {
    const success: Result<number> = ok(7);
    expect(success).toEqual({ ok: true, value: 7 });
    const failure: Result<number> = refusal<number>("SC_VOCAB_FORMAT", "format", "must be the vocabulary format");
    expect(failure.ok).toBe(false);
    if (failure.ok) throw new Error("a refusal must not carry a value");
    expect(failure.diagnostics).toHaveLength(1);
    expect(failure.diagnostics[0]).toEqual({
      code: "SC_VOCAB_FORMAT",
      path: "format",
      detail: "must be the vocabulary format",
    });
  });

  it("diagnostic-carries-the-three-fields-frozen", () => {
    const one = diagOf("SC_VOCAB_UNKNOWN_AXIS", "axes", "unknown axis");
    expect(Object.isFrozen(one)).toBe(true);
    expect(Object.keys(one)).toEqual(["code", "path", "detail"]);
    expect([one.code, one.path, one.detail]).toEqual(["SC_VOCAB_UNKNOWN_AXIS", "axes", "unknown axis"]);
  });

  it("closed-code-union", () => {
    const codes = Object.keys(CLOSED) as readonly ScDiagCode[];
    expect(codes).toHaveLength(55);
    expect(codes.every((code) => /^SC_(VOCAB|ANN|LINK|RES|LEGACY|REALITY|FORMULA|CSV)_/.test(code))).toBe(true);
    const built: readonly ScDiagnostic[] = codes.map((code) => diagOf(code, "vocabulary", "closed"));
    expect(built.map((one) => one.code)).toEqual(codes);
  });

  it("refuse-keeps-the-given-order", () => {
    const first = diagOf("SC_VOCAB_MALFORMED", "vocabulary", "not plain JSON");
    const second = diagOf("SC_VOCAB_UNKNOWN_CODE", "axes.fidelity.values", "unknown code");
    const refusal = refuse<never>(first, second);
    if (refusal.ok) throw new Error("a refusal must not carry a value");
    expect(refusal.diagnostics).toEqual([first, second]);
    expect(Object.isFrozen(refusal.diagnostics)).toBe(true);
  });
});
