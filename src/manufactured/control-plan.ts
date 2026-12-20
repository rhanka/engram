import { deepFreeze } from "../ontology-profile.js";
import { resolveSubject, type SubjectRef } from "./characteristic-types.js";
import { compare, issue, sortDiagnostics, type MfgDiagnostic } from "./diagnostics.js";
import { inAssemblyScope } from "./interfaces.js";
import type {
  AssemblyPlanRow, FeatureRow, InterfaceRow, ItemRow, OperationRow, VerifiesRow,
} from "./plan-types.js";
import type { RequirementRow } from "./requirements.js";
import { childrenOf, type BomLineRow, type OccurrenceRow } from "./structure-rules.js";

export type { VerifiesRow } from "./plan-types.js";

export interface ControlPlanPair {
  readonly planId: string; readonly operationId: string;
  readonly sequence: number; readonly requirementId: string;
}
export interface DefinitionRefs {
  readonly items: readonly ItemRow[];
  readonly lines: readonly BomLineRow[];
  readonly occurrences: readonly OccurrenceRow[];
  readonly features: readonly FeatureRow[];
  readonly interfaces: readonly InterfaceRow[];
}

/** §5.3: the control plan is the (Operation, Requirement) pairs of `verifies`, deterministically ordered. */
export function listControlPlan(
  verifies: readonly VerifiesRow[],
  operations: readonly OperationRow[],
  requirements: readonly RequirementRow[],
): ControlPlanPair[] {
  const opById = new Map(operations.map(o => [o.id, o]));
  const reqIds = new Set(requirements.map(r => r.id));
  const pairs: ControlPlanPair[] = [];
  for (const v of verifies) {
    const o = opById.get(v.src);
    if (o === undefined || !reqIds.has(v.dst)) continue;
    pairs.push({ planId: o.planId, operationId: o.id, sequence: o.sequence, requirementId: v.dst });
  }
  pairs.sort((a, b) => compare(a.planId, b.planId) || a.sequence - b.sequence
    || compare(a.operationId, b.operationId) || compare(a.requirementId, b.requirementId));
  return deepFreeze(pairs);
}

type ScopeResult =
  | { readonly kind: "scopes"; readonly assemblies: readonly string[] }
  | { readonly kind: "orphan-item" }
  | { readonly kind: "missing-ref" };

/**
 * §8.1 T3: a critical or major Requirement (unless `verificationMethod = "calculation"`) must be
 * referenced by a `verifies` edge from an Operation of a plan for its assembly, else
 * mfg-requirement-unverified. Unresolvable edge endpoints refuse (mfg-trace-unresolved) and
 * never count as verification (fail-closed).
 * Spec gap (§8.1 T3): "a plan for its assembly" is read as the plan's assembly being one of the
 * subject's owning assemblies or one of their ancestors. A reusable part used by several
 * assemblies is verified when ANY using assembly (or ancestor) has a verifying plan. A subject
 * FK that does not resolve at all is a dangling reference: it refuses (mfg-trace-unresolved)
 * and never counts as verified. An orphan Item (valid row, referenced by no BomLine) has no
 * owning assembly, so any resolvable `verifies` edge counts (recorded judgment call).
 */
export function checkControlPlan(
  requirements: readonly RequirementRow[],
  verifies: readonly VerifiesRow[],
  operations: readonly OperationRow[],
  plans: readonly AssemblyPlanRow[],
  refs: DefinitionRefs,
): MfgDiagnostic[] {
  const opById = new Map(operations.map(o => [o.id, o]));
  const planById = new Map(plans.map(p => [p.id, p]));
  const reqIds = new Set(requirements.map(r => r.id));
  const children = childrenOf(refs.lines);
  const out: MfgDiagnostic[] = [];
  const verifyingAssemblies = new Map<string, string[]>();
  verifies.forEach((v, i) => {
    const o = opById.get(v.src);
    const p = o === undefined ? undefined : planById.get(o.planId);
    if (o === undefined || p === undefined || !reqIds.has(v.dst)) {
      out.push(issue("refusal", "mfg-trace-unresolved", "edges", `verifies[${i}]`));
      return;
    }
    verifyingAssemblies.set(v.dst, [...(verifyingAssemblies.get(v.dst) ?? []), p.assemblyItemId]);
  });
  const itemScope = (itemId: string): ScopeResult => {
    const item = refs.items.find(i => i.id === itemId);
    if (item === undefined) return { kind: "missing-ref" };
    if (item.itemKind === "assembly") return { kind: "scopes", assemblies: [item.id] };
    const owners = refs.lines.filter(l => l.componentItemId === itemId).map(l => l.parentItemId);
    return owners.length === 0 ? { kind: "orphan-item" } : { kind: "scopes", assemblies: owners };
  };
  const subjectScope = (subject: SubjectRef): ScopeResult => {
    switch (subject.type) {
      case "Item": return itemScope(subject.id);
      case "BomLine": {
        const line = refs.lines.find(l => l.id === subject.id);
        return line === undefined ? { kind: "missing-ref" } : { kind: "scopes", assemblies: [line.parentItemId] };
      }
      case "Occurrence": {
        const occ = refs.occurrences.find(o => o.id === subject.id);
        if (occ === undefined) return { kind: "missing-ref" };
        const line = refs.lines.find(l => l.id === occ.bomLineId);
        return line === undefined ? { kind: "missing-ref" } : { kind: "scopes", assemblies: [line.parentItemId] };
      }
      case "Feature": {
        const feat = refs.features.find(f => f.id === subject.id);
        return feat === undefined ? { kind: "missing-ref" } : itemScope(feat.itemId);
      }
      case "Interface": {
        const iface = refs.interfaces.find(f => f.id === subject.id);
        return iface === undefined ? { kind: "missing-ref" }
          : { kind: "scopes", assemblies: [iface.assemblyItemId] };
      }
      case "Operation": {
        const o = opById.get(subject.id);
        const p = o === undefined ? undefined : planById.get(o.planId);
        return p === undefined ? { kind: "missing-ref" } : { kind: "scopes", assemblies: [p.assemblyItemId] };
      }
    }
  };
  requirements.forEach((req, i) => {
    const ref = `Requirement[${i}]`;
    if (req.criticality !== "critical" && req.criticality !== "major") return;
    if (req.verificationMethod === "calculation") return; // §8.1 T3 exemption in 0.1.0
    const subject = resolveSubject("Requirement", req as unknown as Readonly<Record<string, unknown>>);
    if (subject === null) return; // subject arity is reported by checkRequirements (L3)
    const scope = subjectScope(subject);
    if (scope.kind === "missing-ref") {
      out.push(issue("refusal", "mfg-trace-unresolved", "nodes", ref));
      out.push(issue("error", "mfg-requirement-unverified", "nodes", ref));
      return;
    }
    const assemblies = verifyingAssemblies.get(req.id) ?? [];
    const verified = scope.kind === "orphan-item" ? assemblies.length > 0
      : assemblies.some(a => scope.assemblies.some(s => inAssemblyScope(a, s, children)));
    if (!verified) out.push(issue("error", "mfg-requirement-unverified", "nodes", ref));
  });
  return sortDiagnostics(out);
}
