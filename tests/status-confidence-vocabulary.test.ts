// Lot SC1: canonical vocabulary tables, object loader and semver-gate change classification (§SC1).
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  AXIS_IDS, CANONICAL, UNKNOWN_AXIS_VALUE, classifyVocabChange, loadVocabulary, type VocabularyDoc,
} from "../src/status-confidence/vocabulary.js";
import type { Result, ScDiagnostic } from "../src/status-confidence/diagnostics.js";

const FORMAT = "engram.annotation-vocab/v1";
const fixture = (name: string): unknown =>
  JSON.parse(readFileSync(new URL(`./fixtures/status-confidence/${name}`, import.meta.url), "utf8"));
const codes = (r: Result<unknown>): readonly string[] => (r.ok ? [] : r.diagnostics.map((d: ScDiagnostic) => d.code));
const minimal = {
  reality: {
    values: ["existing", "unknown"],
    basis: { existing: ["observed", "production", "in_force"], unknown: ["unknown"] },
  },
  "source-nature": { values: ["unknown"] }, validation: { values: ["unknown"] },
  authority: { values: ["unknown"] }, scope: { values: ["unknown"] },
  fidelity: { values: ["read", "unknown"] }, attribution: { values: ["unknown"] },
};
const raw = (version: string, axes: unknown = minimal): unknown => ({ format: FORMAT, version, axes });
const doc = (version: string, axes: unknown = minimal): VocabularyDoc => {
  const loaded = loadVocabulary(raw(version, axes));
  if (!loaded.ok) throw new Error(`fixture refused: ${codes(loaded).join(",")}`);
  return loaded.value;
};

describe("loadVocabulary", () => {
  it("loads-minimal", () => {
    const one = doc("1.0.0");
    expect(one.format).toBe(FORMAT);
    expect(one.version).toBe("1.0.0");
    expect(Object.keys(one.axes)).toHaveLength(7);
    expect(Object.keys(one.axes)).toContain("source-nature");
    const full = loadVocabulary(fixture("F-vocab.json"));
    expect(full.ok).toBe(true);
    if (!full.ok) return;
    expect(Object.keys(full.value.axes)).toEqual([
      "attribution", "authority", "fidelity", "reality", "scope", "source-nature", "validation",
    ]);
    expect(full.value.axes.reality?.values).toEqual([
      "abandoned", "existing", "in_design", "planned", "proposed", "retired", "unknown",
    ]);
    expect(full.value.axes.reality?.basis?.planned).toEqual(["in_force", "roadmap"]);
    expect(full.value.axes.attribution?.values).toContain("proposed-by-AI");
    expect(Object.isFrozen(full.value.axes.reality?.values)).toBe(true);
  });

  it("refuses-unknown-axis", () => {
    expect(codes(loadVocabulary(raw("1.0.0", { ...minimal, scent: { values: ["primary"] } })))).toEqual([
      "SC_VOCAB_UNKNOWN_AXIS",
    ]);
  });

  it("refuses-unknown-value", () => {
    expect(codes(loadVocabulary(fixture("F-vocab-unknown-code.json")))).toEqual(["SC_VOCAB_UNKNOWN_CODE"]);
  });

  it("refuses-missing-basis", () => {
    const noBasis = { ...minimal, reality: { values: ["existing", "unknown"] } };
    expect(codes(loadVocabulary(raw("1.0.0", noBasis)))).toEqual(["SC_VOCAB_BASIS_MISMATCH"]);
  });

  it("refuses-wrong-basis", () => {
    const wrong = { ...minimal, reality: { values: ["existing", "unknown"], basis: { existing: ["withdrawal"], unknown: ["unknown"] } } };
    expect(codes(loadVocabulary(raw("1.0.0", wrong)))).toEqual(["SC_VOCAB_BASIS_MISMATCH"]);
    const unpaired = { ...minimal, reality: { values: ["existing"], basis: { existing: ["unknown"] } } };
    expect(codes(loadVocabulary(raw("1.0.0", unpaired)))).toEqual(["SC_VOCAB_BASIS_MISMATCH"]);
  });

  it("sc1-never-throws-malformed", () => {
    const cyclic: Record<string, unknown> = { format: FORMAT, version: "1.0.0" };
    cyclic.axes = cyclic;
    const inputs: readonly unknown[] = [null, undefined, 42, "x", [], cyclic, {}, { format: FORMAT }];
    for (const input of inputs) {
      let result: Result<VocabularyDoc> | undefined;
      expect(() => {
        result = loadVocabulary(input);
      }).not.toThrow();
      expect(result?.ok).toBe(false);
      expect(codes(result!)).toEqual(["SC_VOCAB_MALFORMED"]);
    }
    expect(codes(loadVocabulary(cyclic))).toEqual(["SC_VOCAB_MALFORMED"]);
    expect(codes(loadVocabulary({ format: "engram.annotation-vocab/v2", version: "1.0.0", axes: {} }))).toEqual([
      "SC_VOCAB_FORMAT",
    ]);
  });

  it("r1_axis-ids-and-exported-tables-frozen", () => {
    expect(Object.isFrozen(AXIS_IDS)).toBe(true);
    const mutable = AXIS_IDS as unknown as string[];
    let refused = false;
    try {
      mutable.push("scent");
    } catch {
      refused = true;
    }
    if (mutable.length > 7) mutable.pop();
    expect(refused).toBe(true);
    expect(AXIS_IDS).toHaveLength(7);
    expect(loadVocabulary(raw("1.0.0")).ok).toBe(true);
    expect(codes(loadVocabulary(raw("1.0.0", { ...minimal, scent: { values: ["primary"] } })))).toEqual([
      "SC_VOCAB_UNKNOWN_AXIS",
    ]);
    expect(Object.isFrozen(CANONICAL)).toBe(true);
    expect(Object.isFrozen(CANONICAL.reality.values)).toBe(true);
    expect(Object.isFrozen(CANONICAL.reality.basis.existing)).toBe(true);
    expect(Object.isFrozen(UNKNOWN_AXIS_VALUE)).toBe(true);
    expect(Object.isFrozen(UNKNOWN_AXIS_VALUE.reality)).toBe(true);
  });

  it("r1_wrong-scalar-types-are-malformed", () => {
    expect(codes(loadVocabulary({ format: 42, version: "1.0.0", axes: minimal }))).toEqual(["SC_VOCAB_MALFORMED"]);
    expect(codes(loadVocabulary({ format: null, version: "1.0.0", axes: minimal }))).toEqual(["SC_VOCAB_MALFORMED"]);
    expect(codes(loadVocabulary({ format: FORMAT, version: 42, axes: minimal }))).toEqual(["SC_VOCAB_MALFORMED"]);
    expect(codes(loadVocabulary({ format: FORMAT, version: null, axes: minimal }))).toEqual(["SC_VOCAB_MALFORMED"]);
    const badBasisType = { ...minimal, reality: {
      values: ["existing", "unknown"], basis: { existing: [42], unknown: ["unknown"] },
    } };
    expect(codes(loadVocabulary(raw("1.0.0", badBasisType)))).toEqual(["SC_VOCAB_MALFORMED"]);
    const badBasisCode = { ...minimal, reality: {
      values: ["existing", "unknown"], basis: { existing: ["bogus"], unknown: ["unknown"] },
    } };
    expect(codes(loadVocabulary(raw("1.0.0", badBasisCode)))).toEqual(["SC_VOCAB_UNKNOWN_CODE"]);
    expect(codes(loadVocabulary(raw("")))).toEqual(["SC_VOCAB_FORMAT"]);
  });
});

describe("classifyVocabChange", () => {
  const withRetired = { ...minimal, reality: {
    values: ["existing", "retired", "unknown"],
    basis: { existing: ["observed", "production", "in_force"], retired: ["withdrawal"], unknown: ["unknown"] },
  } };

  it("add-minor", () => {
    const verdict = classifyVocabChange(doc("1.0.0"), doc("1.1.0", withRetired));
    expect(verdict).toEqual({ ok: true, value: "minor" });
    // The real gate decides: the same content under a patch bump is refused, never classified locally.
    expect(codes(classifyVocabChange(doc("1.0.0"), doc("1.0.1", withRetired)))).toEqual(["SC_VOCAB_FORMAT"]);
  });

  it("remove-major", () => {
    const removed = { ...minimal, fidelity: { values: ["unknown"] } };
    expect(classifyVocabChange(doc("1.0.0"), doc("2.0.0", removed))).toEqual({ ok: true, value: "major" });
  });

  it("rename-major", () => {
    const renamed = { ...minimal, fidelity: { values: ["reconstructed", "unknown"] } };
    expect(classifyVocabChange(doc("1.0.0"), doc("2.0.0", renamed))).toEqual({ ok: true, value: "major" });
  });

  it("none-on-identical-document", () => {
    expect(classifyVocabChange(doc("1.0.0"), doc("1.0.0"))).toEqual({ ok: true, value: "none" });
  });

  it("r1_patch-unchanged-content-is-none", () => {
    expect(classifyVocabChange(doc("1.0.0"), doc("1.0.1"))).toEqual({ ok: true, value: "none" });
  });
});
