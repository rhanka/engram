import { describe, expect, it } from "vitest";
import {
  canonValue,
  checkLexical,
  formatCanonicalDatatype,
  resolveDatatype,
  resolveTypeChain,
  type TypeNodeDef,
} from "../../src/refstd/datatype.js";

const NS = "urn:example:std-a";

describe("refstd N5a2 datatype checkLexical, canonValue, and inheritance (RED)", () => {
  it("canonicalizes '1.0', '+1', '01' to one value on decimal and rejects '1.0' on integer (r4 §6)", () => {
    for (const v of ["1.0", "+1", "01", " 001.00 "]) {
      expect(checkLexical("decimal", v)).toEqual({ ok: true, value: true });
      expect(canonValue("decimal", v)).toEqual({ ok: true, value: "1" });
    }
    expect(canonValue("decimal", "-0.0")).toEqual({ ok: true, value: "0" });
    expect(canonValue("decimal", "-.50")).toEqual({ ok: true, value: "-0.5" });

    expect(canonValue("integer", "+1")).toEqual({ ok: true, value: "1" });
    expect(canonValue("integer", "01")).toEqual({ ok: true, value: "1" });
    expect(checkLexical("integer", "1.0").ok).toBe(false);
    expect(canonValue("long", "9223372036854775807")).toEqual({
      ok: true,
      value: "9223372036854775807",
    });
  });

  it("canonicalizes one QName under two prefixes to equal and refuses unbound prefix (r4 §6)", () => {
    const r1 = canonValue("QName", "p1:Order", { nsBindings: { p1: NS } });
    const r2 = canonValue("QName", "p2:Order", { nsBindings: { p2: NS } });
    expect(r1).toEqual({ ok: true, value: `{${NS}}Order` });
    expect(r2).toEqual(r1);

    const unbound = canonValue("QName", "missing:Order", { nsBindings: { p1: NS } });
    expect(unbound.ok).toBe(false);
    if (!unbound.ok) expect(unbound.code).toBe("refstd-datatype-unsupported");
  });

  it("canonicalizes boolean, string family, and checks date/time lexically as written", () => {
    expect(canonValue("boolean", "1")).toEqual({ ok: true, value: "true" });
    expect(canonValue("boolean", " 0 ")).toEqual({ ok: true, value: "false" });
    expect(checkLexical("boolean", "TRUE").ok).toBe(false);

    expect(canonValue("normalizedString", "a\tb\nc")).toEqual({ ok: true, value: "a b c" });
    expect(canonValue("token", "  a\t\nb  ")).toEqual({ ok: true, value: "a b" });
    expect(checkLexical("language", "en-CA")).toEqual({ ok: true, value: true });
    expect(checkLexical("NCName", "a:b").ok).toBe(false);
    expect(checkLexical("Name", "a:b")).toEqual({ ok: true, value: true });
    expect(checkLexical("NMTOKEN", "123")).toEqual({ ok: true, value: true });
    expect(checkLexical("anyURI", "urn:example:std-a/item#1")).toEqual({ ok: true, value: true });

    expect(canonValue("date", " 2024-02-29Z ")).toEqual({ ok: true, value: "2024-02-29Z" });
    expect(checkLexical("date", "2025-02-29").ok).toBe(false);
    expect(checkLexical("time", "24:00:00+14:00")).toEqual({ ok: true, value: true });
    expect(checkLexical("dateTime", "2026-12-14T24:01:00Z").ok).toBe(false);
  });

  it("gives equal canonical datatype for named and anonymous types of one chain (r4 §6)", () => {
    const defs: TypeNodeDef[] = [
      { path: `T{${NS}}BaseCode`, base: "token", facets: [{ name: "minLength", value: "2" }] },
      { path: `T{${NS}}NamedCode`, base: `T{${NS}}BaseCode`, facets: [{ name: "maxLength", value: "010" }] },
      { path: `E{${NS}}item/type`, base: `T{${NS}}BaseCode`, facets: [{ name: "maxLength", value: "10" }] },
    ];
    const named = resolveTypeChain(defs, `T{${NS}}NamedCode`);
    const anon = resolveTypeChain(defs, `E{${NS}}item/type`);
    expect(named.ok && anon.ok).toBe(true);
    if (named.ok && anon.ok) {
      expect(named.value).toEqual(anon.value);
      expect(named.value).toEqual({
        base: "token",
        facets: { whiteSpace: "collapse", minLength: 2, maxLength: 10 },
      });
      expect(formatCanonicalDatatype(named.value)).toBe("token|maxLength=10|minLength=2|whiteSpace=collapse");
      expect(formatCanonicalDatatype(named.value)).toBe(formatCanonicalDatatype(anon.value));
      expect(checkLexical(named.value, "a").ok).toBe(false);
      expect(checkLexical(named.value, "ab")).toEqual({ ok: true, value: true });
      expect(checkLexical(named.value, "1234567890")).toEqual({ ok: true, value: true });
      expect(checkLexical(named.value, "12345678901").ok).toBe(false);
    }

    const cycle: TypeNodeDef[] = [
      { path: `T{${NS}}A`, base: `T{${NS}}B` },
      { path: `T{${NS}}B`, base: `T{${NS}}A` },
    ];
    const cycRes = resolveTypeChain(cycle, `T{${NS}}A`);
    expect(cycRes.ok).toBe(false);
    if (!cycRes.ok) expect(cycRes.code).toBe("refstd-datatype-unsupported");

    expect(checkLexical("token|maxLength=4", "  ab  ")).toEqual({ ok: true, value: true });
    expect(checkLexical("token|maxLength=4", "abcde").ok).toBe(false);
    expect(checkLexical("token", "A", { enumValues: ["B"] }).ok).toBe(false);

    const roundTrip = resolveDatatype({
      base: "token",
      steps: [{ facets: [{ name: "pattern", value: "a|b" }, { name: "pattern", value: "c" }] }, { facets: [{ name: "pattern", value: "a" }] }],
    });
    expect(roundTrip.ok).toBe(true);
    if (roundTrip.ok) {
      const fmt = formatCanonicalDatatype(roundTrip.value);
      expect(checkLexical(fmt, "a")).toEqual({ ok: true, value: true });
      expect(checkLexical(fmt, "b").ok).toBe(false);
    }
  });

  it("refuses every unsupported built-in datatype and fixed on date/time (r4 §2, §6)", () => {
    const unsupported = [
      "float", "double", "duration",
      "gYear", "gYearMonth", "gMonth", "gMonthDay", "gDay",
      "hexBinary", "base64Binary", "NOTATION",
      "ID", "IDREF", "ENTITY",
      "NMTOKENS", "IDREFS", "ENTITIES",
      "anySimpleType", "anyType",
    ];
    for (const dt of unsupported) {
      const r1 = resolveDatatype({ base: dt });
      expect(r1.ok).toBe(false);
      if (!r1.ok) expect(r1.code).toBe("refstd-datatype-unsupported");

      const r2 = checkLexical(dt, "x");
      expect(r2.ok).toBe(false);
      if (!r2.ok) expect(r2.code).toBe("refstd-datatype-unsupported");
    }
    for (const dt of ["date", "time", "dateTime"]) {
      const rFix = canonValue(dt, "2026-12-14", { kind: "fixed" });
      expect(rFix.ok).toBe(false);
      if (!rFix.ok) expect(rFix.code).toBe("refstd-datatype-unsupported");
    }
  });
});
