import { describe, expect, it } from "vitest";
import {
  LinkedRefusal, REFUSAL_CODES, WALK_DEFAULTS, WALK_MAX, QUERY_LIMITS, validateLimits,
} from "../src/retrieval/linked/index.js";

describe("linked-limits", () => {
  it("freezes the v1 defaults, ceilings and refusal vocabulary", () => {
    expect(WALK_DEFAULTS).toStrictEqual({ hops: 2, seeds: 8, nodes: 250, edges: 1000, entries: 16 });
    expect(WALK_MAX).toStrictEqual({ hops: 4, seeds: 32, nodes: 1000, edges: 4000, entries: 32 });
    expect(QUERY_LIMITS).toStrictEqual({
      searchDefault: 40, searchMax: 100, scalars: 256, terms: 32, subqueries: 3, redirects: 3,
    });
    expect(REFUSAL_CODES).toStrictEqual([
      "invalid_input", "unsupported_version", "integrity_failure", "unavailable_data", "stale_snapshot",
      "permission_loss", "cancellation", "deadline", "closed_session",
    ]);
    for (const value of [WALK_DEFAULTS, WALK_MAX, QUERY_LIMITS, REFUSAL_CODES]) expect(Object.isFrozen(value)).toBe(true);
    for (const code of REFUSAL_CODES) expect(new LinkedRefusal(code).code).toBe(code);
  });

  it("accepts boundaries, zero hops, empty search and supplementary scalars", () => {
    validateLimits({ hops: 0, text: "" });
    validateLimits({ ...WALK_MAX, limit: 100, redirects: 3, text: "💡".repeat(256), subqueries: ["a ".repeat(32), "b", "c"] });
  });

  it("returns typed refusals for malformed JS inputs", () => {
    for (const request of [null, [], "1", { subqueries: "x" }, { text: null }, { limit: "1" }]) {
      expect(() => validateLimits(request as never)).toThrow(expect.objectContaining({ code: "invalid_input" }));
    }
  });

  it.each([
    ...Object.entries(WALK_MAX).map(([key, n]) => ({ [key]: n + 1 })),
    { limit: 101 }, { redirects: 4 }, { hops: -1 }, { hops: 1.5 }, { seeds: NaN }, { edges: Infinity },
    { text: "💡".repeat(257) }, { text: "a ".repeat(33) }, { text: "é-".repeat(33) }, { text: "\uDC00" },
    { subqueries: ["a", "b", "c", "d"] }, { subqueries: ["a", "b ".repeat(33)] }, { subqueries: ["a".repeat(257)] },
  ])("refuses over-budget or invalid requests %#", request => {
    expect(() => validateLimits(request)).toThrow(expect.objectContaining({ code: "invalid_input" }));
  });
});
