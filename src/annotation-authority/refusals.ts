import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { OntologyPatchContext } from "../ontology-patch.js";
import { projectAnnotationAuthority } from "./collection.js";
import { readQuestion } from "./facts.js";
import { ANNOTATION_JOURNAL_FILE, AnnotationFileJournal } from "./journal.js";
import { streamKey, type Question } from "./questions.js";
import { loadAuthorityTables } from "./tables.js";

type Pair = readonly [string, string];
type PatchRow = { id: string; operation: string; status?: string; target: Record<string, unknown> };
const pairKey = (a: string, b: string) => JSON.stringify([a, b].sort());

export function mergeRefusals(distinct: readonly Pair[], patches: readonly PatchRow[]) {
  const components = new Map<string, string>();
  const representative = (id: string) => {
    let key = id;
    while (components.has(key)) key = components.get(key)!;
    return key;
  };
  const direct = new Set<string>();
  const items = new Set<string>();
  const candidates = new Set<string>();
  const conflictingMerges: string[] = [];
  for (const patch of patches) {
    const { candidate_id: candidate, canonical_id: canonical, mapping_id: item } = patch.target;
    if (patch.operation === "reject_match" && (patch.status === "rejected" || patch.status === "applied")) {
      if (typeof candidate === "string" && typeof canonical === "string") direct.add(pairKey(candidate, canonical));
      else if (typeof candidate === "string" && typeof item !== "string") candidates.add(candidate);
      if (typeof item === "string") items.add(item);
    }
    if (patch.operation !== "accept_match" || patch.status !== "applied"
      || typeof candidate !== "string" || typeof canonical !== "string") continue;
    const a = representative(candidate);
    const b = representative(canonical);
    if (a === b) continue;
    if (distinct.some(([left, right]) => pairKey(representative(left), representative(right)) === pairKey(a, b))) {
      conflictingMerges.push(patch.id);
    }
    components.set(a, b);
  }
  const inherited = new Set(distinct.map(([a, b]) => pairKey(representative(a), representative(b))));
  return {
    conflictingMerges,
    blocked: (a: string, b: string, candidateItem?: string) => direct.has(pairKey(a, b))
      || inherited.has(pairKey(representative(a), representative(b)))
      || candidates.has(a) || candidates.has(b)
      || candidateItem !== undefined && items.has(candidateItem),
  };
}

function readPatchRows(path?: string): PatchRow[] {
  if (!path) return [];
  try {
    return readFileSync(path, "utf8").split(/\r?\n/).filter(line => line.trim()).map(line => {
      const row = JSON.parse(line) as PatchRow;
      if (!row?.target || typeof row.id !== "string") throw new Error("Invalid ontology decision row");
      return row;
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

export function distinctIdentityPairs(profile: OntologyPatchContext["profile"], root: string): Pair[] {
  const declaration = profile.annotation_authority;
  if (!declaration) return [];
  const tables = loadAuthorityTables(declaration, projectAnnotationAuthority(root)?.registrySources ?? {});
  const records = new AnnotationFileJournal(join(root, ANNOTATION_JOURNAL_FILE)).read().records;
  const latest = new Map<string, Question>();
  for (const record of records) {
    if (record.kind === "claim-review" || record.kind === "note" || record.kind === "work-list") continue;
    const question = record.kind === "act" ? record.frame.question : record.question;
    if (question?.kind === "identity" && question.stream.scopeRef === profile.id) latest.set(streamKey(question.stream), question);
  }
  const date = new Date().toISOString().slice(0, 10);
  const pairs: Pair[] = [];
  for (const question of latest.values()) {
    const answer = readQuestion(question, { tables, records }, date);
    const evidence = question.evidence as { records?: Array<{ id: string }> } | null;
    const a = evidence?.records?.[0]?.id;
    const b = evidence?.records?.[1]?.id;
    if (answer.state === "decided" && answer.code === "distinct" && typeof a === "string" && typeof b === "string") pairs.push([a, b]);
  }
  return pairs;
}

export function projectMergeRefusals(context: OntologyPatchContext) {
  if (!context.profile.annotation_authority) return undefined;
  return mergeRefusals(distinctIdentityPairs(context.profile, context.rootDir), readPatchRows(context.decisionsPath));
}
