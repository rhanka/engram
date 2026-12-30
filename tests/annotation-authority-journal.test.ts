import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { AnnotationFileJournal } from "../src/annotation-authority/journal.js";
import { makeQuestion } from "../src/annotation-authority/questions.js";
import { buildAuthorityTables } from "../src/annotation-authority/tables.js";
import { decideInJournal } from "../src/annotation-authority/work-list.js";
import { encodeTransactions } from "../src/annotation-authority/journal-format.js";
import { canonicalBytes, digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { readAuthorityAnswer } from "../src/annotation-authority/decisions.js";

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

it("creates a missing journal directory and recovers a lock left by a dead process", () => {
  const original = start();
  const nested = new AnnotationFileJournal(join(dirname(original.path), "nested", "journal.jsonl"));
  expect(nested.transact(0, "nested", event, () => [event]).revision).toBe(1);
  mkdirSync(`${original.path}.lock`);
  writeFileSync(join(`${original.path}.lock`, "2147483647-dead-owner"), "");
  expect(original.transact(0, "recover", event, () => [event]).revision).toBe(1);
});

it("rejects non-string functions on replay and withholds decisions with an invalid rights snapshot", () => {
  const journal = start();
  const { snapshot } = buildAuthorityTables({ area: "harbour", function: "editor" }, {});
  const published = journal.transact(0, "first", event, () => [event]);
  const decided = decideInJournal(journal, snapshot, {
    stream: question.stream, version: question.subjectVersion, code: "same", revision: 1,
    actor: "reviewer", functions: ["editor"], requestId: "d00b5a00-0000-4000-8000-000000000099",
  });
  const record = decided.records[0]!;
  if (record.kind !== "act") throw new Error("Expected a decision");
  const { digest: _, ...body } = decided;
  const malformed = { ...body, records: [{ ...record, frame: { ...record.frame, functions: [42] } }] };
  const digest = digestOfPreimage(malformed);
  const { format } = JSON.parse(encodeTransactions([published]).split("\n")[0]!);
  writeFileSync(journal.path, [
    canonicalBytes({ format, revision: 2, head: digest }), canonicalBytes(published),
    canonicalBytes({ ...malformed, digest }), "",
  ].join("\n"));
  expect(() => journal.read()).toThrow(/line 3/);

  const { digest: _snapshotDigest, ...invalid } = { ...snapshot, rights: [] };
  const uncovered = { ...record.frame, snapshot: { ...invalid, digest: digestOfPreimage(invalid) } };
  expect(readAuthorityAnswer(question, [uncovered], snapshot, "2026-01-01"))
    .toMatchObject({ state: "awaiting-decision", because: "without-right" });
});
