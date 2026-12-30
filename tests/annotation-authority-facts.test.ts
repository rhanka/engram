import { expect, it } from "vitest";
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

it("keeps a rejected surviving position hidden after withdrawal and a new decision", () => {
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
    const updated = reopened.withdrawn[0].question;
    const updatedRevision = publishQuestions(journal, [updated], tables.snapshot, at.date);
    decideInJournal(journal, tables.snapshot, {
      stream: updated.stream, version: updated.subjectVersion, code: "none-holds",
      revision: updatedRevision, actor: "reviewer", functions: ["editor"], requestId: "e00b5a00-0000-4000-8000-000000000002",
    });
    expect(read([b])).toMatchObject({ state: "decided", values: [] });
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
