// archi@2 ownership core D3 (ENGRAM r3 D3): RepoKey, effectiveRepoKey, ownershipDefects.
import { ARCHI2_COMPONENT_SCOPE_KINDS } from "./archi2-kinds.js";
import { ARCHI2_DOSSIER_DESCRIPTOR } from "./archi2-rules.js";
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

// ---- O2a: granularity rank, qualifiedPath (ENGRAM D4, r4 §3.7 A2); O2b carries A11 canonicalKey + A2 footer. ----
/** D4 order: `system (0) | repo (1) | package (2) | lib (3) | module (4) | function (5)`. */
export const ARCHI2_GRANULARITY_RANK: Readonly<Record<string, number>> = Object.freeze({ system: 0, repo: 1, package: 2, lib: 3, module: 4, function: 5 });
const AUTHORED = ["runtime", "service", "api", "store"];
/** D4 `granularityMatrix` derivation from the pinned S1 rows; `undefined` when no row or several rows derive it. */
const derivedGranularity = (entity: Entity): string | undefined => {
  const kind: string = entity.type, form = text(entity, "form"), rows = ARCHI2_DOSSIER_DESCRIPTOR.granularityMatrix.filter(([rowKind]) => rowKind === kind);
  const cells = rows.filter(([, pattern]) => pattern === "*" || form === undefined || (pattern ?? "").split("|").includes(form)).map((cell) => cell[2]);
  return cells.length === 1 && !cells[0]!.includes("|") ? cells[0] : undefined;
};
const rankOf = (granularity: string | undefined): number =>
  granularity !== undefined && Object.hasOwn(ARCHI2_GRANULARITY_RANK, granularity) ? ARCHI2_GRANULARITY_RANK[granularity] ?? -1 : -1;
/** D4: derived on `system|repo|package|component`; the authored value wins on the 4 authored-required kinds only. */
export const granularityOf = (document: Document, id: string): string | undefined => {
  const entity = document.entities[id], authored = text(entity, "granularity");
  return authored !== undefined && AUTHORED.includes(entity?.type ?? "") && rankOf(authored) >= 0 ? authored : entity === undefined ? undefined : derivedGranularity(entity);
};
const segments = (path: string): string[] => path.split(" › ").map((s) => s.normalize("NFC"));
const SEG = "^[a-zA-Z0-9@._/-]+$";
/** D4-1/2/3: seg-1 binding, rank minima, and a `[seg1, ...ancestorLeafSegments]` prefix below a `partOf` ancestor whose own path validates. */
const pathShape = (id: string, document: Document, seen: readonly string[] = []): { readonly ok: boolean; readonly segs: readonly string[] } => {
  const entity = document.entities[id], path = text(entity, "qualifiedPath");
  if (path === undefined) return { ok: true, segs: [] };
  const segs = segments(path), vendorRef = text(entity, "vendorRef"), head = isVendorRef(vendorRef) ? vendorRef : effectiveRepoKey(document, id);
  const parent = parentOf(document, id, "partOf"), min = rankOf(granularityOf(document, id)) >= 5 ? 3 : 2;
  const bound = parent === undefined || seen.includes(parent) || (pathShape(parent, document, [...seen, id]).ok && ancestorLeaves(document, id, seen).every((s, index) => segs[index + 1] === s));
  return { ok: segs.length >= min && segs.length <= 5 && head !== undefined && segs[0] === head && segs.slice(1).every((s) => new RegExp(SEG).test(s)) && bound, segs };
};
/** D4-2 `ancestorLeafSegments`, root first: one leaf per `partOf` ancestor — its own last path segment, or its name when unauthored. */
const ancestorLeaves = (document: Document, id: string, visited: readonly string[] = []): readonly string[] => {
  const parent = parentOf(document, id, "partOf");
  if (parent === undefined || visited.includes(parent)) return [];
  const entity = document.entities[parent], authored = text(entity, "qualifiedPath");
  return [...ancestorLeaves(document, parent, [...visited, id]), authored === undefined ? (text(entity, "name") ?? "") : segments(authored).at(-1)!];
};
/** Code 6: `rank > 1` with missing (when non-derivable), malformed, under-segmented, seg-1- or ancestor-conflicting `qualifiedPath`. */
export function qualifiedPathDefects(document: Document): readonly EngramDiagnostic[] {
  const defects: EngramDiagnostic[] = [];
  for (const [id, entity] of Object.entries(document.entities)) {
    if (entity.profile !== "archi@2" || !KU.has(entity.type)) continue;
    const rank = rankOf(granularityOf(document, id)), shape = pathShape(id, document), parent = parentOf(document, id, "partOf");
    const derived = shape.segs.length > 0 || (parent !== undefined && pathShape(parent, document).ok) || parentOf(document, id, "managedIn") !== undefined;
    if (rank > 1 && shape.segs.length === 0 && !derived) defects.push(defect("archi2-qualified-path-missing", id, `Rank ${rank} requires an authored qualifiedPath.`));
    else if (shape.segs.length > 0 && !shape.ok) defects.push(defect("archi2-qualified-path-missing", id, "qualifiedPath is malformed, under-segmented, names another repo in segment 1 or conflicts with its ancestor."));
  }
  return defects;
}
/** Code 5: authored `granularity` outside the matrix, or a `partOf` child below its parent or equal-rank across kinds (D4). */
export function granularityDefects(document: Document): readonly EngramDiagnostic[] {
  const defects: EngramDiagnostic[] = [];
  for (const [id, entity] of Object.entries(document.entities)) {
    if (entity.profile !== "archi@2" || !KU.has(entity.type)) continue;
    const authored = text(entity, "granularity"), derived = derivedGranularity(entity), strict = AUTHORED.includes(entity.type) && authored !== undefined;
    if (!strict && authored !== undefined && authored !== derived) defects.push(defect("archi2-granularity-mismatch", id, `Authored granularity ${authored} contradicts ${entity.type}.`));
    const parent = parentOf(document, id, "partOf"), childRank = rankOf(granularityOf(document, id)), parentRank = parent === undefined ? -1 : rankOf(granularityOf(document, parent));
    if (parent !== undefined && (childRank < parentRank || (childRank === parentRank && document.entities[parent]?.type !== entity.type)))
      defects.push(defect("archi2-granularity-mismatch", id, `partOf child rank ${childRank} must exceed parent ${parent} across kinds.`));
  }
  return defects;
}