import { join } from "node:path";
import type { AllowRegistryCollision } from "../entity-normalizer.js";
import { registrySeedNodeId } from "../registry-node-id.js";
import { loadProfileRegistries } from "../profile-registry.js";
import type { NormalizedOntologyProfile, RegistryRecord } from "../types.js";
import { projectAnnotationAuthority } from "./collection.js";
import { readQuestion } from "./facts.js";
import { ANNOTATION_JOURNAL_FILE, AnnotationFileJournal } from "./journal.js";
import { makeQuestion, streamKey, type Question } from "./questions.js";
import { areaAncestors, type RightsSnapshot } from "./scope.js";
import { loadAuthorityTables } from "./tables.js";

type AreaColumns = Readonly<Record<string, { area?: string }>>;

export function identityQuestions(records: readonly RegistryRecord[], scopeRef: string,
  snapshot: RightsSnapshot, columns: AreaColumns = {}): Question[] {
  const root = snapshot.rights.find(right => right.id === "root")!.area;
  const members = records.map(record => {
    const column = columns[record.registryId]?.area;
    const area = column ? record.raw[column] : undefined;
    return {
      id: registrySeedNodeId(record.registryId, record.id), nodeType: record.nodeType,
      area: snapshot.areas.find(candidate => candidate.id === area || candidate.name === area)?.id ?? root,
      label: record.label,
    };
  }).sort((a, b) => a.id < b.id ? -1 : 1);
  return members.flatMap((left, index) => members.slice(index + 1).map(right => {
    const rightAncestors = areaAncestors(snapshot.areas, right.area);
    const area = areaAncestors(snapshot.areas, left.area).find(id => rightAncestors.includes(id)) ?? root;
    return makeQuestion({
      kind: "identity", scopeRef, key: [left.id, right.id], inputs: [left.nodeType, right.nodeType],
      about: left.nodeType, area, answers: ["same", "distinct"], evidence: { records: [left, right] },
    });
  }));
}

export function collisionDecider(profile: NormalizedOntologyProfile, root: string,
  registrySources?: Readonly<Record<string, string>>): AllowRegistryCollision | undefined {
  const declaration = profile.annotation_authority;
  if (!declaration) return undefined;
  const tables = loadAuthorityTables(declaration, registrySources ?? projectAnnotationAuthority(root)?.registrySources ?? {});
  const records = new AnnotationFileJournal(join(root, ANNOTATION_JOURNAL_FILE)).read().records;
  const date = new Date().toISOString().slice(0, 10);
  return collision => identityQuestions(collision.records, profile.id, tables.snapshot, declaration.records)
    .every(question => {
      const answer = readQuestion(question, { tables, records }, date);
      return answer.state === "decided" && answer.code === "distinct";
    });
}

export function inspectIdentityQuestions(profile: NormalizedOntologyProfile, snapshot: RightsSnapshot): Question[] {
  const questions = new Map<string, Question>();
  loadProfileRegistries(profile, collision => {
    for (const question of identityQuestions(collision.records, profile.id, snapshot, profile.annotation_authority?.records)) {
      questions.set(streamKey(question.stream), question);
    }
    return true;
  });
  return [...questions.values()];
}
