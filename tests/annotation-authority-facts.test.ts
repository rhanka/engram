import { randomUUID } from "node:crypto";
import { expect, it, vi } from "vitest";
import { readAnnotationFact } from "../src/annotation-authority/facts.js";
import type { Claim } from "../src/annotation-authority/claims.js";
import { parseAnnotationAuthority } from "../src/annotation-authority/profile.js";
import { buildAuthorityTables } from "../src/annotation-authority/tables.js";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { AnnotationFileJournal } from "../src/annotation-authority/journal.js";
import { decideInJournal, publishQuestions } from "../src/annotation-authority/work-list.js";
import { makeQuestion } from "../src/annotation-authority/questions.js";
import { questionProposal } from "../src/annotation-authority/proposals.js";
import { parseEntry } from "../src/annotation-trust/parse.js";
import { digestOfPreimage } from "../src/ontology-guardian/canonical.js";
import { rankQuestion } from "../src/annotation-authority/ranks.js";

const profile = parseAnnotationAuthority({
  metamodel_version: "engram.metamodel/v1", node_types: { Document: {} },
  annotation_authority: {
    requires: { id: "annotation-trust-feedback", version: "0.2.3" },
    root: { area: "harbour", function: "editor" },
    claim_kinds: { limit: { on: "Document", value: "days", compare: "exact" } },
  },
})!;
const tables = buildAuthorityTables(profile.root, {});
const at = { subject: "permit", kind: "limit", area: "harbour", date: "2026-04-01" };
const claim = (source: string, value: string, from: string): Claim => ({
  id: source, subject: at.subject, kind: at.kind, value, source, file: `${source}.md`,
  citations: [{ source_file: `${source}.md`, quote: value }], area: at.area,
  period: { from, to: null }, qualifiers: {}, unit: null,
  incomplete: [], replacedBy: null, edition: null, assumedPeriod: false,
});

it("shows both sides and the deciding function when a later text disagrees", () => {
  const claims = [claim("register", "30 days", "2026-01-01"), claim("notes", "45 days", "2026-03-01")];
  const result = readAnnotationFact(at, { profile, tables, claims, scopeRef: "repo", records: [] });
  expect(result).toMatchObject({ state: "awaiting-decision", values: [],
    conflicts: [{ answer: { deciders: ["editor"] } }] });
  expect(result.positions.map(position => position.value).sort()).toEqual(["30 days", "45 days"]);
});

it.each(["none-holds", "refuse-survivor"])("keeps a surviving position hidden after withdrawal and %s", action => {
  const dir = mkdtempSync(join(process.cwd(), "annotation-withdrawal-test-"));
  try {
    const journal = new AnnotationFileJournal(join(dir, "journal.jsonl"));
    const a = claim("register", "30 days", "2026-01-01");
    const b = claim("notes", "45 days", "2026-03-01");
    const read = (claims: Claim[]) => readAnnotationFact(at, {
      profile, tables, claims, scopeRef: "repo", records: journal.read().records,
    });
    const question = read([a, b]).conflicts[0].question;
    const revision = publishQuestions(journal, [question], tables.snapshot, at.date);
    decideInJournal(journal, tables.snapshot, {
      stream: question.stream, version: question.subjectVersion, code: "none-holds",
      revision, actor: "reviewer", functions: ["editor"], requestId: "e00b5a00-0000-4000-8000-000000000001",
    });
    const reopened = read([b]);
    expect(reopened).toMatchObject({ state: "reopened", values: [] });
    const survivor = `prevails/${reopened.positions[0]!.id}`;
    const updated = action === "none-holds" ? reopened.withdrawn[0]!.question : {
      ...reopened.withdrawn[0]!.question,
      evidence: { ...(reopened.withdrawn[0]!.question.evidence as object), proposal: { code: survivor, model: "test" } },
    };
    const updatedRevision = publishQuestions(journal, [updated], tables.snapshot, at.date);
    decideInJournal(journal, tables.snapshot, {
      stream: updated.stream, version: updated.subjectVersion, code: action === "none-holds" ? action : survivor,
      ...(action === "refuse-survivor" ? { verdict: { kind: "reject", judged: 2, reason: "contradicted" } as const } : {}),
      revision: updatedRevision, actor: "reviewer", functions: ["editor"], requestId: "e00b5a00-0000-4000-8000-000000000002",
    });
    expect(read([b])).toMatchObject(action === "none-holds" ? { state: "decided", values: [] } : {
      state: "awaiting-decision", values: [], withdrawn: [{ answer: { because: "refused" } }],
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("omits the exact claim rejected in the base and keeps independent support", () => {
  const rejected = claim("register", "30 days", "2026-01-01");
  const independent = claim("notice", "30 days", "2026-01-01");
  const proposal = makeQuestion({ kind: "mention", scopeRef: "repo", area: at.area, about: at.kind,
    key: rejected.id, inputs: rejected.value, answers: ["record/permit"],
    evidence: { proposal: { model: "example", code: "record/permit" } } });
  const { contentDigest: _, ...base } = questionProposal(proposal, [])!.entry;
  const assertion = { ...base, stream: { scopeRef: "repo", subjectRef: rejected.id, slot: "claim" },
    subjectVersion: rejected.id };
  const rejection = { ...assertion, revision: 2, expectedRevision: 1,
    requestId: "e00b5a00-0000-4000-8000-000000000003",
    actor: { kind: "human", actorRef: "reviewer", channel: "ui-select", receiptRef: "example" },
    action: { kind: "reject", judged: 1, reason: "contradicted" }, exposure: { proposal: "shown", shown: [1] },
  };
  const entries = [assertion, rejection].map(body => parseEntry({ ...body, contentDigest: digestOfPreimage(body) }));
  const read = (claims: Claim[]) => readAnnotationFact(at, {
    profile, tables, claims, scopeRef: "repo",
    records: entries.map(entry => ({ kind: "claim-review", entry })),
  });
  expect(read([rejected])).toMatchObject({ state: "none", values: [], omitted: [{ claim: rejected, cause: "base-rejected" }] });
  expect(read([rejected, independent])).toMatchObject({ state: "uncontested", values: ["30 days"],
    positions: [{ claims: [independent] }], omitted: [{ claim: rejected, cause: "base-rejected" }] });
});

it("applies the fact-state examples for rank, rights expiry, an imported act, and a third source", () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-fact-examples-"));
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-04-01T12:00:00Z"));
  try {
    const tables = buildAuthorityTables(profile.root, {
      rights: [{ id: "lead", function: "basin lead", area: at.area, questions: "conflict", about: "limit", to: "2026-06-30" }],
      grants: [
        { id: "g1", source: "register", claimKind: at.kind, area: at.area,
          basis_file: "order.md", basis_quote: "The survey governs", reading: "stated" },
        { id: "interpretation", source: "notes", claimKind: at.kind, area: at.area,
          basis_file: "order.md", basis_quote: "May be relevant", reading: "interpreted" },
      ],
    });
    const a = claim("register", "8.2 m", "2026-01-01");
    const b = claim("notes", "7.6 m", "2026-03-01");
    const c = claim("dredging", "7.9 m", "2026-03-01");
    const grants = tables.grants.map(grant => rankQuestion(grant, "repo"));
    const reference = grants.find(question => question.answers.includes("reference"))!;
    const interpreted = grants.find(question => !question.answers.includes("reference"))!;
    const scenarios = (name: string) => {
      const journal = new AnnotationFileJournal(join(root, name + ".jsonl"));
      const read = (claims = [a, b], date = at.date, records = journal.read().records) =>
        readAnnotationFact({ ...at, date }, { profile, tables, claims, scopeRef: "repo", records });
      const write = (question: ReturnType<typeof makeQuestion>, code: string, functions = ["editor"]) =>
        decideInJournal(journal, tables.snapshot, {
          stream: question.stream, version: question.subjectVersion, code, functions, actor: "reviewer",
          revision: publishQuestions(journal, [question], tables.snapshot, at.date), requestId: randomUUID(),
        });
      const initial = read();
      const q = initial.conflicts[0]!.question;
      const win = (value: string) => `prevails/${initial.positions.find(position => position.value === value)!.id}`;
      return { journal, read, write, q, win };
    };
    const ranked = scenarios("ranked");
    expect(ranked.read()).toMatchObject({ state: "awaiting-decision", values: [] });
    expect(() => ranked.write(interpreted, "reference")).toThrow("unknown-answer");
    ranked.write(interpreted, "contributing");
    expect(ranked.read()).toMatchObject({ state: "awaiting-decision", values: [] });
    ranked.write(reference, "reference");
    expect(ranked.read()).toMatchObject({ state: "settled-by-rule", values: ["8.2 m"] });
    expect(ranked.read([b])).toMatchObject({ state: "uncontested", values: ["7.6 m"] });

    const lead = scenarios("lead");
    lead.write(lead.q, lead.win("8.2 m"), ["basin lead"]);
    expect(lead.read([a, b], "2026-07-01")).toMatchObject({ state: "decided", values: ["8.2 m"] });
    expect(lead.read([a, b, c])).toMatchObject({ state: "awaiting-decision", values: [] });
    expect(lead.read([b])).toMatchObject({ state: "reopened", values: [] });
    const another = lead.write(lead.q, lead.win("7.6 m"));
    const record = another.records[0]!;
    if (record.kind !== "act") throw new Error("Expected a decision");
    expect(lead.read([a, b], at.date, lead.journal.read().records.map(row =>
      row.kind === "act" && row.frame.entry.requestId === record.frame.entry.requestId
        ? { ...row, frame: { ...row.frame, functions: [] } } : row)))
      .toMatchObject({ state: "reopened", values: [],
        conflicts: [{ answer: { because: "without-right", act: 2 } }] });

    for (const value of ["8.2 m", "7.6 m"]) {
      const scenario = scenarios(value);
      scenario.write(scenario.q, scenario.win(value));
      scenario.write(reference, "reference");
      expect(scenario.read()).toMatchObject(value === "8.2 m"
        ? { state: "settled-by-rule", values: ["8.2 m"] } : { state: "reopened", values: [] });
    }
    const both = scenarios("both");
    both.write(both.q, "both-hold/definition");
    expect(both.read()).toMatchObject({ state: "decided", values: expect.arrayContaining(["8.2 m", "7.6 m"]) });
  } finally {
    vi.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  }
});
