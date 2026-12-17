// engram.sparx-bridge/0.1 — OEF export and round-trip acceptance (lot O4).
// Design: PLAN-sparx-codec-lots-wonder.r2 section O4 and section 3.1, errata
// E1/E2, the metadata rows of NOTE-metadata-hover-r2 section 5 and
// ERRATUM-metadata-hover-r3 E2/E3, ERRATUM-notes-r3 row O4. The pivot is
// written back through the shared XML writer with deterministic bytes.
// Identifiers come from the sealed bindings or, for a subject whose pivot
// key recomputes from its refs, from the derived value itself; a manually
// keyed subject with neither refuses codec-binding-missing. Extension
// payloads are re-emitted from the hash-pinned document holder (a tampered
// holder refuses codec-extension-tamper), never from state. The exported
// bytes are re-admitted against the closed inventory — the weaker internal
// check, always recorded as such — and validated against mounted schemas:
// a synthetic schema set earns only the explicitly separate
// passed-synthetic state, while the actual passed state requires the pinned
// schema set and an independent validation record; without them the
// acceptance stays draft, never a borrowed pass. Fidelity
// follows the O3 classification: rank and bound identifiers and carried
// extensions report partial, the stateless derived subset reports full.
// Preserve the source diagram vocabulary, including the OEF views wrapper.
import { tryCanonicalBytes } from "../../ontology-guardian/canonical.js";
import { validatePivotDocument } from "../contract.js"; import type { PivotDocument } from "../contract-fields.js"; import type { PivotMetadataEntry } from "../metadata-fields.js";
import { invalid } from "../check-internal.js"; import type { CodecDiagnostic, CodecState } from "../port.js";
import { deriveSourceId, resolveSparxIds } from "../sparx-ids.js"; import type { SparxDuplicate, SparxIdentifier } from "../sparx-ids-dup.js";
import { openSparxState } from "../sparx-state.js"; import type { StateExpect } from "../state.js";
import { openDocumentExtensions } from "../sparx-ext.js"; import type { DocumentExtensionHolder, SparxExtDiagnostic } from "../sparx-ext.js";
import { PLACEMENT_TRANSFORM_NAMESPACE } from "../placement-transform.js"; import { readXml, type XmlElement } from "../xml-read.js";
import { writeXml } from "../xml-write.js"; import { admitOef } from "./oef-admit.js";
import { OEF_NAMESPACE } from "./oef-detect.js"; import { projectOef, type OefModelFacts, type OefProjectionResult, type OefStyleFact, type OefViewPlacements } from "./oef-map.js";
import { oefCarrierBytes, planOefCarrier, withOefCarrierElement, withOefCarrierTags } from "../sparx-carrier-oef.js";
import { oefDiagramRefs, oefElementRefs, oefModelRefs, oefPivotKeyOf, oefPivotTypeName, oefRelationshipRefs, type OefDefinition, type OefNameFact } from "./oef-props.js"; import { OEF_ELEMENT_TYPES, OEF_RELATIONSHIP_TYPES } from "./oef-types.js";
import { buildDiagrams, modelNotes, organizationTree, nameElement, subjectChildren, xAttr, xEl, XSI_NS, type OefWriteViewsContext, type XEl } from "./oef-write-views.js"; import { validateOefAgainstSchemas, type OefSchemaMount, type OefSchemaValidation } from "./oef-write-schema.js";
export interface OefWriteOptions { readonly state?: CodecState; readonly expect?: StateExpect; readonly rank?: number; readonly tool?: string; readonly extender?: string; readonly strict?: boolean;
readonly model?: OefModelFacts; readonly schemaMount?: OefSchemaMount; readonly extensions?: DocumentExtensionHolder; readonly placements?: readonly OefViewPlacements[]; readonly styles?: readonly OefStyleFact[]; readonly propertyDefinitions?: readonly OefDefinition[]; readonly names?: readonly OefNameFact[]; readonly modelVersion?: string; readonly carrier?: boolean;
} export type OefWriteDiagnostic = CodecDiagnostic | SparxDuplicate | SparxExtDiagnostic;
export type OefWriteResult = | { readonly status: "ok"; readonly bytes: Uint8Array; readonly fidelity: "full" | "partial"; readonly state: CodecState; readonly bindings: { readonly created: number; readonly reused: number; readonly derived: number }; readonly inventoryCheck: { readonly status: "passed"; readonly seen: number }; readonly schemaValidation: OefSchemaValidation }
| { readonly status: "refused"; readonly diagnostics: readonly OefWriteDiagnostic[] }; const DIALECT = "exchange-3.1" as const, XMLNS_NS = "http://www.w3.org/2000/xmlns/";
const encSeg = (id: string): string => id.replaceAll("%", "%25").replaceAll("/", "%2F"); const refusedWrite = (diagnostics: readonly OefWriteDiagnostic[]): OefWriteResult => ({ status: "refused", diagnostics: [...diagnostics].sort((a, b) => (a.path ?? "") < (b.path ?? "") ? -1 : (a.path ?? "") > (b.path ?? "") ? 1 : a.code < b.code ? -1 : a.code > b.code ? 1 : a.message < b.message ? -1 : a.message > b.message ? 1 : 0) });
const ELEMENT_TYPE = new Map(OEF_ELEMENT_TYPES.map((pascal) => [oefPivotTypeName(pascal), pascal] as const)); const RELATIONSHIP_TYPE = new Map(OEF_RELATIONSHIP_TYPES.map((pascal) => [oefPivotTypeName(pascal), pascal] as const));
function quadrupleOf(key: string): { tool: string; extender: string; sourceId: string } | undefined { if (!key.startsWith("b1")) return undefined;
const parts: string[] = []; let rest = key.slice(2); while (parts.length < 4) { const cut = rest.indexOf(":"); if (cut < 1) return undefined; const w = Number(rest.slice(0, cut)); if (!Number.isInteger(w) || String(w) !== rest.slice(0, cut)) return undefined; parts.push(rest.slice(cut + 1, cut + 1 + w)); rest = rest.slice(cut + 1 + w); }
if (rest !== "" || parts[0] !== DIALECT) return undefined; return { tool: parts[1]!, extender: parts[2]!, sourceId: parts[3]! };
}
// Explicitly registered reference attributes (namespace-qualified): the
// unqualified and OEF-qualified inventory references, plus a namespaced
// extension owner. A *ref suffix alone registers nothing: ext:href and
// ext:pref stay literal, never restored.
const REF_LOCALS = new Set(["id", "identifier", "source", "target", "owner", "elementRef", "relationshipRef", "propertyDefinitionRef"]);
const isRefAttr = (a: { readonly name: string; readonly namespaceURI: string | null }): boolean => { const l = a.name.slice(a.name.indexOf(":") + 1); return REF_LOCALS.has(l) && (a.namespaceURI === null || a.namespaceURI === OEF_NAMESPACE || l === "owner"); };
function restoreRefs(node: XmlElement, restore: ReadonlyMap<string, string>): XEl { return { name: node.name, namespaceURI: node.namespaceURI, attributes: node.attributes.map((a) => isRefAttr(a) && restore.has(a.value) ? { ...a, value: restore.get(a.value)! } : a), children: node.children.map((c) => typeof c === "string" ? c : restoreRefs(c, restore)) }; }
function writeInner(pivot: PivotDocument, options: OefWriteOptions): OefWriteResult { const rank = options.rank ?? 0;
if (!Number.isInteger(rank) || rank < 0) return refusedWrite([invalid("rank", "rank is an integer from 0")]); if (rank > 0 && options.state === undefined) return refusedWrite([{ kind: "refused", code: "graph-codec-out-of-scope", path: "rank", message: "a rank above 0 needs state to carry its bindings and baseline; without state the request is outside both fidelity classes" }]);
const validated = validatePivotDocument(pivot); if (validated.status === "refused") return refusedWrite(validated.diagnostics);
const doc = validated.pivot, expect = options.expect ?? { codec: "oef", version: "0.1.0" }, tool = options.tool ?? "oef", extender = options.extender ?? "model"; const diagnostics: OefWriteDiagnostic[] = [];
const planned = options.carrier === true ? planOefCarrier({ elements: doc.elements, relations: doc.relations, ...(doc.metadata === undefined ? {} : { metadata: doc.metadata }) }) : undefined, carrier = planned?.status === "ok" ? planned.plan : undefined;
if (planned !== undefined && planned.status !== "ok") diagnostics.push(...planned.diagnostics);
for (const el of doc.elements) { if (el.profile !== "archimate@2") diagnostics.push(invalid(`elements[${el.entity}].profile`, "only the archimate@2 profile is written to OEF"));
if (!ELEMENT_TYPE.has(el.type)) diagnostics.push(invalid(`elements[${el.entity}].type`, `element type ${el.type} is outside the closed OEF vocabulary`)); if (el.owner !== undefined || el.parts.length > 0) diagnostics.push(invalid(`elements[${el.entity}]`, "owners and parts have no OEF construct and are refused, never dropped"));
} for (const rel of doc.relations) {
if (rel.profile !== "archimate@2") diagnostics.push(invalid(`relations[${rel.relation}].profile`, "only the archimate@2 profile is written to OEF")); if (!RELATIONSHIP_TYPE.has(rel.type)) diagnostics.push(invalid(`relations[${rel.relation}].type`, `relationship type ${rel.type} is outside the closed OEF vocabulary`));
if (rel.owner !== undefined || rel.ends.some((e) => e.part !== undefined || e.multiplicity !== undefined || e.roleName !== undefined)) diagnostics.push(invalid(`relations[${rel.relation}]`, "owners, parts, multiplicities and role names have no OEF construct and are refused, never dropped")); const access = rel.attributes.accessType;
if (access !== undefined && typeof access !== "string") diagnostics.push(invalid(`relations[${rel.relation}].attributes.accessType`, "accessType is a string")); else if (access !== undefined && rel.type !== "access") diagnostics.push(invalid(`relations[${rel.relation}].attributes.accessType`, "accessType is admitted only on an access relationship"));
} if (diagnostics.length > 0) return refusedWrite(diagnostics);
const elementRefs = new Map<string, readonly string[]>(), elemRanks = new Map<string, number>(); for (const el of doc.elements) { const n = elemRanks.get(el.type) ?? 0; elemRanks.set(el.type, n + 1); elementRefs.set(el.entity, oefElementRefs(el.type, n)); }
const entityOf = new Map(doc.elements.map((e) => [e.entity, e] as const)), relationRefs = new Map<string, readonly string[]>(), relRanks = new Map<string, number>(); for (const rel of doc.relations) {
const group = JSON.stringify([rel.type, rel.ends[0]!.entity, rel.ends[1]!.entity]), n = relRanks.get(group) ?? 0; relRanks.set(group, n + 1); relationRefs.set(rel.relation, oefRelationshipRefs(rel.type, elementRefs.get(rel.ends[0]!.entity) ?? [], elementRefs.get(rel.ends[1]!.entity) ?? [], n));
} const diagramRefs = new Map<string, readonly string[]>(), omitViewpoint = new Set<string>(), diaRanks = new Map<string, number>();
for (const view of doc.views) { const candidates = view.kind === "archimate" ? ["archimate", ""] : [view.kind];
let chosen: readonly string[] | undefined; for (const cand of candidates) {
const n = diaRanks.get(cand) ?? 0, refs = oefDiagramRefs(cand === "" ? undefined : cand, n); if (oefPivotKeyOf("diagram", refs) === view.view) { chosen = refs; diaRanks.set(cand, n + 1); if (cand === "") omitViewpoint.add(view.view); break; }
} if (chosen === undefined) { const n = diaRanks.get(view.kind) ?? 0; diaRanks.set(view.kind, n + 1); chosen = oefDiagramRefs(view.kind === "archimate" ? undefined : view.kind, n); if (view.kind === "archimate") omitViewpoint.add(view.view); }
diagramRefs.set(view.view, chosen); }
const reverse = new Map<string, Map<string, string>>(), restore = new Map<string, string>(); if (options.state !== undefined) {
const opened = openSparxState(options.state, expect); if (opened.status !== "ok") return refusedWrite(opened.diagnostics);
for (const [key, pivotKey] of Object.entries(opened.body.recordBindings)) { const quad = quadrupleOf(key);
if (quad === undefined) continue; const group = `${quad.tool}\u0000${quad.extender}`;
if (!reverse.has(pivotKey)) reverse.set(pivotKey, new Map()); if (!reverse.get(pivotKey)!.has(group)) reverse.get(pivotKey)!.set(group, quad.sourceId);
if (restore.has(pivotKey) && restore.get(pivotKey) !== quad.sourceId) restore.delete(pivotKey); else if (!restore.has(pivotKey)) restore.set(pivotKey, quad.sourceId);
else if ([...reverse.get(pivotKey)!.values()].some((v) => v !== quad.sourceId)) restore.delete(pivotKey); }
} const presented: SparxIdentifier[] = [], memo = new Map<string, string>(), groupKey = `${tool}\u0000${extender}`;
const resolveId = (kind: string, pivotKey: string, refs: readonly string[]): string | undefined => { const hit = memo.get(pivotKey);
if (hit !== undefined) return hit; const bound = reverse.get(pivotKey)?.get(groupKey);
const id = bound ?? (oefPivotKeyOf(kind, refs) === pivotKey ? deriveSourceId(DIALECT, refs) : undefined); if (id === undefined || id === "") { diagnostics.push({ kind: "unverified", code: "codec-binding-missing", path: `${kind}[${pivotKey}]`, message: `no binding and the identifier is not the derived value of its refs for ${pivotKey}` }); return undefined; }
memo.set(pivotKey, id); presented.push({ ref: { dialect: DIALECT, tool, extender, sourceId: id }, part: "model", pivotKey, derivedFrom: refs });
return id; };
const metadata = new Map<string, PivotMetadataEntry>(); for (const m of doc.metadata ?? []) if (!metadata.has(m.subject)) metadata.set(m.subject, m);
const names = new Map<string, OefNameFact>(); for (const f of options.names ?? []) if (!names.has(f.subject)) names.set(f.subject, f);
const placements = new Map<string, OefViewPlacements>(); for (const p of options.placements ?? []) { if (placements.has(p.view)) diagnostics.push(invalid(`placements[${p.view}]`, "duplicate placement sidecars for one view: two entries name the same view")); else placements.set(p.view, p); }
const styles = new Map<string, OefStyleFact>(); for (const s of options.styles ?? []) { const k = `${s.view}\u0000${s.occurrence}`; if (styles.has(k) && tryCanonicalBytes(styles.get(k)) !== tryCanonicalBytes(s)) diagnostics.push(invalid(`styles[${s.view}][${s.occurrence}]`, "duplicate style facts for one occurrence disagree")); else if (!styles.has(k)) styles.set(k, s); }
const ctx: OefWriteViewsContext = { views: options.model?.views === true, pivot: doc, diagnostics, resolveId, elementRefs, relationRefs, diagramRefs, omitViewpoint, metadata, names, placements, styles, ...(options.extensions === undefined ? {} : { extensions: options.extensions }), ...(options.strict === true ? { strict: true } : {}) }; const promoted = (attributes: Readonly<Record<string, unknown>>, skip: ReadonlySet<string>, subject: string): XEl[] => {
const out: XEl[] = []; for (const key of Object.keys(attributes).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
if (skip.has(key)) continue; const v = attributes[key];
if (typeof v === "string") out.push(xEl("property", [xAttr("key", key), xAttr("value", v)])); else if (typeof v === "number" || typeof v === "boolean") out.push(xEl("property", [xAttr("key", key), xAttr("value", String(v))]));
else diagnostics.push(invalid(`metadata{${subject}}.attributes.${key}`, "a promoted attribute value is a string, number or boolean to be written as a property")); }
return out; };
const attributeDescription = (attributes: Readonly<Record<string, unknown>>, subject: string): string | undefined => { if (attributes.description === undefined || metadata.get(subject)?.fields.description !== undefined) return undefined;
if (typeof attributes.description !== "string") { diagnostics.push(invalid(`metadata{${subject}}.attributes.description`, "a scalar description attribute is a string")); return undefined; } return attributes.description;
}; const elements: XEl[] = doc.elements.map((el) => {
const subject = `entity/${encSeg(el.entity)}`, mine = subjectChildren(ctx, subject, promoted(el.attributes, new Set(["description"]), subject), attributeDescription(el.attributes, subject)); return withOefCarrierTags(carrier, el.entity, xEl("element", [xAttr("identifier", resolveId("element", el.entity, elementRefs.get(el.entity)!) ?? ""), xAttr("xsi:type", ELEMENT_TYPE.get(el.type)!, XSI_NS)], [nameElement(ctx, subject, el.name), ...mine.documentation, ...(mine.properties === undefined ? [] : [mine.properties])].filter((c): c is XEl => c !== undefined)));
}); const relationships: XEl[] = doc.relations.map((rel) => {
const subject = `relation/${encSeg(rel.relation)}`, mine = subjectChildren(ctx, subject, promoted(rel.attributes, new Set(["description", "accessType"]), subject), attributeDescription(rel.attributes, subject)); const access = rel.attributes.accessType;
return withOefCarrierTags(carrier, rel.relation, xEl("relationship", [ xAttr("identifier", resolveId("relationship", rel.relation, relationRefs.get(rel.relation)!) ?? ""), xAttr("xsi:type", RELATIONSHIP_TYPE.get(rel.type)!, XSI_NS),
xAttr("source", resolveId("element", rel.ends[0]!.entity, elementRefs.get(rel.ends[0]!.entity) ?? []) ?? ""), xAttr("target", resolveId("element", rel.ends[1]!.entity, elementRefs.get(rel.ends[1]!.entity) ?? []) ?? ""), ...(typeof access === "string" ? [xAttr("accessType", access)] : []),
], [nameElement(ctx, subject, rel.name), ...mine.documentation, ...(mine.properties === undefined ? [] : [mine.properties])].filter((c): c is XEl => c !== undefined))); });
const diagrams = buildDiagrams(ctx); const defs: OefDefinition[] = [];
if (options.propertyDefinitions !== undefined) { const seen = new Set<string>();
for (const d of options.propertyDefinitions) { if (d.identifier.trim() === "" || d.name.trim() === "" || d.type.trim() === "") diagnostics.push(invalid("propertyDefinitions", "a property definition names its identifier, name and type"));
else if (seen.has(d.identifier)) diagnostics.push(invalid(`propertyDefinitions[${d.identifier}]`, "duplicate property definition identifier")); else { seen.add(d.identifier); defs.push(d); }
} } else {
const byRef = new Map<string, OefDefinition>(); for (const t of (doc.metadata ?? []).flatMap((m) => m.fields.taggedValues ?? [])) if (t.definitionRef !== undefined && !byRef.has(t.definitionRef)) byRef.set(t.definitionRef, { identifier: t.definitionRef, name: t.key, type: t.valueKind ?? "string" });
defs.push(...[...byRef.values()].sort((a, b) => (a.identifier < b.identifier ? -1 : a.identifier > b.identifier ? 1 : 0))); }
const defIds = new Set(defs.map((d) => d.identifier)); for (const t of (doc.metadata ?? []).flatMap((m) => m.fields.taggedValues ?? [])) if (t.definitionRef !== undefined && !defIds.has(t.definitionRef)) diagnostics.push(invalid(`metadata.taggedValues.${t.definitionRef}`, "a definition-typed value names a property definition the export does not carry"));
const defEls = defs.map((d) => xEl("propertyDefinition", [xAttr("identifier", d.identifier), xAttr("type", d.type)], [xEl("name", d.lang === undefined ? [] : [xAttr("xml:lang", d.lang, "http://www.w3.org/XML/1998/namespace")], [d.name])])); const extensionEls: XEl[] = [];
let extensionCount = 0; if (options.extensions !== undefined) {
const opened = openDocumentExtensions(options.extensions); if (opened.status !== "ok") diagnostics.push(...opened.diagnostics);
else { const foreign = opened.extensions.filter((e) => e.namespace !== PLACEMENT_TRANSFORM_NAMESPACE);
extensionCount = foreign.length; for (const e of foreign) {
const read = readXml(e.bytes); if (read.status === "refused") diagnostics.push(invalid(`extensions[${e.id}]`, "a document extension payload is not readable XML"));
else extensionEls.push(restoreRefs(read.root, restore)); }
} }
if (diagnostics.length > 0) return refusedWrite(diagnostics); const modelKey = doc.source.documentId;
const facts = options.model;
const org = facts?.organizations && organizationTree(facts.organizations, memo, ctx);
const definitions = defEls.length ? [xEl("propertyDefinitions", [], defEls)] : [];
const viewElements = ctx.views ? [xEl("views", [], [xEl("diagrams", [], diagrams)])]
  : diagrams.length ? [xEl("diagrams", [], diagrams.slice(0, 1)), ...diagrams.slice(1)] : [];
const modelElements = withOefCarrierElement(carrier, elements); const version = options.modelVersion ?? doc.source.revision; const root = xEl("model", [
xAttr("xmlns", OEF_NAMESPACE, XMLNS_NS), xAttr("xmlns:xsi", XSI_NS, XMLNS_NS), xAttr("identifier", resolveId("model", modelKey, oefModelRefs()) ?? ""), ...(version === "" ? [] : [xAttr("version", version)]),
...(facts?.schemaLocation === undefined ? [] : [xAttr("xsi:schemaLocation", facts.schemaLocation, XSI_NS)]),
], [ nameElement(ctx, `model/${encSeg(modelKey)}`, undefined),
...(facts ? modelNotes(facts) : []), ...(!ctx.views && !org ? definitions : []), ...(modelElements.length > 0 ? [xEl("elements", [], modelElements)] : []),
...(relationships.length > 0 ? [xEl("relationships", [], relationships)] : []), org, ...(ctx.views || org ? definitions : []), ...viewElements,
...extensionEls, ].filter((c): c is XEl => c !== undefined));
if (diagnostics.length > 0) return refusedWrite(diagnostics); const resolved = resolveSparxIds({ expect, ...(options.state === undefined ? {} : { prior: options.state }), presented });
if (resolved.status === "refused") { const pairs = [...presented].sort((a, b) => b.ref.sourceId.length - a.ref.sourceId.length);
return refusedWrite(resolved.diagnostics.map((d) => { let message = d.message; for (const p of pairs) message = message.split(p.ref.sourceId).join(p.pivotKey); return { ...d, message }; })); }
const written = writeXml(root); if (written.status === "refused") return refusedWrite(written.diagnostics);
const carried = oefCarrierBytes({ bytes: written.bytes, ...(carrier === undefined ? {} : { plan: carrier }), project: projectOef }); if (carried.status !== "ok") return refusedWrite(carried.diagnostics); const bytes = carried.bytes;
const admitted = admitOef(bytes); if (admitted.status === "refused") return refusedWrite(admitted.diagnostics);
const schemaValidation = validateOefAgainstSchemas(bytes, options.schemaMount); if (schemaValidation.status === "failed") return refusedWrite([invalid("schemaValidation", `the exported file failed validation against the mounted schemas: ${schemaValidation.faults.join("; ")}`)]);
const used = resolved.created + resolved.reused; return Object.freeze({
status: "ok" as const, bytes, fidelity: rank === 0 && used === 0 && extensionCount === 0 ? "full" as const : "partial" as const, state: resolved.state, bindings: Object.freeze({ created: resolved.created, reused: resolved.reused, derived: resolved.derived }),
inventoryCheck: Object.freeze({ status: "passed" as const, seen: admitted.seen.length }), schemaValidation, });
} /** Writes a validated pivot back to OEF bytes. Deterministic for a given
* pivot, bindings and sidecars; refuses closed rather than writing a file * it cannot prove. */
export function writeOef(pivot: PivotDocument, options: OefWriteOptions = {}): OefWriteResult { try { return writeInner(pivot, options); } catch { return refusedWrite([invalid("", "the document could not be exported")]); }
} /** Writes the projection of an exchange file back to OEF, defaulting state,
* placements, styles, definitions, names and extensions to the projection's * own, so the round trip carries exactly what admission sealed. The O3
* classification context is preserved: a partial projection whose partiality
* no binding or extension explains was a rank above 0, so its rank is
* re-supplied instead of defaulting back to a stateless full. Never throws. */
export function writeOefProjection(projection: OefProjectionResult, options: OefWriteOptions = {}): OefWriteResult {
try {
if (projection?.status === "refused") return refusedWrite(projection.diagnostics);
if (projection?.status !== "ok") return refusedWrite([invalid("projection", "a projection result is required")]);
const inferredRank = projection.fidelity === "partial" && projection.bindings.created === 0 && projection.bindings.reused === 0 && projection.report.extensions === 0 ? 1 : 0;
return writeInner(projection.pivot, {
...options, rank: options.rank ?? inferredRank, state: options.state ?? projection.state, extensions: options.extensions ?? projection.extensions,
placements: options.placements ?? projection.placements, styles: options.styles ?? projection.styles, propertyDefinitions: options.propertyDefinitions ?? projection.propertyDefinitions, names: options.names ?? projection.names,
model: options.model ?? projection.model, modelVersion: options.modelVersion ?? projection.report.modelVersion ?? "", });
} catch { return refusedWrite([invalid("", "the projection could not be exported")]); } }
