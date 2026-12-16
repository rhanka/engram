import { describe, expect, it } from "vitest";
import {
  checkLexical,
  formatCanonicalDatatype,
  resolveDatatype,
  type CanonicalDatatype,
} from "../../src/refstd/datatype.js";

const dtOf = (base: string, facets: Record<string, unknown>): CanonicalDatatype =>
  ({ base, facets }) as unknown as CanonicalDatatype;

describe("refstd N5a2 fix r3 regressions (RED)", () => {
  it("r3_format_refuses_empty_and_malformed_enumeration", () => {
    const emptyEnum = dtOf("string", { whiteSpace: "preserve", enumeration: [] });
    expect(checkLexical(emptyEnum, "")).toMatchObject({
      ok: false,
      code: "refstd-datatype-invalid",
      facet: "enumeration",
    });
    expect(checkLexical(dtOf("string", { whiteSpace: "preserve", enumeration: [""] }), "")).toEqual({
      ok: true,
      value: true,
    });

    expect(formatCanonicalDatatype(emptyEnum)).toBe("");
    expect(formatCanonicalDatatype(dtOf("string", { whiteSpace: "preserve", enumeration: "A,B" }))).toBe("");
    expect(formatCanonicalDatatype(dtOf("string", { whiteSpace: "preserve", enumeration: ["A", 7] }))).toBe("");
    expect(formatCanonicalDatatype(dtOf("string", { whiteSpace: "preserve", enumeration: null }))).toBe("");

    expect(formatCanonicalDatatype(dtOf("string", { whiteSpace: "preserve", enumeration: [""] }))).toBe(
      "string|enumeration=|whiteSpace=preserve",
    );
    expect(formatCanonicalDatatype(dtOf("string", { whiteSpace: "preserve", enumeration: ["A", "B"] }))).toBe(
      "string|enumeration=A,B|whiteSpace=preserve",
    );
  });

  it("r3_format_refuses_malformed_pattern_groups", () => {
    for (const patternGroups of [[], [["a"], []], [["a"], 7], [["a"], ["b", null]], "a", null]) {
      const dt = dtOf("string", { whiteSpace: "preserve", patternGroups });
      expect(formatCanonicalDatatype(dt)).toBe("");
    }
    expect(formatCanonicalDatatype(dtOf("string", { whiteSpace: "preserve", patternGroups: [["a"], ["b", "c"]] }))).toBe(
      "string|pattern=a;b,c|whiteSpace=preserve",
    );
  });

  it("r3_format_refuses_facets_the_canonical_path_refuses", () => {
    const bad: CanonicalDatatype[] = [
      dtOf("integer", { whiteSpace: "collapse", fractionDigits: 1.5 }),
      dtOf("integer", { whiteSpace: "collapse", minInclusive: "10", maxInclusive: "5" }),
      dtOf("string", { whiteSpace: "preserve", length: 3, maxLength: 1 }),
      dtOf("integer", { whiteSpace: "collapse", minInclusive: "007" }),
      dtOf("integer", { whiteSpace: "collapse", length: 3 }),
      dtOf("string", { whiteSpace: "preserve", extraFacet: "1" }),
    ];
    for (const dt of bad) {
      const res = checkLexical(dt, "0");
      expect(res).not.toMatchObject({ ok: true });
      expect(res).not.toMatchObject({ code: "refstd-lexical-invalid" });
      expect(formatCanonicalDatatype(dt)).toBe("");
    }
    const good = dtOf("integer", { whiteSpace: "collapse", minInclusive: "1", maxInclusive: "9" });
    expect(formatCanonicalDatatype(good)).toBe("integer|maxInclusive=9|minInclusive=1|whiteSpace=collapse");
  });

  it("r3_explicit_null_steps_refused", () => {
    const bare: CanonicalDatatype = { base: "string", facets: { whiteSpace: "preserve" } };
    expect(resolveDatatype({ base: "string", steps: null as never })).toMatchObject({
      ok: false,
      code: "refstd-datatype-invalid",
    });
    expect(resolveDatatype({ base: "string", steps: "x" as never })).toMatchObject({
      ok: false,
      code: "refstd-datatype-invalid",
    });
    expect(resolveDatatype({ base: "string" })).toEqual({ ok: true, value: bare });
    expect(resolveDatatype({ base: "string", steps: [] })).toEqual({ ok: true, value: bare });
    expect(resolveDatatype({ base: "string", steps: undefined })).toEqual({ ok: true, value: bare });
  });

  it("r3_format_reads_each_field_once_and_never_throws", () => {
    let baseReads = 0;
    let wsReads = 0;
    const live = {
      get base(): string { baseReads++; return "string"; },
      facets: { get whiteSpace(): string { wsReads++; return "preserve"; }, enumeration: ["A"] },
    } as unknown as CanonicalDatatype;
    expect(formatCanonicalDatatype(live)).toBe("string|enumeration=A|whiteSpace=preserve");
    expect([baseReads, wsReads]).toEqual([1, 1]);

    const rev = Proxy.revocable({ base: "string", facets: { whiteSpace: "preserve" } }, {});
    rev.revoke();
    expect(formatCanonicalDatatype(rev.proxy as unknown as CanonicalDatatype)).toBe("");
    expect(formatCanonicalDatatype(null as never)).toBe("");
    expect(formatCanonicalDatatype({ base: "string" } as unknown as CanonicalDatatype)).toBe("");

    const symFacets: Record<string, unknown> = { whiteSpace: "preserve" };
    (symFacets as Record<PropertyKey, unknown>)[Symbol("s")] = 1;
    expect(formatCanonicalDatatype(dtOf("string", symFacets))).toBe("");
    const hiddenFacets: Record<string, unknown> = { whiteSpace: "preserve" };
    Object.defineProperty(hiddenFacets, "h", { value: 1, enumerable: false });
    expect(formatCanonicalDatatype(dtOf("string", hiddenFacets))).toBe("");
    const hiddenTop = { base: "string", facets: { whiteSpace: "preserve" } } as unknown as CanonicalDatatype;
    Object.defineProperty(hiddenTop, "h", { value: 1, enumerable: false });
    expect(formatCanonicalDatatype(hiddenTop)).toBe("");
  });
});
