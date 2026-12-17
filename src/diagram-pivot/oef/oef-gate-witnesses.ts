// engram.sparx-bridge/0.1 — pure OEF synthetic fixtures, default coverage
// witnesses and complete admitted-projection snapshots (lot O5 helper).
// Reused by oef-gate-port.ts (complete G1 baselines) and coverage-oef.ts (exact
// round-trip witness checks). Pure, no I/O.
import { tryCanonicalBytes } from "../../ontology-guardian/canonical.js";
import type { PivotDocument } from "../contract-fields.js";
import { compareCodePoints } from "../order.js";
import type { DocumentExtensionHolder } from "../sparx-ext.js";
import { deriveSourceId } from "../sparx-ids.js";
import { OEF_NAMESPACE } from "./oef-detect.js";
import { oefConnectionRefs, oefDiagramRefs, oefElementRefs, oefModelRefs, oefNodeRefs, oefRelationshipRefs, type OefDefinition, type OefNameFact, type OefModelFacts, type OefStyleFact, type OefViewPlacements } from "./oef-map.js";

const XSI = "http://www.w3.org/2001/XMLSchema-instance", D = "exchange-3.1", enc = new TextEncoder();
const dId = (refs: readonly string[]): string => deriveSourceId(D, refs);
const wrap = (id: string, body: string): Uint8Array => enc.encode(`<model xmlns="${OEF_NAMESPACE}" xmlns:xsi="${XSI}" identifier="${id}" version="1">${body}</model>`);

export interface OefProjectionSidecars {
  readonly placements?: readonly OefViewPlacements[];
  readonly model?: OefModelFacts;
  readonly styles?: readonly OefStyleFact[];
  readonly propertyDefinitions?: readonly OefDefinition[];
  readonly names?: readonly OefNameFact[];
  readonly extensions?: DocumentExtensionHolder;
}

/** Complete semantic projection facts (metadata normalized without volatile byte ref). */
export function semanticProjectionOf(pivot: PivotDocument, sidecars: OefProjectionSidecars = {}): unknown {
  const metadata = [...(pivot.metadata ?? [])].sort((a, b) => compareCodePoints(a.subject, b.subject)).map((m) => ({
    subject: m.subject, kind: m.kind, fields: m.fields,
    ...(m.promotedKeys === undefined ? {} : { promotedKeys: m.promotedKeys }),
    ...(m.descriptionSync === undefined ? {} : { descriptionSync: m.descriptionSync }),
    provenance: Object.fromEntries(Object.keys(m.provenance).sort(compareCodePoints).map((k) => [k, { origin: m.provenance[k]!.origin, ...(m.provenance[k]!.at === undefined ? {} : { at: m.provenance[k]!.at }) }])),
  }));
  const propertyDefinitions = [...(sidecars.propertyDefinitions ?? [])].sort((a, b) => compareCodePoints(a.identifier, b.identifier)).map((d) => ({ identifier: d.identifier, name: d.name, type: d.type, lang: d.lang ?? null }));
  const names = [...(sidecars.names ?? [])].map((n) => ({ subject: n.subject, text: n.text, lang: n.lang ?? null, seq: n.seq ?? null })).sort((a, b) => compareCodePoints(a.subject, b.subject) || (a.seq ?? -1) - (b.seq ?? -1) || compareCodePoints(a.lang ?? "", b.lang ?? "") || compareCodePoints(a.text, b.text));
  const extensions = [...(sidecars.extensions?.extensions ?? [])].sort((a, b) => compareCodePoints(a.id, b.id)).map((e) => ({ id: e.id, namespace: e.namespace, digest: e.digest }));
  return {
    documentId: typeof pivot?.source?.documentId === "string" ? pivot.source.documentId : "",
    profiles: [...pivot.profiles].sort((a, b) => compareCodePoints(a.id, b.id)),
    elements: [...pivot.elements].sort((a, b) => compareCodePoints(a.entity, b.entity)).map((e) => ({ entity: e.entity, profile: e.profile, type: e.type, name: e.name, attributes: e.attributes, parts: e.parts, owner: e.owner ?? null })),
    relations: [...pivot.relations].sort((a, b) => compareCodePoints(a.relation, b.relation)).map((r) => ({ relation: r.relation, profile: r.profile, type: r.type, name: r.name ?? null, attributes: r.attributes, ends: r.ends, owner: r.owner ?? null })),
    metadata, propertyDefinitions, names, extensions, model: sidecars.model ?? { views: false, descriptions: [], properties: [] },
  };
}

/** Complete view projection facts (views, styles, geometry). */
export function viewProjectionOf(pivot: PivotDocument, sidecars: OefProjectionSidecars = {}): unknown {
  const views = [...pivot.views].sort((a, b) => compareCodePoints(a.view, b.view)).map((v) => ({ view: v.view, kind: v.kind, name: v.name, nodes: v.nodes, edges: v.edges }));
  const styles = [...(sidecars.styles ?? [])].sort((a, b) => compareCodePoints(a.view, b.view) || compareCodePoints(a.occurrence, b.occurrence) || compareCodePoints(a.fillColor ?? "", b.fillColor ?? ""));
  return { views, styles, geometry: pivot.geometry ?? [] };
}

/** Complete placement projection facts (all views, boxes and routes). */
export function placementsProjectionOf(placements: readonly OefViewPlacements[] = []): unknown {
  return [...placements].sort((a, b) => compareCodePoints(a.view, b.view)).map((p) => ({
    view: p.view,
    boxes: Object.keys(p.boxes).sort(compareCodePoints).map((k) => [k, p.boxes[k]]),
    routes: Object.keys(p.routes).sort(compareCodePoints).map((k) => [k, p.routes[k]]),
  }));
}

/** Canonical RFC 8785 snapshot of the entire admitted projection, or null if unserializable. */
export function completeProjectionSnapshot(pivot: PivotDocument, sidecars: OefProjectionSidecars = {}): string | null {
  return tryCanonicalBytes({ semantic: semanticProjectionOf(pivot, sidecars), view: viewProjectionOf(pivot, sidecars), placements: placementsProjectionOf(sidecars.placements) });
}

/** Stateless derived-ID OEF model exercising R05, R06, R11, R14, R27 + styles. */
export function syntheticOefXml(): Uint8Array {
  const m = oefModelRefs(), g = oefElementRefs("Grouping", 0), host = oefElementRefs("Node", 0), os = oefElementRefs("SystemSoftware", 0);
  const agg = oefRelationshipRefs("Aggregation", g, host, 0), comp = oefRelationshipRefs("Composition", host, os, 0);
  const d1 = oefDiagramRefs("Technology", 0), d2 = oefDiagramRefs("Application", 0);
  const ng = oefNodeRefs(d1, g, 0), nh = oefNodeRefs(d1, host, 0), no = oefNodeRefs(d1, os, 0), c1 = oefConnectionRefs(d1, comp, nh, no, 0);
  const n2h = oefNodeRefs(d2, host, 0), n2o = oefNodeRefs(d2, os, 0), c2 = oefConnectionRefs(d2, comp, n2h, n2o, 0);
  return wrap(dId(m), `<name>Synthetic</name><elements><element identifier="${dId(g)}" xsi:type="Grouping"><name>Zone</name></element><element identifier="${dId(host)}" xsi:type="Node"><name>Host</name><documentation xml:lang="en">Host node</documentation></element><element identifier="${dId(os)}" xsi:type="SystemSoftware"><name>Kernel</name></element></elements><relationships><relationship identifier="${dId(agg)}" xsi:type="Aggregation" source="${dId(g)}" target="${dId(host)}"><name>contains</name></relationship><relationship identifier="${dId(comp)}" xsi:type="Composition" source="${dId(host)}" target="${dId(os)}"><name>hosts</name></relationship></relationships><diagrams><diagram identifier="${dId(d1)}" viewpoint="Technology"><name>Tech</name><node identifier="${dId(ng)}" elementRef="${dId(g)}"><bounds x="10" y="20" width="100" height="40"/><style fillColor="#112233"/><node identifier="${dId(nh)}" elementRef="${dId(host)}"><bounds x="20" y="30" width="80" height="20"/><node identifier="${dId(no)}" elementRef="${dId(os)}"><bounds x="25" y="35" width="40" height="10"/></node></node></node><connection identifier="${dId(c1)}" relationshipRef="${dId(comp)}" source="${dId(nh)}" target="${dId(no)}"><bendpoint x="30" y="30"/></connection></diagram></diagrams><diagram identifier="${dId(d2)}" viewpoint="Application"><name>App</name><node identifier="${dId(n2h)}" elementRef="${dId(host)}"><bounds x="0" y="0" width="50" height="30"/></node><node identifier="${dId(n2o)}" elementRef="${dId(os)}"><bounds x="60" y="0" width="50" height="30"/></node><connection identifier="${dId(c2)}" relationshipRef="${dId(comp)}" source="${dId(n2h)}" target="${dId(n2o)}"/></diagram>`);
}

/** Genuinely foreign-ID OEF model requiring state bindings (partial fidelity). */
export function foreignBoundOefXml(): Uint8Array {
  return wrap("foreign-model", `<name>Bound</name><elements><element identifier="foreign-zone" xsi:type="Grouping"><name>Zone</name></element><element identifier="foreign-host" xsi:type="Node"><name>Host</name><documentation xml:lang="en">Bound host</documentation></element><element identifier="foreign-os" xsi:type="SystemSoftware"><name>Kernel</name></element></elements><relationships><relationship identifier="foreign-agg" xsi:type="Aggregation" source="foreign-zone" target="foreign-host"><name>contains</name></relationship><relationship identifier="foreign-comp" xsi:type="Composition" source="foreign-host" target="foreign-os"><name>hosts</name></relationship></relationships><diagrams><diagram identifier="foreign-d1" viewpoint="Technology"><name>Tech</name><node identifier="foreign-ng" elementRef="foreign-zone"><bounds x="10" y="20" width="100" height="40"/><style fillColor="#224466"/><node identifier="foreign-nh" elementRef="foreign-host"><bounds x="20" y="30" width="80" height="20"/><node identifier="foreign-no" elementRef="foreign-os"><bounds x="25" y="35" width="40" height="10"/></node></node></node><connection identifier="foreign-c1" relationshipRef="foreign-comp" source="foreign-nh" target="foreign-no"><bendpoint x="30" y="30"/></connection></diagram></diagrams><diagram identifier="foreign-d2" viewpoint="Application"><name>App</name><node identifier="foreign-n2h" elementRef="foreign-host"><bounds x="0" y="0" width="50" height="30"/></node><node identifier="foreign-n2o" elementRef="foreign-os"><bounds x="60" y="0" width="50" height="30"/></node><connection identifier="foreign-c2" relationshipRef="foreign-comp" source="foreign-n2h" target="foreign-n2o"/></diagram>`);
}

/** Pure synthetic coverage witnesses matching tests/diagram-pivot/fixtures/oef/coverage/rNN/model.oef. */
export function defaultOefWitnesses(): Readonly<Record<string, Uint8Array>> {
  const m = dId(oefModelRefs()), p = "tests/diagram-pivot/fixtures/oef/coverage/";
  const r05g = oefElementRefs("Grouping", 0), r05h = oefElementRefs("Node", 0), r05k = oefElementRefs("SystemSoftware", 0);
  const r05a = oefRelationshipRefs("Aggregation", r05g, r05h, 0), r05c = oefRelationshipRefs("Composition", r05h, r05k, 0);
  const r05d = oefDiagramRefs("Technology", 0), r05ng = oefNodeRefs(r05d, r05g, 0), r05nh = oefNodeRefs(r05d, r05h, 0), r05nk = oefNodeRefs(r05d, r05k, 0), r05cn = oefConnectionRefs(r05d, r05c, r05nh, r05nk, 0);
  const r06a = oefElementRefs("BusinessActor", 0), r06s = oefElementRefs("BusinessService", 0), r06r = oefRelationshipRefs("Serving", r06a, r06s, 0);
  const r06d = oefDiagramRefs("Business", 0), r06na = oefNodeRefs(r06d, r06a, 0), r06ns = oefNodeRefs(r06d, r06s, 0), r06cn = oefConnectionRefs(r06d, r06r, r06na, r06ns, 0);
  const r11a = oefElementRefs("ApplicationComponent", 0), r11b = oefElementRefs("DataObject", 0), r11r = oefRelationshipRefs("Access", r11a, r11b, 0);
  const r11d = oefDiagramRefs("Application", 0), r11na = oefNodeRefs(r11d, r11a, 0), r11nb = oefNodeRefs(r11d, r11b, 0), r11cn = oefConnectionRefs(r11d, r11r, r11na, r11nb, 0);
  const r14o = oefElementRefs("BusinessActor", 0), r14p = oefElementRefs("ApplicationComponent", 0), r14c = oefElementRefs("Node", 0);
  const r14r1 = oefRelationshipRefs("Serving", r14p, r14o, 0), r14r2 = oefRelationshipRefs("Serving", r14c, r14p, 0);
  const r14da = oefDiagramRefs("Application", 0), r14dt = oefDiagramRefs("Technology", 0);
  const r14no = oefNodeRefs(r14da, r14o, 0), r14np1 = oefNodeRefs(r14da, r14p, 0), r14c1 = oefConnectionRefs(r14da, r14r1, r14np1, r14no, 0);
  const r14np2 = oefNodeRefs(r14dt, r14p, 0), r14nc = oefNodeRefs(r14dt, r14c, 0), r14c2 = oefConnectionRefs(r14dt, r14r2, r14nc, r14np2, 0);
  const r27a = oefElementRefs("BusinessActor", 0), r27b = oefElementRefs("BusinessObject", 0), r27r = oefRelationshipRefs("Association", r27a, r27b, 0);
  const r27d = oefDiagramRefs("Business", 0), r27na = oefNodeRefs(r27d, r27a, 0), r27nb = oefNodeRefs(r27d, r27b, 0), r27cn = oefConnectionRefs(r27d, r27r, r27na, r27nb, 0);
  return Object.freeze({
    [`${p}r05/model.oef`]: wrap(m, `<name>OEF R05 Witness</name><elements><element identifier="${dId(r05g)}" xsi:type="Grouping"><name>Zone</name></element><element identifier="${dId(r05h)}" xsi:type="Node"><name>Host</name></element><element identifier="${dId(r05k)}" xsi:type="SystemSoftware"><name>Kernel</name></element></elements><relationships><relationship identifier="${dId(r05a)}" xsi:type="Aggregation" source="${dId(r05g)}" target="${dId(r05h)}"/><relationship identifier="${dId(r05c)}" xsi:type="Composition" source="${dId(r05h)}" target="${dId(r05k)}"/></relationships><diagrams><diagram identifier="${dId(r05d)}" viewpoint="Technology"><name>Nesting View</name><node identifier="${dId(r05ng)}" elementRef="${dId(r05g)}"><bounds x="0" y="0" width="240" height="160"/><node identifier="${dId(r05nh)}" elementRef="${dId(r05h)}"><bounds x="20" y="20" width="180" height="110"/><node identifier="${dId(r05nk)}" elementRef="${dId(r05k)}"><bounds x="40" y="40" width="120" height="60"/></node></node></node><connection identifier="${dId(r05cn)}" relationshipRef="${dId(r05c)}" source="${dId(r05nh)}" target="${dId(r05nk)}"/></diagram></diagrams>`),
    [`${p}r06/model.oef`]: wrap(m, `<name>OEF R06 Witness</name><elements><element identifier="${dId(r06a)}" xsi:type="BusinessActor"><name xml:lang="en">Customer</name><documentation xml:lang="en">Primary actor label slot</documentation></element><element identifier="${dId(r06s)}" xsi:type="BusinessService"><name xml:lang="en">Onboarding</name><documentation xml:lang="en">Service description slot</documentation></element></elements><relationships><relationship identifier="${dId(r06r)}" xsi:type="Serving" source="${dId(r06a)}" target="${dId(r06s)}"><name>requests</name><documentation xml:lang="en">Relation label note</documentation></relationship></relationships><diagrams><diagram identifier="${dId(r06d)}" viewpoint="Business"><name>Labels View</name><node identifier="${dId(r06na)}" elementRef="${dId(r06a)}"><bounds x="10" y="10" width="120" height="50"/></node><node identifier="${dId(r06ns)}" elementRef="${dId(r06s)}"><bounds x="180" y="10" width="120" height="50"/></node><connection identifier="${dId(r06cn)}" relationshipRef="${dId(r06r)}" source="${dId(r06na)}" target="${dId(r06ns)}"/></diagram></diagrams>`),
    [`${p}r11/model.oef`]: wrap(m, `<name>OEF R11 Witness</name><elements><element identifier="${dId(r11a)}" xsi:type="ApplicationComponent"><name>Ledger</name></element><element identifier="${dId(r11b)}" xsi:type="DataObject"><name>Record</name></element></elements><relationships><relationship identifier="${dId(r11r)}" xsi:type="Access" source="${dId(r11a)}" target="${dId(r11b)}" accessType="Read"/></relationships><diagrams><diagram identifier="${dId(r11d)}" viewpoint="Application"><name>Identity View</name><node identifier="${dId(r11na)}" elementRef="${dId(r11a)}"><bounds x="10" y="20" width="100" height="40"/></node><node identifier="${dId(r11nb)}" elementRef="${dId(r11b)}"><bounds x="160" y="20" width="100" height="40"/></node><connection identifier="${dId(r11cn)}" relationshipRef="${dId(r11r)}" source="${dId(r11na)}" target="${dId(r11nb)}"/></diagram></diagrams>`),
    [`${p}r14/model.oef`]: wrap(m, `<name>OEF R14 Witness</name><elements><element identifier="${dId(r14o)}" xsi:type="BusinessActor"><name>Operator</name></element><element identifier="${dId(r14p)}" xsi:type="ApplicationComponent"><name>Portal</name></element><element identifier="${dId(r14c)}" xsi:type="Node"><name>Cluster</name></element></elements><relationships><relationship identifier="${dId(r14r1)}" xsi:type="Serving" source="${dId(r14p)}" target="${dId(r14o)}"/><relationship identifier="${dId(r14r2)}" xsi:type="Serving" source="${dId(r14c)}" target="${dId(r14p)}"/></relationships><diagrams><diagram identifier="${dId(r14da)}" viewpoint="Application"><name>Application View</name><node identifier="${dId(r14no)}" elementRef="${dId(r14o)}"><bounds x="10" y="10" width="100" height="40"/></node><node identifier="${dId(r14np1)}" elementRef="${dId(r14p)}"><bounds x="150" y="10" width="100" height="40"/></node><connection identifier="${dId(r14c1)}" relationshipRef="${dId(r14r1)}" source="${dId(r14np1)}" target="${dId(r14no)}"/></diagram></diagrams><diagram identifier="${dId(r14dt)}" viewpoint="Technology"><name>Technology View</name><node identifier="${dId(r14np2)}" elementRef="${dId(r14p)}"><bounds x="10" y="10" width="100" height="40"/></node><node identifier="${dId(r14nc)}" elementRef="${dId(r14c)}"><bounds x="150" y="10" width="100" height="40"/></node><connection identifier="${dId(r14c2)}" relationshipRef="${dId(r14r2)}" source="${dId(r14nc)}" target="${dId(r14np2)}"/></diagram>`),
    [`${p}r27/model.oef`]: wrap(m, `<name>OEF R27 Witness</name><elements><element identifier="${dId(r27a)}" xsi:type="BusinessActor"><name>Author</name></element><element identifier="${dId(r27b)}" xsi:type="BusinessObject"><name>Artifact</name></element></elements><relationships><relationship identifier="${dId(r27r)}" xsi:type="Association" source="${dId(r27a)}" target="${dId(r27b)}"/></relationships><diagrams><diagram identifier="${dId(r27d)}" viewpoint="Business"><name>Canonical View</name><node identifier="${dId(r27na)}" elementRef="${dId(r27a)}"><bounds x="10" y="10" width="100" height="40"/></node><node identifier="${dId(r27nb)}" elementRef="${dId(r27b)}"><bounds x="160" y="10" width="100" height="40"/></node><connection identifier="${dId(r27cn)}" relationshipRef="${dId(r27r)}" source="${dId(r27na)}" target="${dId(r27nb)}"/></diagram></diagrams>`),
  });
}
