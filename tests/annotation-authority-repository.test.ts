import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { AnnotationFileJournal, type AnnotationJournal } from "../src/annotation-authority/journal.js";
import { makeQuestion } from "../src/annotation-authority/questions.js";
import { decideInJournal, listJournalQuestions, publishQuestions } from "../src/annotation-authority/work-list.js";
import { buildAuthorityTables } from "../src/annotation-authority/tables.js";

it("persists the work list and enforces rights without an application", () => {
  const dir = mkdtempSync(join(process.cwd(), "annotation-repository-test-"));
  try {
    const journal = new AnnotationFileJournal(join(dir, "annotation-authority.jsonl"));
    const { snapshot } = buildAuthorityTables({ area: "harbour", function: "editor" }, {});
    const question = makeQuestion({ kind: "identity", scopeRef: "project", about: "Person", area: "harbour",
      key: ["A", "B"], inputs: ["Person", "Person"], answers: ["same", "distinct"] });
    publishQuestions(journal, [question], snapshot, "2026-01-01");
    const command = { stream: question.stream, version: question.subjectVersion, code: "distinct",
      actor: "reviewer", functions: ["visitor"], revision: 1, requestId: "d00b5a00-0000-4000-8000-000000000000" };
    expect(listJournalQuestions(journal, snapshot, "2026-01-01")[0]?.answer)
      .toMatchObject({ state: "awaiting-decision", deciders: ["editor"] });
    const before = readFileSync(journal.path, "utf8");
    expect(() => decideInJournal(journal, snapshot, command)).toThrow("without-right");
    expect(readFileSync(journal.path, "utf8")).toBe(before);
    const decision = decideInJournal(journal, snapshot, { ...command, functions: ["editor"] });
    expect(decideInJournal(journal, snapshot, { ...command, functions: ["editor"] })).toEqual(decision);
    expect(listJournalQuestions(journal, snapshot, "2026-01-01")[0]?.answer)
      .toMatchObject({ state: "decided", code: "distinct", right: "root" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("records a model suggestion and only lets an authorized person confirm it", () => {
  const dir = mkdtempSync(join(process.cwd(), "annotation-proposal-test-"));
  try {
    const journal = new AnnotationFileJournal(join(dir, "annotation-authority.jsonl"));
    const { snapshot } = buildAuthorityTables({ area: "harbour", function: "editor" }, {});
    const question = makeQuestion({ kind: "mention", scopeRef: "project", about: "Person", area: "harbour",
      key: ["notice", 0, 10], inputs: ["A", "B"], answers: ["record/A", "record/B", "none-of-these"],
      evidence: { proposal: { code: "record/A", model: "example-model" } } });
    publishQuestions(journal, [question], snapshot, "2026-01-01");
    expect(listJournalQuestions(journal, snapshot, "2026-01-01")[0]?.answer)
      .toMatchObject({ state: "awaiting-decision", proposal: "record/A" });
    const command = { stream: question.stream, version: question.subjectVersion, code: "record/A",
      actor: "reviewer", functions: ["visitor"], revision: 1, requestId: "d00b5a00-0000-4000-8000-000000000001",
      verdict: { kind: "confirm", judged: 1 } as const };
    expect(() => decideInJournal(journal, snapshot, command)).toThrow("without-right");
    decideInJournal(journal, snapshot, { ...command, functions: ["editor"] });
    expect(listJournalQuestions(journal, snapshot, "2026-01-01")[0]?.answer)
      .toMatchObject({ state: "decided", decision: 2, code: "record/A" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("retries publication at the live revision and keeps exact retries idempotent", () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-publish-test-"));
  try {
    const journal = new AnnotationFileJournal(join(root, "journal.jsonl"));
    const { snapshot } = buildAuthorityTables({ area: "harbour", function: "editor" }, {});
    const make = (id: string) => makeQuestion({ kind: "identity", area: "harbour", scopeRef: "project",
      about: "Person", key: [id, "common"], inputs: id, answers: ["same", "distinct"] });
    const first = make("first");
    const second = make("second");
    const date = "2026-01-01";
    let inserted = false;
    const concurrent: AnnotationJournal = {
      read: () => journal.read(),
      transact: (...args) => {
        if (!inserted) {
          inserted = true;
          publishQuestions(journal, [first], snapshot, date);
        }
        return journal.transact(...args);
      },
    };
    expect(publishQuestions(concurrent, [second], snapshot, date)).toBe(2);
    expect(publishQuestions(concurrent, [second], snapshot, date)).toBe(2);
    expect(journal.read().records).toHaveLength(2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
