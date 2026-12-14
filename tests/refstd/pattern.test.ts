import { describe, expect, it } from "vitest";
import {
  compilePattern,
  matchesPatternGroups,
  translatePattern,
} from "../../src/refstd/pattern.js";

describe("refstd N5a2 pattern closed translation table (RED)", () => {
  it("translates supported XSD regex constructs and anchors whole string", () => {
    const tDigits = translatePattern("\\d{3}");
    expect(tDigits.ok).toBe(true);

    const cCode = compilePattern("[A-Z]{2,4}-[0-9]+");
    expect(cCode.ok).toBe(true);
    if (cCode.ok) {
      expect(cCode.value.test("AB-12")).toBe(true);
      expect(cCode.value.test("AB-12x")).toBe(false);
      expect(cCode.value.test("xAB-12")).toBe(false);
    }

    const cCaretDollar = compilePattern("^a$");
    expect(cCaretDollar.ok).toBe(true);
    if (cCaretDollar.ok) {
      expect(cCaretDollar.value.test("^a$")).toBe(true);
      expect(cCaretDollar.value.test("a")).toBe(false);
    }

    const cDot = compilePattern("a.b");
    expect(cDot.ok).toBe(true);
    if (cDot.ok) {
      expect(cDot.value.test("axb")).toBe(true);
      expect(cDot.value.test("a\nb")).toBe(false);
      expect(cDot.value.test("a\rb")).toBe(false);
    }

    const cLang = compilePattern("[a-zA-Z]{1,8}(-[a-zA-Z0-9]{1,8})*");
    expect(cLang.ok).toBe(true);
    if (cLang.ok) {
      expect(cLang.value.test("en-CA")).toBe(true);
      expect(cLang.value.test("en-")).toBe(false);
    }

    const cMulti = compilePattern("\\w+\\s\\S\\D");
    expect(cMulti.ok).toBe(true);
    if (cMulti.ok) {
      expect(cMulti.value.test("ab xZ")).toBe(true);
      expect(cMulti.value.test("ab\u00A0xZ")).toBe(false);
    }
  });

  it("matches any pattern within a group and requires all groups to match", () => {
    const groups = [
      ["[A-Z0-9]{4}", "[a-z0-9]{4}"],
      ["A.*", ".*Z"],
    ];
    expect(matchesPatternGroups(groups, "ABCD")).toEqual({ ok: true, value: true });
    expect(matchesPatternGroups(groups, "abcz")).toEqual({ ok: true, value: false });
    expect(matchesPatternGroups(groups, "999Z")).toEqual({ ok: true, value: true });
    expect(matchesPatternGroups(groups, "ABC")).toEqual({ ok: true, value: false });
  });

  it("refuses constructs outside the closed translation table without throwing", () => {
    const unsupported = [
      "(?=a)a",
      "(?:a)",
      "(a)\\1",
      "\\ba\\b",
      "\\p{Lu}+",
      "\\x41",
      "a+?",
      "[a-z-[aeiou]]",
      "[z-a]",
      "[abc",
      "(abc",
      "abc)",
      "*abc",
      "a\uD800",
    ];
    for (const pat of unsupported) {
      const res = translatePattern(pat, "T{urn:example:std-a}Code");
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("refstd-facet-unsupported");
        expect(res.reason).toBe("pattern-untranslatable");
        expect(res.facet).toBe("pattern");
        expect(res.path).toBe("T{urn:example:std-a}Code");
      }
    }
  });
});
