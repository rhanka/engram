// Lot SC1: JSON-text vocabulary boundary and the shared duplicate-key scanner (§0, §SC1).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Result } from "../src/status-confidence/diagnostics.js";
import { loadVocabulary } from "../src/status-confidence/vocabulary.js";
import { loadVocabularyText, scanJsonDuplicateKeys } from "../src/status-confidence/vocabulary-parse.js";

const FORMAT = "engram.annotation-vocab/v1";
const text = (body: string): string => `{"format":"${FORMAT}","version":"1.0.0","axes":${body}}`;
const codes = (r: Result<unknown>): readonly string[] => (r.ok ? [] : r.diagnostics.map((d) => d.code));
const fixtureText = readFileSync(new URL("./fixtures/status-confidence/F-vocab.json", import.meta.url), "utf8");

describe("scanJsonDuplicateKeys", () => {
  it("duplicate-key-in-text-refused", () => {
    const repeated = `{"format":"${FORMAT}","version":"1.0.0","version":"1.0.1","axes":{}}`;
    expect(codes(loadVocabularyText(repeated))).toEqual(["SC_VOCAB_DUPLICATE_KEY"]);
    expect(codes(scanJsonDuplicateKeys(text(`{"fidelity":{"values":["read"],"values":["read"]}}`)))).toEqual([
      "SC_VOCAB_DUPLICATE_KEY",
    ]);
  });

  it("scan-is-escape-aware", () => {
    expect(codes(scanJsonDuplicateKeys('{"a":1,"\\u0061":2}'))).toEqual(["SC_VOCAB_DUPLICATE_KEY"]);
    expect(scanJsonDuplicateKeys('{"a":{"b":1,"b":2}}').ok).toBe(false);
    expect(scanJsonDuplicateKeys('{"a":1,"b":2}').ok).toBe(true);
    expect(scanJsonDuplicateKeys('["a","a"]').ok).toBe(true);
    expect(scanJsonDuplicateKeys('{"k":"{\\"x\\":1,\\"x\\":2}"}').ok).toBe(true);
    expect(scanJsonDuplicateKeys('{"a":{"b":1},"c":{"b":2}}').ok).toBe(true);
  });
});

describe("loadVocabularyText", () => {
  it("text-loads-the-shared-fixture", () => {
    const parsed = loadVocabularyText(fixtureText);
    expect(parsed.ok).toBe(true);
    expect(parsed).toEqual(loadVocabulary(JSON.parse(fixtureText)));
  });

  it("sc1-never-throws-malformed", () => {
    const cyclic: Record<string, unknown> = { format: "x" };
    cyclic.self = cyclic;
    const inputs: readonly unknown[] = [
      "", "   ", "{", '{"a":1,}', '{"a":"\\x"}', '{"a":1} {"b":2}', "null", "42", "[]",
      null, undefined, 42, "x", [], cyclic,
    ];
    for (const input of inputs) {
      let result: Result<unknown> | undefined;
      expect(() => {
        result = loadVocabularyText(input as string);
      }).not.toThrow();
      expect(result?.ok).toBe(false);
      expect(codes(result!)).toEqual(["SC_VOCAB_MALFORMED"]);
    }
    expect(codes(loadVocabularyText('{"a":1,}'))).toEqual(["SC_VOCAB_MALFORMED"]);
    expect(codes(loadVocabularyText("{"))).toEqual(["SC_VOCAB_MALFORMED"]);
    expect(codes(loadVocabularyText("x"))).toEqual(["SC_VOCAB_MALFORMED"]);
    expect(codes(loadVocabularyText("["))).toEqual(["SC_VOCAB_MALFORMED"]);
  });

  it("r1_scanner-refuses-malformed-text", () => {
    const malformed: readonly string[] = [
      "x", "{", "[", "", "   ", '{"a":1', "[1,2", '{"a":1} {"b":2}', '{"a":1} garbage',
      "[1,]", '{"a" 1}', "{a:1}", "tru", "01", '{"a":01}', '{"a":1,}', '["a"', '{"a":"unterminated}',
      '{"a":1]', "{]", "[}", '{"a":}', '{"a":1 "b":2}', '{"a":"x\ny"}',
    ];
    for (const input of malformed) {
      let result: Result<void> | undefined;
      expect(() => {
        result = scanJsonDuplicateKeys(input);
      }).not.toThrow();
      expect(codes(result!), input).toEqual(["SC_VOCAB_MALFORMED"]);
    }
    for (const input of ["42", "-0.5e+2", '"x"', "true", "null", '{"a":[1,{"b":2}]}', "[]", "{}"]) {
      expect(scanJsonDuplicateKeys(input).ok, input).toBe(true);
    }
    expect(scanJsonDuplicateKeys("[".repeat(2000) + "]".repeat(2000)).ok).toBe(true);
  });
});
