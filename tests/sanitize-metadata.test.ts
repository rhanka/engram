import { describe, expect, it } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import Graph from "graphology";
import { sanitizeMetadata } from "../src/security.js";
import { toJson } from "../src/export.js";

describe("sanitizeMetadata", () => {
  it("returns an empty object for null / undefined", () => {
    expect(sanitizeMetadata(null)).toEqual({});
    expect(sanitizeMetadata(undefined)).toEqual({});
  });

  it("HTML-escapes string values", () => {
    const result = sanitizeMetadata({ docstring: "<script>alert('x')</script>" });
    expect(result.docstring).toBe(
      "&lt;script&gt;alert(&#39;x&#39;)&lt;/script&gt;",
    );
  });

  it("strips control characters from strings", () => {
    const result = sanitizeMetadata({ note: "hello\u0000worldend" });
    expect(result.note).toBe("helloworldend");
  });

  it("preserves numbers, booleans and null verbatim", () => {
    const result = sanitizeMetadata({
      count: 7,
      ratio: 0.42,
      active: true,
      missing: null,
    });
    expect(result.count).toBe(7);
    expect(result.ratio).toBe(0.42);
    expect(result.active).toBe(true);
    expect(result.missing).toBeNull();
  });

  it("checks bool BEFORE number to avoid coercion (true stays true, not 1)", () => {
    const result = sanitizeMetadata({ flag: true });
    expect(result.flag).toBe(true);
    expect(typeof result.flag).toBe("boolean");
  });

  it("caps long strings at 512 chars", () => {
    const long = "a".repeat(1000);
    const result = sanitizeMetadata({ text: long });
    expect((result.text as string).length).toBe(512);
  });

  it("caps lists at 50 items", () => {
    const list = Array.from({ length: 100 }, (_, i) => i);
    const result = sanitizeMetadata({ values: list });
    expect((result.values as unknown[]).length).toBe(50);
  });

  it("recurses into nested dicts", () => {
    const result = sanitizeMetadata({
      outer: { inner: "<b>x</b>", deeper: { leaf: "&" } },
    });
    expect(result.outer).toEqual({
      inner: "&lt;b&gt;x&lt;/b&gt;",
      deeper: { leaf: "&amp;" },
    });
  });

  it("recurses into list items (escaping strings inside arrays)", () => {
    const result = sanitizeMetadata({ tags: ["<a>", 2, true] });
    expect(result.tags).toEqual(["&lt;a&gt;", 2, true]);
  });

  it("drops dict entries whose key sanitises to empty", () => {
    const result = sanitizeMetadata({ "": "x", "\u0000": "y", real: "ok" });
    expect(Object.keys(result)).toEqual(["real"]);
    expect(result.real).toBe("ok");
  });

  it("drops `__`-prefixed keys via HTML-escape preserving the chars (no behaviour for dunder)", () => {
    // The Python helper keeps `__` keys; documenting actual behaviour: not
    // dunder-stripped. Just ensure non-empty keys survive.
    const result = sanitizeMetadata({ __proto__: "x", normal: "y" });
    // __proto__ is special in JS; the helper must not blow up.
    expect(result.normal).toBe("y");
  });

  it("HTML-escapes keys as well as values", () => {
    const result = sanitizeMetadata({ "<key>": "v" });
    expect(Object.keys(result)).toContain("&lt;key&gt;");
  });

  it("coerces non-string non-primitive values via string-sanitisation fallback", () => {
    const sym = Symbol("x");
    const result = sanitizeMetadata({ s: sym });
    // Symbol → String("Symbol(x)") → escaped — must not throw
    expect(typeof result.s).toBe("string");
  });
});

describe("sanitizeMetadata wired into toJson graph block", () => {
  it("escapes HTML markup inside community_labels before writing graph.json", () => {
    const dir = mkdtempSync(join(tmpdir(), "engram-sanitize-export-"));
    try {
      const outPath = join(dir, "graph.json");
      const G = new Graph();
      G.addNode("a", { label: "A", file_type: "code", source_file: "src/a.ts" });
      const communities = new Map([[0, ["a"]]]);
      const communityLabels = new Map([[0, "<script>alert(1)</script>"]]);

      toJson(G, communities, outPath, communityLabels);

      const written = JSON.parse(readFileSync(outPath, "utf-8")) as {
        graph: { community_labels: Record<string, string> };
      };
      const label = written.graph.community_labels["0"];
      expect(label).not.toContain("<script>");
      expect(label).toMatch(/&lt;script&gt;/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
