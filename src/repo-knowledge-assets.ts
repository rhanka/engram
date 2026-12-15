// The delivered repo-knowledge profile index: both generations resolve from it by exact ref and digest.
import { deepFreeze } from "./ontology-profile.js";
import { REPO_KNOWLEDGE_NATIVE_VERSION, REPO_KNOWLEDGE_PROFILE_ID, REPO_KNOWLEDGE_PROFILE_VERSION } from "./repo-knowledge-contract.js";
/** §1: the delivered index — both generations resolve from it by exact ref and exact digest, never from a caller-authored table. */
export interface RepoKnowledgeProfileAsset {
  readonly ref: string;
  readonly asset: { readonly role: string; readonly path: string; readonly mediaType: string; readonly sha256: string };
}
export const REPO_KNOWLEDGE_ASSET_MODEL: readonly RepoKnowledgeProfileAsset[] = deepFreeze([
  { ref: `${REPO_KNOWLEDGE_PROFILE_ID}@${REPO_KNOWLEDGE_PROFILE_VERSION}`, asset: { role: "profile-manifest", path: `profiles/${REPO_KNOWLEDGE_PROFILE_ID}/${REPO_KNOWLEDGE_PROFILE_VERSION}/manifest.json`, mediaType: "application/json", sha256: "e46ec547f5c3ec5747a4a7085dbbf06526c6fa90fadbf080730d52fc2144fc98" } },
  { ref: `${REPO_KNOWLEDGE_PROFILE_ID}@${REPO_KNOWLEDGE_NATIVE_VERSION}`, asset: { role: "profile-manifest", path: `profiles/${REPO_KNOWLEDGE_PROFILE_ID}/${REPO_KNOWLEDGE_NATIVE_VERSION}/manifest.json`, mediaType: "application/json", sha256: "93ead969bd0f7cfdd4379bb78f9c8a767a80626421df0f5915aac1932e20223f" } },
]);
/** The declared index of the packed tarball: one row per delivered generation, `ref` → shipped path. */
export const REPO_KNOWLEDGE_INDEX: readonly { readonly ref: string; readonly path: string }[] =
  deepFreeze(REPO_KNOWLEDGE_ASSET_MODEL.map(({ ref, asset }) => ({ ref, path: asset.path })));
export type RepoKnowledgeAssetRefusalCode = "invalid-ref" | "unknown-ref" | "digest-mismatch";
/** Exact lookup, exact to PATCH and digest (§1): an unregistered ref or digest is refused, never corrected. */
export function resolveRepoKnowledgeProfileAsset(claim: { readonly ref?: unknown; readonly digest?: unknown } | undefined):
  ({ readonly ok: true } & RepoKnowledgeProfileAsset) | { readonly ok: false; readonly code: RepoKnowledgeAssetRefusalCode } {
  try {
    const { ref, digest } = claim ?? {};
    if (typeof ref !== "string") return Object.freeze({ ok: false, code: "invalid-ref" } as const);
    const found = REPO_KNOWLEDGE_ASSET_MODEL.find((entry) => entry.ref === ref);
    if (found === undefined) return Object.freeze({ ok: false, code: "unknown-ref" } as const);
    if (digest !== undefined && digest !== found.asset.sha256) return Object.freeze({ ok: false, code: "digest-mismatch" } as const);
    return Object.freeze({ ok: true, ...found });
  } catch { return Object.freeze({ ok: false, code: "invalid-ref" } as const); }
}
