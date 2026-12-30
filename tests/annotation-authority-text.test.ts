import { expect, it } from "vitest";
import { realityArbitrationQuestions, textConflictQuestion } from "../src/annotation-authority/text-conflicts.js";

const scope = { scopeRef: "harbour", area: "root", about: "reality", subject: "permit" };
const citations = [{ source_file: "a.md", quote: "In force" }, { source_file: "b.md", quote: "Withdrawn" }] as const;

it("keeps both cited passages and has a stable key when the two sides are reversed", () => {
  const a = textConflictQuestion(scope, citations);
  const b = textConflictQuestion(scope, [citations[1], citations[0]]);
  expect(a).toEqual(b);
  expect(a.citations).toHaveLength(2);
  expect(a.answers).toContain("both-hold/definition");
});

it("rejects the same cited passage as both sides of a conflict", () => {
  expect(() => textConflictQuestion(scope, [citations[0], { ...citations[0] }])).toThrow();
});

it("opens a question for competing sufficient reality evidence", () => {
  const period = "2026-04-01";
  const verdict = realityArbitrationQuestions(scope, {
    subjectKey: "permit", period, value: { axis: "reality", value: "existing", basis: "observed" },
  }, [
    { subjectKey: "permit", period, kind: "observed", supports: "existing", citation: citations[0] },
    { subjectKey: "permit", period, kind: "withdrawal", supports: "retired", citation: citations[1] },
  ]);
  expect(verdict.questions[0]?.citations).toHaveLength(2);
  expect(verdict.result).toMatchObject({ ok: true, value: { arbitration: true } });
});

it("does not raise a reality conflict between contradictory readings of the same passage", () => {
  const period = "2026-04-01";
  const { result, questions } = realityArbitrationQuestions(scope, {
    subjectKey: "permit", period, value: { axis: "reality", value: "existing", basis: "observed" },
  }, [
    { subjectKey: "permit", period, kind: "observed", supports: "existing", citation: citations[0] },
    { subjectKey: "permit", period, kind: "withdrawal", supports: "retired", citation: citations[0] },
  ], citations[0]);
  expect(result).toMatchObject({ ok: true, value: { arbitration: true } });
  expect(questions).toEqual([]);
});
