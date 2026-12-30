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
import { historicalConflicts, readAnnotationFact, type FactAt, type FactContext } from "./facts.js";
import { inspectIdentityQuestions } from "./identities.js";
import { ANNOTATION_JOURNAL_FILE, AnnotationFileJournal, type AnnotationJournal } from "./journal.js";
import { parseClaimReview } from "./journal-format.js";
import { streamKey, type Question } from "./questions.js";
import { rankQuestion } from "./ranks.js";
import { day, type Period } from "./scope.js";
import { loadAuthorityTables } from "./tables.js";
import { textConflictQuestion } from "./text-conflicts.js";
import { decideDistinctGroup, decideInJournal, journalQuestions, latestQuestions, noteInJournal, publishQuestions,
  type DistinctGroup, type FileDecision, type FileNote } from "./work-list.js";

const today = () => new Date().toISOString().slice(0, 10);

function periodBoundaries({ from, to }: Period): string[] {
  const around = (boundary: string | null, offset: number) => {
    if (!boundary || !day(boundary)) return [];
    const adjacent = new Date(boundary);
    adjacent.setUTCDate(adjacent.getUTCDate() + offset);
    const date = adjacent.toISOString().slice(0, 10);
    return day(date) ? [boundary, date] : [boundary];
  };
  return [...around(from, -1), ...around(to, 1)];
}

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
    const history = historicalConflicts(current.records, current.scopeRef).flatMap(pair => pair.sides);
    const priorQuestions = latestQuestions(current.records);
    const observedOn = (question?: Question) => {
      const anchor = (question?.evidence as { observedOn?: string } | null)?.observedOn;
      return anchor && day(anchor) ? anchor : undefined;
    };
    for (const { subject, kind } of current.claims) facts.set(JSON.stringify([subject, kind]), { subject, kind });
    for (const fact of facts.values()) {
      const relevant = current.claims.filter(claim => claim.subject === fact.subject && claim.kind === fact.kind);
      const past = history.filter(position => position.subject === fact.subject && position.kind === fact.kind);
      const grants = tables.grants.filter(grant => grant.claimKind === fact.kind);
      const prior = [...priorQuestions.values()].filter(question => question.kind === "conflict"
        && question.about === fact.kind && (question.evidence as { sides?: typeof past } | null)?.sides?.[0]?.subject === fact.subject);
      const dates = new Set([
        ...prior.flatMap(question => observedOn(question) ?? []),
        ...past.flatMap(position => periodBoundaries(position.period)),
        ...relevant.flatMap(claim => [
          ...periodBoundaries(claim.period), ...periodBoundaries({ from: claim.replacedFrom ?? null, to: null }),
        ]),
        ...grants.flatMap(grant => periodBoundaries(grant.period)),
      ]);
      const orderedDates = [date, ...[...dates].filter(on => on < date).sort().reverse(),
        ...[...dates].filter(on => on > date).sort()];
      const areas = [...new Set([
        ...relevant.flatMap(claim => claim.area ? [claim.area] : []), ...grants.map(grant => grant.area),
        ...past.map(position => position.area), ...prior.map(question => question.area),
      ])].filter(area => tables.snapshot.areas.some(candidate => candidate.id === area)).sort();
      const observed = new Map<string, { question: Question; on: string }>();
      for (const on of orderedDates) {
        for (const area of areas) {
          const offer = (question: Question) => {
            const key = streamKey(question.stream);
            const prior = priorQuestions.get(key);
            const legacy = area !== question.area && answered.has(key) && prior?.subjectVersion === question.subjectVersion;
            if (area !== question.area && !legacy) return;
            const selected = observed.get(key);
            if (!selected || on === observedOn(prior)
              || legacy && selected.question.subjectVersion !== question.subjectVersion) {
              observed.set(key, { question, on });
            }
          };
          const result = readAnnotationFact({ ...fact, area, date: on }, current);
          for (const pair of result.conflicts) {
            if (pair.pending || answered.has(streamKey(pair.question.stream))) offer(pair.question);
          }
          for (const pair of result.withdrawn) offer(pair.question);
        }
      }
      for (const [key, { question, on }] of observed) {
        if (questions.has(key)) continue;
        const anchor = observedOn(priorQuestions.get(key));
        add(on === date && !anchor ? question : { ...question, evidence: { ...(question.evidence as object), observedOn: on } });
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
      return { revision: state.revision, questions: journalQuestions(state, tables.snapshot, date) };
    },
    trail: (subjectRef: string, slot: string) => journal.read().records.filter(record => {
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
