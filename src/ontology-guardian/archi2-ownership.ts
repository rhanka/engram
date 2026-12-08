// archi@2 ownership core D3 (ENGRAM r3 D3): RepoKey, effectiveRepoKey.
import type { NativeSemanticDocument } from "./diagram-native-types.js";

type Document = NativeSemanticDocument;
type Entity = Document["entities"][string];
export type RepoKey = string;
export type Resolved = { readonly repoKey: RepoKey | undefined; readonly via: "self" | "inherited" | "inline" | undefined };

export const ARCHI2_REPO_KEY_PATTERN = "^[a-z0-9._-]+(/[a-z0-9._-]+)?$";
export const ARCHI2_VENDOR_REF_PATTERN = "^(github|npm|oci|vendor|ext):[a-zA-Z0-9@._/-]{1,100}$";
const isMatch = (pattern: string, value: unknown): value is string => typeof value === "string" && new RegExp(pattern).test(value);
export const isRepoKey = (value: unknown): value is RepoKey => isMatch(ARCHI2_REPO_KEY_PATTERN, value);
export const isVendorRef = (value: unknown): value is string => isMatch(ARCHI2_VENDOR_REF_PATTERN, value);

const text = (entity: Entity | undefined, name: string): string | undefined => {
  const value = (entity?.attributes ?? {})[name] as { readonly value?: unknown } | undefined;
  return typeof value?.value === "string" ? value.value : undefined;
};
const endOf = (relation: Document["relations"][string], role: string): string | undefined => relation.endpoints.find((endpoint) => endpoint.role === role)?.target;
const archi2 = (document: Document, type: string): Document["relations"][string][] =>
  Object.values(document.relations).filter((relation) => relation.profile === "archi@2" && relation.type === type);
const parentOf = (document: Document, id: string, type: string): string | undefined =>
  archi2(document, type).map((relation) => [endOf(relation, "source"), endOf(relation, "target")]).find(([source]) => source === id)?.[1];
/** D3: self-managed `repoKey`, multi-repo `system` zone, else `managedIn` → `partOf` → inline `managingRepo`. */
const SELF_MANAGED = "repo";
const MULTI_REPO = "system";
const NESTED = ["package", "component", "runtime", "service", "api", "store"];

export function resolveRepoKey(document: Document, id: string, seen: readonly string[] = []): Resolved {
  const entity = document.entities[id];
  if (!entity) return { repoKey: undefined, via: undefined };
  const notIn = (raw: string | undefined, ok: (value: unknown) => boolean): Resolved => {
    const key = ok(raw) ? raw : undefined;
    return { repoKey: key, via: key === undefined ? undefined : "self" };
  };
  if (entity.type === SELF_MANAGED) return notIn(text(entity, "repoKey"), isRepoKey);
  if (entity.type === MULTI_REPO && text(entity, "ownershipScope") === "multi-repo") return { repoKey: undefined, via: undefined };
  if (text(entity, "ownershipScope") === "third-party") return notIn(text(entity, "vendorRef"), isVendorRef);
  const viaRel = (type: string): string | undefined => { const target = parentOf(document, id, type), next = [...seen, id];
    return target !== undefined && !next.includes(target) ? resolveRepoKey(document, target, next).repoKey : undefined; };
  const inherited = viaRel("managedIn") ?? (NESTED.includes(entity.type) ? viaRel("partOf") : undefined);
  const inline = text(entity, "managingRepo");
  const repoKey = inherited ?? (isRepoKey(inline) ? inline : undefined);
  return { repoKey, via: inherited !== undefined ? "inherited" : repoKey === undefined ? undefined : "inline" };
}
export const effectiveRepoKey = (document: Document, id: string): string | undefined => resolveRepoKey(document, id).repoKey;
