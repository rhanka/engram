/**
 * `new` (Lots `1-E1` & `1-E4`, N-01): Dedicated string predicate `/^wt:[0-9a-f]{64}$/` for worktree identifier fields
 * (`derivedWorktreeId`, `parentWorktreeId`), complementing object-level `validateWorktreeIdentity`
 * (`engram-live/contracts.ts:1180-1208`; `sentropic:packages/cluster-mesh/src/live-storage/registration.ts:166-181`),
 * which validates full `WorktreeIdentityDto` records (`cloneId`, `worktreeId`, `worktreePath`, `gitDir`, `identityUncertainty`).
 * A leaf module, so that read-side code (the disclosure decision) does not pull the session engine.
 */
export function isValidWorktreeId(id: unknown): id is string {
  return typeof id === "string" && id.length === 67 && /^wt:[0-9a-f]{64}$/.test(id);
}
