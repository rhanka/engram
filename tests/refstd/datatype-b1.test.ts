import { describe, expect, it } from "vitest";
import {
  canonValue,
  checkLexical,
  formatCanonicalDatatype,
  resolveDatatype,
} from "../../src/refstd/datatype.js";

const NS = "urn:example:std-a";

describe("refstd N5a2 erratum r4.1 B1 effective facets and refusals (RED)", () => {
  it("keeps integer pattern \\d{3} as written, normalizes maxLength 010/10, equals 1 vs 2 step bounds and token whiteSpace", () => {
    const intPat = resolveDatatype({
      typePath: `T{${NS}}Pin`,
      base: "integer",
      steps: [{ facets: [{ name: "pattern", value: "\\d{3}" }] }],
    });
    expect(intPat.ok).toBe(true);
    if (intPat.ok) {
      expect(intPat.value.facets.patternGroups).toEqual([["\\d{3}"]]);
      expect(checkLexical(intPat.value, "007")).toEqual({ ok: true, value: true });
      expect(canonValue(intPat.value, "007")).toEqual({ ok: true, value: "7" });
      expect(checkLexical(intPat.value, "7").ok).toBe(false);
    }

    const len010 = resolveDatatype({ base: "string", steps: [{ facets: [{ name: "maxLength", value: "010" }] }] });
    const len10 = resolveDatatype({ base: "string", steps: [{ facets: [{ name: "maxLength", value: "10" }] }] });
    expect(len010.ok && len10.ok).toBe(true);
    if (len010.ok && len10.ok) {
      expect(formatCanonicalDatatype(len010.value)).toBe("string|maxLength=10|whiteSpace=preserve");
      expect(formatCanonicalDatatype(len010.value)).toBe(formatCanonicalDatatype(len10.value));
    }

    const b1 = resolveDatatype({
      base: "integer",
      steps: [{ facets: [{ name: "minInclusive", value: "5" }, { name: "maxExclusive", value: "10" }] }],
    });
    const b2 = resolveDatatype({
      base: "integer",
      steps: [
        { facets: [{ name: "minInclusive", value: "1" }, { name: "maxInclusive", value: "12" }] },
        { facets: [{ name: "minInclusive", value: "5" }, { name: "maxExclusive", value: "10" }] },
      ],
    });
    expect(b1.ok && b2.ok).toBe(true);
    if (b1.ok && b2.ok) {
      expect(b2.value).toEqual({
        base: "integer",
        facets: { whiteSpace: "collapse", minInclusive: "5", maxExclusive: "10" },
      });
      expect(formatCanonicalDatatype(b2.value)).toBe("integer|maxExclusive=10|minInclusive=5|whiteSpace=collapse");
      expect(formatCanonicalDatatype(b1.value)).toBe(formatCanonicalDatatype(b2.value));
      expect(checkLexical(b2.value, "4").ok).toBe(false);
      expect(checkLexical(b2.value, "5")).toEqual({ ok: true, value: true });
      expect(checkLexical(b2.value, "9")).toEqual({ ok: true, value: true });
      expect(checkLexical(b2.value, "10").ok).toBe(false);
    }

    const tokBare = resolveDatatype({ base: "token" });
    const tokWs = resolveDatatype({ base: "token", steps: [{ facets: [{ name: "whiteSpace", value: "collapse" }] }] });
    expect(tokBare.ok && tokWs.ok).toBe(true);
    if (tokBare.ok && tokWs.ok) {
      expect(tokBare.value.facets.whiteSpace).toBe("collapse");
      expect(formatCanonicalDatatype(tokBare.value)).toBe(formatCanonicalDatatype(tokWs.value));
    }
  });

  it("refuses unknown, not-carried, pattern-untranslatable, and pattern-rewritten facets", () => {
    const unk = resolveDatatype({ typePath: `T{${NS}}U`, base: "string", steps: [{ facets: [{ name: "customFacet", value: "1" }] }] });
    expect(unk).toMatchObject({ ok: false, code: "refstd-facet-unsupported", typePath: `T{${NS}}U`, facet: "customFacet", reason: "unknown" });

    const notCarried: Array<[string, string, string]> = [
      ["date", "enumeration", "2026-01-01"],
      ["dateTime", "minInclusive", "2026-01-01T00:00:00Z"],
      ["boolean", "enumeration", "true"],
      ["integer", "length", "3"],
      ["QName", "pattern", "a:b"],
    ];
    for (const [base, facet, value] of notCarried) {
      const res = resolveDatatype({
        typePath: `T{${NS}}NC`,
        base,
        steps: [facet === "enumeration" ? { enumValues: [value] } : { facets: [{ name: facet, value }] }],
      });
      expect(res).toMatchObject({ ok: false, code: "refstd-facet-unsupported", typePath: `T{${NS}}NC`, facet, reason: "not-carried" });
    }

    const patBad = resolveDatatype({ typePath: `T{${NS}}PU`, base: "string", steps: [{ facets: [{ name: "pattern", value: "(?=a)a" }] }] });
    expect(patBad).toMatchObject({ ok: false, code: "refstd-facet-unsupported", typePath: `T{${NS}}PU`, facet: "pattern", reason: "pattern-untranslatable" });

    const patRewEnum = resolveDatatype({
      typePath: `T{${NS}}PR`,
      base: "integer",
      steps: [{ facets: [{ name: "pattern", value: "\\d{3}" }], enumValues: ["007"] }],
    });
    expect(patRewEnum).toMatchObject({ ok: false, code: "refstd-facet-unsupported", typePath: `T{${NS}}PR`, facet: "pattern", reason: "pattern-rewritten" });

    const patRewDef = resolveDatatype({
      typePath: `T{${NS}}PRD`,
      base: "boolean",
      hasDefaultOrFixed: true,
      steps: [{ facets: [{ name: "pattern", value: "0|1" }] }],
    });
    expect(patRewDef).toMatchObject({ ok: false, code: "refstd-facet-unsupported", typePath: `T{${NS}}PRD`, facet: "pattern", reason: "pattern-rewritten" });
  });

  it("refuses widened and inconsistent facets including positiveInteger minInclusive=0 and outer enum violation", () => {
    const posZero = resolveDatatype({
      typePath: `T{${NS}}Pos0`,
      base: "positiveInteger",
      steps: [{ facets: [{ name: "minInclusive", value: "0" }] }],
    });
    expect(posZero).toMatchObject({ ok: false, code: "refstd-facet-unsupported", typePath: `T{${NS}}Pos0`, facet: "minInclusive", reason: "widened" });

    const enumOut = resolveDatatype({
      typePath: `T{${NS}}EnumOut`,
      base: "token",
      steps: [{ enumValues: ["A", "B"] }, { enumValues: ["A", "C"] }],
    });
    expect(enumOut).toMatchObject({ ok: false, code: "refstd-facet-unsupported", typePath: `T{${NS}}EnumOut`, facet: "enumeration", reason: "widened" });

    const wsWeak = resolveDatatype({ typePath: `T{${NS}}Ws`, base: "token", steps: [{ facets: [{ name: "whiteSpace", value: "replace" }] }] });
    expect(wsWeak).toMatchObject({ ok: false, code: "refstd-facet-unsupported", reason: "widened" });

    const lenChg = resolveDatatype({
      typePath: `T{${NS}}Len`,
      base: "string",
      steps: [{ facets: [{ name: "length", value: "4" }] }, { facets: [{ name: "length", value: "3" }] }],
    });
    expect(lenChg).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "length", reason: "widened" });

    const twoBounds = resolveDatatype({
      typePath: `T{${NS}}Inc1`,
      base: "integer",
      steps: [{ facets: [{ name: "minInclusive", value: "1" }, { name: "minExclusive", value: "0" }] }],
    });
    expect(twoBounds).toMatchObject({ ok: false, code: "refstd-facet-unsupported", reason: "inconsistent" });

    const loGtHi = resolveDatatype({
      typePath: `T{${NS}}Inc2`,
      base: "integer",
      steps: [{ facets: [{ name: "minInclusive", value: "10" }, { name: "maxInclusive", value: "5" }] }],
    });
    expect(loGtHi).toMatchObject({ ok: false, code: "refstd-facet-unsupported", reason: "inconsistent" });

    const fracGtTot = resolveDatatype({ typePath: `T{${NS}}Inc3`, base: "decimal", steps: [{ facets: [{ name: "totalDigits", value: "2" }, { name: "fractionDigits", value: "3" }] }] });
    expect(fracGtTot).toMatchObject({ ok: false, code: "refstd-facet-unsupported", reason: "inconsistent" });

    const fixedFacet = resolveDatatype({ typePath: `T{${NS}}FixF`, base: "string", steps: [{ facets: [{ name: "minLength", value: "3", fixed: true }] }, { facets: [{ name: "minLength", value: "5" }] }] });
    expect(fixedFacet).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "minLength", reason: "widened" });

    const posEnumZero = resolveDatatype({ typePath: `T{${NS}}PE0`, base: "positiveInteger", steps: [{ enumValues: ["0"] }] });
    expect(posEnumZero).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "enumeration", reason: "widened" });
  });
});
