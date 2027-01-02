import { describe, expect, it } from "vitest";
import { compareVersions, isEngram0xyVersion, MAX_VERSION_COMPONENT, parseFormatVersion } from "../src/sheet-ontology/format-version.js";

const parseOk = (v: string) => {
  const res = parseFormatVersion(v);
  if (!res.ok) throw new Error(`expected ok for ${v}`);
  return res.tuple;
};

describe("format-version restricted SemVer (P1)", () => {
  it("parses valid MAJOR.MINOR.PATCH including MAX_SAFE_INTEGER", () => {
    expect(MAX_VERSION_COMPONENT).toBe(Number.MAX_SAFE_INTEGER);
    expect(parseFormatVersion("0.0.0")).toEqual({ ok: true, tuple: [0, 0, 0] });
    expect(parseFormatVersion("9007199254740991.0.9007199254740991")).toEqual({
      ok: true, tuple: [9007199254740991, 0, 9007199254740991],
    });
  });

  it("rejects suffixes, whitespace, leading zeros, signs, empty parts, ranges, non-strings", () => {
    for (const s of [
      "0.1.0-rc.1", "0.1.0+b", " 0.1.0", "0.1.0 ", "0. 1.0", "0.1.0\n", "01.0.0", "0.01.0",
      "0.0.00", "+0.1.0", "-0.1.0", "0.+1.0", "", "0.1", "0..1", ".0.1", "0.1.", "0.1.0.0", "^0.1.0",
      "\u0661.2.3", "0.1.0\r\n", "0.1.0\u2028",
    ]) expect(parseFormatVersion(s)).toEqual({ ok: false, code: "invalid-syntax" });
    expect(parseFormatVersion(null as unknown as string)).toEqual({ ok: false, code: "invalid-type" });
  });

  it("rejects components above Number.MAX_SAFE_INTEGER", () => {
    for (const s of ["9007199254740992.0.0", "0.9007199254740992.0", "0.0.9007199254740992", "99999999999999999.0.0"]) {
      expect(parseFormatVersion(s)).toEqual({ ok: false, code: "component-overflow" });
    }
  });

  it("sorts 0.10.0 after 0.2.0 and compares largest allowed values exactly", () => {
    expect(["0.10.0", "0.2.0", "0.1.0"].map(parseOk).sort(compareVersions)).toEqual([[0, 1, 0], [0, 2, 0], [0, 10, 0]]);
    const max = parseOk("9007199254740991.9007199254740991.9007199254740991");
    const prev = parseOk("9007199254740991.9007199254740991.9007199254740990");
    expect([compareVersions(max, prev), compareVersions(prev, max), compareVersions(max, max)]).toEqual([1, -1, 0]);
  });
});

describe("Engram-owned versions", () => {
  it("accepts exactly spelled major-zero triples with safe components", () => {
    for (const value of ["0.0.0", "0.1.0", "0.9007199254740991.9007199254740991"]) {
      expect(isEngram0xyVersion(value), value).toBe(true);
    }
  });

  it("rejects nonzero majors and invalid triples", () => {
    for (const value of [
      "1.0.0", "0.9007199254740992.0", "0.0.9007199254740992", "00.1.0", "0.01.0", "0.1.00",
      "0.1.0\n", " 0.1.0", "0.1.0 ", "0.1", "^0.1.0", "v0.1.0", "0.1.0-rc.1", "0.1.0+build",
      0, null, undefined, { version: "0.1.0" },
    ]) {
      expect(isEngram0xyVersion(value), String(value)).toBe(false);
    }
  });
});
