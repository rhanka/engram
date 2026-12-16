// engram.sparx-bridge/0.1 — exact before/after XMI ontology witness
// predicates (lot M6 helper, plan §3.3). Independently pins expected
// fixture-specific facts per claimed row and profile (coverage-xmi-pinned)
// and enforces full admitted projection equivalence before and after export
// so consistent substitutions or semantic drift cannot pass any claimed
// row. Pure, no I/O.
import { canonicalBytes } from "../../ontology-guardian/canonical.js";
import type { MetadataBindings } from "../metadata-bind.js";
import { compareCodePoints } from "../order.js";
import type { DocumentExtensionHolder } from "../sparx-ext.js";
import { completeXmiSnapshot } from "./xmi-gate-snapshots.js";
import type { XmiGateProfile } from "./xmi-gate-types.js";
import { XMI_PINNED_ROW_FACTS } from "./coverage-xmi-pinned.js";
import { subjectOf } from "./xmi-map-shared.js";
import type { XmiArchiProjection } from "./xmi-map-archi.js";
import type { XmiErdProjection } from "./xmi-map-erd.js";

export type XmiProjection = XmiArchiProjection | XmiErdProjection;
export interface XmiWitnessPairInput {
  readonly projection: XmiProjection;
  readonly holder: DocumentExtensionHolder;
  readonly bindings?: MetadataBindings;
  /** Document header of the admitted side, so the round trip pins it too. */
  readonly tool?: string;
  readonly exporterVersion?: string;
}
export type XmiWitnessOutcome = { readonly status: "ok"; readonly row: string } | { readonly status: "failed"; readonly row: string; readonly reason: string };

const byKey = <T>(items: readonly T[], keyOf: (item: T) => string): readonly T[] =>
  [...items].sort((a, b) => compareCodePoints(keyOf(a), keyOf(b)));

/** Extracts the pinned fixture facts for one row/profile from a projection. */
export function extractXmiRowFacts(profile: XmiGateProfile, row: string, pair: XmiWitnessPairInput): unknown {
  const proj = pair.projection;
  const elName = new Map(proj.elements.map((e) => [e.entity, e.name] as const));
  const elType = new Map(proj.elements.map((e) => [e.entity, e.type] as const));
  const relById = new Map(proj.relations.map((r) => [r.relation, r] as const));
  const partName = new Map<string, string>();
  for (const e of proj.elements) for (const p of e.parts ?? []) partName.set(p.id, p.name);
  const placByView = new Map(proj.placements.map((p) => [p.view, p] as const));
  const boxes: (readonly [string, string, readonly number[]])[] = [], edges: (readonly string[])[] = [], nesting: (readonly string[])[] = [];
  const viewsByEntity = new Map<string, (readonly [string, string])[]>();
  for (const v of proj.views) {
    const p = placByView.get(v.view), byOcc = new Map(v.nodes.map((n) => [n.occurrence, n] as const));
    for (const n of v.nodes) {
      const b = p?.placements[n.occurrence], parent = n.parent === undefined || n.nestedBy === undefined ? undefined : byOcc.get(n.parent);
      if (b !== undefined && "box" in b) boxes.push([v.name, elName.get(n.entity) ?? "", b.box]);
      if (parent !== undefined && n.nestedBy !== undefined) {
        nesting.push([v.name, v.kind, elType.get(parent.entity) ?? "", elName.get(parent.entity) ?? "", elType.get(n.entity) ?? "", elName.get(n.entity) ?? "", relById.get(n.nestedBy)?.type ?? ""]);
      }
    }
    for (const e of v.edges) {
      edges.push([v.name, relById.get(e.relation)?.type ?? "", elName.get(byOcc.get(e.ends[0]!.occurrence)?.entity ?? "") ?? "", elName.get(byOcc.get(e.ends[1]!.occurrence)?.entity ?? "") ?? ""]);
    }
    for (const entity of new Set(v.nodes.map((n) => n.entity))) {
      const list = viewsByEntity.get(entity) ?? [];
      list.push([v.kind, v.name]);
      viewsByEntity.set(entity, list);
    }
  }
  const erdElements = profile === "erd" ? byKey(proj.elements.map((e) => {
    const keys = (Array.isArray(e.attributes.keys) ? e.attributes.keys : []).map((k) => {
      const rec = k as { key?: string; primary?: boolean; columns?: readonly string[] };
      return [rec.key ?? "", rec.primary === true, ...(rec.columns ?? []).map((c) => partName.get(c) ?? c)] as const;
    });
    const parts = (e.parts ?? []).map((p) => [p.name, String(p.attributes.datatype ?? ""), String(p.attributes.nullable ?? ""), String(p.attributes.multiplicity ?? ""), p.attributes.isID === true, p.attributes.isUnique === true] as const);
    return [e.type, e.name, e.owner === undefined ? "" : elName.get(e.owner) ?? "", parts, keys] as const;
  }), (x) => x.join("\0")) : undefined;
  const common = {
    elements: erdElements ?? byKey(proj.elements.map((e) => [e.type, e.name] as const), (x) => x.join("\0")),
    relations: byKey(proj.relations.map((r) => {
      const pairs = Array.isArray(r.attributes.pairs) ? (r.attributes.pairs as readonly (readonly string[])[]) : [];
      return [r.type, r.name ?? "", elName.get(r.ends[0]!.entity) ?? "", elName.get(r.ends[1]!.entity) ?? "",
        String(r.ends[0]!.multiplicity ?? ""), String(r.ends[1]!.multiplicity ?? ""),
        pairs.map((pair) => { const s = pair[0] ?? "", t = pair[1] ?? ""; return `${partName.get(s) ?? s}->${partName.get(t) ?? t}`; })] as const;
    }), (x) => x.join("\0")),
    views: byKey(proj.views.map((v) => [v.kind, v.name] as const), (x) => x.join("\0")),
    boxes: byKey(boxes, (x) => `${x[0]}\0${x[1]}\0${x[2].join(",")}`),
    edges: byKey(edges, (x) => x.join("\0")),
  };
  if (row === "R05") return { ...common, nesting: byKey(nesting, (x) => x.join("\0")) };
  if (row === "R06") {
    const labelOf = new Map<string, string>([
      ...proj.elements.map((e) => [subjectOf("entity", e.entity), e.name] as const),
      ...proj.relations.map((r) => [subjectOf("relation", r.relation), r.name ?? r.type] as const),
      ...proj.views.map((v) => [subjectOf("view", v.view), v.name] as const),
    ]);
    const descriptions = byKey((proj.metadata ?? []).flatMap((m) => (m.fields.description ?? []).map((d) => [labelOf.get(m.subject) ?? m.subject, d.lang ?? "", d.text] as const)), (x) => x.join("\0"));
    const aliases = byKey((proj.metadata ?? []).flatMap((m) => m.fields.alias === undefined ? [] : [[labelOf.get(m.subject) ?? m.subject, m.fields.alias] as const]), (x) => x.join("\0"));
    const tagged = byKey((proj.metadata ?? []).flatMap((m) => (m.fields.taggedValues ?? []).map((t) => [labelOf.get(m.subject) ?? m.subject, t.key, t.value] as const)), (x) => x.join("\0"));
    return { ...common, descriptions, aliases, tagged };
  }
  if (row === "R11") {
    const keys = byKey(proj.elements.map((e) => [e.type, e.name, e.entity,
      ...(e.parts ?? []).flatMap((p) => [[p.name, p.id] as const])] as const), (x) => x.join("\0"));
    return { ...common, keys, bindings: pair.bindings?.length ?? -1 };
  }
  if (row === "R14") {
    const shared = byKey([...viewsByEntity.entries()].filter(([, vs]) => vs.length >= 2)
      .map(([e, vs]) => [elType.get(e) ?? "", elName.get(e) ?? "", byKey(vs, (v) => v.join("\0"))] as const), (x) => `${x[0]}\0${x[1]}`);
    return { ...common, shared };
  }
  return common;
}

/** The complete snapshot of one side, header included (tool and exporter version). */
function snapshotOf(pair: XmiWitnessPairInput): string | null {
  const header = {
    ...(pair.tool === undefined ? {} : { tool: pair.tool }),
    ...(pair.exporterVersion === undefined ? {} : { exporterVersion: pair.exporterVersion }),
  };
  return completeXmiSnapshot({ ...pair.projection, ...header }, pair.holder);
}

/** Checks independently pinned row facts and full projection equivalence before and after export. */
export function checkXmiWitnessPair(profile: XmiGateProfile, row: string, first: XmiWitnessPairInput, again: XmiWitnessPairInput): XmiWitnessOutcome {
  const fail = (reason: string): XmiWitnessOutcome => Object.freeze({ status: "failed" as const, row, reason });
  const expected = XMI_PINNED_ROW_FACTS[`${profile}:${row}`];
  if (expected === undefined) return fail("no XMI witness predicate for row");
  const snapA = snapshotOf(first), snapB = snapshotOf(again);
  if (snapA === null || snapA !== snapB) return fail(`round-trip projection drifted for ${row}`);
  if (canonicalBytes(extractXmiRowFacts(profile, row, first)) !== expected || canonicalBytes(extractXmiRowFacts(profile, row, again)) !== expected) {
    return fail(`pinned fixture facts mismatch for ${row}`);
  }
  return Object.freeze({ status: "ok" as const, row });
}
