import { describe, expect, it } from "vitest";
import {
  PROACTIVE_ROLE_AMBIGUITY_MARGIN_BPS,
  PROACTIVE_ROLE_MAX_TIEBREAK_OPTIONS,
  PROACTIVE_ROLE_MIN_TIEBREAK_OPTIONS,
  PROACTIVE_ROLE_TIEBREAK_TIMEOUT_MS,
  PROACTIVE_ROLE_TOP1_FLOOR_BPS,
  PROACTIVE_TIEBREAK_REFUSAL_CODES,
  isAmbiguousTopTwo,
} from "../src/h2a-lineage/role-decision-port.js";

describe("proactive role tie-break port", () => {
  it("pins the Stage-2 gate constants of S4 section 2.2 and OQ-S4-2", () => {
    expect(PROACTIVE_ROLE_TOP1_FLOOR_BPS).toBe(4_500);
    expect(PROACTIVE_ROLE_AMBIGUITY_MARGIN_BPS).toBe(1_500);
    expect(PROACTIVE_ROLE_TIEBREAK_TIMEOUT_MS).toBe(300);
    expect(PROACTIVE_ROLE_MIN_TIEBREAK_OPTIONS).toBe(2);
    expect(PROACTIVE_ROLE_MAX_TIEBREAK_OPTIONS).toBe(6);
    expect(PROACTIVE_TIEBREAK_REFUSAL_CODES).toEqual([
      "TIEBREAK_PROVIDER_UNAVAILABLE",
      "TIEBREAK_TIMEOUT",
      "TIEBREAK_AMBIGUOUS_DISPATCH",
      "TIEBREAK_DEGRADED",
    ]);
  });

  it("opens Stage-2 only for top1 >= 4500 with 0 < top1 - top2 < 1500", () => {
    expect(isAmbiguousTopTwo(4_500, 4_499)).toBe(true);
    expect(isAmbiguousTopTwo(5_999, 4_500)).toBe(true);
    expect(isAmbiguousTopTwo(4_500, 4_500)).toBe(false);
    expect(isAmbiguousTopTwo(4_499, 0)).toBe(false);
    expect(isAmbiguousTopTwo(6_000, 4_500)).toBe(false);
    expect(isAmbiguousTopTwo(4_000, 3_999)).toBe(false);
    expect(isAmbiguousTopTwo(9_000, 0)).toBe(false);
    expect(isAmbiguousTopTwo(9_000, 8_999)).toBe(true);
    expect(isAmbiguousTopTwo(Number.NaN, 0)).toBe(false);
    expect(isAmbiguousTopTwo(4_500.5, 4_000)).toBe(false);
  });
});
