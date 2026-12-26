export const reviewerAttestations = [
  ["attestCleanRoom", "--attest-clean-room", "The proposed material was independently authored without copying source expression."],
  ["attestPublicEvidence", "--attest-public-evidence", "Any evidence relied on is publicly accessible and supports the proposal."],
  ["attestPrivacy", "--attest-privacy", "The batch has been reviewed for privacy and discloses no private or personal information."],
] as const;

export type FragranceSignOptions = {
  head: string;
  key: string;
  out: string;
  reviewerId: string;
  trustedReviewers?: string;
  expectCandidate?: string;
} & Partial<Record<(typeof reviewerAttestations)[number][0], boolean>>;
