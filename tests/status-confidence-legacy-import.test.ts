// Lot SC7: legacy ingress — raw bytes verbatim, hints/ceilings/queue from closed tables, never asserts (§SC7).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Result } from "../src/status-confidence/diagnostics.js";
import { importLegacy, type LegacyImport } from "../src/status-confidence/legacy-import.js";
import { loadVocabulary, type VocabularyDoc } from "../src/status-confidence/vocabulary.js";
const fixtureText = (name: string): string =>
  readFileSync(new URL(`./fixtures/status-confidence/${name}`, import.meta.url), "utf8");
const fixture = (): Record<string, unknown> => JSON.parse(fixtureText("F-legacy.json")) as Record<string, unknown>;
const codes = (r: Result<unknown>): readonly string[] => (r.ok ? [] : r.diagnostics.map((d) => d.code));
const vocab = (): VocabularyDoc => {
  const loaded = loadVocabulary(JSON.parse(fixtureText("F-vocab.json")));
  if (!loaded.ok) throw new Error(`vocabulary fixture refused: ${codes(loaded).join(",")}`);
  return loaded.value;
};
const base = (rawText: string): Record<string, unknown> =>
  ({ subjectType: "view", subjectId: "VIEW-1", revision: 2, rawText });
const run = (rawText: string): Result<LegacyImport> =>
  importLegacy(base(rawText) as never, vocab());
const value = (rawText: string): LegacyImport => {
  const imported = run(rawText);
  if (!imported.ok) throw new Error(`legacy import refused: ${codes(imported).join(",")}`);
  return imported.value;
};
describe("importLegacy", () => {
  it("legacy-raw-byte-for-byte", () => {
    const rawText = fixture().rawText as string;
    const imported = value(rawText);
    expect(imported.legacy.rawText).toBe(rawText);
    expect(imported.legacy.rawText).toContain("1.50e2");
    expect(imported.hints).toEqual([{ status: "inferred", hint: "hint:inferred", review: true }]);
    expect(imported.fidelityCeiling).toBe("read");
    expect(imported.fidelityCandidate).toBe("unknown");
    expect(imported.realityQueue).toEqual([
      { field: "lifecycle", rawValue: "draft", queued: "reality-evidence", reality: { value: "unknown", basis: "unknown" } },
    ]);
    expect(imported.annotation).toEqual({
      format: "engram.annotation/v1", subjectType: "view", subjectId: "VIEW-1", subjectKey: "view/VIEW-1",
      revision: 2, contextJcs: "{}", axes: {},
    });
    expect(imported.diagnostics).toEqual([]);
    expect(imported.review).toBe(true);
  });
  it("legacy-unmapped-diagnoses", () => {
    const unmapped = fixture().unmapped as string;
    const imported = value(JSON.stringify({ status: unmapped, confidence: unmapped, lifecycle: unmapped }));
    expect(codes({ ok: false, diagnostics: imported.diagnostics })).toEqual([
      "SC_LEGACY_UNMAPPED", "SC_LEGACY_UNMAPPED", "SC_LEGACY_UNMAPPED",
    ]);
    expect(imported.diagnostics.map((d) => d.path)).toEqual(["status", "confidence", "lifecycle"]);
    expect(imported.hints).toEqual([]);
    expect(imported.realityQueue).toEqual([]);
    expect(imported.fidelityCeiling).toBe("unknown");
    expect(imported.fidelityCandidate).toBe("unknown");
    expect(imported.review).toBe(true);
    expect(imported.annotation.axes).toEqual({});
    expect(imported.legacy.rawText).toContain(unmapped);
  });
  it("legacy-never-asserts-reality", () => {
    const imported = value(JSON.stringify({ status: "validated", confidence: "INFERRED", lifecycle: "published" }));
    expect(imported.annotation.axes).toEqual({});
    expect(imported.annotation.axes).not.toHaveProperty("reality");
    expect(imported.realityQueue).toEqual([
      { field: "lifecycle", rawValue: "published", queued: "reality-evidence", reality: { value: "unknown", basis: "unknown" } },
    ]);
    expect(imported.fidelityCeiling).toBe("inferred");
    expect(imported.fidelityCandidate).toBe("unknown");
  });
  it("legacy-duplicate-key-in-raw-json-refused", () => {
    expect(codes(run(fixture().duplicateKeyText as string))).toEqual(["SC_LEGACY_DUPLICATE_KEY"]);
    expect(codes(run("[{\"status\":\"inferred\",\"status\":\"proposed\"}]"))).toEqual(["SC_LEGACY_DUPLICATE_KEY"]);
  });
  it("legacy-candidate-within-ceiling-recorded-not-asserted", () => {
    const imported = value(JSON.stringify({ confidence: "INFERRED", fidelity: "read" }));
    expect(imported.fidelityCandidate).toBe("read");
    expect(imported.annotation.axes).toEqual({});
  });
  it("legacy-candidate-above-ceiling-refused", () => {
    expect(codes(run(fixture().aboveCeilingText as string))).toEqual(["SC_LEGACY_MALFORMED"]);
  });
  it("legacy-opaque-text-preserved-without-assertions", () => {
    const rawText = fixture().opaqueText as string;
    const imported = value(rawText);
    expect(imported.legacy.rawText).toBe(rawText);
    expect(imported.hints).toEqual([]);
    expect(imported.realityQueue).toEqual([]);
    expect(imported.fidelityCeiling).toBe("unknown");
    expect(imported.review).toBe(false);
    expect(imported.annotation.axes).toEqual({});
  });
  it("legacy-malformed-json-object-refused", () => {
    expect(codes(run("{\"status\":\"inferred\""))).toEqual(["SC_LEGACY_MALFORMED"]);
    expect(codes(run("{\"status\":42}"))).toEqual(["SC_LEGACY_MALFORMED"]);
  });
  it("legacy-imports-through-closed-tables", () => {
    const imported = value(JSON.stringify({ status: "superseded", confidence: "AMBIGUOUS", lifecycle: "retired" }));
    expect(imported.hints).toEqual([{ status: "superseded", hint: "hint:superseded", review: true }]);
    expect(imported.fidelityCeiling).toBe("unknown");
    expect(imported.realityQueue[0]?.rawValue).toBe("retired");
  });
});
describe("never throws", () => {
  it("sc7-never-throws-malformed", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const inputs: readonly unknown[] = [null, undefined, 42, "x", [], cyclic];
    for (const input of inputs) {
      let fromInput: Result<LegacyImport> | undefined;
      let fromVocab: Result<LegacyImport> | undefined;
      expect(() => {
        fromInput = importLegacy(input as never, vocab());
        fromVocab = importLegacy(base("{}") as never, input as never);
      }).not.toThrow();
      expect(fromInput?.ok).toBe(false);
      expect(codes(fromInput!)).toEqual(["SC_LEGACY_MALFORMED"]);
      expect(fromVocab?.ok).toBe(false);
      expect(codes(fromVocab!)).toEqual(["SC_LEGACY_MALFORMED"]);
    }
    const badRaws: readonly unknown[] = [null, undefined, 42, [], {}, cyclic];
    for (const rawText of badRaws) {
      expect(() => importLegacy({ ...base("{}"), rawText } as never, vocab())).not.toThrow();
      expect(codes(importLegacy({ ...base("{}"), rawText } as never, vocab()))).toEqual(["SC_LEGACY_MALFORMED"]);
    }
    expect(codes(importLegacy({ ...base("{}"), revision: 0 } as never, vocab()))).toEqual(["SC_LEGACY_MALFORMED"]);
    expect(codes(importLegacy({ ...base("{}"), subjectType: "occurrence" } as never, vocab()))).toEqual(["SC_LEGACY_MALFORMED"]);
  });
});
describe("review r1", () => {
  it("r1-cyclic-records-refused", () => {
    const input: Record<string, unknown> = { ...base("{}") };
    input.self = input;
    expect(codes(importLegacy(input as never, vocab()))).toEqual(["SC_LEGACY_MALFORMED"]);
    const vocabulary: Record<string, unknown> = { axes: {} };
    (vocabulary.axes as Record<string, unknown>).self = vocabulary;
    expect(codes(importLegacy(base("{}") as never, vocabulary as never))).toEqual(["SC_LEGACY_MALFORMED"]);
  });
  it("r1-raw-text-read-once", () => {
    let reads = 0;
    const text = '{"status":"validated"}';
    const texts = [text, text, '{"status":"rejected"}'];
    const input = {
      subjectType: "view", subjectId: "VIEW-1", revision: 2,
      get rawText(): string { return texts[Math.min(reads++, 2)]!; },
    };
    const imported = importLegacy(input as never, vocab());
    expect(reads).toBe(1);
    expect(imported.ok && imported.value.legacy.rawText).toBe(text);
    expect(imported.ok && imported.value.hints[0]?.hint).toBe("hint:validated");
  });
});
