import { describe, expect, it } from "vitest";
import { parseYamlCell } from "../src/sheet-ontology/yaml-cell.js";
import { stringifyYamlCell } from "../src/sheet-ontology/yaml-emit.js";

// S2b RED: canonical YAML 1.2 Core cell emitter (§3.3 pinned options:
// version 1.2, schema core, indent 2, lineWidth 100, no trailing newline,
// flow only for quantity maps and scalar sequences rendering <= 80 chars),
// Document-based fixes for trailing-newline loss, -0, quoted "<<", non-JSON
// inputs, plus the lineWidth:100 wrapped-string byte canary (§1.5 + §3.3).

describe("sheet-ontology S2b cell emitter (§3.3 pinned options)", () => {
  it("emits canonical block style with no trailing newline", () => {
    expect(stringifyYamlCell({ b: 2, a: 1 })).toBe("b: 2\na: 1");
  });

  it("double-quotes strings that Core would read as non-strings", () => {
    expect(stringifyYamlCell({ a: "123", b: "true" })).toBe('a: "123"\nb: "true"');
  });

  it("never emits anchors for duplicated references", () => {
    const shared = { x: 1 };
    const out = stringifyYamlCell({ p: shared, q: shared });
    expect(out).not.toMatch(/[&*]/);
    expect(out).toBe("p:\n  x: 1\nq:\n  x: 1");
  });

  it("pins the exact wrapped bytes at lineWidth 100 (byte canary)", () => {
    // Provisional: pins the bytes of the installed yaml 2.9.0 until S9 exact-pins it (SPEC §3.3).
    const note = "word ".repeat(40).trim();
    const expected = `note: ${"word ".repeat(19).trim()}\n  ${"word ".repeat(19).trim()}\n  word word`;
    expect(note.split(" ")).toHaveLength(40);
    expect(stringifyYamlCell({ note })).toBe(expected);
    expect(stringifyYamlCell({ note })).toHaveLength(209);
  });
});

describe("sheet-ontology S2b trailing-newline preservation (finding 2)", () => {
  it("round-trips strings ending in two newlines without data loss", () => {
    for (const value of [{ a: "x\n\n" }, { a: "\n\n" }, { a: "x\n\n", b: 1 }]) {
      const cell = stringifyYamlCell(value);
      expect(cell.endsWith("\n")).toBe(false);
      const back = parseYamlCell(cell);
      expect(back.ok).toBe(true);
      expect(back.ok && back.value).toEqual(value);
    }
  });
});

describe("sheet-ontology S2b scalar-content tabs round-trip (finding 1)", () => {
  it("round-trips scalar content lines starting with a tab", () => {
    const value = { a: "line1\n\ttabbed\nline3" };
    const back = parseYamlCell(stringifyYamlCell(value));
    expect(back.ok).toBe(true);
    expect(back.ok && back.value).toEqual(value);
  });
});

describe("sheet-ontology S2b number exactness (finding 4)", () => {
  it("renders -0 as 0", () => {
    expect(stringifyYamlCell({ a: -0 })).toBe("a: 0");
  });
});

describe("sheet-ontology S2b quoted merge key round-trip (finding 6)", () => {
  it("round-trips a \"<<\" key through the emitter", () => {
    const cell = stringifyYamlCell({ "<<": 1 });
    const back = parseYamlCell(cell);
    expect(back.ok).toBe(true);
    expect(back.ok && back.value).toEqual({ "<<": 1 });
  });
});

describe("sheet-ontology S2b non-JSON inputs (finding 7)", () => {
  it("throws instead of emitting lossy cells", () => {
    expect(() => stringifyYamlCell({ a: Infinity })).toThrow();
    expect(() => stringifyYamlCell({ a: undefined })).toThrow();
    expect(() => stringifyYamlCell(new Date(0))).toThrow();
  });
});

describe("sheet-ontology S2b flow-style eligibility (finding 8)", () => {
  it("emits quantity maps and short scalar sequences in unpadded flow style", () => {
    expect(stringifyYamlCell({ q: { value: 5, unit: "min" } })).toBe("q: {value: 5, unit: min}");
    expect(stringifyYamlCell({ list: ["a", "b"] })).toBe("list: [a, b]");
    expect(stringifyYamlCell({ q: { $kind: "quantity", value: 5, unit: "min" } }))
      .toBe("q: {$kind: quantity, value: 5, unit: min}");
  });

  it("keeps non-quantity maps and non-scalar sequences in block style", () => {
    expect(stringifyYamlCell({ m: { a: 1, b: 2 } })).toBe("m:\n  a: 1\n  b: 2");
    expect(stringifyYamlCell({ list: [{ a: 1 }] })).toBe("list:\n  - a: 1");
  });

  it("flows a sequence rendering exactly 80 chars, blocks at 81", () => {
    expect(stringifyYamlCell({ list: ["x".repeat(78)] })).toBe(`list: [${"x".repeat(78)}]`);
    expect(stringifyYamlCell({ list: ["x".repeat(79)] })).toBe(`list:\n  - ${"x".repeat(79)}`);
  });
});

describe("sheet-ontology S2b quantity flow guard (R2-3)", () => {
  it("keeps $kind quantity maps without exactly value+unit in block style", () => {
    expect(stringifyYamlCell({ q: { $kind: "quantity", a: 1, b: 2 } })).toBe("q:\n  $kind: quantity\n  a: 1\n  b: 2");
    expect(stringifyYamlCell({ q: { $kind: "quantity", value: 5, note: "x" } })).toBe("q:\n  $kind: quantity\n  value: 5\n  note: x");
  });
});

describe("sheet-ontology S2b -0 flow parity (R2-4)", () => {
  it("emits identical canonical bytes for -0 and 0 in flow sequences", () => {
    const neg = stringifyYamlCell({ list: ["x".repeat(75), -0] });
    const pos = stringifyYamlCell({ list: ["x".repeat(75), 0] });
    expect(neg).toBe(pos);
    expect(neg).toBe(`list: [${"x".repeat(75)}, 0]`);
  });
});
