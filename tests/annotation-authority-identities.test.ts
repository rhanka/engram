import { expect, it } from "vitest";
import { auditNormalizerContracts } from "../src/entity-normalizer.js";
import { identityQuestions } from "../src/annotation-authority/identities.js";
import type { NormalizedOntologyProfile, RegistryRecord } from "../src/types.js";
import { buildAuthorityTables } from "../src/annotation-authority/tables.js";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { AnnotationFileJournal } from "../src/annotation-authority/journal.js";
import { decideInJournal, publishQuestions } from "../src/annotation-authority/work-list.js";
import { identityPatches } from "../src/annotation-authority/identity-patch.js";
import { validateOntologyPatch, type OntologyPatchContext } from "../src/ontology-patch.js";
import { registrySeedNodeId } from "../src/registry-node-id.js";

const records: RegistryRecord[] = ["A", "B", "C"].map(id => ({
  id, label: "Basin keeper", aliases: [], registryId: "people", nodeType: "Person",
  partition: "harbour", sourceFile: "people.csv", raw: {},
}));
const profile = {
  id: "project", profile_hash: "example-profile", node_types: { Person: { registry: "people", linking: {} } },
} as unknown as NormalizedOntologyProfile;
const tables = buildAuthorityTables({ area: "harbour", function: "editor" }, {});

it("reports each pair before registry loading and still refuses an uncovered pair", () => {
  const inspect = (ids: string[]) => identityQuestions(records.filter(record => ids.includes(record.id)), "project", tables.snapshot);
  const normalizers = { Person: (value: string) => value.toLowerCase() };
  const questions = inspect(["A", "B", "C"]);
  expect(questions).toHaveLength(3);
  expect(questions.map(question => question.answers)).toEqual(Array(3).fill(["distinct", "same"]));
  expect(() => auditNormalizerContracts(profile, { people: records }, normalizers, ({ ids }) =>
    inspect(ids).every(question => question.stream.subjectRef !== questions[0]?.stream.subjectRef))).toThrow(/normalizer_collision/);
  expect(() => auditNormalizerContracts(profile, { people: records }, normalizers, () => true)).not.toThrow();
});

it.each(["assert", "confirm", "correct"] as const)("projects a covered identity %s with known patch evidence", action => {
  const root = mkdtempSync(join(process.cwd(), "annotation-identity-patch-test-"));
  try {
    const journal = new AnnotationFileJournal(join(root, "journal.jsonl"));
    const identity = identityQuestions(records.slice(0, 2), "project", tables.snapshot)[0]!;
    const question = { ...identity, evidence: {
      ...(identity.evidence as object),
      ...(action === "assert" ? {} : { proposal: { model: "example", code: action === "confirm" ? "same" : "distinct" } }),
    } };
    const revision = publishQuestions(journal, [question], tables.snapshot, "2026-01-01");
    const decision = decideInJournal(journal, tables.snapshot, {
      stream: question.stream, version: question.subjectVersion, code: "same",
      actor: "reviewer", functions: ["editor"], revision, requestId: "f00b5a00-0000-4000-8000-000000000001",
      ...(action === "assert" ? {} : { verdict: { kind: action, judged: 1 } }),
    });
    const context = {
      rootDir: root, profile, graphHash: "example-graph", relations: [], evidenceRefs: new Set<string>(),
      nodes: records.slice(0, 2).map(record => ({ id: registrySeedNodeId("people", record.id), source_refs: ["people.csv"] })),
    } as OntologyPatchContext;
    const [patch] = identityPatches(decision, context, journal.read().records);
    expect(identityPatches(decision, context)).toEqual([patch]);
    expect(validateOntologyPatch(patch, context)).toMatchObject({ valid: true, issues: [] });
    expect(patch).toMatchObject({ evidence_refs: ["people.csv"], operation: "accept_match" });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
