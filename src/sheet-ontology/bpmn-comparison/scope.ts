// §2 semantic scope: the two process roots own their whole containment subtree,
// every other admitted root is a Definitions-level declaration whose state set
// is the union of the states reaching it, and a typed reference may only stay in
// its own state or land on a declaration. Reachability is transitive through a
// declaration's containment and typed references.
import { comparisonFault, sortComparisonDiagnostics, type BpmnComparisonDiagnostic } from "./codes.js";
import { DOCUMENT_ID_PREFIX, documentIdOf } from "./record-keys.js";
import { checkAdmittedRoots, checkFlowContainers, checkReferences, type Fault } from "./scope-checks.js";
import type { IndexedNode, SemanticIndex } from "./semantic-index.js";

export type ComparisonSide = "as-is" | "to-be";
export const SIDES: readonly ComparisonSide[] = Object.freeze(["as-is", "to-be"]);

export interface MatchClaim { readonly asIs: string; readonly toBe: string }
export interface ComparisonClaim {
  readonly asIs: string;
  readonly toBe: string;
  readonly matches: readonly MatchClaim[];
}

export interface ScopeEntry {
  readonly scope: "common" | ComparisonSide | "declaration";
  readonly states: readonly ComparisonSide[];
}

export interface ComparisonState {
  readonly processId: string;
  readonly recordId: string;
  readonly nodes: readonly string[];
  /** Every record of the containment subtree, synthetic identities included. */
  readonly records: readonly string[];
}

export interface DeclarationScope {
  readonly id: string;
  readonly recordId: string;
  readonly localType: string;
  readonly states: readonly ComparisonSide[];
}

export interface ComparisonScope {
  readonly definitionsId: string;
  readonly documentId: string;
  readonly states: Readonly<Record<ComparisonSide, ComparisonState>>;
  readonly declarations: readonly DeclarationScope[];
  /** Ownership of every record id, synthetic identities included (§2, M-A4). */
  readonly recordScopeOf: ReadonlyMap<string, ScopeEntry>;
  /** The authored-id lookup pairing and the diff use; a synthetic record has no entry. */
  readonly scopeOf: ReadonlyMap<string, ScopeEntry>;
  readonly resourceUse: ReadonlyMap<string, readonly ComparisonSide[]>;
}

export type ScopeResult =
  | { readonly ok: true; readonly scope: ComparisonScope }
  | { readonly ok: false; readonly diagnostics: readonly BpmnComparisonDiagnostic[] };

const ordered = (states: ReadonlySet<ComparisonSide>): readonly ComparisonSide[] =>
  SIDES.filter((side) => states.has(side));

const declarationRootOf = (node: IndexedNode | undefined, roots: ReadonlySet<string>): string | undefined =>
  node?.ownerRoot !== undefined && roots.has(node.ownerRoot) ? node.ownerRoot : undefined;

/** §2: transitive union of the states that reach a declaration root. */
function reachDeclarations(semantic: SemanticIndex, sides: ReadonlyMap<string, ComparisonSide>, roots: ReadonlySet<string>):
  Map<string, Set<ComparisonSide>> {
  const states = new Map<string, Set<ComparisonSide>>([...roots].map((id) => [id, new Set<ComparisonSide>()]));
  const edges = new Map<string, Set<string>>();
  const seeds: { declaration: string; side: ComparisonSide }[] = [];
  for (const reference of semantic.references) {
    const to = declarationRootOf(reference.target, roots);
    if (to === undefined) continue;
    const from = declarationRootOf(reference.from, roots);
    if (from !== undefined) {
      edges.set(from, (edges.get(from) ?? new Set()).add(to));
      continue;
    }
    const side = sides.get(reference.from.ownerRoot ?? "");
    if (side !== undefined) seeds.push({ declaration: to, side });
  }
  while (seeds.length > 0) {
    const seed = seeds.pop()!;
    const reached = states.get(seed.declaration);
    if (reached === undefined || reached.has(seed.side)) continue;
    reached.add(seed.side);
    for (const next of edges.get(seed.declaration) ?? []) seeds.push({ declaration: next, side: seed.side });
  }
  return states;
}

/** §2: a resource is directly used when a ResourceRole of that process tree names it. */
function directResourceUse(semantic: SemanticIndex, sides: ReadonlyMap<string, ComparisonSide>):
  Map<string, Set<ComparisonSide>> {
  const use = new Map<string, Set<ComparisonSide>>();
  for (const node of semantic.nodes) {
    if (!semantic.treeIndex.isSubtype(node.localType, "ResourceRole")) continue;
    const side = sides.get(node.ownerRoot ?? ""), raw = node.node.resourceRef;
    if (side === undefined || typeof raw !== "string") continue;
    if (semantic.byId.get(raw)?.localType !== "Resource") continue;
    use.set(raw, (use.get(raw) ?? new Set()).add(side));
  }
  return use;
}

/** Resolves the two role bindings, then the scope every record of the document belongs to. */
export function resolveComparisonScope(semantic: SemanticIndex, claim: ComparisonClaim): ScopeResult {
  const faults: BpmnComparisonDiagnostic[] = [];
  const fault: Fault = (code, subjectRef, path, message) =>
    faults.push(comparisonFault(code, subjectRef, path, message));
  const stop = (): ScopeResult => ({ ok: false, diagnostics: sortComparisonDiagnostics(faults) });
  checkAdmittedRoots(semantic, fault);
  if (faults.length > 0) return stop();
  const processes = semantic.roots.filter((root) => semantic.treeIndex.isSubtype(root.localType, "Process"));
  const asIs = processes.find((root) => root.id === claim.asIs), toBe = processes.find((root) => root.id === claim.toBe);
  if (processes.length !== 2) {
    fault("bpmn-comparison-state-invalid", `${DOCUMENT_ID_PREFIX}${semantic.definitions.id}`, "$.rootElements",
      `expected the two process roots, found ${processes.length}`);
  }
  if (asIs === undefined || toBe === undefined || asIs === toBe) {
    fault("bpmn-comparison-state-invalid", `${claim.asIs}|${claim.toBe}`, "/bpmnComparison",
      `the role bindings must name two distinct process roots`);
  }
  if (faults.length > 0 || asIs === undefined || toBe === undefined) return stop();

  const sides = new Map<string, ComparisonSide>([[asIs.id, "as-is"], [toBe.id, "to-be"]]);
  const declarationRoots = new Set(semantic.roots.filter((root) => !sides.has(root.id)).map((root) => root.id));
  checkReferences(semantic, sides, fault);
  checkFlowContainers(semantic, fault);
  if (faults.length > 0) return stop();

  const declarationStates = reachDeclarations(semantic, sides, declarationRoots);
  const scopeOf = new Map<string, ScopeEntry>(), recordScopeOf = new Map<string, ScopeEntry>();
  const common: ScopeEntry = { scope: "common", states: SIDES };
  scopeOf.set(semantic.definitions.id, common);
  recordScopeOf.set(semantic.definitions.recordId, common);
  const stateNodes: Record<ComparisonSide, string[]> = { "as-is": [], "to-be": [] };
  const stateRecords: Record<ComparisonSide, string[]> = { "as-is": [], "to-be": [] };
  for (const node of semantic.nodes) {
    const side = sides.get(node.ownerRoot ?? ""), reached = declarationStates.get(node.ownerRoot ?? "");
    const entry: ScopeEntry | undefined = side !== undefined ? { scope: side, states: [side] }
      : reached === undefined ? undefined : { scope: "declaration", states: ordered(reached) };
    if (entry === undefined) continue;
    recordScopeOf.set(node.recordId, entry);
    if (side !== undefined) stateRecords[side].push(node.recordId);
    if (node.id.length === 0) continue;
    scopeOf.set(node.id, entry);
    if (side !== undefined) stateNodes[side].push(node.id);
  }
  const use = directResourceUse(semantic, sides);
  return {
    ok: true,
    scope: {
      definitionsId: semantic.definitions.id,
      documentId: documentIdOf(semantic.definitions.id),
      states: {
        "as-is": { processId: asIs.id, recordId: asIs.recordId, nodes: stateNodes["as-is"], records: stateRecords["as-is"] },
        "to-be": { processId: toBe.id, recordId: toBe.recordId, nodes: stateNodes["to-be"], records: stateRecords["to-be"] },
      },
      declarations: semantic.roots.filter((root) => declarationRoots.has(root.id)).map((root) => ({
        id: root.id, recordId: root.recordId, localType: root.localType,
        states: ordered(declarationStates.get(root.id) ?? new Set()),
      })),
      recordScopeOf,
      scopeOf,
      resourceUse: new Map([...use].map(([id, used]) => [id, ordered(used)])),
    },
  };
}
