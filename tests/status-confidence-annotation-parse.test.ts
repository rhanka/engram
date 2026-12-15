// Lot SC2: the engram.annotation/v1 record parser — object, JSON-text and set boundaries (§SC2, §0).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Result } from "../src/status-confidence/diagnostics.js";
import { loadVocabulary, type VocabularyDoc } from "../src/status-confidence/vocabulary.js";
import { parseAnnotation, parseAnnotationSet, parseAnnotationText } from "../src/status-confidence/annotation-parse.js";

const fixtureText = (name: string): string =>
  readFileSync(new URL(`./fixtures/status-confidence/${name}`, import.meta.url), "utf8");
const fixture = (name: string): Record<string, unknown> => JSON.parse(fixtureText(name)) as Record<string, unknown>;
const codes = (r: Result<unknown>): readonly string[] => (r.ok ? [] : r.diagnostics.map((d) => d.code));
const vocab = (): VocabularyDoc => {
  const loaded = loadVocabulary(JSON.parse(fixtureText("F-vocab.json")));
  if (!loaded.ok) throw new Error(`vocabulary fixture refused: ${codes(loaded).join(",")}`);
  return loaded.value;
};
const full = (): Record<string, unknown> => fixture("F-annotation.json");
const withAxes = (axes: unknown): Record<string, unknown> => ({ ...full(), axes });
type Mutable = Record<string, unknown>;

describe("parseAnnotation", () => {
  it("parses-full", () => {
    const parsed = parseAnnotation(full(), vocab());
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.value).toEqual({
      format: "engram.annotation/v1", subjectType: "view", subjectId: "VIEW-1", subjectKey: "view/VIEW-1",
      revision: 2, contextJcs: "{\"diagram\":\"DIA-1\",\"document\":\"DOC-1\"}",
      axes: {
        reality: { axis: "reality", value: "existing", basis: "observed" },
        "source-nature": { axis: "source-nature", value: "primary" },
        validation: { axis: "validation", value: "checked" },
        authority: { axis: "authority", value: "normative" },
        scope: { axis: "scope", value: "bounded" },
        fidelity: { axis: "fidelity", value: "read" },
        attribution: { axis: "attribution", value: "identified" },
      },
    });
    const asMap = withAxes({
      reality: { value: "existing", basis: "observed" }, "source-nature": { value: "primary" },
      validation: { value: "checked" }, authority: { value: "normative" }, scope: { value: "bounded" },
      fidelity: { value: "read" }, attribution: { value: "identified" },
    });
    expect(parseAnnotation(asMap, vocab())).toEqual(parsed);
    expect(parseAnnotationText(JSON.stringify(full()), vocab())).toEqual(parsed);
    const occurrence = parseAnnotation(fixture("F-annotation-occurrence.json"), vocab());
    expect(occurrence.ok).toBe(true);
    if (occurrence.ok) {
      expect(occurrence.value.subjectKey).toBe("view/VIEW-1/occurrence/entity/ENT-1");
      expect(occurrence.value.subjectId).toBe("ENT-1");
    }
  });

  it("refuses-duplicate-axis", () => {
    const duplicated = withAxes([
      { axis: "fidelity", value: "read" }, { axis: "fidelity", value: "inferred" },
    ]);
    expect(codes(parseAnnotation(duplicated, vocab()))).toEqual(["SC_ANN_DUPLICATE_AXIS"]);
  });

  it("refuses-unknown-code", () => {
    expect(codes(parseAnnotation(withAxes([{ axis: "fidelity", value: "telepathic" }]), vocab()))).toEqual([
      "SC_ANN_UNKNOWN_CODE",
    ]);
    expect(codes(parseAnnotation(withAxes([{ axis: "scent", value: "primary" }]), vocab()))).toEqual([
      "SC_ANN_UNKNOWN_CODE",
    ]);
    expect(codes(parseAnnotation(withAxes([{ axis: "reality", value: "existing", basis: "withdrawal" }]), vocab()))).toEqual([
      "SC_ANN_UNKNOWN_CODE",
    ]);
  });

  it("refuses-non-jcs-context", () => {
    const reordered: Mutable = { ...full(), context: "{\"document\":\"DOC-1\",\"diagram\":\"DIA-1\"}" };
    const spaced: Mutable = { ...full(), context: "{ \"diagram\": \"DIA-1\" }" };
    const unreadable: Mutable = { ...full(), context: "not json" };
    for (const input of [reordered, spaced, unreadable]) {
      expect(codes(parseAnnotation(input, vocab()))).toEqual(["SC_ANN_NON_JCS_CONTEXT"]);
    }
  });

  it("r1-context-duplicate-key-refused", () => {
    const duplicated: Mutable = { ...full(), context: "{\"a\":1,\"a\":2}" };
    expect(codes(parseAnnotation(duplicated, vocab()))).toEqual(["SC_ANN_DUPLICATE_KEY"]);
  });

  it("r1-occurrence-record-subject-id-must-agree", () => {
    for (const bad of [42, ""]) {
      expect(codes(parseAnnotation({ ...fixture("F-annotation-occurrence.json"), subject_id: bad }, vocab()))).toEqual(["SC_ANN_BAD_SUBJECT_KEY"]);
    }
  });

  it("refuses-bad-revision", () => {
    for (const revision of [0, -1, 1.5, "2", null]) {
      expect(codes(parseAnnotation({ ...full(), revision }, vocab()))).toEqual(["SC_ANN_BAD_REVISION"]);
    }
  });

  it("refuses-bad-format", () => {
    expect(codes(parseAnnotation({ ...full(), format: "engram.annotation/v2" }, vocab()))).toEqual(["SC_ANN_FORMAT"]);
    expect(codes(parseAnnotation({ ...full(), subject_type: "scent" }, vocab()))).toEqual(["SC_ANN_BAD_SUBJECT_KEY"]);
  });
});

describe("parseAnnotationText", () => {
  it("duplicate-key-in-text-refused", () => {
    const repeatedRevision =
      "{\"format\":\"engram.annotation/v1\",\"subject_type\":\"view\",\"subject_id\":\"VIEW-1\"," +
      "\"revision\":2,\"revision\":2,\"context\":\"{}\",\"axes\":[]}";
    expect(codes(parseAnnotationText(repeatedRevision, vocab()))).toEqual(["SC_ANN_DUPLICATE_KEY"]);
    const repeatedAxisKey =
      "{\"format\":\"engram.annotation/v1\",\"subject_type\":\"view\",\"subject_id\":\"VIEW-1\"," +
      "\"revision\":1,\"context\":\"{}\",\"axes\":[{\"axis\":\"fidelity\",\"axis\":\"fidelity\",\"value\":\"read\"}]}";
    expect(codes(parseAnnotationText(repeatedAxisKey, vocab()))).toEqual(["SC_ANN_DUPLICATE_KEY"]);
  });

  it("r1-duplicate-axis-key-in-text-is-axis-diagnostic", () => {
    const dupAxis = "{\"format\":\"engram.annotation/v1\",\"subject_type\":\"view\",\"subject_id\":\"VIEW-1\",\"revision\":1,\"context\":\"{}\",\"axes\":{\"fidelity\":\"read\",\"fidelity\":\"inferred\"}}";
    const dupValue = "{\"format\":\"engram.annotation/v1\",\"subject_type\":\"view\",\"subject_id\":\"VIEW-1\",\"revision\":1,\"context\":\"{}\",\"axes\":{\"reality\":{\"value\":\"existing\",\"value\":\"existing\",\"basis\":\"observed\"}}}";
    expect(codes(parseAnnotationText(dupAxis, vocab()))).toEqual(["SC_ANN_DUPLICATE_AXIS"]);
    expect(codes(parseAnnotationText(dupValue, vocab()))).toEqual(["SC_ANN_DUPLICATE_KEY"]);
  });
});

describe("parseAnnotationSet", () => {
  it("refuses-duplicate-record-in-set", () => {
    expect(codes(parseAnnotationSet([full(), full()], vocab()))).toEqual(["SC_ANN_DUPLICATE_RECORD"]);
    const older: Mutable = { ...full(), revision: 1 };
    const legal = parseAnnotationSet([older, full()], vocab());
    expect(legal.ok).toBe(true);
    if (legal.ok) expect(legal.value.map((one) => one.revision)).toEqual([1, 2]);
  });
});

describe("never throws", () => {
  it("sc2-never-throws-malformed", () => {
    const cyclic: Record<string, unknown> = { format: "engram.annotation/v1" };
    cyclic.self = cyclic;
    const inputs: readonly unknown[] = [null, undefined, 42, "x", [], cyclic];
    for (const input of inputs) {
      const attempts: readonly (() => Result<unknown>)[] = [
        () => parseAnnotation(input, vocab()),
        () => parseAnnotationText(input as string, vocab()),
        () => parseAnnotationSet(input, vocab()),
      ];
      for (const [attemptIndex, attempt] of attempts.entries()) {
        let result: Result<unknown> | undefined;
        expect(() => {
          result = attempt();
        }).not.toThrow();
        if (attemptIndex === 2 && Array.isArray(input) && input.length === 0) {
          expect(result).toEqual({ ok: true, value: [] });
          continue;
        }
        expect(result?.ok).toBe(false);
        expect(codes(result!)).toEqual(["SC_ANN_MALFORMED"]);
      }
    }
    expect(codes(parseAnnotationText("", vocab()))).toEqual(["SC_ANN_MALFORMED"]);
    expect(codes(parseAnnotationSet([42], vocab()))).toEqual(["SC_ANN_MALFORMED"]);
  });
});
