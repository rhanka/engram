// Lot SC3: chain resolution over SC2 records (§SC3 resolve.ts) — nearest explicit value wins, explicit unknown
// stops the lookup, reality coverage binds grantor and revision, selection is permutation-invariant.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseAnnotation } from "../src/status-confidence/annotation-parse.js";
import type { AnnotationRecord } from "../src/status-confidence/annotation.js";
import type { Result } from "../src/status-confidence/diagnostics.js";
import type { ParentEdge } from "../src/status-confidence/parents.js";
import { resolveAnnotations, type CoverageGrant, type Resolution } from "../src/status-confidence/resolve.js";
import { loadVocabulary, type AxisId, type VocabularyDoc } from "../src/status-confidence/vocabulary.js";

const codes = (r: Result<unknown>): readonly string[] => (r.ok ? [] : r.diagnostics.map((d) => d.code));
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL(`./fixtures/status-confidence/${name}`, import.meta.url), "utf8")) as Record<string, unknown>;
const chain = fixture("F-chain.json");
const target = chain.target as string;
const sourceRevision = chain.source_revision as number;
const edges = chain.edges as readonly ParentEdge[];
const loaded = loadVocabulary(fixture("F-vocab.json"));
if (!loaded.ok) throw new Error(codes(loaded).join(","));
const vocab: VocabularyDoc = loaded.value;
const recordsOf = (raw: readonly unknown[] = chain.records as readonly unknown[]): readonly AnnotationRecord[] =>
  raw.map((entry) => {
    const parsed = parseAnnotation(entry, vocab);
    if (!parsed.ok) throw new Error(codes(parsed).join(","));
    return parsed.value;
  });
const grants = (key = "coverage"): readonly CoverageGrant[] => chain[key] as readonly CoverageGrant[];
const diagram = "diagram/DIA-1";
const only = (predicate: (grant: CoverageGrant) => boolean): readonly CoverageGrant[] => grants().filter(predicate);
interface Overrides {
  target?: string; records?: readonly AnnotationRecord[]; edges?: readonly ParentEdge[];
  coverage?: readonly CoverageGrant[]; sourceRevision?: number;
}
const inputOf = (over: Overrides = {}) => ({ target, records: recordsOf(), edges, coverage: grants(), sourceRevision, ...over });
const at = (subjectKey: string, revision: number) => ({ subjectKey, revision });
const unknownOf = (axis: AxisId): unknown => ({ axis, value: "unknown" });
const reality = (value: string, basis: string): unknown => ({ axis: "reality", value, basis });
const expectAxis = (over: Overrides, axis: AxisId, value: unknown, origin: unknown): void =>
  expect(resolveOn(over)[axis]).toEqual({ axis, value, origin });
function resolveOn(over: Overrides = {}): Resolution {
  const outcome = resolveAnnotations(inputOf(over));
  if (!outcome.ok) throw new Error(codes(outcome).join(","));
  return outcome.value;
}

describe("resolveAnnotations", () => {
  it("own-wins", () => {
    expectAxis({}, "fidelity", { axis: "fidelity", value: "read" }, at(target, 2));
  });

  it("r1_nearest-wins-against-an-eligible-farther-ancestor", () => {
    expect(recordsOf().find((record) => record.subjectKey === diagram && record.revision === sourceRevision)?.axes.authority)
      .toEqual({ axis: "authority", value: "advisory" });
    expectAxis({}, "authority", { axis: "authority", value: "normative" }, at("view/VIEW-1", 2));
  });

  it("r1_unknown-stops-against-an-eligible-farther-ancestor", () => {
    expect(recordsOf().find((record) => record.subjectKey === diagram && record.revision === sourceRevision)?.axes.scope)
      .toEqual({ axis: "scope", value: "bounded" });
    expectAxis({}, "scope", unknownOf("scope"), at("view/VIEW-1", 2));
  });

  it("missing-unknown", () => {
    expectAxis({}, "validation", unknownOf("validation"), "missing");
  });

  it("cross-revision-blocked", () => {
    expectAxis({}, "source-nature", unknownOf("source-nature"), "missing");
  });

  it("r1_own-other-revision-only-falls-through", () => {
    const records = recordsOf().filter((record) => record.subjectKey !== target || record.revision !== sourceRevision);
    expect(records.filter((record) => record.subjectKey === target).map((record) => record.revision)).toEqual([1]);
    expectAxis({ records }, "fidelity", { axis: "fidelity", value: "inferred" }, at("view/VIEW-1", 2));
  });

  it("own-selects-source-revision", () => {
    expectAxis({}, "fidelity", { axis: "fidelity", value: "read" }, at(target, 2));
    expectAxis({ sourceRevision: 1 }, "fidelity", { axis: "fidelity", value: "inferred" }, at(target, 1));
  });

  it("reality-coverage-on", () => {
    expectAxis({}, "reality", reality("planned", "roadmap"), at("view/VIEW-1", 3));
    expectAxis({ coverage: grants("coverage_uncovered_high") }, "reality", reality("existing", "observed"), at("view/VIEW-1", 1));
  });

  it("reality-coverage-off", () => {
    expectAxis({ coverage: grants("coverage_without_grants") }, "reality", reality("unknown", "unknown"), "missing");
  });

  it("reality-selects-max-covered-revision", () => {
    expectAxis({}, "reality", reality("planned", "roadmap"), at("view/VIEW-1", 3));
  });

  it("reality-uncovered-higher-revision-not-selected", () => {
    expectAxis({ coverage: grants("coverage_uncovered_high") }, "reality", reality("existing", "observed"), at("view/VIEW-1", 1));
  });

  it("r1_reality-selected-unknown-stops-with-farther-coverage", () => {
    const coverage = grants("coverage_unknown_stops");
    expectAxis({ coverage: coverage.filter((grant) => grant.grantor === diagram) }, "reality", reality("existing", "production"), at(diagram, 2));
    expectAxis({ coverage }, "reality", reality("unknown", "unknown"), at("view/VIEW-1", 4));
  });

  it("coverage-grantor-mismatch-refused", () => {
    expectAxis({ coverage: only((grant) => grant.grantor === "view/VIEW-2") }, "reality", reality("unknown", "unknown"), "missing");
  });

  it("coverage-revision-mismatch-refused", () => {
    expectAxis({ coverage: only((grant) => grant.revision === 9) }, "reality", reality("unknown", "unknown"), "missing");
  });

  it("refuses-duplicate-record", () => {
    const twice = [...(chain.records as readonly unknown[]), (chain.records as readonly unknown[])[4]!];
    expect(codes(resolveAnnotations(inputOf({ records: recordsOf(twice) })))).toEqual(["SC_RES_DUPLICATE_RECORD"]);
  });

  it.each([target, "view/%2G"])("r1_refuses-grantor-%s-independently", (grantor) => {
    const coverage = [{ target, grantor, revision: 2 }];
    expect(codes(resolveAnnotations(inputOf({ coverage })))).toEqual(["SC_RES_COVERAGE_MISMATCH"]);
  });

  it.each([
    { reality: reality("existing", "cancellation") }, { reality: reality("bogus", "observed") },
    { authority: { axis: "authority", value: "bogus" } }, { scope: { axis: "scope", value: "single", basis: "observed" } },
  ])("r1_refuses-axis-outside-the-closed-vocabulary %j", (axes) => {
    const record = recordsOf().find((entry) => entry.subjectKey === target && entry.revision === sourceRevision)!;
    expect(codes(resolveAnnotations(inputOf({ records: [{ ...record, axes: axes as AnnotationRecord["axes"] }] })))).toEqual(["SC_RES_MALFORMED"]);
  });

  it.each(["map-cycle", "value-cycle", "ineligible-value"])("r1_refuses-malformed-axis-map %s", (shape) => {
    const record = recordsOf().find((entry) => entry.subjectKey === target && entry.revision === sourceRevision)!;
    const axes: Record<string, unknown> = {};
    if (shape === "map-cycle") axes.self = axes;
    if (shape === "value-cycle") axes.authority = { axis: "authority", value: "normative", nested: axes };
    if (shape === "ineligible-value") axes.authority = [];
    const revision = shape === "ineligible-value" ? sourceRevision + 1 : sourceRevision;
    expect(codes(resolveAnnotations(inputOf({ records: [{ ...record, revision, axes }] })))).toEqual(["SC_RES_MALFORMED"]);
  });

  it("resolution-permutation-invariant", () => {
    const order = chain.permutation as { records: readonly number[]; edges: readonly number[]; coverage: readonly number[] };
    const by = <T>(items: readonly T[], indices: readonly number[]): readonly T[] => indices.map((index) => items[index]!);
    const still = fixture("F-chain.json");
    const permuted = resolveAnnotations({
      target, sourceRevision,
      records: recordsOf(by(still.records as readonly unknown[], order.records)),
      edges: by(still.edges as readonly ParentEdge[], order.edges),
      coverage: by(grants(), order.coverage),
    });
    expect(permuted).toEqual(resolveAnnotations(inputOf()));
  });

  it("sc3-never-throws-malformed", () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    const malformed: readonly unknown[] = [null, undefined, 42, "x", [], cyclic, {}, { target: 42 }, { target, records: 42 }];
    for (const input of malformed) {
      let outcome: Result<unknown> | undefined;
      expect(() => {
        outcome = resolveAnnotations(input as Parameters<typeof resolveAnnotations>[0]);
      }).not.toThrow();
      expect(outcome?.ok).toBe(false);
      expect(["SC_RES_MALFORMED"]).toEqual(codes(outcome!));
    }
  });
});
