import { describe, expect, it } from "vitest";
import { LinkedRefusal } from "../src/retrieval/linked/index.js";
import { LITERAL_PROFILE, normalizeLiteral } from "../src/retrieval/linked/literal.js";

describe("linked-normalize", () => {
  it("identifies the literal profile", () => {
    expect(LITERAL_PROFILE).toBe("fr-literal-v1");
  });

  it("rejects non-string input", () => {
    const normalize = () => normalizeLiteral(null as never);
    expect(normalize).toThrow(LinkedRefusal);
    expect(normalize).toThrow(expect.objectContaining({ code: "invalid_input" }));
  });

  it.each([
    ["Érable à Noël", "erable a noel"],
    ["E\u0301rable a\u0300 Noe\u0308l", "erable a noel"],
    ["a\u1ab0b", "ab"],
    ["Œil de bœuf", "oeil de boeuf"],
    [" —  A///_+\tB\n🍃木C  !", "a b c"],
    [".V2.0.. 42.", ".v2.0.. 42."],
    ["X QZ 7", "x qz 7"],
    ["", ""],
    [" \n\u0301!? ", ""],
  ])("normalizes %j", (input, expected) => {
    expect(normalizeLiteral(input)).toBe(expected);
  });
});
