import assert from "node:assert/strict";
import { describe, expect, it } from "vitest";
import { key } from "./pptx-binding-fixtures.js";
import { build, prepared } from "./pptx-deck-fixtures.js";

describe("pptx-strict", () => {
  it("accepts iconless grouping nodes joined by an exact straight assignment", () => {
    const diagrams = new Map([["s", prepared()]]);
    const verdict = build(diagrams, true);
    assert(verdict.status === "ok");
    expect(verdict.report.dispositions).toHaveLength(3);
    for (const d of verdict.report.dispositions) {
      expect(d).toMatchObject({ state: "verified", approximations: [] });
    }
  });

  it.each([
    ["end-approximated", { edge: "realization" }, "r"],
    ["route-approximated", { bend: true }, "r"],
    ["icon-dropped", { node: "goal" }, "Alpha"],
  ] as const)("refuses %s on its own primary", (loss, options, ref) => {
    const diagrams = new Map([["s", prepared("s", options)]]);
    expect(build(diagrams).status).toBe("ok");
    const verdict = build(diagrams, true);
    expect(verdict).not.toHaveProperty("bytes");
    expect(verdict).toMatchObject({
      status: "refused", diagnostics: [{ code: "codec-strict", key: key(ref, "view-s"), message: expect.stringContaining(loss) }],
    });
  });
});
