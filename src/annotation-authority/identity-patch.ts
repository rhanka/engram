import { ONTOLOGY_PATCH_SCHEMA, type OntologyPatch, type OntologyPatchContext } from "../ontology-patch.js";
import type { Transaction } from "./journal-format.js";

/** Project a covered identity decision into the standard ontology patch format. */
export function identityPatches(transaction: Transaction,
  context: Pick<OntologyPatchContext, "graphHash" | "profile">): OntologyPatch[] {
  return transaction.records.flatMap(record => {
    if (record.kind !== "act" || record.frame.question?.kind !== "identity") return [];
    const { question, entry } = record.frame;
    if (entry.actor.kind !== "human" || entry.action.kind !== "assert" || entry.action.value.kind !== "class") return [];
    const code = entry.action.value.code;
    if (code !== "same" && code !== "distinct") return [];
    const evidence = question.evidence as { records?: Array<{ id: string }> } | null;
    const candidateId = evidence?.records?.[0]?.id;
    const canonicalId = evidence?.records?.[1]?.id;
    if (!candidateId || !canonicalId) return [];
    return [{
      schema: ONTOLOGY_PATCH_SCHEMA, id: `annotation-${entry.requestId}-${question.stream.subjectRef.slice(0, 12)}`,
      operation: code === "same" ? "accept_match" : "reject_match", status: "proposed",
      profile_hash: context.profile.profile_hash, graph_hash: context.graphHash,
      target: { candidate_id: candidateId, canonical_id: canonicalId }, evidence_refs: [],
      reason: `Annotation identity question ${question.stream.subjectRef} at decision ${entry.revision}`,
      author: entry.actor.actorRef, created_at: entry.recordedAt,
    }];
  });
}
