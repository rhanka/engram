import { describe, expect, it } from "vitest";
import { canonicalBytes } from "../src/ontology-guardian/canonical.js";
import {
  EXPORT_MAX_CELL_CHARS,
  EXPORT_MAX_CELL_LFS,
  canonicalJsonBytes,
  joinCellParts,
  parseYamlCell,
  splitCellParts,
} from "../src/sheet-ontology/yaml-cell.js";

// S2a RED: strict YAML 1.2 Core cell parser (§1.4), pure canonicalJsonBytes
// parity with CAN:24-55 (§3.1), newline part split with the 30_000-char /
// 240-LF export ceiling and >30k single-line refusal (§1.5). The canonical
// emitter lives in S2b (tests/sheet-ontology-yaml-emit.test.ts).

describe("sheet-ontology S2 YAML 1.2 Core coercions (fx-06)", () => {
  it("keeps YAML 1.1 bools and unquoted ISO dates as strings", () => {
    const res = parseYamlCell("a: yes\nb: NO\nc: 2026-12-07\nd: on\ne: off\n");
    expect(res.ok).toBe(true);
    expect(res.ok && res.value).toEqual({ a: "yes", b: "NO", c: "2026-12-07", d: "on", e: "off" });
  });

  it("resolves plain ints, floats, bools and nulls natively", () => {
    const res = parseYamlCell("i: 123\nf: 0.1\nb: true\nn: null\n");
    expect(res.ok && res.value).toEqual({ i: 123, f: 0.1, b: true, n: null });
  });

  it("keeps quoted number-looking strings as strings", () => {
    const res = parseYamlCell('a: "123"\nb: "true"\n');
    expect(res.ok && res.value).toEqual({ a: "123", b: "true" });
  });

  it("tolerates comments, CRLF and preserves quoted trailing spaces", () => {
    const res = parseYamlCell("# lead\na: 1 # tail\r\nb: 'x  '\n");
    expect(res.ok && res.value).toEqual({ a: 1, b: "x  " });
  });

  it("preserves accents and astral characters verbatim (no NFC/NFD)", () => {
    const res = parseYamlCell("caf\u00e9: \u{10000}\n");
    expect(res.ok && res.value).toEqual({ "caf\u00e9": "\u{10000}" });
  });
});

describe("sheet-ontology S2 YAML closed edge rules (§1.4)", () => {
  it("refuses any explicit tag as sheet-yaml-tag-forbidden", () => {
    for (const cell of ["a: !!str 123\n", "a: !foo bar\n", "a: !!int 5\n", "!!map {x: 1}\n"]) {
      const res = parseYamlCell(cell);
      expect(res.ok).toBe(false);
      expect(!res.ok && res.code).toBe("sheet-yaml-tag-forbidden");
    }
  });

  it("refuses anchors, aliases and << merge keys as sheet-yaml-alias-forbidden", () => {
    for (const cell of ["a: &x 1\nb: 2\n", "a: &x 1\nb: *x\n", "a: 1\n<<: other\n"]) {
      const res = parseYamlCell(cell);
      expect(res.ok).toBe(false);
      expect(!res.ok && res.code).toBe("sheet-yaml-alias-forbidden");
    }
  });

  it("refuses duplicate mapping keys as sheet-yaml-duplicate-key", () => {
    for (const cell of ["a: 1\na: 2\n", "top:\n  a: 1\n  a: 2\n"]) {
      const res = parseYamlCell(cell);
      expect(res.ok).toBe(false);
      expect(!res.ok && res.code).toBe("sheet-yaml-duplicate-key");
    }
  });

  it("refuses non-string mapping keys as sheet-yaml-syntax", () => {
    for (const cell of ["123: x\n", "true: x\n", "null: x\n", "? [a, b]: v\n"]) {
      const res = parseYamlCell(cell);
      expect(res.ok).toBe(false);
      expect(!res.ok && res.code).toBe("sheet-yaml-syntax");
    }
  });

  it("refuses multiple YAML docs as sheet-yaml-multi-doc", () => {
    const res = parseYamlCell("a: 1\n---\nb: 2\n");
    expect(res.ok).toBe(false);
    expect(!res.ok && res.code).toBe("sheet-yaml-multi-doc");
  });

  it("accepts a single leading --- marker and a trailing ... marker", () => {
    expect(parseYamlCell("---\na: 1\n").ok).toBe(true);
    expect(parseYamlCell("a: 1\n...\n").ok).toBe(true);
  });

  it("refuses empty, scalar and sequence cells as sheet-yaml-not-mapping", () => {
    for (const cell of ["", "   ", "just a string\n", "42\n", "- a\n- b\n"]) {
      const res = parseYamlCell(cell);
      expect(res.ok).toBe(false);
      expect(!res.ok && res.code).toBe("sheet-yaml-not-mapping");
    }
  });

  it("refuses lone surrogates, C0 controls and tab indentation as sheet-unicode-invalid", () => {
    for (const cell of ["a: \ud800\n", "a: \u0001\n", "\ta: 1\n"]) {
      const res = parseYamlCell(cell);
      expect(res.ok).toBe(false);
      expect(!res.ok && res.code).toBe("sheet-unicode-invalid");
    }
  });

  it("keeps tabs inside quoted strings", () => {
    const res = parseYamlCell("a: 'x\ty'\n");
    expect(res.ok && res.value).toEqual({ a: "x\ty" });
  });
});

describe("sheet-ontology S2 canonicalJsonBytes parity (CAN:24-55)", () => {
  it("sorts keys UTF-16 ascending and round-trips scalars", () => {
    expect(canonicalJsonBytes({ b: 1, a: [true, null, "x"] })).toBe('{"a":[true,null,"x"],"b":1}');
    expect(canonicalJsonBytes({ "caf\u00e9": "\u{10000}", a: 1 })).toBe(canonicalBytes({ "caf\u00e9": "\u{10000}", a: 1 }));
  });

  it("matches CAN byte-for-byte on a nested corpus", () => {
    const corpus: readonly unknown[] = [
      null, true, 0, -0, 0.1, 9007199254740991, "", "0x10",
      { z: [3, 2, { b: 1, a: 2 }], a: { nested: { deep: [null] } } },
      [{}, { "k": {} }],
    ];
    for (const value of corpus) expect(canonicalJsonBytes(value)).toBe(canonicalBytes(value));
  });

  it("throws exactly where CAN throws", () => {
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    const hidden: Record<string, unknown> = {};
    Object.defineProperty(hidden, "a", { value: 1, enumerable: false });
    const getter: Record<string, unknown> = {};
    Object.defineProperty(getter, "a", { get: () => 1, enumerable: true });
    const values: unknown[] = [
      Infinity, NaN, "\ud800", { a: undefined }, cycle, new Date(0),
      { [Symbol("s")]: 1 }, new Array(3), hidden, getter, { ["\ud800"]: 1 },
    ];
    for (const value of values) {
      expect(() => canonicalJsonBytes(value)).toThrow();
      expect(() => canonicalBytes(value)).toThrow();
    }
  });

  it("renders integers decimal and -0 as 0", () => {
    expect(canonicalJsonBytes(-0)).toBe("0");
    expect(canonicalJsonBytes(9007199254740991)).toBe("9007199254740991");
  });
});

describe("sheet-ontology S2a scalar-content tabs (Q1 ruling, finding 1)", () => {
  it("accepts block scalars with tab-led content lines", () => {
    const res = parseYamlCell("a: |\n  line1\n  \ttabbed\n  line3\n");
    expect(res.ok).toBe(true);
    expect(res.ok && res.value).toEqual({ a: "line1\n\ttabbed\nline3\n" });
  });

  it("refuses nested/mixed tab indentation as sheet-unicode-invalid", () => {
    const res = parseYamlCell("a:\n \tb: 1\n");
    expect(res.ok).toBe(false);
    expect(!res.ok && res.code).toBe("sheet-unicode-invalid");
  });
});

describe("sheet-ontology S2a escaped lone surrogates (finding 3)", () => {
  it("refuses escaped lone surrogates in values and keys", () => {
    for (const cell of ["a: \"\\ud800\"\n", "\"\\ud800\": 1\n"]) {
      const res = parseYamlCell(cell);
      expect(res.ok).toBe(false);
      expect(!res.ok && res.code).toBe("sheet-unicode-invalid");
    }
  });

  it("accepts a well-formed surrogate pair", () => {
    const res = parseYamlCell("a: \"\\ud83d\\ude00\"\n");
    expect(res.ok).toBe(true);
    expect(res.ok && res.value).toEqual({ a: "\u{1F600}" });
  });
});

describe("sheet-ontology S2a YAML directives (finding 5)", () => {
  it("refuses a %YAML 1.1 directive as sheet-yaml-syntax", () => {
    const res = parseYamlCell("%YAML 1.1\n---\na: yes\n");
    expect(res.ok).toBe(false);
    expect(!res.ok && res.code).toBe("sheet-yaml-syntax");
  });

  it("accepts an explicit %YAML 1.2 directive", () => {
    const res = parseYamlCell("%YAML 1.2\n---\na: yes\n");
    expect(res.ok).toBe(true);
    expect(res.ok && res.value).toEqual({ a: "yes" });
  });
});

describe("sheet-ontology S2a quoted merge key (finding 6 parser half)", () => {
  it("accepts a quoted \"<<\" key as ordinary content", () => {
    const res = parseYamlCell("\"<<\": 1\n");
    expect(res.ok).toBe(true);
    expect(res.ok && res.value).toEqual({ "<<": 1 });
  });
});

describe("sheet-ontology S2a trailing document marker (Q2 pin)", () => {
  it("refuses a trailing --- as a second document", () => {
    for (const cell of ["a: 1\n---\n", "a: 1\n---\n...\n", "---\na: 1\n---\n"]) {
      const res = parseYamlCell(cell);
      expect(res.ok).toBe(false);
      expect(!res.ok && res.code).toBe("sheet-yaml-multi-doc");
    }
  });
});

describe("sheet-ontology S2a split ceiling clamp (finding 9)", () => {
  it("clamps maxParts above MAX_PARTS_PER_KEY back to the frozen ceiling", () => {
    const res = splitCellParts(`${"a\n".repeat(241_001)}`, { maxParts: 5_000 });
    expect(res.ok).toBe(false);
    expect(!res.ok && res.code).toBe("sheet-cell-limit-exceeded");
  });

  it("honours a lower maxParts override", () => {
    const res = splitCellParts(`${"a\n".repeat(241_001)}`, { maxParts: 2 });
    expect(res.ok).toBe(false);
    expect(!res.ok && res.code).toBe("sheet-cell-limit-exceeded");
  });
});

describe("sheet-ontology S2 newline part split (§1.5)", () => {
  it("pins the export ceilings", () => {
    expect(EXPORT_MAX_CELL_CHARS).toBe(30_000);
    expect(EXPORT_MAX_CELL_LFS).toBe(240);
  });

  it("keeps small cells in one part", () => {
    const res = splitCellParts("a: 1\nb: 2\n");
    expect(res.ok && res.parts).toEqual(["a: 1\nb: 2\n"]);
  });

  it("accepts a single line of exactly 30_000 chars", () => {
    const line = "x".repeat(30_000);
    const res = splitCellParts(line);
    expect(res.ok && res.parts).toEqual([line]);
  });

  it("refuses a single physical line over 30_000 chars (unbreakable scalar)", () => {
    const res = splitCellParts(`a: "${"y".repeat(30_005)}"\n`);
    expect(res.ok).toBe(false);
    expect(!res.ok && res.code).toBe("sheet-cell-limit-exceeded");
  });

  it("splits on newline boundaries at 240 LFs, never mid-line", () => {
    const twoForty = `${"a\n".repeat(240)}`;
    const ok = splitCellParts(twoForty);
    expect(ok.ok && ok.parts).toHaveLength(1);
    const twoFortyOne = `${"a\n".repeat(241)}`;
    const split = splitCellParts(twoFortyOne);
    expect(split.ok).toBe(true);
    expect(split.ok && split.parts).toHaveLength(2);
    expect(split.ok && joinCellParts(split.parts)).toBe(twoFortyOne);
  });

  it("packs lines greedily and rejoins byte-exactly", () => {
    const text = `${"a".repeat(20_000)}\n${"b".repeat(15_000)}\n`;
    const res = splitCellParts(text);
    expect(res.ok && res.parts).toEqual(["a".repeat(20_000), `${"b".repeat(15_000)}\n`]);
    expect(res.ok && joinCellParts(res.parts)).toBe(text);
  });

  it("round-trips trailing newlines through join", () => {
    for (const text of ["", "a\n", "a\n\n", "caf\u00e9: \u{10000}\n"]) {
      const res = splitCellParts(text);
      expect(res.ok).toBe(true);
      expect(res.ok && joinCellParts(res.parts)).toBe(text);
    }
  });

  it("refuses more than MAX_PARTS_PER_KEY parts", () => {
    const res = splitCellParts(`${"a\n".repeat(241_001)}`);
    expect(res.ok).toBe(false);
    expect(!res.ok && res.code).toBe("sheet-cell-limit-exceeded");
  });
});

describe("sheet-ontology S2a unsupported directive versions (R2-1)", () => {
  it("refuses %YAML 1.3, 2.0 and unknown directives as sheet-yaml-syntax", () => {
    for (const cell of ["%YAML 1.3\n---\na: 1\n", "%YAML 2.0\n---\na: 1\n", "%FOO bar\n---\na: 1\n"]) {
      const res = parseYamlCell(cell);
      expect(res.ok).toBe(false);
      expect(!res.ok && res.code).toBe("sheet-yaml-syntax");
    }
  });
});

describe("sheet-ontology S2a NaN maxParts ceiling (R2-2)", () => {
  it("refuses when maxParts is NaN instead of raising the ceiling", () => {
    const res = splitCellParts(`${"a\n".repeat(241_001)}`, { maxParts: Number.NaN });
    expect(res.ok).toBe(false);
    expect(!res.ok && res.code).toBe("sheet-cell-limit-exceeded");
  });
});

describe("sheet-ontology S2a nativeCode pins (R2-5)", () => {
  it("carries lib native codes on parser refusals", () => {
    const cases: Array<[string, string]> = [
      ["a: 1\na: 2\n", "DUPLICATE_KEY"],
      ["\ta: 1\n", "TAB_AS_INDENT"],
      ["a: !!str 123\n", "EXPLICIT_TAG"],
      ["a: &x 1\nb: *x\n", "ALIAS_OR_ANCHOR"],
      ["a: 1\n<<: other\n", "MERGE_KEY"],
      ["123: x\n", "NON_STRING_KEY"],
      ["a: \"\\ud800\"\n", "LONE_SURROGATE"],
      ["%YAML 1.1\n---\na: yes\n", "DIRECTIVE_VERSION"],
    ];
    for (const [cell, nativeCode] of cases) {
      const res = parseYamlCell(cell);
      expect(res.ok).toBe(false);
      expect(!res.ok && res.nativeCode).toBe(nativeCode);
    }
  });

  it("carries stable local native codes on local refusal paths", () => {
    const multi = parseYamlCell("a: 1\n---\nb: 2\n");
    expect(!multi.ok && multi.nativeCode).toBe("MULTI_DOC");
    const empty = parseYamlCell("");
    expect(!empty.ok && empty.nativeCode).toBe("NOT_MAPPING");
    const raw = parseYamlCell("a: \ud800\n");
    expect(!raw.ok && raw.nativeCode).toBe("RAW_UNICODE");
    const split = splitCellParts(`${"a\n".repeat(241_001)}`);
    expect(!split.ok && split.nativeCode).toBe("CELL_LIMIT");
  });
});
