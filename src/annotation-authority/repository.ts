import { extname, join, resolve } from "node:path";
import { readFileSync } from "node:fs";
import { CODE_EXTENSIONS, loadManifest } from "../detect.js";
import { registrySeedNodeId } from "../registry-node-id.js";
import { resolveEngramPaths } from "../paths.js";
import { loadProfileRegistry } from "../profile-registry.js";
import { normalizeSourceFilePath } from "../graph.js";
import type { GraphNode } from "../types.js";
import { collectClaims } from "./claims.js";
import { projectAnnotationAuthority, readClaimDocuments } from "./collection.js";
import { buildFactQuestion, readAnnotationFact, readQuestion, type FactAt, type FactContext } from "./facts.js";
import { inspectIdentityQuestions } from "./identities.js";
import { ANNOTATION_JOURNAL_FILE, AnnotationFileJournal, type AnnotationJournal } from "./journal.js";
import { parseClaimReview } from "./journal-format.js";
import type { DecisionScope, Question } from "./questions.js";
import type { JsonValue } from "../json-value.js";
import { firstDay } from "./decision-scope.js";
import { conflictRights, factConflict, type FactIdentity } from "./conflict-decisions.js";
import { factWorkList } from "./fact-work-list.js";
import { rankQuestion } from "./ranks.js";
import { day } from "./scope.js";
import { loadAuthorityTables } from "./tables.js";
import { textConflictQuestion } from "./text-conflicts.js";
import { decideDistinctGroup, decideInJournal, displayedConflict, journalQuestions, noteInJournal, publishQuestions,
  type DistinctGroup, type FileDecision, type FileNote } from "./work-list.js";

const today = () => new Date().toISOString().slice(0, 10);

export function openRepositoryAnnotationAuthority(root: string, options: { stateDir?: string; journal?: AnnotationJournal } = {}) {
  const absolute = resolve(root);
  const configured = projectAnnotationAuthority(absolute);
  if (!configured) throw new Error("This repository has no annotation_authority profile declaration");
  const { profile, declaration, registrySources } = configured;
  const tables = loadAuthorityTables(declaration, registrySources);
  const paths = resolveEngramPaths({ root: absolute, stateDir: options.stateDir ?? configured.stateDir });
  const journal = options.journal ?? new AnnotationFileJournal(join(absolute, ANNOTATION_JOURNAL_FILE));
  const subjectAreas = new Map<string, string>();
  for (const [registry, columns] of Object.entries(declaration.records)) {
    const spec = profile.registries[registry];
    if (!columns.area || !spec?.bound_source_path) continue;
    for (const record of loadProfileRegistry(registry, spec)) {
      const area = record.raw[columns.area];
      if (typeof area === "string" && area.trim()) {
        subjectAreas.set(registrySeedNodeId(registry, record.id), area.trim());
      }
    }
  }
  const context = (records = journal.read().records): FactContext => ({
    profile: declaration, tables,
    claims: collectClaims(readClaimDocuments(paths.stateDir), declaration, tables, subject => subjectAreas.get(subject)),
    scopeRef: profile.id,
    records,
  });

  function sync(date = today(), extra: readonly Question[] = []) {
    if (!day(date)) throw new Error("Supply an ISO day");
    const ranks = tables.grants.map(grant => rankQuestion(grant, profile.id));
    return publishQuestions(journal, [...ranks, ...extra], tables.snapshot, date, state => {
      const current = context(state.records);
      const facts = new Map<string, FactIdentity>();
      for (const { subject, kind } of current.claims) facts.set(JSON.stringify([subject, kind]), { subject, kind });
      return [...facts].sort(([a], [b]) => a.localeCompare(b)).flatMap(([, fact]) => factWorkList(fact, current));
    });
  }

  const publish = (questions: readonly Question[], date = today()) => publishQuestions(journal, questions, tables.snapshot, date);
  return {
    journal, sync,
    scopeQuestion: (fact: FactIdentity, values: [JsonValue, JsonValue], scope: DecisionScope) => {
      const question = buildFactQuestion(fact, values, scope, context());
      return { question, revision: publish([question]) };
    },
    coverage: () => {
      const documents = readClaimDocuments(paths.stateDir);
      const captured = new Set(documents.flatMap(doc => doc.original ? [doc.file, doc.original] : [doc.file]));
      const files = new Set(Object.keys(loadManifest(paths.manifest)));
      try {
        const graph = JSON.parse(readFileSync(paths.graph, "utf8")) as { nodes?: GraphNode[] };
        for (const node of graph.nodes ?? []) {
          if (!["document", "paper", "image", "video", "audio"].includes(node.file_type)) continue;
          const file = normalizeSourceFilePath(node.source_file, absolute);
          if (file) files.add(file);
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      }
      const notCompared = [...files].filter(file => !captured.has(file) && !CODE_EXTENSIONS.has(extname(file).toLowerCase())).sort();
      return { captured: documents.map(doc => doc.file), notCompared };
    },
    publish,
    inspectIdentities: () => inspectIdentityQuestions(profile, tables.snapshot),
    raiseTextConflict: (request: Omit<Parameters<typeof textConflictQuestion>[0], "scopeRef">
      & { citations: Parameters<typeof textConflictQuestion>[1] }) => {
      if (declaration.claim_kinds[request.about]?.compare !== "none") {
        throw new Error("The claim kind must declare compare: none to raise a text conflict");
      }
      const question = textConflictQuestion({ ...request, scopeRef: profile.id }, request.citations);
      const revision = publish([question]);
      return { revision, question };
    },
    list: (date = today()) => {
      if (!day(date)) throw new Error("Supply an ISO day");
      const state = journal.read();
      const current = context(state.records);
      return { revision: state.revision, questions: journalQuestions(state, tables.snapshot, date, question => {
        const side = factConflict(question)?.sides[0];
        const scope = question.scope;
        if (!side || !scope || !tables.snapshot.areas.some(area => area.id === scope.area)) {
          return question.kind === "conflict" ? displayedConflict(question, state.records, tables.snapshot, date)
            : readQuestion(question, current, date);
        }
        const read = readAnnotationFact({ subject: side.subject, kind: side.kind, area: scope.area,
          date: scope.period.from ?? firstDay, qualifiers: scope.qualifiers }, current, false);
        const pair = [...read.conflicts, ...read.withdrawn].find(item =>
          item.question.stream.subjectRef === question.stream.subjectRef);
        if (!pair) return displayedConflict(question, state.records, tables.snapshot, date);
        if (pair.answer.state === "decided") return pair.answer;
        const deciders = [...new Set(conflictRights(question, state.records, tables.snapshot, date).map(right => right.function))];
        return { ...pair.answer, deciders };
      }) };
    },
    trail: (subjectRef: string, slot: string) => journal.read().records.filter(record => {
      if (record.kind === "work-list") return record.questions.some(question =>
        question.stream.subjectRef === subjectRef && question.stream.slot === slot);
      if (record.kind === "note") {
        return record.target.subjectRef === subjectRef && (record.target.slot === slot || record.entry.stream.slot === slot);
      }
      const stream = record.kind === "question" ? record.question.stream
        : record.kind === "claim-review" ? record.entry.stream : record.frame.entry.stream;
      return stream.subjectRef === subjectRef && stream.slot === slot;
    }),
    fact: (at: Omit<FactAt, "date" | "area"> & { date?: string; area?: string }) => readAnnotationFact({
      ...at, date: at.date ?? today(), area: at.area ?? declaration.root.area,
    }, context()),
    decide: (command: FileDecision) => decideInJournal(journal, tables.snapshot, command),
    note: (command: FileNote) => noteInJournal(journal, command),
    importClaimReview: (raw: unknown, revision: number) => {
      const entry = parseClaimReview(raw);
      return journal.transact(revision, entry.requestId, entry, () => {
        const current = context();
        if (entry.stream.scopeRef !== current.scopeRef || !current.claims.some(claim => claim.id === entry.stream.subjectRef)) {
          throw new Error("The base review does not address a captured claim in this repository");
        }
        return [{ kind: "claim-review", entry }];
      });
    },
    decideDistinct: (command: DistinctGroup) => decideDistinctGroup(journal, tables.snapshot, command),
  };
}
