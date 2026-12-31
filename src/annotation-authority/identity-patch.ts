import { ONTOLOGY_PATCH_SCHEMA, type OntologyPatch, type OntologyPatchContext } from "../ontology-patch.js";
import { framesFor } from "./journal.js";
import type { AuthorityRecord, Transaction } from "./journal-format.js";

/** Project a covered identity decision into the standard ontology patch format. */
export function identityPatches(transaction: Transaction,
  context: Pick<OntologyPatchContext, "graphHash" | "profile" | "nodes">,
  history: readonly AuthorityRecord[] = transaction.records): OntologyPatch[] {
  return transaction.records.flatMap(record => {
    if (record.kind !== "act" || record.frame.question?.kind !== "identity") return [];
    const { question, entry } = record.frame;
    if (entry.actor.kind !== "human") return [];
    const decision = entry.action;
    const action = decision.kind === "confirm"
      ? framesFor(entry.stream, history).find(frame => frame.entry.revision === decision.judged)?.entry.action
      : decision;
    const code = (action?.kind === "assert" || action?.kind === "correct") && action.value.kind === "class"
      ? action.value.code : decision.kind === "confirm" && !action ? record.frame.confirmedCode : undefined;
    if (decision.kind === "confirm" && !action && !code) {
      throw new Error("Supply the journal history for this identity confirmation");
    }
    if (code !== "same" && code !== "distinct") return [];
    const evidence = question.evidence as { records?: Array<{ id: string }> } | null;
    const candidateId = evidence?.records?.[0]?.id;
    const canonicalId = evidence?.records?.[1]?.id;
    if (!candidateId || !canonicalId) return [];
    const evidenceRefs = [...new Set(context.nodes
      .filter(node => node.id === candidateId || node.id === canonicalId)
      .flatMap(node => node.source_refs ?? []))].sort();
    if (!evidenceRefs.length) return [];
    return [{
      schema: ONTOLOGY_PATCH_SCHEMA, id: `annotation-${entry.requestId}-${question.stream.subjectRef.slice(0, 12)}`,
      operation: code === "same" ? "accept_match" : "reject_match", status: "proposed",
      profile_hash: context.profile.profile_hash, graph_hash: context.graphHash,
      target: { candidate_id: candidateId, canonical_id: canonicalId }, evidence_refs: evidenceRefs,
      reason: `Annotation identity question ${question.stream.subjectRef} at decision ${entry.revision}`,
      author: entry.actor.actorRef, created_at: entry.recordedAt,
    }];
  });
}
