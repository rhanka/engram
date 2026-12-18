import { describe, expect, it } from "vitest";
import { PULL_PAGE_BOUND, checkPullPages, codecKindOf } from "../../src/diagram-pivot/codecs.js";
import { codesOf } from "./port-helpers.js";

describe("codec-port-contract: a pull that never ends", () => {
  it("accepts pages issued in order from the first", () => {
    expect(checkPullPages([])).toEqual({ status: "ok" });
    expect(checkPullPages([1])).toEqual({ status: "ok" });
    expect(checkPullPages([1, 2, 3])).toEqual({ status: "ok" });
  });

  it("refuses a gap, a repeat and a page before 1", () => {
    for (const pages of [[2], [1, 3], [1, 1], [0]]) {
      const result = checkPullPages(pages);
      expect(codesOf(result)).toEqual(["codec-pull-loop"]);
      expect(codecKindOf("codec-pull-loop")).toBe("blocked");
    }
  });

  it("passes at the bound and refuses one page over", () => {
    expect(PULL_PAGE_BOUND).toBe(500);
    const atBound = Array.from({ length: PULL_PAGE_BOUND }, (_unused, index) => index + 1);
    expect(checkPullPages(atBound)).toEqual({ status: "ok" });
    expect(codesOf(checkPullPages([...atBound, PULL_PAGE_BOUND + 1]))).toEqual(["codec-pull-loop"]);
  });

  it("takes no bound argument a caller could raise", () => {
    expect(checkPullPages.length).toBe(1);
  });
});
