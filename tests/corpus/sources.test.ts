import { describe, expect, it } from "vitest";

import { committedPlanShapeOk } from "../../src/corpus/sources.js";

function shapeDoc(): Record<string, unknown> {
  const hex = (c: string): string => `sha256:${c.repeat(64)}`;
  return {
    schema: "engram_corpus_committed_plan_v1",
    plan: {
      scope_ref: "tiny",
      purpose_ref: "evaluation",
      permitted_use: "conformance",
      family_id: "tiny-family",
      split: "train",
      cutoff_ref: "2026-01-03T00:00:00Z",
      grouping: "single",
      exclusions: [],
      inputs: [
        {
          source_ref: "tiny:src/entry.ts",
          uri: "git:abc:src/entry.ts",
          tree: "t",
          blob: "b",
          raw_sha256: hex("0"),
          dedup_clusters: [],
        },
      ],
    },
    source_versions: [{ source_ref: "tiny:src/entry.ts", source_version: "abc", tree: "t", blob: "b" }],
    notice_sha256: hex("1"),
    cutoff_utc: "2026-01-03T00:00:00Z",
    producer_pins: { extractor: hex("2"), grammar: hex("3"), profile: hex("4") },
  };
}

describe("P03 source bytes", () => {
  it("the committed plan of the tiny fixture is accepted under engram_corpus_committed_plan_v1", () => {
    expect(committedPlanShapeOk(shapeDoc())).toBe(true);
  });

  it("the same plan labelled graphlm_source_plan_v1 is refused", () => {
    const doc = shapeDoc();
    doc["schema"] = "graphlm_source_plan_v1";
    expect(committedPlanShapeOk(doc)).toBe(false);
  });

  it("a plan missing a required key is refused", () => {
    const doc = shapeDoc();
    delete (doc["plan"] as Record<string, unknown>)["split"];
    expect(committedPlanShapeOk(doc)).toBe(false);
  });

  it("a plan with an extra key is refused", () => {
    const doc = shapeDoc();
    (doc["plan"] as Record<string, unknown>)["extra"] = 1;
    expect(committedPlanShapeOk(doc)).toBe(false);
  });

  it("a plan with no inputs is refused", () => {
    const doc = shapeDoc();
    (doc["plan"] as Record<string, unknown>)["inputs"] = [];
    expect(committedPlanShapeOk(doc)).toBe(false);
  });

  it("a plan with a malformed digest is refused", () => {
    const doc = shapeDoc();
    doc["notice_sha256"] = "9e42";
    expect(committedPlanShapeOk(doc)).toBe(false);
  });

  it("a plan with a split outside the closed enum is refused", () => {
    const doc = shapeDoc();
    (doc["plan"] as Record<string, unknown>)["split"] = "dev";
    expect(committedPlanShapeOk(doc)).toBe(false);
  });

  it("a non-object document is refused", () => {
    expect(committedPlanShapeOk(null)).toBe(false);
    expect(committedPlanShapeOk("engram_corpus_committed_plan_v1")).toBe(false);
    expect(committedPlanShapeOk([])).toBe(false);
  });
});
