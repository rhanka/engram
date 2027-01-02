// archi@2 ownership core D3 (ENGRAM r3 D3): RepoKey, effectiveRepoKey, ownershipDefects.
import { ARCHI2_COMPONENT_SCOPE_KINDS, ARCHI2_PROFILE_REF_0_3_0 } from "./archi2-kinds.js";
import { ARCHI2_DOSSIER_DESCRIPTOR } from "./archi2-rules.js";
import type { NativeSemanticDocument, NativeSemanticDocument0xy } from "./diagram-native-types.js";
import type { EngramDiagnostic } from "./diagnostics.js";

type Document = NativeSemanticDocument | NativeSemanticDocument0xy;
export const archi2ProfileRef = (document: Document): string =>
  document.schemaVersion === "0.2.0" ? ARCHI2_PROFILE_REF_0_3_0 : "archi@2";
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
  Object.values(document.relations).filter((relation) => relation.profile === archi2ProfileRef(document) && relation.type === type);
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
  if (entity.profile !== archi2ProfileRef(document)) return { repoKey: undefined, via: undefined };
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
    if (entity.profile !== archi2ProfileRef(document) || !KU.has(entity.type)) continue;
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

// ---- O2a: granularity rank, qualifiedPath (ENGRAM D4, r4 §3.7 A2); O2b: A11 canonicalKey + A2 footerDerivable (D5). ----
/** D4 order: `system (0) | repo (1) | package (2) | lib (3) | module (4) | function (5)`. */
export const ARCHI2_GRANULARITY_RANK: Readonly<Record<string, number>> = Object.freeze({ system: 0, repo: 1, package: 2, lib: 3, module: 4, function: 5 });
const AUTHORED = ["runtime", "service", "api", "store"];
/** D4 `granularityMatrix` derivation from the pinned S1 rows; `undefined` when no row or several rows derive it. */
const derivedGranularity = (entity: Entity): string | undefined => { const kind: string = entity.type, form = text(entity, "form");
  const cells = ARCHI2_DOSSIER_DESCRIPTOR.granularityMatrix.filter(([rowKind]) => rowKind === kind).filter(([, pattern]) => pattern === "*" || form === undefined || (pattern ?? "").split("|").includes(form)).map((cell) => cell[2]);
  return cells.length === 1 && !cells[0]!.includes("|") ? cells[0] : undefined; };
/** Permitted authored values for a kind, split from the pinned matrix cells (`package|module` on the 4 authored-required kinds). */
const permitted = (entity: Entity): ReadonlySet<string> => new Set(ARCHI2_DOSSIER_DESCRIPTOR.granularityMatrix.filter(([k]) => k === entity.type).flatMap(([, , c]) => c!.split("|")));
/** Closed rank lookup; an unresolved rank is `undefined`, never a sentinel. */
const rankOf = (granularity: string | undefined): number | undefined => granularity !== undefined && Object.hasOwn(ARCHI2_GRANULARITY_RANK, granularity) ? ARCHI2_GRANULARITY_RANK[granularity] : undefined;
/** D4: derived on `system|repo|package|component`; the authored value wins on the 4 authored kinds only inside the pinned permitted set. */
export const granularityOf = (document: Document, id: string): string | undefined => { const entity = document.entities[id], authored = text(entity, "granularity");
  return entity === undefined ? undefined : AUTHORED.includes(entity.type) ? authored !== undefined && permitted(entity).has(authored) ? authored : undefined : derivedGranularity(entity); };
const segments = (path: string): string[] => path.split(" › ").map((s) => s.normalize("NFC"));
const SEG = "^[a-zA-Z0-9@._/-]+$";
const validKey = (h: string | undefined): h is string => h !== undefined && (isRepoKey(h) || isVendorRef(h));
type Inspect = { readonly state: "absent"; readonly head: string | undefined; readonly anchor: boolean; readonly leaves: readonly string[] } | { readonly state: "valid"; readonly segments: readonly string[]; readonly head: string; readonly leaves: readonly string[] } | { readonly state: "invalid"; readonly reason: string };
/** D4 selected edge: `partOf` first, else `managedIn`; absent vs malformed/ambiguous stay distinct and a broken `partOf` never falls back. */
const selectedEdge = (document: Document, id: string): { readonly type: string; readonly target: string } | "absent" | "invalid" => { for (const type of ["partOf", "managedIn"]) { const rels = archi2(document, type).filter((r) => r.endpoints.some((e) => e.role === "source" && e.target === id));
  if (rels.length > 1) return "invalid"; if (rels.length === 1) { const eps = rels[0]!.endpoints, tgt = eps.filter((e) => e.role === "target"); return eps.length === 2 && eps.filter((e) => e.role === "source").length === 1 && tgt.length === 1 ? { type, target: tgt[0]!.target } : "invalid"; } } return "absent"; };
/** D4 path state by full-chain inspection: authored wins, derivation is read-only, cycles and invalid ancestors propagate. */
const inspect = (document: Document, id: string, active: readonly string[]): Inspect => { if (active.includes(id)) return { state: "invalid", reason: "CYCLE" }; const entity = document.entities[id];
  if (entity === undefined || entity.profile !== archi2ProfileRef(document)) return { state: "invalid", reason: "TARGET" }; const hasRaw = Object.hasOwn(entity.attributes, "qualifiedPath"), qp = entity.attributes["qualifiedPath"], raw = qp !== undefined && qp.kind === "text" && typeof qp.value === "string" ? qp.value : undefined, rank = rankOf(granularityOf(document, id)), head = resolveRepoKey(document, id).repoKey, edge = selectedEdge(document, id);
  if (edge === "invalid") return { state: "invalid", reason: "RELATION" }; let leaves: readonly string[] = [];
  if (edge !== "absent") { const p = inspect(document, edge.target, [...active, id]); if (p.state === "invalid") return { state: "invalid", reason: p.reason === "CYCLE" ? "CYCLE" : "HOST" }; if (p.state !== "valid" && !p.anchor) return { state: "invalid", reason: "HOST" }; if (head === undefined || p.head !== head) return { state: "invalid", reason: "OWNERSHIP" };
    if (edge.type === "partOf") { const leaf = (p.state === "valid" ? p.segments.at(-1) : text(document.entities[edge.target], "name")?.normalize("NFC")) ?? ""; if (!new RegExp(SEG).test(leaf)) return { state: "invalid", reason: "LEAF" }; leaves = [...p.leaves, leaf]; } }
  if (!hasRaw && edge === "absent") return { state: "absent", head, anchor: rank !== undefined && rank <= 1 && validKey(head), leaves: [] }; if (!validKey(head)) return { state: "invalid", reason: "OWNERSHIP" }; if (hasRaw && raw === undefined) return { state: "invalid", reason: "SHAPE" };
  const s = hasRaw ? segments(raw!) : [head, ...leaves, (text(entity, "name") ?? "").normalize("NFC")]; if (s.length < 2 || s.length > 5) return { state: "invalid", reason: "LENGTH" }; if (s[0] !== head || s.slice(1).some((x) => !new RegExp(SEG).test(x))) return { state: "invalid", reason: "SHAPE" };
  if (![head, ...leaves].every((x, i) => s[i] === x)) return { state: "invalid", reason: "PREFIX" }; if (s.length < 3 && (rank === 5 || rank === undefined)) return { state: "invalid", reason: rank === 5 ? "LENGTH" : "UNKNOWN_RANK" }; return { state: "valid", segments: s, head, leaves }; };
/** Code 6: a `partOf`/`managedIn` cycle at any rank, a known `rank > 1` without a VALID path, or an invalid authored path (unproved unknown-rank minimum excepted). */
export function qualifiedPathDefects(document: Document): readonly EngramDiagnostic[] { const defects: EngramDiagnostic[] = [];
  for (const [id, entity] of Object.entries(document.entities)) { if (entity.profile !== archi2ProfileRef(document) || !KU.has(entity.type)) continue; const x = inspect(document, id, []), rank = rankOf(granularityOf(document, id)), authored = Object.hasOwn(entity.attributes, "qualifiedPath");
    if ((x.state === "invalid" && x.reason === "CYCLE") || (rank !== undefined && rank > 1 && x.state !== "valid") || (authored && x.state === "invalid" && x.reason !== "UNKNOWN_RANK")) defects.push(defect("archi2-qualified-path-missing", id, "qualifiedPath is absent and non-derivable, malformed, or conflicts with ownership or its ancestor chain.")); }
  return defects; }
/** Code 5: authored `granularity` outside the pinned matrix, or a `partOf` child below its parent or equal-rank across kinds (D4); ordering needs both ranks known. */
export function granularityDefects(document: Document): readonly EngramDiagnostic[] { const defects: EngramDiagnostic[] = [];
  for (const [id, entity] of Object.entries(document.entities)) { if (entity.profile !== archi2ProfileRef(document) || !KU.has(entity.type)) continue; const authored = text(entity, "granularity"), contradicts = authored !== undefined && (AUTHORED.includes(entity.type) ? !permitted(entity).has(authored) : authored !== derivedGranularity(entity));
    if (contradicts) defects.push(defect("archi2-granularity-mismatch", id, `Authored granularity ${authored} contradicts ${entity.type}.`)); const parent = parentOf(document, id, "partOf"), childRank = rankOf(granularityOf(document, id)), parentRank = parent === undefined ? undefined : rankOf(granularityOf(document, parent));
    if (parent !== undefined && childRank !== undefined && parentRank !== undefined && (childRank < parentRank || (childRank === parentRank && document.entities[parent]?.type !== entity.type))) defects.push(defect("archi2-granularity-mismatch", id, `partOf child rank ${childRank} must exceed parent ${parent} across kinds.`)); }
  return defects; }
/** D5 case policy: NFC, trim and collapse spaces, ASCII-fold capitals. */
const fold = (value: string): string => value.normalize("NFC").trim().replace(/\s+/g, " ").replace(/[A-Z]/g, (c) => c.toLowerCase());
const linked = (document: Document, type: string, id: string, from: string, to: string): readonly string[] => {
  const found = archi2(document, type).filter((r) => endOf(r, from) === id).map((r) => endOf(r, to) ?? "");
  return found.filter((x) => x !== "" && document.entities[x] !== undefined);
};
const relText = (relation: Document["relations"][string], name: string): string | undefined => {
  const value = relation.attributes[name] as { readonly value?: unknown } | undefined;
  return typeof value?.value === "string" ? value.value : undefined;
};
/** A11 identity (D5): scope|key|kind|granularity|path or repoKey or name|environment or *, on the O2a path state. */
export function canonicalKey(document: Document, id: string): string | undefined {
  const entity = document.entities[id];
  if (entity === undefined || entity.profile !== archi2ProfileRef(document) || !KU.has(entity.type)) return undefined;
  const scope = text(entity, "ownershipScope");
  const multiRepo = entity.type === MULTI_REPO && scope === "multi-repo";
  if (!multiRepo && !SCOPES.includes(scope ?? "")) return undefined;
  const key = multiRepo ? "multi-repo" : resolveRepoKey(document, id).repoKey;
  if (key === undefined) return undefined;
  const granularity = granularityOf(document, id);
  if (granularity === undefined) return undefined;
  const state = inspect(document, id, []);
  if (state.state === "invalid") return undefined;
  const rank = rankOf(granularity);
  const foldSegment = (segment: string, index: number): string => index === 0 || rank === undefined || rank < 4 ? fold(segment) : segment;
  const fallback = text(entity, "repoKey") ?? text(entity, "name") ?? "";
  const foldName = rank !== undefined && rank >= 4 ? fallback.normalize("NFC").trim().replace(/\s+/g, " ") : fold(fallback);
  const pathPart = state.state === "valid" ? segments(state.segments.join(" › ")).map(foldSegment).join(" › ") : foldName;
  if (pathPart === "") return undefined;
  const environment = fold(text(entity, "environment") ?? "*");
  return [fold(scope ?? ""), fold(key), fold(entity.type), fold(granularity), pathPart, environment].join("|");
}
/** A2 footer derivability (boolean only): actor exempt, third-party, multi-repo, ownedBy, writer, repo, component path, deployed, exposes, effective repo. */
export function footerDerivable(document: Document, id: string): boolean {
  const entity = document.entities[id];
  if (entity === undefined || entity.profile !== archi2ProfileRef(document)) return false;
  if (entity.type === "actor") return true;
  if (text(entity, "ownershipScope") === "third-party") return true;
  if (entity.type === MULTI_REPO && text(entity, "ownershipScope") === "multi-repo") return true;
  if (linked(document, "ownedBy", id, "source", "target").length > 0) return true;
  const writes = archi2(document, "accesses").filter((r) => endOf(r, "target") === id);
  if (entity.type === "store" && writes.some((r) => ["write", "append", "read-write"].includes(relText(r, "mode") ?? ""))) return true;
  if (entity.type === SELF_MANAGED && isRepoKey(text(entity, "repoKey"))) return true;
  if (entity.type === "component") return inspect(document, id, []).state === "valid";
  const deployed = linked(document, "deployedAs", id, "source", "target");
  if (entity.type === "package" && deployed.some((x) => resolveRepoKey(document, x).repoKey !== undefined)) return true;
  const exposed = linked(document, "exposesApi", id, "target", "source");
  if (entity.type === "api" && exposed.some((x) => resolveRepoKey(document, x).repoKey !== undefined)) return true;
  return effectiveRepoKey(document, id) !== undefined;
}
