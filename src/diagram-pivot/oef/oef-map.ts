// engram.sparx-bridge/0.1 — projection and classification of an exchange file (lot O3).
// Design: PLAN-sparx-codec-lots-wonder.r2 section OEF (declared subset) and lot
// O3, errata E1/E2, NOTE-metadata-hover-r2 sections 2/5 row A-O3, erratum
// E2/E3/E4, and ERRATUM-notes-r3 for the typed-nesting facet. Admission stays
// O2's (closed inventory, extension holder); projection reads the same shared
// reader tree and reuses the spine: SH2 identity resolution, MH2 metadata
// projection, the nesting resolver and the pivot contract validator. Pivot
// keys are recomputed from id-independent refs (kind, normalised type,
// structural referents, source-order rank among equals), so a rename changes
// no key and no tool identifier reaches the pivot; the presented identifier
// is exempt exactly when it is the derived value of those refs (SH2).
// Classification writes no codec output and invokes no export (plan section O3,
// classification is not a round trip; O4 proves the classes). Boxes and
// bendpoints are kept occurrence-keyed and exact in the result: projecting
// them into the pivot geometry facet is IP3's row in ERRATUM-notes-r3, out of
// scope here. Diagnostics never carry a tool identifier: SH2 messages are
// scrubbed to the pivot key they bind.
import { digestOfPreimage, tryCanonicalBytes } from "../../ontology-guardian/canonical.js";
import { validatePivotDocument } from "../contract.js";
import { PIVOT_FORMAT_0_2_0, type PivotDocument, type PivotElement, type PivotRelation, type PivotView, type PivotViewEdge, type PivotViewNode } from "../contract-fields.js";
import { invalid, refuse } from "../check-internal.js";
import { NESTING_ELIGIBLE_TYPES, NESTING_PROFILE_ID } from "../nesting-codes.js";
import { resolveNestingRelation } from "../nesting-check.js";
import type { CodecDiagnostic, CodecState } from "../port.js";
import { projectMetadata, type MetadataTypeDeclaration } from "../metadata-project.js";
import { resolveSparxIds, type SparxIdentifier } from "../sparx-ids.js";
import type { SparxBindingDialect, SparxDuplicate } from "../sparx-ids-dup.js";
import { readXml, type XmlElement } from "../xml-read.js";
import { discountOefObservations, extractOefCarrier, stripOefCarrierProperties } from "../sparx-carrier-oef.js";
import { admitOef, type OefAdmission } from "./oef-admit.js";
import { OEF_NAMESPACE } from "./oef-detect.js";
import { collectOefDefinitions, descriptionFactsOf, oefAttr, oefChildren, oefConnectionRefs, oefDiagramRefs, oefElementRefs, oefModelRefs, oefNamesOf, oefNodeRefs, oefNumOf, oefPivotKeyOf, oefPivotTypeName, oefRelationshipRefs, propertyFactsOf, type OefCounters, type OefDefinition, type OefNameFact } from "./oef-props.js"; // refs and fact readers live with the facts (oef-props.ts)
import { metadataCandidates, type OefSubjectFacts as Facts } from "./oef-map-metadata.js";
import type { DocumentExtensionHolder } from "../sparx-ext.js";
import type { StateExpect } from "../state.js";
export interface OefProjectOptions { readonly strict?: boolean; readonly state?: CodecState; readonly expect?: StateExpect; readonly tool?: string; readonly extender?: string; readonly rank?: number; readonly registry?: readonly MetadataTypeDeclaration[] }
export interface OefFactReport { readonly modelName?: string; readonly modelVersion?: string; readonly elements: number; readonly relationships: number; readonly views: number; readonly nodes: number; readonly connections: number; readonly descriptions: number; readonly properties: number; readonly definitions: number; readonly boxes: number; readonly bendpoints: number; readonly styles: number; readonly extensions: number; readonly dropped: readonly string[] }
export interface OefStyleFact { readonly view: string; readonly occurrence: string; readonly fillColor: string } export interface OefViewPlacements { readonly view: string; readonly boxes: Readonly<Record<string, readonly [number, number, number, number]>>; readonly routes: Readonly<Record<string, readonly (readonly [number, number])[]>> }
export interface OefBindings { readonly created: number; readonly reused: number; readonly derived: number } export type OefRefused = { readonly status: "refused"; readonly diagnostics: readonly (CodecDiagnostic | SparxDuplicate)[] };
export type OefClassificationResult = { readonly status: "ok"; readonly fidelity: "full" | "partial"; readonly state: CodecState; readonly bindings: OefBindings } | OefRefused;
export type OefProjectionResult = { readonly status: "ok"; readonly pivot: PivotDocument; readonly bytes: string; readonly fidelity: "full" | "partial"; readonly state: CodecState; readonly bindings: OefBindings; readonly diagnostics: readonly CodecDiagnostic[]; readonly extensions: DocumentExtensionHolder; readonly placements: readonly OefViewPlacements[]; readonly styles: readonly OefStyleFact[]; readonly propertyDefinitions: readonly OefDefinition[]; readonly names: readonly OefNameFact[]; readonly report: OefFactReport } | OefRefused;
const DIALECT: SparxBindingDialect = "exchange-3.1", PROFILE = NESTING_PROFILE_ID, pivotKeyOf = oefPivotKeyOf, namesOf = oefNamesOf, numOf = oefNumOf, encSeg = (id: string): string => id.replaceAll("%", "%25").replaceAll("/", "%2F"), local = (name: string): string => name.slice(name.indexOf(":") + 1);
export { oefConnectionRefs, oefDiagramRefs, oefElementRefs, oefModelRefs, oefNodeRefs, oefPivotTypeName, oefRelationshipRefs }; export type { OefDefinition, OefNameFact };
interface El { readonly id?: string; readonly rawType: string; readonly refs: readonly string[]; readonly key: string; readonly name: string; readonly facts: Facts } interface Rel { readonly id?: string; readonly rawType: string; readonly refs: readonly string[]; readonly key: string; readonly name?: string; readonly accessType?: string; readonly src: string; readonly tgt: string; readonly facts: Facts }
interface Nd { readonly id?: string; readonly refs: readonly string[]; readonly key: string; readonly entity: string; readonly parent?: string } interface Cn { readonly id?: string; readonly refs: readonly string[]; readonly key: string; readonly relation: string; readonly src: string; readonly tgt: string; readonly route: readonly (readonly [number, number])[] }
interface Dia { readonly id?: string; readonly refs: readonly string[]; readonly key: string; readonly viewpoint?: string; readonly name?: string; readonly facts: Facts; readonly nodes: Nd[]; readonly conns: Cn[] }
interface Parsed { readonly diagnostics: CodecDiagnostic[]; readonly modelKey: string; readonly modelId?: string; readonly modelVersion?: string; readonly elements: El[]; readonly relations: Rel[]; readonly diagrams: Dia[]; readonly placements: readonly OefViewPlacements[]; readonly styles: readonly OefStyleFact[]; readonly propertyDefinitions: readonly OefDefinition[]; readonly names: readonly OefNameFact[]; readonly report: OefFactReport }
const unresolved = (path: string, available: Iterable<string>, what: string): CodecDiagnostic => ({ kind: "refused", code: "codec-occurrence-unresolved", path, message: `${what} resolves to no admitted subject; available subjects: ${[...available].join(", ") || "none"}` }), subjectUnresolved = (path: string): CodecDiagnostic => ({ kind: "refused", code: "codec-metadata-subject-unresolved", path, message: "metadata on a document or occurrence subject has no facet subject and is refused, never dropped" });
function parseOef(bytes: Uint8Array, admitted: Extract<OefAdmission, { status: "ok" }>): Parsed | OefRefused {
  const read = readXml(bytes); if (read.status === "refused") return read; const carrier = extractOefCarrier(read.root), observed = discountOefObservations(admitted.observations, carrier);
  const root = read.root, diagnostics: CodecDiagnostic[] = [], counters: OefCounters = new Map(), definitions = collectOefDefinitions(root, diagnostics), kids = root.children.filter((c): c is XmlElement => typeof c !== "string" && c.namespaceURI === OEF_NAMESPACE); if (carrier.status === "unverified") return refuse(carrier.diagnostics);
  for (const kid of kids) if (local(kid.name) === "documentation" || local(kid.name) === "properties") diagnostics.push(subjectUnresolved(`model.${local(kid.name)}`));
  const collect = (wrap: string, item: string): XmlElement[] => [...oefChildren(root, item), ...oefChildren(root, wrap).flatMap((w) => oefChildren(w, item))];
  const modelRefs = oefModelRefs(), modelKey = pivotKeyOf("model", modelRefs), modelNames = namesOf(root, `model/${encSeg(modelKey)}`, diagnostics), names: OefNameFact[] = [...modelNames], ranks = new Map<string, number>();
  const rankOf = (group: string): number => { const n = ranks.get(group) ?? 0; ranks.set(group, n + 1); return n; }, elements: El[] = [], elById = new Map<string, El>();
  for (const node of collect("elements", "element")) { if (carrier.elementNodes.has(node)) continue;
    const rawType = oefAttr(node, "type") ?? ""; if (rawType === "") diagnostics.push(invalid("element/@type", "an element names its type"));
    const refs = oefElementRefs(rawType, rankOf(JSON.stringify(["element", oefPivotTypeName(rawType)]))), key = pivotKeyOf("element", refs), elNames = namesOf(node, `entity/${encSeg(key)}`, diagnostics); names.push(...elNames);
    const el: El = { ...(oefAttr(node, "identifier") === undefined ? {} : { id: oefAttr(node, "identifier") }), rawType, refs, key, name: elNames[0]?.text ?? "", facts: { descriptions: descriptionFactsOf(node, key, counters), properties: stripOefCarrierProperties(propertyFactsOf(node, definitions, key, counters, diagnostics)) } };
    elements.push(el); if (el.id !== undefined && !elById.has(el.id)) elById.set(el.id, el);
  }
  const relations: Rel[] = [], relById = new Map<string, Rel>();
  for (const node of collect("relationships", "relationship")) {
    const rawType = oefAttr(node, "type") ?? "", srcId = oefAttr(node, "source"), tgtId = oefAttr(node, "target"), src = srcId === undefined ? undefined : elById.get(srcId), tgt = tgtId === undefined ? undefined : elById.get(tgtId);
    if (src === undefined) diagnostics.push(unresolved("relationship/@source", [...elById.values()].map((e) => e.key), "relationship source")); if (tgt === undefined) diagnostics.push(unresolved("relationship/@target", [...elById.values()].map((e) => e.key), "relationship target"));
    const refs = oefRelationshipRefs(rawType, src?.refs ?? [], tgt?.refs ?? [], rankOf(JSON.stringify(["relationship", oefPivotTypeName(rawType), src?.key ?? "", tgt?.key ?? ""]))), key = pivotKeyOf("relationship", refs), relNames = namesOf(node, `relation/${encSeg(key)}`, diagnostics); names.push(...relNames);
    const rel: Rel = { ...(oefAttr(node, "identifier") === undefined ? {} : { id: oefAttr(node, "identifier") }), rawType, refs, key, ...(relNames[0] === undefined ? {} : { name: relNames[0].text }), ...(oefAttr(node, "accessType") === undefined ? {} : { accessType: oefAttr(node, "accessType") }), src: src?.key ?? "", tgt: tgt?.key ?? "", facts: { descriptions: descriptionFactsOf(node, key, counters), properties: stripOefCarrierProperties(propertyFactsOf(node, definitions, key, counters, diagnostics)) } };
    relations.push(rel); if (rel.id !== undefined && !relById.has(rel.id)) relById.set(rel.id, rel); // source order is the rank order
  }
  const styles: OefStyleFact[] = [], placements: OefViewPlacements[] = [], diagrams: Dia[] = []; let boundsSeen = 0, bendSeen = 0, styleSeen = 0;
  for (const node of collect("diagrams", "diagram")) {
    const viewpoint = oefAttr(node, "viewpoint"), refs = oefDiagramRefs(viewpoint, rankOf(JSON.stringify(["diagram", viewpoint ?? ""]))), key = pivotKeyOf("diagram", refs), diaNames = namesOf(node, `view/${encSeg(key)}`, diagnostics); names.push(...diaNames);
    const dia: Dia = { ...(oefAttr(node, "identifier") === undefined ? {} : { id: oefAttr(node, "identifier") }), refs, key, ...(viewpoint === undefined ? {} : { viewpoint }), ...(diaNames[0] === undefined ? {} : { name: diaNames[0].text }), facts: { descriptions: descriptionFactsOf(node, key, counters), properties: stripOefCarrierProperties(propertyFactsOf(node, definitions, key, counters, diagnostics)) }, nodes: [], conns: [] };
    const boxes: Record<string, readonly [number, number, number, number]> = {}, routes: Record<string, readonly (readonly [number, number])[]> = {}, ndById = new Map<string, Nd>(), ndRanks = new Map<string, number>(), cnRanks = new Map<string, number>();
    const walkNodes = (host: XmlElement, parentKey: string | undefined): void => { for (const child of host.children) {
        if (typeof child === "string" || child.namespaceURI !== OEF_NAMESPACE) continue;
        if (parentKey !== undefined && (local(child.name) === "documentation" || local(child.name) === "properties")) { diagnostics.push(subjectUnresolved(`diagram.node.${local(child.name)}`)); continue; }
        if (local(child.name) !== "node") continue;
        const refId = oefAttr(child, "elementRef"), el = refId === undefined ? undefined : elById.get(refId);
        if (el === undefined) diagnostics.push(unresolved("diagram.node/@elementRef", [...elById.values()].map((e) => e.key), "node element reference"));
        const group = JSON.stringify(el?.refs ?? []), n = ndRanks.get(group) ?? 0; ndRanks.set(group, n + 1); const nRefs = oefNodeRefs(refs, el?.refs ?? [], n), nKey = pivotKeyOf("node", nRefs), bounds = oefChildren(child, "bounds"); boundsSeen += bounds.length;
        if (bounds.length > 1) diagnostics.push(invalid("diagram.node.bounds", "a node occurrence carries one bounds")); if (bounds[0]) boxes[nKey] = Object.freeze([numOf(bounds[0], "x", "diagram.node.bounds", diagnostics), numOf(bounds[0], "y", "diagram.node.bounds", diagnostics), numOf(bounds[0], "width", "diagram.node.bounds", diagnostics), numOf(bounds[0], "height", "diagram.node.bounds", diagnostics)] as const);
        const styleNodes = oefChildren(child, "style");
        for (const st of styleNodes) { const fill = oefAttr(st, "fillColor"); if (fill !== undefined) { styleSeen += 1; styles.push(Object.freeze({ view: key, occurrence: nKey, fillColor: fill })); } } if (styleNodes.length > 1) diagnostics.push(invalid("diagram.node.style", "a node occurrence carries one style"));
        if (oefChildren(child, "bendpoint").length > 0) diagnostics.push(invalid("diagram.node.bendpoint", "bendpoints belong to a connection occurrence"));
        const nd: Nd = { ...(oefAttr(child, "identifier") === undefined ? {} : { id: oefAttr(child, "identifier") }), refs: nRefs, key: nKey, entity: el?.key ?? "", ...(parentKey === undefined ? {} : { parent: parentKey }) };
        dia.nodes.push(nd); if (nd.id !== undefined && !ndById.has(nd.id)) ndById.set(nd.id, nd); walkNodes(child, nKey);
      }
    };
    walkNodes(node, undefined);
    for (const child of oefChildren(node, "connection")) {
      for (const stray of ["documentation", "properties", "bounds"] as const) if (oefChildren(child, stray).length > 0) diagnostics.push(stray === "bounds" ? invalid("diagram.connection.bounds", "a connection occurrence carries bendpoints, not a bounds box") : subjectUnresolved(`diagram.connection.${stray}`));
      const relId = oefAttr(child, "relationshipRef"), rel = relId === undefined ? undefined : relById.get(relId);
      if (rel === undefined) diagnostics.push(unresolved("diagram.connection/@relationshipRef", [...relById.values()].map((r) => r.key), "connection relationship reference"));
      const srcId = oefAttr(child, "source"), tgtId = oefAttr(child, "target"), src = srcId === undefined ? undefined : ndById.get(srcId), tgt = tgtId === undefined ? undefined : ndById.get(tgtId);
      if (src === undefined) diagnostics.push(unresolved("diagram.connection/@source", [...ndById.values()].map((x) => x.key), "connection source occurrence")); if (tgt === undefined) diagnostics.push(unresolved("diagram.connection/@target", [...ndById.values()].map((x) => x.key), "connection target occurrence"));
      const group = JSON.stringify([rel?.refs ?? [], src?.refs ?? [], tgt?.refs ?? []]), n = cnRanks.get(group) ?? 0; cnRanks.set(group, n + 1); const cRefs = oefConnectionRefs(refs, rel?.refs ?? [], src?.refs ?? [], tgt?.refs ?? [], n), cKey = pivotKeyOf("connection", cRefs), bends = oefChildren(child, "bendpoint"); bendSeen += bends.length;
      const route = bends.map((b) => Object.freeze([numOf(b, "x", "diagram.connection.bendpoint", diagnostics), numOf(b, "y", "diagram.connection.bendpoint", diagnostics)] as const)); if (route.length > 0) routes[cKey] = route;
      for (const st of oefChildren(child, "style")) { const fill = oefAttr(st, "fillColor"); if (fill !== undefined) { styleSeen += 1; styles.push(Object.freeze({ view: key, occurrence: cKey, fillColor: fill })); } } dia.conns.push({ ...(oefAttr(child, "identifier") === undefined ? {} : { id: oefAttr(child, "identifier") }), refs: cRefs, key: cKey, relation: rel?.key ?? "", src: src?.key ?? "", tgt: tgt?.key ?? "", route });
    }
    if (Object.keys(boxes).length > 0 || Object.keys(routes).length > 0) placements.push(Object.freeze({ view: key, boxes: Object.freeze(boxes), routes: Object.freeze(routes) })); diagrams.push(dia);
  }
  const obsCount = (entry: string): number => observed.filter((o) => o.entry === entry).length, nodeTotal = diagrams.reduce((a, d) => a + d.nodes.length, 0), connTotal = diagrams.reduce((a, d) => a + d.conns.length, 0);
  const propertyDefinitions = Object.freeze([...definitions.values()]);
  const guards: readonly (readonly [string, number, number])[] = [["element", elements.length, obsCount("oef-element")], ["relationship", relations.length, obsCount("oef-relationship")], ["diagram", diagrams.length, obsCount("oef-diagram")], ["node", nodeTotal, obsCount("oef-node")], ["connection", connTotal, obsCount("oef-connection")], ["bounds", boundsSeen, obsCount("oef-bounds")], ["bendpoint", bendSeen, obsCount("oef-bendpoint")], ["style-fill", styleSeen, obsCount("oef-style-fill")], ["propertyDefinition", propertyDefinitions.length, obsCount("oef-property-definition")]];
  for (const [what, got, want] of guards) if (got !== want) diagnostics.push(invalid("model", `projection would drop admitted ${what} facts: read ${got} of ${want}`));
  const allFacts = [...elements.map((e) => e.facts), ...relations.map((r) => r.facts), ...diagrams.map((d) => d.facts)], factCount = (pick: (f: Facts) => number): number => allFacts.reduce((a, f) => a + pick(f), 0), version = oefAttr(root, "version");
  if (factCount((f) => f.descriptions.length) !== obsCount("oef-documentation")) diagnostics.push(invalid("model", "projection would drop admitted documentation facts")); if (factCount((f) => f.properties.length) !== observed.filter((o) => o.seq !== undefined && o.entry !== "oef-documentation").length) diagnostics.push(invalid("model", "projection would drop admitted property facts"));
  const langSeen = names.filter((n) => n.lang !== undefined).length + propertyDefinitions.filter((d) => d.lang !== undefined).length + factCount((f) => f.descriptions.filter((d) => d.lang !== undefined).length + f.properties.filter((p) => p.lang !== undefined).length);
  if (langSeen < obsCount("oef-lang")) diagnostics.push(invalid("model", `projection would drop admitted lang facts: read ${langSeen} of ${obsCount("oef-lang")}`));
  const report: OefFactReport = Object.freeze({ ...(modelNames[0] === undefined ? {} : { modelName: modelNames[0].text }), ...(version === undefined ? {} : { modelVersion: version }), elements: elements.length, relationships: relations.length, views: diagrams.length, nodes: nodeTotal, connections: connTotal, descriptions: factCount((f) => f.descriptions.length), properties: factCount((f) => f.properties.length), definitions: propertyDefinitions.length, boxes: boundsSeen, bendpoints: bendSeen, styles: styles.length, extensions: admitted.extensions.extensions.length, dropped: Object.freeze([]) });
  return Object.freeze({ diagnostics, modelKey, ...(oefAttr(root, "identifier") === undefined ? {} : { modelId: oefAttr(root, "identifier") }), ...(version === undefined ? {} : { modelVersion: version }), elements, relations, diagrams, placements: Object.freeze(placements), styles: Object.freeze(styles), propertyDefinitions, names: Object.freeze(names), report });
}
function classifyParsed(parsed: Parsed, extensionCount: number, options: OefProjectOptions): OefClassificationResult {
  const rank = options.rank ?? 0; if (!Number.isInteger(rank) || rank < 0) return refuse([invalid("rank", "rank is an integer from 0")]);
  if (rank > 0 && options.state === undefined) return refuse([{ kind: "refused", code: "graph-codec-out-of-scope", path: "rank", message: "a rank above 0 needs state to carry its bindings and baseline; without state the request is outside both fidelity classes" }]);
  const tool = options.tool ?? "oef", extender = options.extender ?? "model", presented: SparxIdentifier[] = [];
  const present = (id: string | undefined, refs: readonly string[], key: string): void => { if (id !== undefined) presented.push({ ref: { dialect: DIALECT, tool, extender, sourceId: id }, part: "model", pivotKey: key, derivedFrom: refs }); };
  present(parsed.modelId, oefModelRefs(), parsed.modelKey); for (const e of parsed.elements) present(e.id, e.refs, e.key); for (const r of parsed.relations) present(r.id, r.refs, r.key);
  for (const d of parsed.diagrams) { present(d.id, d.refs, d.key); for (const n of d.nodes) present(n.id, n.refs, n.key); for (const c of d.conns) present(c.id, c.refs, c.key); }
  const resolved = resolveSparxIds({ expect: options.expect ?? { codec: "oef", version: "0.1.0" }, ...(options.state === undefined ? {} : { prior: options.state }), presented });
  if (resolved.status === "refused") { const pairs = [...presented].sort((a, b) => b.ref.sourceId.length - a.ref.sourceId.length); return { status: "refused", diagnostics: resolved.diagnostics.map((d) => { let message = d.message; for (const p of pairs) message = message.split(p.ref.sourceId).join(p.pivotKey); return { ...d, message }; }) }; }
  const fidelity = rank === 0 && resolved.created === 0 && resolved.reused === 0 && extensionCount === 0 ? "full" : "partial"; return Object.freeze({ status: "ok" as const, fidelity, state: resolved.state, bindings: Object.freeze({ created: resolved.created, reused: resolved.reused, derived: resolved.derived }) });
}
function admittedAndParsed(bytes: Uint8Array, options: OefProjectOptions): { readonly admitted: Extract<OefAdmission, { status: "ok" }>; readonly parsed: Parsed } | OefRefused {
  const admitted = admitOef(bytes, { strict: options.strict }); if (admitted.status === "refused") return admitted;
  const parsed = parseOef(bytes, admitted); if ("status" in parsed) return parsed;
  return parsed.diagnostics.length > 0 ? refuse(parsed.diagnostics) : { admitted, parsed };
}
interface MNode { occurrence: string; entity: string; parent?: string; nestedBy?: string }
function buildProjection(bytes: Uint8Array, options: OefProjectOptions): OefProjectionResult {
  const got = admittedAndParsed(bytes, options); if ("status" in got) return got;
  const { admitted, parsed } = got, classified = classifyParsed(parsed, admitted.extensions.extensions.length, options);
  if (classified.status === "refused") return classified; const fingerprint = digestOfPreimage(Array.from(bytes));
  const elements: PivotElement[] = parsed.elements.map((e) => ({ entity: e.key, profile: PROFILE, type: oefPivotTypeName(e.rawType), name: e.name, attributes: Object.freeze({}), parts: [] }));
  const relations: PivotRelation[] = parsed.relations.map((r) => ({ relation: r.key, profile: PROFILE, type: oefPivotTypeName(r.rawType), ...(r.name === undefined ? {} : { name: r.name }), attributes: Object.freeze(r.accessType === undefined ? {} : { accessType: r.accessType }), ends: [{ role: "source", entity: r.src }, { role: "target", entity: r.tgt }] }));
  const views: { view: string; name: string; kind: string; nodes: MNode[]; edges: PivotViewEdge[] }[] = parsed.diagrams.map((d) => ({ view: d.key, name: d.name ?? d.key, kind: d.viewpoint ?? "archimate", nodes: d.nodes.map((n) => ({ occurrence: n.key, entity: n.entity, ...(n.parent === undefined ? {} : { parent: n.parent }) })), edges: d.conns.map((c): PivotViewEdge => ({ occurrence: c.key, relation: c.relation, ends: [{ role: "source", occurrence: c.src }, { role: "target", occurrence: c.tgt }] })) }));
  const source = { entry: fingerprint, fingerprint, documentId: parsed.modelKey, revision: parsed.modelVersion ?? "0", references: [] as never[] }, candidate: PivotDocument = { format: PIVOT_FORMAT_0_2_0, source, profiles: [{ id: PROFILE, pin: PROFILE }], elements, relations, views: views as PivotView[], digests: { document: fingerprint, projection: {} } }, nestDiags: CodecDiagnostic[] = [];
  for (const view of views) {
    const parents = new Map(view.nodes.filter((n) => n.parent !== undefined).map((n) => [n.occurrence, n.parent!] as const)), reported = new Set<string>();
    for (const start of parents.keys()) { const chain: string[] = [], at = new Map<string, number>(); let cur: string | undefined = start; while (cur !== undefined && parents.has(cur)) { if (at.has(cur)) { const cycle = chain.slice(at.get(cur)); for (const m of cycle) if (!reported.has(m)) { reported.add(m); nestDiags.push({ kind: "refused", code: "codec-nesting-invalid-tree", path: `views[${view.view}].nodes[${m}].parent`, message: `parent forest contains a cycle through ${cycle.join(" to ")}` }); } break; } at.set(cur, chain.length); chain.push(cur); cur = parents.get(cur); } }
    for (const node of view.nodes) {
      if (node.parent === undefined) continue; const parentNode = view.nodes.find((n) => n.occurrence === node.parent)!, results = NESTING_ELIGIBLE_TYPES.map((t) => resolveNestingRelation(candidate, parentNode.entity, node.entity, t)), oks = results.filter((r) => r.status === "ok"), path = `views[${view.view}].nodes[${node.occurrence}].nestedBy`;
      const ambig = results.find((r) => r.status === "refused" && r.diagnostics[0]?.code === "codec-nesting-ambiguous-relation");
      if (ambig && ambig.status === "refused") nestDiags.push({ ...ambig.diagnostics[0]!, path });
      else if (oks.length === 1) node.nestedBy = (oks[0] as { relation: string }).relation;
      else if (oks.length > 1) nestDiags.push({ kind: "refused", code: "codec-nesting-ambiguous-relation", path, message: `multiple eligible nesting relations join ${parentNode.entity} to ${node.entity}; select one explicitly` });
      else { const bad = results.find((r) => r.status === "refused" && r.diagnostics[0]?.code === "codec-nesting-invalid-relation") ?? results[0]!; const diag = bad.status === "refused" ? bad.diagnostics[0]! : invalid(path, "no eligible nesting relation"); nestDiags.push({ ...diag, path }); }
    }
  }
  if (nestDiags.length > 0) return refuse(nestDiags);
  const finalViews: PivotView[] = views.map((v) => ({ view: v.view, name: v.name, kind: v.kind, nodes: v.nodes as PivotViewNode[], edges: v.edges })), base: PivotDocument = { ...candidate, views: finalViews, digests: { document: fingerprint, projection: Object.fromEntries(finalViews.map((v) => [v.view, digestOfPreimage(v)])) } };
  const candidates = [...parsed.elements.flatMap((e) => metadataCandidates(`entity/${encSeg(e.key)}`, "entity", e.facts, fingerprint)), ...parsed.relations.flatMap((r) => metadataCandidates(`relation/${encSeg(r.key)}`, "relation", r.facts, fingerprint)), ...parsed.diagrams.flatMap((d) => metadataCandidates(`view/${encSeg(d.key)}`, "view", d.facts, fingerprint))];
  let pivot = base, diagnostics: readonly CodecDiagnostic[] = [];
  if (candidates.length > 0) { const projected = projectMetadata(base, candidates, options.registry ?? [], {}); if (projected.status === "refused") return projected; pivot = projected.pivot; diagnostics = projected.diagnostics; }
  const validated = validatePivotDocument(pivot); if (validated.status === "refused") return validated; const outBytes = tryCanonicalBytes(validated.pivot); if (outBytes === null) return refuse([invalid("", "the projection is not RFC 8785 JSON")]);
  return Object.freeze({ status: "ok" as const, pivot: validated.pivot, bytes: outBytes, fidelity: classified.fidelity, state: classified.state, bindings: classified.bindings, diagnostics, extensions: admitted.extensions, placements: parsed.placements, styles: parsed.styles, propertyDefinitions: parsed.propertyDefinitions, names: parsed.names, report: parsed.report });
}
/** Classifies a request as full, partial, or refused using the shared
 * projection eligibility checks. Writes no codec output and invokes no export. */
export function classifyOef(bytes: Uint8Array, options: OefProjectOptions = {}): OefClassificationResult {
  try { const built = buildProjection(bytes, options); return built.status === "refused" ? built : Object.freeze({ status: "ok" as const, fidelity: built.fidelity, state: built.state, bindings: built.bindings }); }
  catch { return refuse([invalid("", "the exchange file could not be read")]); }
}
/** Projects an admitted exchange file to a validated pivot (format 0.2.0),
 * classifying it on the way. Extension payloads stay hash-pinned in the
 * holder admission sealed; their identifier substitution before pinning is
 * the A-SH3/MH2 duty exercised at export (O4), not a projection step. */
export function projectOef(bytes: Uint8Array, options: OefProjectOptions = {}): OefProjectionResult {
  try { return buildProjection(bytes, options); } catch { return refuse([invalid("", "the exchange file could not be projected")]); }
}
