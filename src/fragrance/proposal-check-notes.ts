import type { FragranceProposal } from "./proposal-schema.js";

export function proposalCheckNotes(proposal: FragranceProposal): string[] {
  const notes = new Set<string>();
  for (const change of proposal.changes) {
    if (change.externalFacts.length) notes.add("source clearance and coverage authority require the ledger");
    switch (change.op) {
      case "proposeSourceRelease":
      case "amendSourceRelease":
        notes.add("registration references, upstream closure and prior metadata require the ledger");
        break;
      case "proposePublicFact":
      case "proposeSupplementaryFact":
        notes.add("existing entities and assertions require the pinned corpus");
        break;
      case "withdrawFact":
        notes.add("withdrawal targets require the pinned corpus");
        break;
      case "proposeInference":
        notes.add("inference pins, evidence authority and calibration require the pinned corpus");
        break;
    }
  }
  return [...notes];
}

export function proposalBatchCategories(proposal: FragranceProposal): string[] {
  return proposal.changes.map((change) => {
    switch (change.op) {
      case "proposeSourceRelease":
      case "amendSourceRelease":
        return `registration:${change.graphId}`;
      case "proposePublicFact":
        return "factual:G1";
      case "proposeSupplementaryFact":
        return `factual:${change.graphId}`;
      case "proposeInference":
        return `inference:${change.graphId}`;
      case "withdrawFact":
        return `withdrawal:${change.graphId}`;
      default:
        return "vocabulary";
    }
  });
}
