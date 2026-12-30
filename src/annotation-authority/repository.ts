import { extname, join, resolve } from "node:path";
import { CODE_EXTENSIONS, loadManifest } from "../detect.js";
import { registrySeedNodeId } from "../registry-node-id.js";
import { resolveEngramPaths } from "../paths.js";
import { loadProfileRegistry } from "../profile-registry.js";
import { collectClaims } from "./claims.js";
import { projectAnnotationAuthority, readClaimDocuments } from "./collection.js";
import { readAnnotationFact, type FactAt, type FactContext } from "./facts.js";
import { inspectIdentityQuestions } from "./identities.js";
import { ANNOTATION_JOURNAL_FILE, AnnotationFileJournal, type AnnotationJournal } from "./journal.js";
import { streamKey, type Question } from "./questions.js";
import { rankQuestion } from "./ranks.js";
import { day } from "./scope.js";
import { loadAuthorityTables } from "./tables.js";
import { textConflictQuestion } from "./text-conflicts.js";
import { decideDistinctGroup, decideInJournal, journalQuestions, publishQuestions,
  type DistinctGroup, type FileDecision } from "./work-list.js";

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
  const context = (): FactContext => ({
    profile: declaration, tables,
    claims: collectClaims(readClaimDocuments(paths.stateDir), declaration, tables, subject => subjectAreas.get(subject)),
    scopeRef: profile.id,
    records: journal.read().records,
  });

  function sync(date = today(), extra: readonly Question[] = []) {
    if (!day(date)) throw new Error("Supply an ISO day");
    const current = context();
    const questions = new Map<string, Question>();
    const add = (question: Question) => questions.set(streamKey(question.stream), question);
    for (const grant of tables.grants) add(rankQuestion(grant, current.scopeRef));
    for (const question of extra) add(question);
    const facts = new Map<string, Pick<FactAt, "subject" | "kind">>();
    const answered = new Set(current.records.flatMap(record => record.kind === "act" ? [streamKey(record.frame.entry.stream)] : []));
    for (const { subject, kind } of current.claims) facts.set(JSON.stringify([subject, kind]), { subject, kind });
    for (const fact of facts.values()) {
      const relevant = current.claims.filter(claim => claim.subject === fact.subject && claim.kind === fact.kind);
      const dates = [...new Set([date, ...relevant.flatMap(claim => claim.period.from ? [claim.period.from] : [])])]
        .sort((a, b) => a === date ? 1 : b === date ? -1 : a < b ? -1 : 1);
      const areas = new Set(relevant.flatMap(claim => claim.area ? [claim.area] : []));
      for (const area of areas) {
        for (const on of dates) {
          const result = readAnnotationFact({ ...fact, area, date: on }, current);
          for (const pair of result.conflicts) {
            if (pair.pending || answered.has(streamKey(pair.question.stream))) add(pair.question);
          }
          for (const pair of result.withdrawn) add(pair.question);
        }
      }
    }
    return publishQuestions(journal, [...questions.values()], tables.snapshot, date);
  }

  const publish = (questions: readonly Question[], date = today()) => publishQuestions(journal, questions, tables.snapshot, date);
  return {
    journal, sync,
    coverage: () => {
      const documents = readClaimDocuments(paths.stateDir);
      const captured = new Set(documents.flatMap(doc => doc.original ? [doc.file, doc.original] : [doc.file]));
      const notCompared = Object.keys(loadManifest(paths.manifest))
        .filter(file => !captured.has(file) && !CODE_EXTENSIONS.has(extname(file).toLowerCase())).sort();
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
      return { revision: state.revision, questions: journalQuestions(state, tables.snapshot, date) };
    },
    trail: (subjectRef: string, slot: string) => journal.read().records.filter(record => {
      const stream = record.kind === "question" ? record.question.stream : record.frame.entry.stream;
      return stream.subjectRef === subjectRef && stream.slot === slot;
    }),
    fact: (at: Omit<FactAt, "date" | "area"> & { date?: string; area?: string }) => readAnnotationFact({
      ...at, date: at.date ?? today(), area: at.area ?? declaration.root.area,
    }, context()),
    decide: (command: FileDecision) => decideInJournal(journal, tables.snapshot, command),
    decideDistinct: (command: DistinctGroup) => decideDistinctGroup(journal, tables.snapshot, command),
  };
}
