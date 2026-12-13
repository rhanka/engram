import { describe, expect, it } from "vitest";
import { missingReport } from "../src/diagram-pivot/codecs.js";

const expected = [{ sectionId: "section-a", key: "k1ynfzf4hgxc3msuueynevyfpsde" }];
const found = { ...expected[0]!, foreignId: "f-1" };
const input = {
  expected,
  bindings: [{ foreignId: "f-1", key: found.key, viewId: "view-1", recordRef: "ent-1", n: 0, retired: false }],
  outcomes: [{ ...expected[0]!, outcome: "done" }],
  pivot: "partial",
} as const;

describe("remote verify evidence", () => {
  it("marks an absent completed object missing", () => {
    expect(missingReport({ ...input, found: [] })).toMatchObject({
      status: "ok",
      report: { formalPivot: "none", dispositions: [{ state: "missing" }] },
    });
  });

  it("marks a doubled key missing and reports drift", () => {
    expect(missingReport({ ...input, found: [found, { ...found, foreignId: "f-copy" }] })).toMatchObject({
      status: "ok",
      report: { formalPivot: "none", dispositions: [{ state: "missing" }] },
      diagnostics: [{ code: "codec-remote-drift" }],
    });
  });

  it("marks an unbound foreign object bearing the expected key missing", () => {
    expect(missingReport({ ...input, found: [{ ...found, foreignId: "f-copy" }] })).toMatchObject({
      status: "ok",
      report: { formalPivot: "none", dispositions: [{ state: "missing" }] },
      diagnostics: [{ code: "codec-remote-drift" }],
    });
  });

  it.each(["abandoned", "failed"] as const)("marks the %s operation missing despite the read", (outcome) => {
    expect(missingReport({ ...input, found: [found], outcomes: [{ ...expected[0]!, outcome }] })).toMatchObject({
      status: "ok",
      report: { formalPivot: "none", dispositions: [{ state: "missing" }] },
    });
  });

  it("marks a live binding without a completed outcome missing", () => {
    expect(missingReport({ ...input, found: [found], outcomes: [] })).toMatchObject({
      status: "ok",
      report: { formalPivot: "none", dispositions: [{ state: "missing" }] },
    });
  });

  it("marks a retired binding missing", () => {
    expect(missingReport({
      ...input, found: [found], bindings: [{ ...input.bindings[0], retired: true }],
    })).toMatchObject({
      status: "ok",
      report: { formalPivot: "none", dispositions: [{ state: "missing" }] },
    });
  });

  it("verifies one live bound object with a completed outcome", () => {
    expect(missingReport({ ...input, found: [found] })).toMatchObject({
      status: "ok",
      report: { formalPivot: "partial", dispositions: [{ state: "verified" }] },
      diagnostics: [],
    });
  });

  it("keeps verified dispositions but blocks the pivot for a stray key", () => {
    expect(missingReport({ ...input, found: [found, { ...found, key: "stray", foreignId: "f-stray" }] }))
      .toMatchObject({
        status: "ok",
        report: { formalPivot: "none", dispositions: [{ state: "verified" }] },
        diagnostics: [{ kind: "blocked", code: "codec-remote-drift", key: "stray" }],
      });
  });

  it("omits ambiguous approximations in either extraction order", () => {
    const first = { ...found, approximations: ["icon-dropped"] as const };
    const second = { ...found, foreignId: "f-copy", approximations: ["style-dropped"] as const };
    const forward = missingReport({ ...input, found: [first, second] });
    const reverse = missingReport({ ...input, found: [second, first] });
    expect(forward).toEqual(reverse);
    expect(forward).toMatchObject({
      status: "ok",
      report: { formalPivot: "none", dispositions: [{ state: "missing", approximations: [] }] },
    });
  });
});
