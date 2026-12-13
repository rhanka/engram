// §2 correspondence: one explicit ordered pair of raw BPMN ids per match, each
// end eligible on its own side, one-to-one, inside a single family. Resource
// pairs are the only Definitions-level pairs and must be directly used and
// exclusively reachable on their own side. Nothing but the list pairs nodes.
import { comparisonFault, sortComparisonDiagnostics, type BpmnComparisonDiagnostic } from "./codes.js";
import type { ComparisonScope, ComparisonSide, MatchClaim } from "./scope.js";
import type { IndexedNode, SemanticIndex } from "./semantic-index.js";

export const MATCH_FAMILIES = Object.freeze([
  "task", "subprocess", "event", "gateway", "call-activity", "lane", "sequence-flow", "resource",
] as const);
export type MatchFamily = (typeof MATCH_FAMILIES)[number];

export interface MatchPair {
  readonly family: MatchFamily;
  readonly asIs: string;
  readonly toBe: string;
}

export interface ComparisonPairs {
  readonly matches: readonly MatchPair[];
  readonly root: MatchClaim;
}

export type PairingResult =
  | { readonly ok: true; readonly pairs: ComparisonPairs }
  | { readonly ok: false; readonly diagnostics: readonly BpmnComparisonDiagnostic[] };

/** §2: the family of an eligible node, `undefined` when no family admits it. */
export function matchFamilyOf(node: IndexedNode, semantic: SemanticIndex): MatchFamily | undefined {
  const type = node.localType, index = semantic.treeIndex;
  if (type === "CallActivity") return "call-activity";
  if (type === "Lane") return "lane";
  if (type === "SequenceFlow") return "sequence-flow";
  if (type === "Resource") return "resource";
  if (index.isSubtype(type, "Task")) return "task";
  if (index.isSubtype(type, "SubProcess")) return "subprocess";
  if (index.isSubtype(type, "Event")) return "event";
  if (index.isSubtype(type, "Gateway")) return "gateway";
  return undefined;
}

const isRootProcess = (node: IndexedNode, semantic: SemanticIndex): boolean =>
  node.ownerRoot === node.id && semantic.treeIndex.isSubtype(node.localType, "Process");

/** A side-end: the node, its family, and the refusal that makes it ineligible. */
interface End { readonly node: IndexedNode | undefined; readonly family: MatchFamily | undefined; readonly why: string | undefined }

function resolveEnd(id: string, side: ComparisonSide, scope: ComparisonScope, semantic: SemanticIndex): End {
  const node = semantic.byId.get(id);
  if (node === undefined) return { node, family: undefined, why: `${id} does not resolve to a record of this document` };
  if (isRootProcess(node, semantic)) return { node, family: undefined, why: `the process root ${id} corresponds implicitly and is never paired` };
  const family = matchFamilyOf(node, semantic), entry = scope.scopeOf.get(id);
  if (family === undefined || entry === undefined) return { node, family, why: `${id} is not an eligible match node` };
  if (family === "resource") {
    const states = entry.states, used = scope.resourceUse.get(id) ?? [];
    if (entry.scope !== "declaration" || states.length !== 1 || states[0] !== side) {
      return { node, family, why: `resource ${id} must be reachable from ${side} alone` };
    }
    if (!used.includes(side)) return { node, family, why: `resource ${id} must be directly used in ${side}` };
    return { node, family, why: undefined };
  }
  if (entry.scope !== side) return { node, family, why: `${id} belongs to the ${entry.scope} scope, not ${side}` };
  return { node, family, why: undefined };
}

/** §2: validates the caller's pair list; the two roots stay the only implicit pair. */
export function resolveComparisonPairs(
  scope: ComparisonScope,
  semantic: SemanticIndex,
  matches: unknown,
): PairingResult {
  const faults: BpmnComparisonDiagnostic[] = [], pairs: MatchPair[] = [];
  const seenAsIs = new Set<string>(), seenToBe = new Set<string>();
  const fault = (subjectRef: string, path: string, message: string): void =>
    { faults.push(comparisonFault("bpmn-comparison-correspondence-invalid", subjectRef, path, message)); };
  const entry = (raw: unknown, index: number): void => {
    const at = `/matches/${index}`;
    const match = (typeof raw === "object" && raw !== null ? raw : {}) as Partial<MatchClaim>;
    if (typeof match.asIs !== "string" || typeof match.toBe !== "string") {
      fault("", at, "a match is one ordered pair of two BPMN ids"); return;
    }
    const asIs = resolveEnd(match.asIs, "as-is", scope, semantic);
    const toBe = resolveEnd(match.toBe, "to-be", scope, semantic);
    if (asIs.why !== undefined) fault(match.asIs, `${at}/asIs`, asIs.why);
    if (toBe.why !== undefined) fault(match.toBe, `${at}/toBe`, toBe.why);
    if (asIs.family !== undefined && toBe.family !== undefined && asIs.family !== toBe.family) {
      fault(match.asIs, at, `${match.asIs} is a ${asIs.family} and ${match.toBe} a ${toBe.family}`);
    }
    if (seenAsIs.has(match.asIs)) fault(match.asIs, `${at}/asIs`, `${match.asIs} is already paired`);
    if (seenToBe.has(match.toBe)) fault(match.toBe, `${at}/toBe`, `${match.toBe} is already paired`);
    seenAsIs.add(match.asIs);
    seenToBe.add(match.toBe);
    if (asIs.family !== undefined && asIs.family === toBe.family) {
      pairs.push({ family: asIs.family, asIs: match.asIs, toBe: match.toBe });
    }
  };
  // §6.1 step 6: the list and every indexed entry are closed; a hole is an entry too.
  if (!Array.isArray(matches)) fault("", "/matches", "the pair list must be an array of ordered pairs");
  const list: readonly unknown[] = Array.isArray(matches) ? matches : [];
  for (let index = 0; index < list.length; index += 1) entry(list[index], index);
  if (faults.length > 0) return { ok: false, diagnostics: sortComparisonDiagnostics(faults) };
  const rank = (family: MatchFamily): number => MATCH_FAMILIES.indexOf(family);
  const compare = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  pairs.sort((a, b) => rank(a.family) - rank(b.family) || compare(a.asIs, b.asIs) || compare(a.toBe, b.toBe));
  return { ok: true, pairs: { matches: pairs, root: { asIs: scope.states["as-is"].processId, toBe: scope.states["to-be"].processId } } };
}
