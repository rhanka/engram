// archi@2 ownership core D3 (ENGRAM r3 D3): RepoKey, effectiveRepoKey, ownershipDefects.
import { ARCHI2_COMPONENT_SCOPE_KINDS } from "./archi2-kinds.js";
import type { NativeSemanticDocument } from "./diagram-native-types.js";
import type { EngramDiagnostic } from "./diagnostics.js";

type Document = NativeSemanticDocument;
type Entity = Document["entities"][string];
export type RepoKey = string;
export type Archi2ResolvedRepoKey = { readonly repoKey: RepoKey | undefined; readonly via: "self" | "inherited" | "inline" | undefined };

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
const SELF_MANAGED = "repo";
const MULTI_REPO = "system";
const NESTED = ["package", "component", "runtime", "service", "api", "store"];
const KU: ReadonlySet<string> = new Set(ARCHI2_COMPONENT_SCOPE_KINDS);
const SCOPES: readonly string[] = ["this-repo", "other-repo", "third-party"];
const notIn = (raw: string | undefined, ok: (value: unknown) => boolean): Archi2ResolvedRepoKey => {
  const key = ok(raw) ? raw : undefined;
  return { repoKey: key, via: key === undefined ? undefined : "self" };
};
/** The `third-party` arm the resolver and `ownershipDefects` must agree on. */
const declaredKey = (entity: Entity): Archi2ResolvedRepoKey | undefined =>
  text(entity, "ownershipScope") === "third-party" ? notIn(text(entity, "vendorRef"), isVendorRef) : undefined;
/** D3: self-managed `repoKey`, multi-repo `system` zone, else `managedIn` → `partOf` → inline `managingRepo`. */
export function resolveRepoKey(document: Document, id: string, seen: readonly string[] = []): Archi2ResolvedRepoKey {
  const entity = document.entities[id];
  if (!entity) return { repoKey: undefined, via: undefined };
  if (entity.profile !== "archi@2") return { repoKey: undefined, via: undefined };
  if (entity.type === SELF_MANAGED) return notIn(text(entity, "repoKey"), isRepoKey);
  if (entity.type === MULTI_REPO && text(entity, "ownershipScope") === "multi-repo") return { repoKey: undefined, via: undefined };
  const declared = declaredKey(entity);
  if (declared !== undefined) return declared;
  const viaRel = (type: string): string | undefined => { const target = parentOf(document, id, type), path = [...seen, id]; return target !== undefined && !path.includes(target) ? resolveRepoKey(document, target, path).repoKey : undefined; };
  const inherited = viaRel("managedIn") ?? (NESTED.includes(entity.type) ? viaRel("partOf") : undefined);
  const inline = text(entity, "managingRepo");
  const repoKey = inherited ?? (isRepoKey(inline) ? inline : undefined);
  return { repoKey, via: inherited !== undefined ? "inherited" : repoKey === undefined ? undefined : "inline" };
}
export const effectiveRepoKey = (document: Document, id: string): string | undefined => resolveRepoKey(document, id).repoKey;

const esc = (segment: string): string => segment.replace(/~/g, "~0").replace(/\//g, "~1");
const defect = (code: string, id: string, message: string): EngramDiagnostic =>
  ({ origin: "engram", severity: "error", code, nativeCode: code, message, path: `/entities/${esc(id)}`, nodeId: id, subjectRef: id });
/** A raw repo source: an authored `managingRepo` or a `managedIn` edge on this entity, never the resolved key. */
const carriesSource = (document: Document, id: string): boolean =>
  archi2(document, "managedIn").some((relation) => endOf(relation, "source") === id) || text(document.entities[id], "managingRepo") !== undefined;

/** Codes 3/4 only; the kind filter is the D3 8-kind scope (`ARCHI2_COMPONENT_SCOPE_KINDS`). */
export function ownershipDefects(document: Document, options: { readonly subjectRepos: readonly string[] }): readonly EngramDiagnostic[] {
  const defects: EngramDiagnostic[] = [];
  for (const [id, entity] of Object.entries(document.entities)) {
    if (entity.profile !== "archi@2" || !KU.has(entity.type)) continue;
    const scope = text(entity, "ownershipScope");
    const resolved = resolveRepoKey(document, id);
    const source = carriesSource(document, id);
    if (scope === "multi-repo" && entity.type === MULTI_REPO) {
      if (source) defects.push(defect("archi2-ownership-scope-conflict", id, "multi-repo system carries a repo source."));
    } else if (scope === undefined || !SCOPES.includes(scope)) {
      defects.push(defect("archi2-ownership-missing", id, `Missing or invalid ownershipScope (${String(scope)}).`));
    } else if (scope === "third-party") {
      if (!isVendorRef(text(entity, "vendorRef"))) defects.push(defect("archi2-ownership-missing", id, "third-party entity lacks a valid vendorRef."));
      if (source) defects.push(defect("archi2-ownership-scope-conflict", id, "third-party entity carries a repo source."));
    } else if (resolved.repoKey === undefined) {
      defects.push(defect("archi2-ownership-missing", id, `Internal entity resolves no RepoKey (scope ${scope}).`));
    } else if (options.subjectRepos.includes(resolved.repoKey) !== (scope === "this-repo")) {
      defects.push(defect("archi2-ownership-scope-conflict", id, `Scope ${scope} contradicts RepoKey ${resolved.repoKey}.`));
    }
  }
  return defects;
}
