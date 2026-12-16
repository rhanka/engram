// engram.sparx-bridge/0.1 — exact before/after OEF ontology witness predicates
// (lot O5 helper, plan §3.3). Independently pins expected fixture-specific
// facts per claimed row and enforces full admitted projection equivalence
// before and after export so consistent substitutions or semantic drift cannot
// pass any claimed row. Pure, no I/O.
import { canonicalBytes } from "../../ontology-guardian/canonical.js";
import type { PivotDocument } from "../contract-fields.js";
import { compareCodePoints } from "../order.js";
import { completeProjectionSnapshot } from "./oef-gate-witnesses.js";
import type { OefProjectionResult } from "./oef-map.js";

export type OefProjectionOk = Extract<OefProjectionResult, { status: "ok" }>;
export type OefWitnessOutcome = { readonly status: "ok"; readonly row: string } | { readonly status: "failed"; readonly row: string; readonly reason: string };

const encSeg = (id: string): string => id.replaceAll("%", "%25").replaceAll("/", "%2F");
const byKey = <T>(items: readonly T[], keyOf: (item: T) => string): readonly T[] => [...items].sort((a, b) => compareCodePoints(keyOf(a), keyOf(b)));

const PINNED_ROW_FACTS: Readonly<Record<string, string>> = Object.freeze({
  R05: canonicalBytes({
    modelName: "OEF R05 Witness", views: [["Technology", "Nesting View"]], edges: [["Nesting View", "composition", "Host", "Kernel"]],
    elements: [["grouping", "Zone"], ["node", "Host"], ["system-software", "Kernel"]],
    relations: [["aggregation", "", "Zone", "Host", ""], ["composition", "", "Host", "Kernel", ""]],
    boxes: [["Nesting View", "Host", [20, 20, 180, 110]], ["Nesting View", "Kernel", [40, 40, 120, 60]], ["Nesting View", "Zone", [0, 0, 240, 160]]],
    nesting: [["Nesting View", "Technology", "grouping", "Zone", "node", "Host", "aggregation"], ["Nesting View", "Technology", "node", "Host", "system-software", "Kernel", "composition"]],
  }),
  R06: canonicalBytes({
    modelName: "OEF R06 Witness", views: [["Business", "Labels View"]], edges: [["Labels View", "serving", "Customer", "Onboarding"]],
    elements: [["business-actor", "Customer"], ["business-service", "Onboarding"]],
    relations: [["serving", "requests", "Customer", "Onboarding", ""]],
    boxes: [["Labels View", "Customer", [10, 10, 120, 50]], ["Labels View", "Onboarding", [180, 10, 120, 50]]],
    descriptions: [["Customer", "en", "Primary actor label slot"], ["Onboarding", "en", "Service description slot"], ["requests", "en", "Relation label note"]],
    langNames: [["Customer", "en"], ["Onboarding", "en"]],
  }),
  R11: canonicalBytes({
    modelName: "OEF R11 Witness", views: [["Application", "Identity View"]], edges: [["Identity View", "access", "Ledger", "Record"]],
    elements: [["application-component", "Ledger"], ["data-object", "Record"]],
    relations: [["access", "", "Ledger", "Record", "Read"]],
    boxes: [["Identity View", "Ledger", [10, 20, 100, 40]], ["Identity View", "Record", [160, 20, 100, 40]]],
    bindings: { derived: 8, created: 0, reused: 0 },
  }),
  R14: canonicalBytes({
    modelName: "OEF R14 Witness", views: [["Application", "Application View"], ["Technology", "Technology View"]],
    elements: [["application-component", "Portal"], ["business-actor", "Operator"], ["node", "Cluster"]],
    relations: [["serving", "", "Cluster", "Portal", ""], ["serving", "", "Portal", "Operator", ""]],
    boxes: [["Application View", "Operator", [10, 10, 100, 40]], ["Application View", "Portal", [150, 10, 100, 40]], ["Technology View", "Cluster", [150, 10, 100, 40]], ["Technology View", "Portal", [10, 10, 100, 40]]],
    edges: [["Application View", "serving", "Portal", "Operator"], ["Technology View", "serving", "Cluster", "Portal"]],
    shared: [["application-component", "Portal", [["Application", "Application View"], ["Technology", "Technology View"]]]],
  }),
  R27: canonicalBytes({
    modelName: "OEF R27 Witness", views: [["Business", "Canonical View"]], edges: [["Canonical View", "association", "Author", "Artifact"]],
    elements: [["business-actor", "Author"], ["business-object", "Artifact"]],
    relations: [["association", "", "Author", "Artifact", ""]],
    boxes: [["Canonical View", "Artifact", [160, 10, 100, 40]], ["Canonical View", "Author", [10, 10, 100, 40]]],
  }),
});

function extractRowFacts(row: string, proj: OefProjectionOk): unknown {
  const pivot: PivotDocument = proj.pivot;
  const elName = new Map(pivot.elements.map((e) => [e.entity, e.name] as const)), elType = new Map(pivot.elements.map((e) => [e.entity, e.type] as const));
  const relById = new Map(pivot.relations.map((r) => [r.relation, r] as const)), placByView = new Map(proj.placements.map((p) => [p.view, p] as const));
  const boxes: (readonly [string, string, readonly [number, number, number, number]])[] = [], edges: (readonly [string, string, string, string])[] = [], nesting: (readonly string[])[] = [];
  const viewsByEntity = new Map<string, (readonly [string, string])[]>();
  for (const v of pivot.views) {
    const p = placByView.get(v.view), byOcc = new Map(v.nodes.map((n) => [n.occurrence, n] as const));
    for (const n of v.nodes) {
      const b = p?.boxes[n.occurrence], parent = n.parent === undefined || n.nestedBy === undefined ? undefined : byOcc.get(n.parent);
      if (b !== undefined) boxes.push([v.name, elName.get(n.entity) ?? "", b]);
      if (parent !== undefined && n.nestedBy !== undefined) nesting.push([v.name, v.kind, elType.get(parent.entity) ?? "", elName.get(parent.entity) ?? "", elType.get(n.entity) ?? "", elName.get(n.entity) ?? "", relById.get(n.nestedBy)?.type ?? ""]);
    }
    for (const e of v.edges) edges.push([v.name, relById.get(e.relation)?.type ?? "", elName.get(byOcc.get(e.ends[0]!.occurrence)?.entity ?? "") ?? "", elName.get(byOcc.get(e.ends[1]!.occurrence)?.entity ?? "") ?? ""]);
    for (const entity of new Set(v.nodes.map((n) => n.entity))) { const list = viewsByEntity.get(entity) ?? []; list.push([v.kind, v.name]); viewsByEntity.set(entity, list); }
  }
  const common = {
    modelName: proj.report.modelName ?? "",
    elements: byKey(pivot.elements.map((e) => [e.type, e.name] as const), (x) => x.join("\0")),
    relations: byKey(pivot.relations.map((r) => [r.type, r.name ?? "", elName.get(r.ends[0]!.entity) ?? "", elName.get(r.ends[1]!.entity) ?? "", String(r.attributes.accessType ?? "")] as const), (x) => x.join("\0")),
    views: byKey(pivot.views.map((v) => [v.kind, v.name] as const), (x) => x.join("\0")),
    boxes: byKey(boxes, (x) => `${x[0]}\0${x[1]}\0${x[2].join(",")}`),
    edges: byKey(edges, (x) => x.join("\0")),
  };
  if (row === "R05") return { ...common, nesting: byKey(nesting, (x) => x.join("\0")) };
  if (row === "R06") {
    const labelOf = new Map<string, string>([...pivot.elements.map((e) => [`entity/${encSeg(e.entity)}`, e.name] as const), ...pivot.relations.map((r) => [`relation/${encSeg(r.relation)}`, r.name ?? r.type] as const), ...pivot.views.map((v) => [`view/${encSeg(v.view)}`, v.name] as const)]);
    const descriptions = byKey((pivot.metadata ?? []).flatMap((m) => (m.fields.description ?? []).map((d) => [labelOf.get(m.subject) ?? m.subject, d.lang ?? "", d.text] as const)), (x) => x.join("\0"));
    const langNames = byKey(proj.names.filter((n) => n.lang !== undefined).map((n) => [n.text, n.lang!] as const), (x) => x.join("\0"));
    return { ...common, descriptions, langNames };
  }
  if (row === "R11") return { ...common, bindings: { derived: proj.bindings.derived, created: proj.bindings.created, reused: proj.bindings.reused } };
  if (row === "R14") return { ...common, shared: byKey([...viewsByEntity.entries()].filter(([, vs]) => vs.length >= 2).map(([e, vs]) => [elType.get(e) ?? "", elName.get(e) ?? "", byKey(vs, (v) => v.join("\0"))] as const), (x) => `${x[0]}\0${x[1]}`) };
  return common;
}

/** Checks independently pinned row facts and full projection equivalence before and after export. */
export function checkOefWitnessPair(row: string, first: OefProjectionOk, again: OefProjectionOk): OefWitnessOutcome {
  const fail = (reason: string): OefWitnessOutcome => Object.freeze({ status: "failed" as const, row, reason });
  const expected = PINNED_ROW_FACTS[row];
  if (expected === undefined) return fail("no OEF witness predicate for row");
  const snapA = completeProjectionSnapshot(first.pivot, first), snapB = completeProjectionSnapshot(again.pivot, again);
  if (snapA === null || snapA !== snapB) return fail(`round-trip projection drifted for ${row}`);
  if (canonicalBytes(extractRowFacts(row, first)) !== expected || canonicalBytes(extractRowFacts(row, again)) !== expected) return fail(`pinned fixture facts mismatch for ${row}`);
  return Object.freeze({ status: "ok" as const, row });
}
