import { join } from "node:path";

import { digestOfPreimage } from "../authoring/index.js";
import type { ReviewerTrust } from "./proposal-admission-decision.js";
import { CANDIDATE_FORMAT, type CandidateSourcePatch, type ProposalPin } from "./proposal-admission-schema.js";
import { admissionSnapshotContextDigest } from "./proposal-admission-state.js";
import { proposalBatchCategories } from "./proposal-check-notes.js";
import { checkProposalConstraints } from "./proposal-constraints.js";
import type { FragranceProposal, FragranceProposalChange } from "./proposal-schema.js";
import { readProposalSnapshot, resolveFragranceProposalBase, type proposalSnapshotSchema } from "./proposal-snapshot.js";
import { planSourceLedger, sourceLedgerRevisions } from "./proposal-source-ledger.js";
import { planVocabulary } from "./proposal-vocabulary-admission.js";

export interface FragranceBatchOptions {
  readonly headPath: string;
  readonly trustPath: string;
  readonly proposalPaths: readonly string[];
  readonly profilesRoot?: string;
}
type Snapshot = ReturnType<typeof proposalSnapshotSchema.parse>;

function batchScope(batch: readonly { proposal: FragranceProposal }[]) {
  const categories = new Set(batch.flatMap(({ proposal }) => proposalBatchCategories(proposal)));
  if (categories.size !== 1) throw new Error("admission batches must have one operation category and graph");
  const first = batch[0]!.proposal.changes[0]!;
  const [category] = [...categories][0]!.split(":");
  return { category, graphId: "graphId" in first ? first.graphId : null };
}

function checkAdmissionAuthority(category: string | undefined, batch: readonly { proposal: FragranceProposal }[]): void {
  if (category === "factual" || category === "inference") {
    throw new Error("content admission requires authoritative rights clearance");
  }
  if (category === "withdrawal") throw new Error("withdrawal admission requires an authoritative corpus and withdrawal closure");
  if (batch.some(({ proposal }) => proposal.changes.some((change) => change.externalFacts.length))) {
    throw new Error("externally derived vocabulary requires authoritative rights clearance");
  }
}

export function resolveAdmissionBase(snapshot: Snapshot, baseRevision: string, profilesRoot: string | undefined) {
  const { profile, terms, releaseDirectory } = resolveFragranceProposalBase({
    baseSnapshot: snapshot, baseRevision, profilesRoot,
  });
  const { policyDigest } = snapshot;
  if (!snapshot.corpus || !policyDigest ||
      digestOfPreimage(readProposalSnapshot(join(releaseDirectory, "base", "policy.json"), "published policy")) !== policyDigest) {
    throw new Error("the current head must pin the published corpus and policy");
  }
  return { profile, terms, policyDigest };
}

export function buildFragranceCandidate(
  options: FragranceBatchOptions,
  snapshot: Snapshot,
  batch: readonly { proposal: FragranceProposal }[],
  proposals: ProposalPin[],
  trust: ReviewerTrust,
) {
  const baseRevision = digestOfPreimage(snapshot);
  if (batch.some(({ proposal }) => proposal.baseRevision !== baseRevision)) {
    throw new Error("stale base: proposal baseRevision differs from the current head");
  }
  const { profile, terms, policyDigest } = resolveAdmissionBase(snapshot, baseRevision, options.profilesRoot);
  const scope = batchScope(batch);
  const localReleases = new Set<string>();
  for (const { proposal } of batch) {
    checkProposalConstraints(proposal, (path, reason) => {
      throw new Error(`${proposal.proposalId} ${path}: ${reason}`);
    }, localReleases);
  }
  checkAdmissionAuthority(scope.category, batch);
  const ledger = snapshot.admission?.sourceLedger ?? [];
  const ledgerRevisions = sourceLedgerRevisions(ledger);
  const source = scope.graphId === null ? undefined : planSourceLedger({ graphId: scope.graphId, baseRevision, policyDigest }, ledger, ledgerRevisions);
  const vocabulary = planVocabulary(snapshot, profile, terms, [...(snapshot.admission?.deprecations ?? [])]);
  const sourcePatches: CandidateSourcePatch[] = [];
  const vocabularyPatches: { proposalId: string; changeIndex: number; change: FragranceProposalChange }[] = [];
  for (const { proposal } of batch) {
    const { proposalId } = proposal;
    for (const [changeIndex, change] of proposal.changes.entries()) {
      if (change.op === "proposeSourceRelease" || change.op === "amendSourceRelease") {
        sourcePatches.push({ proposalId, changeIndex, patch: source!.plan(change, proposalId) });
      } else {
        vocabulary.apply(change);
        vocabularyPatches.push({ proposalId, changeIndex, change });
      }
    }
  }
  const nextVocabulary = vocabulary.finish();
  const candidate = {
    format: CANDIDATE_FORMAT, ...scope, proposals, baseRevision, policyDigest,
    profileBundleDigest: snapshot.profileBundleDigest, reviewerTrustDigest: trust.trustDigest,
    snapshotContextDigest: admissionSnapshotContextDigest(snapshot),
    sourcePatches, vocabularyPatches, vocabularyDigest: digestOfPreimage(nextVocabulary),
    allocations: source?.allocations ?? [],
    dependencyPins: [...(source?.dependencies.values() ?? [])], ledgerRevisions,
    withdrawalEpoch: snapshot.admission?.withdrawalEpoch ?? 0,
  };
  return { candidate, candidateDigest: digestOfPreimage(candidate), nextVocabulary, trust };
}
