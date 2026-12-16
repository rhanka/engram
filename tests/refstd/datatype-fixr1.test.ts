import { describe, expect, it } from "vitest";
import {
  canonValue,
  checkLexical,
  formatCanonicalDatatype,
  resolveDatatype,
  resolveTypeChain,
  type CanonicalDatatype,
  type TypeNodeDef,
} from "../../src/refstd/datatype.js";
import { matchesPatternGroups, translatePattern } from "../../src/refstd/pattern.js";

const NS = "urn:example:std-a";

describe("refstd N5a2 fix r1 regressions (RED)", () => {
  it("BLOCKING 1: validates CanonicalDatatype objects with the same closed facet rules", () => {
    const intLen: CanonicalDatatype = { base: "integer", facets: { whiteSpace: "collapse", length: 3 } };
    expect(checkLexical(intLen, "1")).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "length", reason: "not-carried" });

    const unk = { base: "string", facets: { whiteSpace: "preserve", extraFacet: "1" } } as unknown as CanonicalDatatype;
    expect(canonValue(unk, "a")).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "extraFacet", reason: "unknown" });

    const posZero: CanonicalDatatype = { base: "positiveInteger", facets: { whiteSpace: "collapse", minInclusive: "0" } };
    expect(checkLexical(posZero, "1")).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "minInclusive", reason: "widened" });

    const wsWeak: CanonicalDatatype = { base: "token", facets: { whiteSpace: "preserve" } };
    expect(checkLexical(wsWeak, "a")).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "whiteSpace", reason: "widened" });

    const fracWide: CanonicalDatatype = { base: "integer", facets: { whiteSpace: "collapse", fractionDigits: 2 } };
    expect(checkLexical(fracWide, "1")).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "fractionDigits", reason: "widened" });

    const twoLo: CanonicalDatatype = { base: "integer", facets: { whiteSpace: "collapse", minInclusive: "1", minExclusive: "0" } };
    expect(checkLexical(twoLo, "5")).toMatchObject({ ok: false, code: "refstd-facet-unsupported", reason: "inconsistent" });

    const loGtHi: CanonicalDatatype = { base: "integer", facets: { whiteSpace: "collapse", minInclusive: "10", maxInclusive: "5" } };
    expect(checkLexical(loGtHi, "7")).toMatchObject({ ok: false, code: "refstd-facet-unsupported", reason: "inconsistent" });

    const patRew: CanonicalDatatype = { base: "integer", facets: { whiteSpace: "collapse", patternGroups: [["\\d{3}"]], enumeration: ["7"] } };
    expect(checkLexical(patRew, "007")).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "pattern", reason: "pattern-rewritten" });

    const enumBad: CanonicalDatatype = { base: "string", facets: { whiteSpace: "preserve", maxLength: 1, enumeration: ["BB"] } };
    expect(checkLexical(enumBad, "A")).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "enumeration", reason: "inconsistent" });
  });

  it("BLOCKING 2: rejects unknown serialization escapes and trailing backslashes before pattern translation", () => {
    expect(checkLexical("string|pattern=\\q", "q").ok).toBe(false);
    expect(checkLexical("string|pattern=\\d{3}", "ddd").ok).toBe(false);
    expect(checkLexical("string|pattern=abc\\", "abc\\").ok).toBe(false);
    expect(checkLexical("string|pattern=\\\\d{3}|whiteSpace=preserve", "123")).toEqual({ ok: true, value: true });
    expect(checkLexical("string|pattern=\\\\d{3}|whiteSpace=preserve", "ddd").ok).toBe(false);
  });

  it("BLOCKING 3: never throws on null steps, bad shapes, fake Maps, and accepts non-native ReadonlyMap", () => {
    expect(resolveDatatype({ base: "string", steps: [null as never] }).ok).toBe(false);
    expect(resolveDatatype({ base: "string", steps: [{ facets: [null as never] }] }).ok).toBe(false);
    expect(resolveDatatype(null as never).ok).toBe(false);

    const backing = new Map<string, TypeNodeDef>([
      [`T{${NS}}Root`, { path: `T{${NS}}Root`, base: "token", facets: [{ name: "minLength", value: "2" }] }],
      [`T{${NS}}Child`, { path: `T{${NS}}Child`, base: `T{${NS}}Root`, facets: [{ name: "maxLength", value: "5" }] }],
    ]);
    const customMap: ReadonlyMap<string, TypeNodeDef> = {
      get size() { return backing.size; },
      has: (k) => backing.has(k),
      get: (k) => backing.get(k),
      forEach: (cb, thisArg) => backing.forEach(cb, thisArg),
      entries: () => backing.entries(),
      keys: () => backing.keys(),
      values: () => backing.values(),
      [Symbol.iterator]: () => backing[Symbol.iterator](),
    };
    const res = resolveTypeChain(customMap, `T{${NS}}Child`);
    expect(res).toEqual({ ok: true, value: { base: "token", facets: { whiteSpace: "collapse", minLength: 2, maxLength: 5 } } });

    expect(resolveTypeChain(Object.create(Map.prototype) as ReadonlyMap<string, TypeNodeDef>, `T{${NS}}Child`).ok).toBe(false);
    expect(resolveTypeChain(null as never, `T{${NS}}Child`).ok).toBe(false);
  });

  it("MAJOR 1: narrows inherited enumerations on subsequent steps and preserves round-trip semantics", () => {
    const narrowed = resolveDatatype({
      base: "string",
      steps: [{ enumValues: ["A", "BB"] }, { facets: [{ name: "maxLength", value: "1" }] }],
    });
    expect(narrowed).toEqual({ ok: true, value: { base: "string", facets: { whiteSpace: "preserve", maxLength: 1, enumeration: ["A"] } } });
    if (narrowed.ok) {
      const fmt = formatCanonicalDatatype(narrowed.value);
      expect(fmt).toBe("string|enumeration=A|maxLength=1|whiteSpace=preserve");
      expect(checkLexical(fmt, "A")).toEqual({ ok: true, value: true });
      expect(checkLexical(fmt, "BB")).toMatchObject({ ok: false, code: "refstd-lexical-invalid" });
    }
    const emptied = resolveDatatype({
      base: "string",
      steps: [{ enumValues: ["AA", "BB"] }, { facets: [{ name: "maxLength", value: "1" }] }],
    });
    expect(emptied).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "enumeration", reason: "inconsistent" });
  });

  it("MAJOR 2: round-trips QName enumerations while keeping canonical and lexical forms distinct", () => {
    const res = resolveDatatype({
      base: "QName",
      steps: [{ enumValues: ["p1:Order", "p1:Item"], nsBindings: { p1: NS } }],
    });
    expect(res).toEqual({ ok: true, value: { base: "QName", facets: { whiteSpace: "collapse", enumeration: [`{${NS}}Order`, `{${NS}}Item`] } } });
    if (res.ok) {
      const fmt = formatCanonicalDatatype(res.value);
      expect(fmt).toBe(`QName|enumeration={${NS}}Order,{${NS}}Item|whiteSpace=collapse`);
      expect(checkLexical(fmt, "p2:Order", { nsBindings: { p2: NS } })).toEqual({ ok: true, value: true });
      expect(canonValue(fmt, "p2:Item", { nsBindings: { p2: NS } })).toEqual({ ok: true, value: `{${NS}}Item` });
      expect(checkLexical(fmt, "p2:Other", { nsBindings: { p2: NS } })).toMatchObject({ ok: false, code: "refstd-lexical-invalid" });
      expect(checkLexical(res.value, "p2:Order", { nsBindings: { p2: NS } })).toEqual({ ok: true, value: true });
    }
    expect(resolveDatatype({ base: "QName", steps: [{ enumValues: [`{${NS}}Order`] }] })).toMatchObject({ ok: false, code: "refstd-lexical-invalid" });
    expect(checkLexical("QName|enumeration=p1:Order|whiteSpace=collapse", "p1:Order", { nsBindings: { p1: NS } }).ok).toBe(false);
  });

  it("MAJOR 3 + MINOR 1: refuses inherited/exclusive-to-inclusive bound widening and duplicate serialized facets", () => {
    const wideLo = resolveDatatype({ base: "integer", steps: [{ facets: [{ name: "minInclusive", value: "5" }] }, { facets: [{ name: "minInclusive", value: "4" }] }] });
    expect(wideLo).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "minInclusive", reason: "widened" });
    const wideHi = resolveDatatype({ base: "integer", steps: [{ facets: [{ name: "maxInclusive", value: "10" }] }, { facets: [{ name: "maxInclusive", value: "11" }] }] });
    expect(wideHi).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "maxInclusive", reason: "widened" });
    const excToIncLo = resolveDatatype({ base: "integer", steps: [{ facets: [{ name: "minExclusive", value: "5" }] }, { facets: [{ name: "minInclusive", value: "5" }] }] });
    expect(excToIncLo).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "minInclusive", reason: "widened" });
    const excToIncHi = resolveDatatype({ base: "integer", steps: [{ facets: [{ name: "maxExclusive", value: "10" }] }, { facets: [{ name: "maxInclusive", value: "10" }] }] });
    expect(excToIncHi).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "maxInclusive", reason: "widened" });
    const incToExc = resolveDatatype({ base: "integer", steps: [{ facets: [{ name: "minInclusive", value: "5" }] }, { facets: [{ name: "minExclusive", value: "5" }] }] });
    expect(incToExc).toEqual({ ok: true, value: { base: "integer", facets: { whiteSpace: "collapse", minExclusive: "5" } } });

    expect(checkLexical("string|enumeration=A|enumeration=B|whiteSpace=preserve", "B")).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "enumeration", reason: "inconsistent" });
    expect(checkLexical("string|pattern=a|pattern=b|whiteSpace=preserve", "a")).toMatchObject({ ok: false, code: "refstd-facet-unsupported", facet: "pattern", reason: "inconsistent" });
  });

  it("Hostile inputs: reads each field once, rejects non-enum/symbol extras, never throws, returns copies", () => {
    let reads = 0;
    const onceSpec = { get base() { reads++; return reads === 1 ? "string" : "float"; } };
    expect(resolveDatatype(onceSpec)).toEqual({ ok: true, value: { base: "string", facets: { whiteSpace: "preserve" } } });
    expect(reads).toBe(1);

    const symSpec = { base: "string", [Symbol("s")]: 1 };
    expect(resolveDatatype(symSpec).ok).toBe(false);
    const hiddenSpec = { base: "string" };
    Object.defineProperty(hiddenSpec, "hidden", { value: 1, enumerable: false });
    expect(resolveDatatype(hiddenSpec).ok).toBe(false);

    const symDt = { base: "string", facets: { whiteSpace: "preserve" as const, [Symbol("s")]: 1 } };
    expect(checkLexical(symDt, "a").ok).toBe(false);
    const hiddenOpts = {};
    Object.defineProperty(hiddenOpts, "h", { value: 1, enumerable: false });
    expect(checkLexical("string", "a", hiddenOpts).ok).toBe(false);

    const boom = { get base(): string { throw new Error("boom"); } };
    expect(resolveDatatype(boom).ok).toBe(false);
    const rev = Proxy.revocable({ base: "string", facets: { whiteSpace: "preserve" as const } }, {});
    rev.revoke();
    expect(checkLexical(rev.proxy, "a").ok).toBe(false);
    expect(translatePattern(Symbol("x") as unknown as string).ok).toBe(false);
    expect(matchesPatternGroups(null as never, "a").ok).toBe(false);

    const enumIn = ["A", "B"];
    const copyRes = resolveDatatype({ base: "string", steps: [{ enumValues: enumIn, facets: [{ name: "pattern", value: "A|B" }] }] });
    enumIn.push("C");
    expect(copyRes.ok).toBe(true);
    if (copyRes.ok) {
      expect(copyRes.value.facets.enumeration).toEqual(["A", "B"]);
      expect(copyRes.value.facets.enumeration).not.toBe(enumIn);
    }
  });
});
