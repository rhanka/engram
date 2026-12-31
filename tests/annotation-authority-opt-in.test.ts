import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { captureAnnotationDocuments } from "../src/annotation-authority/collection.js";
import { identityQuestions } from "../src/annotation-authority/identities.js";
import { AnnotationFileJournal, ANNOTATION_JOURNAL_FILE } from "../src/annotation-authority/journal.js";
import { makeQuestion } from "../src/annotation-authority/questions.js";
import { loadAuthorityTables } from "../src/annotation-authority/tables.js";
import { decideDistinctGroup, decideInJournal, listJournalQuestions, publishQuestions } from "../src/annotation-authority/work-list.js";
import { ONTOLOGY_PATCH_SCHEMA, validateOntologyPatch } from "../src/ontology-patch.js";
import { registrySeedNodeId } from "../src/registry-node-id.js";
import { randomUUID } from "node:crypto";
import { buildMerge } from "../src/build.js";
import { normalizeOntologyProfile } from "../src/ontology-profile.js";
import { buildProfileExtractionPrompt } from "../src/profile-prompts.js";
import { linkEntities } from "../src/entity-linking.js";
import { compileOntologyOutputs } from "../src/ontology-output.js";
import { generateOntologyReconciliationCandidates } from "../src/ontology-reconciliation.js";
import type { OntologyPatchContext } from "../src/ontology-patch.js";
import type { RegistryRecord } from "../src/types.js";

it("preserves graph bytes and omits claim files and prompt fields for projects without the block", () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-opt-in-test-"));
  try {
    const authored = { id: "harbour", version: "1.0.0", node_types: { Permit: {} } };
    writeFileSync(join(root, "engram.yaml"), "profile:\n  path: profile.json\ninputs:\n  corpus: [.]\n");
    writeFileSync(join(root, "profile.json"), JSON.stringify(authored));
    const profile = normalizeOntologyProfile(authored);
    const extraction = {
      nodes: [{ id: "permit", label: "Permit", file_type: "document" as const, source_file: "permit.md" }],
      edges: [], input_tokens: 0, output_tokens: 0,
    };
    const before = JSON.stringify(buildMerge([extraction]).export());
    const stateDir = join(root, ".engram");
    captureAnnotationDocuments(root, stateDir, [extraction]);
    expect(existsSync(stateDir)).toBe(false);
    expect(JSON.stringify(buildMerge([extraction]).export())).toBe(before);
    expect(buildProfileExtractionPrompt({ profile })).not.toContain("## Annotation claims");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("preserves occurrence, alias and candidate queue bytes when a disabled workspace has an authority journal", async () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-opt-in-outputs-"));
  try {
    const profile = normalizeOntologyProfile({
      id: "harbour", version: 1,
      node_types: { Permit: { registry: "permits", linking: {
        preset: "gazetteer-exact", partition_from: { source_frontmatter: "municipality" },
      } } },
      registries: { permits: {
        source: "permits", id_column: "id", label_column: "label", node_type: "Permit", partition_column: "municipality",
      } },
      outputs: { ontology: { occurrence_node_types: ["Permit"] } },
    }, join(root, "profile.yaml"));
    const file = join(root, "notice.md");
    writeFileSync(file, "---\nmunicipality: compton\n---\n\nLe code C-15 est applicable.\n");
    const record: RegistryRecord = { id: "P-014", label: "C-15", aliases: [], registryId: "permits",
      nodeType: "Permit", partition: "compton", sourceFile: "permits.csv", raw: {} };
    const extraction = {
      nodes: [{ id: "primary", label: "Original Permit", aliases: ["Permit"], node_type: "Permit",
        file_type: "document" as const, source_file: "permit.md" }],
      edges: [], input_tokens: 0, output_tokens: 0,
    };
    const nodes: OntologyPatchContext["nodes"] = [
      { id: "primary", label: "Original Permit", type: "Permit", status: "validated",
        registry_id: "permits", registry_partition: "compton",
        aliases: ["Permit"], normalized_terms: ["original permit", "permit"], source_refs: ["permit.md"] },
      { id: "secondary", label: "Permit", type: "Permit", status: "candidate",
        registry_id: "permits", registry_partition: "compton",
        aliases: [], normalized_terms: ["permit"], source_refs: ["copy.md"] },
    ];
    const render = async (output: string) => {
      const outputDir = join(root, output);
      const linked = await linkEntities({ root, profile, registries: { permits: [record] }, sourceFiles: [file] });
      const { occurrences } = linked;
      expect(occurrences, JSON.stringify(linked)).toMatchObject([{ registry_record_id: "P-014" }]);
      compileOntologyOutputs({ outputDir, authorityRoot: root, extraction, profile, occurrences,
        config: { enabled: true, canonical_node_types: ["Permit"], occurrence_node_types: ["Permit"] } });
      const config = { rootDir: root, stateDir: join(root, ".engram"), graphHash: "test-graph", profile, nodes,
        relations: [], evidenceRefs: new Set(["permit.md", "copy.md"]) } as OntologyPatchContext;
      const queue = generateOntologyReconciliationCandidates(config, { generatedAt: "2026-04-01T00:00:00.000Z" });
      expect(queue.candidate_count).toBe(1);
      const aliases = readFileSync(join(outputDir, "aliases.json"), "utf8");
      expect(aliases).toContain('"term": "Permit"');
      return [aliases, readFileSync(join(outputDir, "occurrences.json"), "utf8"), JSON.stringify(queue)];
    };
    const baseline = await render("baseline");
    writeFileSync(join(root, "annotation-authority.jsonl"), "disabled workspace must not read this journal\n");
    expect(await render("with-journal")).toEqual(baseline);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("loads enabled tables from CSV, JSON and YAML", () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-authority-tables-"));
  try {
    const sources = { areas: join(root, "areas.csv"), sources: join(root, "sources.json"), rights: join(root, "rights.yaml") };
    writeFileSync(sources.areas, "id,parent\nharbour,\nnorth,harbour\n");
    writeFileSync(sources.sources, JSON.stringify([{ id: "notice", source: "notice", file: "notice.md" }]));
    writeFileSync(sources.rights, "- id: basin\n  area: north\n  function: lead\n  questions: conflict\n  about: duration\n");
    const tables = loadAuthorityTables({
      root: { area: "harbour", function: "editor" }, tables: { areas: "areas", sources: "sources", rights: "rights" },
      records: {}, claim_kinds: {}, requires: { id: "annotation-trust-feedback", version: "0.2.3" },
    }, sources);
    expect(tables.sources).toMatchObject([{ id: "notice" }]);
    expect(tables.snapshot.areas).toContainEqual({ id: "north", parent: "harbour", name: "north" });
    expect(tables.snapshot.rights).toEqual(expect.arrayContaining([expect.objectContaining({ id: "basin", function: "lead" })]));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("applies a distinct group to enabled output, patch validation and reconciliation", () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-authority-output-"));
  try {
    const profile = normalizeOntologyProfile({
      id: "harbour", version: 1, metamodel_version: "engram.metamodel/v1", node_types: { Permit: {} },
      annotation_authority: {
        requires: { id: "annotation-trust-feedback", version: "0.2.3" },
        root: { area: "harbour", function: "editor" }, claim_kinds: {},
      },
    }, join(root, "profile.yaml"));
    const records: RegistryRecord[] = ["1", "2"].map(id => ({
      id, label: "Permit", registryId: "permits", nodeType: "Permit", aliases: [], sourceFile: "permits.csv", raw: {},
    }));
    const snapshot = loadAuthorityTables(profile.annotation_authority!, {}).snapshot;
    const journal = new AnnotationFileJournal(join(root, ANNOTATION_JOURNAL_FILE));
    const questions = identityQuestions(records, profile.id, snapshot);
    const date = "2026-04-01";
    const [a, b] = records.map(record => registrySeedNodeId(record.registryId, record.id));
    const extraction = { edges: [], input_tokens: 0, output_tokens: 0, nodes: [
      { id: a!, label: "Original Permit", aliases: ["Permit"], source_file: "permit.md", file_type: "document" as const, node_type: "Permit" },
      { id: b!, label: "Permit", aliases: ["Permit"], source_file: "copy.md", file_type: "document" as const, node_type: "Permit" },
    ] };
    const nodes: OntologyPatchContext["nodes"] = [
      { id: a!, label: "Original Permit", aliases: ["Permit"], normalized_terms: ["original permit", "permit"], source_refs: ["permit.md"],
        type: "Permit", status: "validated", registry_id: "permits", registry_partition: "harbour" },
      { id: b!, label: "Permit", aliases: [], normalized_terms: ["permit"], source_refs: ["copy.md"],
        type: "Permit", status: "candidate", registry_id: "permits", registry_partition: "harbour" },
    ];
    const context = { rootDir: root, stateDir: join(root, ".engram"), graphHash: "fixture", profile, nodes,
      relations: [], evidenceRefs: new Set(["permit.md"]) } as OntologyPatchContext;
    const patch = { schema: ONTOLOGY_PATCH_SCHEMA, id: "merge", operation: "accept_match", status: "proposed",
      target: { candidate_id: b, canonical_id: a }, graph_hash: "fixture", profile_hash: profile.profile_hash,
      reason: "Review these aliases", author: "editor", created_at: date, evidence_refs: ["permit.md"] };
    const output = (folder: string) => compileOntologyOutputs({ outputDir: join(root, folder), authorityRoot: root,
      extraction, profile, config: { enabled: true, canonical_node_types: ["Permit"] } });
    const queue = () => generateOntologyReconciliationCandidates(context, { generatedAt: date + "T00:00:00Z" });
    expect(output("before").validationIssues.map(issue => issue.code)).toContain("ALIAS_AMBIGUOUS");
    expect(queue().candidate_count).toBe(1);
    const revision = publishQuestions(journal, questions, snapshot, date);
    decideDistinctGroup(journal, snapshot, { questions: questions.map(question => ({
      stream: question.stream, version: question.subjectVersion,
    })), actor: "editor", functions: ["editor"], revision, requestId: randomUUID() });
    expect(output("after").validationIssues.map(issue => issue.code)).not.toContain("ALIAS_AMBIGUOUS");
    expect(queue().candidate_count).toBe(0);
    expect(validateOntologyPatch(patch, context)).toMatchObject({ valid: false, issues: expect.arrayContaining([
      expect.objectContaining({ message: "annotation authority refuses this merge" }),
    ]) });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

it("shows earlier mention decisions on a comparable passage without applying them", () => {
  const root = mkdtempSync(join(process.cwd(), "annotation-authority-earlier-"));
  try {
    const journal = new AnnotationFileJournal(join(root, ANNOTATION_JOURNAL_FILE));
    const snapshot = loadAuthorityTables({ root: { area: "harbour", function: "editor" }, tables: {},
      records: {}, claim_kinds: {}, requires: { id: "annotation-trust-feedback", version: "0.2.3" } }, {}).snapshot;
    const mention = (edition: string) => makeQuestion({ kind: "mention", scopeRef: "harbour", about: "Permit",
      area: "harbour", key: edition, inputs: edition, answers: ["record/A"], evidence: { paragraph: "Signed by A.", quote: "A" } });
    const first = mention("first"), second = mention("second"), date = "2026-04-01";
    decideInJournal(journal, snapshot, { stream: first.stream, version: first.subjectVersion,
      code: "record/A", actor: "editor", functions: ["editor"], requestId: randomUUID(),
      revision: publishQuestions(journal, [first], snapshot, date) });
    publishQuestions(journal, [second], snapshot, date);
    expect(listJournalQuestions(journal, snapshot, date).find(item => item.question.stream.subjectRef === second.stream.subjectRef))
      .toMatchObject({ answer: { state: "awaiting-decision" },
        earlierDecisions: [{ stream: first.stream, answer: { state: "decided", code: "record/A" } }] });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
