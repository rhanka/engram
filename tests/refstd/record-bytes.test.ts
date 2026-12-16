import { describe, expect, it } from "vitest";
import {
  canonicalBytes,
  recordDigest,
  type DeclarationRecord,
} from "../../src/refstd/record.js";

const NS = "http://example.com/ns/std-a";

describe("refstd N5a canonical bytes invariants", () => {
  it("preserves exact code points (no NFC), sorts by code point, and escapes delimiters", () => {
    const composed = recordDigest([{ kind: "enum-value", path: `T{${NS}}N/#1`, value: "\u00e9" }]);
    const decomposed = recordDigest([{ kind: "enum-value", path: `T{${NS}}N/#1`, value: "e\u0301" }]);
    expect(composed.ok && decomposed.ok && composed.value !== decomposed.value).toBe(true);

    const astral: DeclarationRecord = { kind: "enum-value", path: `T{${NS}}S\u{10000}/#1`, value: "astral" };
    const bmpHigh: DeclarationRecord = { kind: "enum-value", path: `T{${NS}}S\uFF00/#1`, value: "bmp" };
    const sortedRes = canonicalBytes([astral, bmpHigh]);
    expect(sortedRes.ok).toBe(true);
    if (sortedRes.ok) {
      const lines = Buffer.from(sortedRes.value).toString("utf8").split("\n");
      expect(lines[0]).toContain("\tbmp");
      expect(lines[1]).toContain("\tastral");
    }

    const escapedRes = canonicalBytes([
      { kind: "enum-value", path: `T{${NS}}E/#1`, value: "a\\b\tc\rd\ne" },
    ]);
    expect(escapedRes.ok).toBe(true);
    if (escapedRes.ok) {
      const text = Buffer.from(escapedRes.value).toString("utf8");
      expect(text.split("\n")).toHaveLength(1);
      expect(text).toContain("a\\\\b\\tc\\rd\\ne");
    }
  });

  it("r1_ pins the complete canonical byte sequence including separators and escaping", () => {
    const records: DeclarationRecord[] = [
      { kind: "enum-value", path: `T{${NS}}E/#1`, value: "a\\b\tc\rd\ne" },
      { kind: "element", path: `E{${NS}}root`, name: `{${NS}}root`, min: "", max: "", type: `T{${NS}}Order`, nillable: false, default: "", fixed: null },
      { kind: "attribute", path: `A{${NS}}lang`, name: `{${NS}}lang`, use: "", type: "language", default: null, fixed: "en" },
    ];
    const res = canonicalBytes(records);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const expected = [
      `attribute\tA{${NS}}lang\t{${NS}}lang\t\tlanguage\t-\t+en`,
      `element\tE{${NS}}root\t{${NS}}root\t\t\tT{${NS}}Order\tfalse\t+\t-`,
      `enum-value\tT{${NS}}E/#1\ta\\\\b\\tc\\rd\\ne`,
    ].join("\n");
    expect(Buffer.from(res.value).toString("utf8")).toBe(expected);
  });

  it("is permutation-invariant and refuses invalid inputs without throwing", () => {
    const a: DeclarationRecord = { kind: "element", path: `E{${NS}}root`, name: `{${NS}}root`, min: "", max: "", type: `T{${NS}}Order`, nillable: false, default: null, fixed: null };
    const b: DeclarationRecord = { kind: "attribute", path: `A{${NS}}lang`, name: `{${NS}}lang`, use: "", type: "language", default: null, fixed: null };
    const d1 = recordDigest([a, b]);
    const d2 = recordDigest([b, a]);
    expect(d1).toEqual(d2);

    const badGlobalMin = canonicalBytes([{ ...a, min: 1, max: 1 } as unknown as DeclarationRecord]);
    expect(badGlobalMin.ok).toBe(false);
    if (!badGlobalMin.ok) expect(badGlobalMin.code).toBe("refstd-record-invalid");

    const badRange = canonicalBytes([
      { kind: "compositor", path: `T{${NS}}X/1`, model: "sequence", min: 2, max: 1 },
    ]);
    expect(badRange.ok).toBe(false);
    if (!badRange.ok) expect(badRange.code).toBe("refstd-record-invalid");

    const bothDefFix = canonicalBytes([
      { kind: "attribute", path: `T{${NS}}X/@{}a`, name: "{}a", use: "optional", type: "string", default: "1", fixed: "1" },
    ]);
    expect(bothDefFix.ok).toBe(false);
    if (!bothDefFix.ok) expect(bothDefFix.code).toBe("refstd-record-invalid");

    const badSurrogate = canonicalBytes([{ kind: "enum-value", path: `T{${NS}}X/#1`, value: "\uD800" }]);
    expect(badSurrogate.ok).toBe(false);
    if (!badSurrogate.ok) expect(badSurrogate.code).toBe("refstd-record-invalid");

    const badPathSurrogate = canonicalBytes([{ kind: "enum-value", path: `T{${NS}}X\uD800/#1`, value: "ok" }]);
    expect(badPathSurrogate.ok).toBe(false);
    if (!badPathSurrogate.ok) expect(badPathSurrogate.code).toBe("refstd-record-invalid");

    const notArray = canonicalBytes(null as unknown as DeclarationRecord[]);
    expect(notArray.ok).toBe(false);
    if (!notArray.ok) expect(notArray.code).toBe("refstd-record-invalid");
  });
});
