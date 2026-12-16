// engram.sparx-bridge/0.1 — exact before/after OEF ontology witness predicates
// (lot O5 helper, plan §3.3). Asserts fixture-specific facts and full admitted
// projection equivalence before and after export so semantic drift or silent
// loss outside elements cannot pass any claimed row. Pure, no I/O.
import { canonicalBytes } from "../../ontology-guardian/canonical.js";
import type { PivotDocument } from "../contract-fields.js";
import { compareCodePoints } from "../order.js";
import { completeProjectionSnapshot } from "./oef-gate-witnesses.js";
import type { OefProjectionResult } from "./oef-map.js";

export type OefProjectionOk = Extract<OefProjectionResult, { status: "ok" }>;
export type OefWitnessOutcome = { readonly status: "ok"; readonly row: string } | { readonly status: "failed"; readonly row: string; readonly reason: string };

function nestingFacts(pivot: PivotDocument): readonly (readonly string[])[] {
  const elType = new Map(pivot.elements.map((e) => [e.entity, e.type] as const));
  const relType = new Map(pivot.relations.map((r) => [r.relation, r.type] as const));
  const out: (readonly string[])[] = [];
  for (const v of pivot.views) {
    const byOcc = new Map(v.nodes.map((n) => [n.occurrence, n] as const));
    for (const n of v.nodes) {
      if (n.parent === undefined || n.nestedBy === undefined) continue;
      const parent = byOcc.get(n.parent);
      if (parent === undefined) continue;
      out.push([v.view, parent.entity, elType.get(parent.entity) ?? "", n.entity, elType.get(n.entity) ?? "", relType.get(n.nestedBy) ?? "", n.nestedBy]);
    }
  }
  return out.sort((a, b) => compareCodePoints(a.join("\0"), b.join("\0")));
}

function labelFacts(proj: OefProjectionOk): {
  readonly elements: readonly (readonly [string, string])[];
  readonly relations: readonly (readonly [string, string])[];
  readonly descriptions: readonly (readonly [string, unknown])[];
} {
  const elements = [...proj.pivot.elements].sort((a, b) => compareCodePoints(a.entity, b.entity)).map((e) => [e.entity, e.name] as const);
  const relations = [...proj.pivot.relations].sort((a, b) => compareCodePoints(a.relation, b.relation)).map((r) => [r.relation, r.name ?? ""] as const);
  const descriptions = [...(proj.pivot.metadata ?? [])].filter((m) => (m.fields.description?.length ?? 0) > 0)
    .sort((a, b) => compareCodePoints(a.subject, b.subject)).map((m) => [m.subject, m.fields.description] as const);
  return { elements, relations, descriptions };
}

function identityFacts(pivot: PivotDocument): unknown {
  return {
    documentId: pivot.source.documentId,
    elements: pivot.elements.map((e) => e.entity).sort(compareCodePoints),
    relations: pivot.relations.map((r) => r.relation).sort(compareCodePoints),
    views: [...pivot.views].sort((a, b) => compareCodePoints(a.view, b.view)).map((v) => ({
      view: v.view,
      nodes: [...v.nodes].sort((a, b) => compareCodePoints(a.occurrence, b.occurrence)).map((n) => [n.occurrence, n.entity, n.parent ?? null, n.nestedBy ?? null]),
      edges: [...v.edges].sort((a, b) => compareCodePoints(a.occurrence, b.occurrence)).map((e) => [e.occurrence, e.relation, e.ends]),
    })),
  };
}

function multiViewFacts(pivot: PivotDocument): {
  readonly viewCount: number;
  readonly kindCount: number;
  readonly shared: readonly (readonly [string, readonly (readonly [string, string])[]])[];
} {
  const byEntity = new Map<string, (readonly [string, string])[]>();
  for (const v of pivot.views) for (const entity of new Set(v.nodes.map((n) => n.entity))) {
    const list = byEntity.get(entity) ?? [];
    list.push([v.view, v.kind]);
    byEntity.set(entity, list);
  }
  const shared = [...byEntity.entries()].filter(([, vs]) => vs.length >= 2)
    .map(([e, vs]) => [e, vs.sort((a, b) => compareCodePoints(a[0], b[0]) || compareCodePoints(a[1], b[1]))] as const)
    .sort((a, b) => compareCodePoints(a[0], b[0]));
  return { viewCount: pivot.views.length, kindCount: new Set(pivot.views.map((v) => v.kind)).size, shared };
}

/** Checks exact row-specific facts and full projection equivalence before and after export. */
export function checkOefWitnessPair(row: string, first: OefProjectionOk, again: OefProjectionOk): OefWitnessOutcome {
  const ok = (): OefWitnessOutcome => Object.freeze({ status: "ok" as const, row });
  const fail = (reason: string): OefWitnessOutcome => Object.freeze({ status: "failed" as const, row, reason });
  const snapA = completeProjectionSnapshot(first.pivot, first), snapB = completeProjectionSnapshot(again.pivot, again);
  const fullEqual = snapA !== null && snapA === snapB;
  if (row === "R05") {
    const a = nestingFacts(first.pivot), b = nestingFacts(again.pivot);
    const hasGrp = a.some((e) => e[2] === "grouping"), hasNonGrp = a.some((e) => e[2] !== "" && e[2] !== "grouping");
    return hasGrp && hasNonGrp && fullEqual && canonicalBytes(a) === canonicalBytes(b) ? ok() : fail("missing grouping/non-grouping nesting or nesting drift");
  }
  if (row === "R06") {
    const a = labelFacts(first), b = labelFacts(again);
    const valid = a.elements.length > 0 && a.elements.every(([, n]) => n.trim().length > 0) && a.relations.some(([, n]) => n.trim().length > 0) && a.descriptions.length > 0;
    return valid && fullEqual && canonicalBytes(a) === canonicalBytes(b) ? ok() : fail("missing labels/documentation or label drift");
  }
  if (row === "R11") {
    const nodes = first.pivot.views.reduce((s, v) => s + v.nodes.length, 0), edges = first.pivot.views.reduce((s, v) => s + v.edges.length, 0);
    return first.bindings.derived > 0 && again.bindings.derived === first.bindings.derived && first.pivot.elements.length > 0 && first.pivot.relations.length > 0 && nodes > 0 && edges > 0 && fullEqual && canonicalBytes(identityFacts(first.pivot)) === canonicalBytes(identityFacts(again.pivot)) ? ok() : fail("identifiers or occurrence identities drifted");
  }
  if (row === "R14") {
    const a = multiViewFacts(first.pivot), b = multiViewFacts(again.pivot);
    return a.viewCount >= 2 && a.kindCount >= 2 && a.shared.length > 0 && fullEqual && canonicalBytes(a) === canonicalBytes(b) ? ok() : fail("missing multi-view shared entities or view drift");
  }
  if (row === "R27") {
    const hasPlacements = first.placements.some((p) => Object.keys(p.boxes).length > 0);
    return first.pivot.elements.length > 0 && first.pivot.relations.length > 0 && first.pivot.views.length > 0 && hasPlacements && fullEqual ? ok() : fail("canonical projection lost facts outside elements");
  }
  return fail("no OEF witness predicate for row");
}
