import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { AnnotationFileJournal } from "../src/annotation-authority/journal.js";
import { makeQuestion } from "../src/annotation-authority/questions.js";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const start = () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-journal-test-"));
  dirs.push(root);
  return new AnnotationFileJournal(join(root, "journal.jsonl"));
};
const question = makeQuestion({ kind: "identity", about: "Person", area: "harbour", key: ["A", "B"],
  scopeRef: "test", answers: ["same", "distinct"], inputs: ["Person", "Person"] });
const event = { kind: "question", question, deciders: ["editor"], date: "2026-01-01" } as const;

it("returns exact retries, excludes a stale writer, and preserves pending questions", () => {
  const journal = start();
  const first = journal.transact(0, "first", event, () => [event]);
  expect(journal.transact(0, "first", event, () => { throw new Error("retry evaluated"); })).toEqual(first);
  expect(() => journal.transact(0, "second", event, () => [event])).toThrow(/revision/);
  expect(journal.read().records).toEqual([event]);
});

it("verifies hash continuity and detects truncation", () => {
  const journal = start();
  journal.transact(0, "first", event, () => [event]);
  journal.transact(1, "second", event, () => [event]);
  const content = readFileSync(journal.path, "utf8");
  const [manifest, first, second] = content.trimEnd().split("\n");
  writeFileSync(journal.path, `${manifest}\n${second}\n${first}\n`);
  expect(() => journal.read()).toThrow(/line 2/);
  writeFileSync(journal.path, `${manifest}\n${first}\n`);
  expect(() => journal.read()).toThrow(/line 3/);
});
