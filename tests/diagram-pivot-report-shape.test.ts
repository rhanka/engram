import { describe, expect, it } from "vitest";
import { missingReport, plannedReport, verifiedReport } from "../src/diagram-pivot/codecs.js";

const key = { sectionId: "section-a", key: "a-key" };
const input = { expected: [key], found: [key], pivot: "full" } as const;

describe("closed report input", () => {
  it.each([
    ["unknown top-level field", { ...input, extra: true }, "extra"],
    ["unknown expected field", { ...input, expected: [{ ...key, extra: true }] }, "expected[0].extra"],
    ["unknown found field", { ...input, found: [{ ...key, extra: true }] }, "found[0].extra"],
    ["unknown approximation", { ...input, found: [{ ...key, approximations: ["unknown"] }] }, "found[0].approximations[0]"],
    ["malformed approximations", { ...input, found: [{ ...key, approximations: 42 }] }, "found[0].approximations"],
    ["invalid pivot", { ...input, pivot: "higher" }, "pivot"],
    ["invalid fit", { ...input, fit: "higher" }, "fit"],
    ["invalid strict flag", { ...input, strict: "true" }, "strict"],
  ])("refuses %s", (_name, value, path) => {
    expect(verifiedReport(value as never)).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-input-invalid", path }],
    });
  });

  it("refuses invalid plan options even though its pivot is always none", () => {
    expect(plannedReport({ keys: [key], pivot: "higher", fit: "higher" } as never)).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-input-invalid", path: "fit" },
        { code: "codec-input-invalid", path: "pivot" }],
    });
  });

  it("refuses a verify observation without a foreign ID and a bad outcome", () => {
    expect(missingReport({ ...input, bindings: [], outcomes: [{ ...key, outcome: "unknown" }] } as never)).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-input-invalid", path: "found[0].foreignId" },
        { code: "codec-input-invalid", path: "outcomes[0].outcome" }],
    });
  });

  it("keeps NUL-containing section and key components distinct", () => {
    const pair = [{ sectionId: "a", key: "b\0c" }, { sectionId: "a\0b", key: "c" }];
    expect(verifiedReport({ expected: pair, found: pair, pivot: "full" })).toMatchObject({
      status: "ok", report: { formalPivot: "full", dispositions: [
        { ...pair[0], state: "verified" }, { ...pair[1], state: "verified" },
      ] },
    });
  });
});
