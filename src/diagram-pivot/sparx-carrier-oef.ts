// engram.sparx-carrier/0.1 in OEF 3.1 (D1, D3, D4 rule 8, lot L5). One carrier element, reserved name
// `engram-carrier` and its `documentation` payload: extracted first at the parse stage, before any rank is
// counted, so no user key shifts and the element is never an ordinary record; emitted last in the model's
// elements, after every element record, so foreign readers meet it last; its two `engram_*` properties
// stripped from the normal projection, in strict mode included. The carrier's own element, its documentation
// and the stripped properties are also discounted from the admission observations, or oef-map's drop guards
// would report a dropped fact. D4 rule 8 keeps the carrier only when the written bytes prove it: an export that
// asked for a carrier and cannot round-trip it is refused, never silently returned without a claim. The read-side
// join that rebuilds records from the observed elements lives beside this module, in `sparx-carrier-oef-join.ts`.
import { invalid, isRecord, refuse } from "./check-internal.js"; import type { CodecDiagnostic, Refused } from "./port.js";
import { readXml, type XmlElement } from "./xml-read.js"; import { deriveSourceId } from "./sparx-ids.js"; import type { SparxBindingDialect } from "./sparx-ids-dup.js";
import { SPARX_CARRIER_NAME, sparxViewId, type SparxCarrierEnvelope } from "./sparx-carrier.js"; import { sealSparxCarrier } from "./sparx-carrier-seal.js"; import type { CarrierSemanticSubgraph } from "./carrier-projection.js";
import { frameSparxCarrier, readSparxCarrier, recognisesSparxCarrier } from "./sparx-carrier-read.js";
import { SPARX_TAG_HASH, SPARX_TAG_ID, isReservedTagName, paddedReservedNames, sparxRowHash } from "./sparx-carrier-tags.js";
import { normaliseCarrierText, normaliseSparxSubject, type SparxNormalisedSubject } from "./sparx-carrier-normalise.js";
import { occurrenceKey } from "./keys.js"; import { mismatch } from "./carrier-types.js";
import type { PivotElement, PivotRelation } from "./contract-fields.js"; import type { PivotMetadataEntry } from "./metadata-fields.js";
import { OEF_NAMESPACE } from "./oef/oef-detect.js"; import type { OefObservation } from "./oef/oef-inventory.js";
import { oefAttr, oefChildren, oefText, type OefPropertyFact } from "./oef/oef-props.js";
import { xAttr, xEl, XSI_NS, type XEl } from "./oef/oef-write-views.js"; import type { OefProjectionResult } from "./oef/oef-map.js";
import { verifyOefCarrierRecords, type OefCarrierObserved } from "./sparx-carrier-oef-join.js";
export { verifyOefCarrierRecords }; export type { OefCarrierObserved };

const DIALECT: SparxBindingDialect = "exchange-3.1", local = (name: string): string => name.slice(name.indexOf(":") + 1);
const childText = (el: XmlElement, name: string): string | undefined => { const kid = oefChildren(el, name)[0]; return kid === undefined ? undefined : oefText(kid); };
/** M2: a tag name is compared trimmed everywhere (admission, strip, discount, verify), so padding never smuggles a carrier tag. */
const reservedKey = (name: unknown): boolean => typeof name === "string" && isReservedTagName(name.trim());
const subjectOf = (kind: string, key: string): string => `${kind}/${key.replaceAll("%", "%25").replaceAll("/", "%2F")}`, labelOf = (kind: string): string => (kind === "element" ? "entity" : "relation");
const carrierIdOf = (envelope: SparxCarrierEnvelope): string => deriveSourceId(DIALECT, ["engram-carrier", envelope.envelopeDigest]);
const hashOf = (n: SparxNormalisedSubject): string | undefined => sparxRowHash({ kind: n.kind, engram_id: n.engram_id, record: n.record, ...(n.entry ? { entry: n.entry } : {}) });
function walk(el: XmlElement, fn: (el: XmlElement) => void): void { fn(el); for (const c of el.children) if (typeof c !== "string") walk(c, fn); }
const collectOf = (root: XmlElement, wrap: string, item: string): readonly XmlElement[] => [...oefChildren(root, item), ...oefChildren(root, wrap).flatMap((w) => oefChildren(w, item))];

/** D1: reserved name plus header marker on the element's documentation, never the name alone (N2). */
export interface OefCarrierExtraction { readonly status: "missing" | "ok" | "unverified"; readonly envelope?: SparxCarrierEnvelope; readonly diagnostics: readonly CodecDiagnostic[]; readonly elementNodes: ReadonlySet<XmlElement>; readonly ids: ReadonlySet<string> }
export interface OefCarrierPlan { readonly envelope: SparxCarrierEnvelope; readonly framed: string; readonly id: string; readonly tagsByRef: ReadonlyMap<string, { readonly engram_id: string; readonly engram_hash: string }> }
export interface OefCarrierReprojection extends OefCarrierObserved { readonly status: "ok"; readonly carrier?: SparxCarrierEnvelope | undefined }

/** M1/D1: the reserved name and the header marker, before counting, stereotype and metadata projection. */
export function extractOefCarrier(root: XmlElement): OefCarrierExtraction {
  try {
    const found: { node: XmlElement; id: string; text: string }[] = []; walk(root, (el) => {
      if (el.namespaceURI !== OEF_NAMESPACE || local(el.name) !== "element" || childText(el, "name") !== SPARX_CARRIER_NAME) return;
      const text = childText(el, "documentation");
      if (text !== undefined && recognisesSparxCarrier(SPARX_CARRIER_NAME, normaliseCarrierText(text))) found.push({ node: el, id: (oefAttr(el, "identifier") ?? "").trim(), text });
    });
    const elementNodes = new Set(found.map((one) => one.node)), ids = new Set(found.map((one) => one.id).filter((id) => id !== ""));
    if (found.length === 0) return { status: "missing", diagnostics: [], elementNodes, ids };
    if (found.length > 1) return { status: "unverified", diagnostics: [mismatch("carrier", "two or more recognised carrier elements")], elementNodes, ids };
    const read = readSparxCarrier(normaliseCarrierText(found[0]!.text));
    return read.status === "ok" ? { status: "ok", envelope: read.envelope, diagnostics: [], elementNodes, ids }
      : { status: "unverified", diagnostics: read.status === "unverified" ? read.diagnostics : [mismatch("carrier", "recognised carrier payload could not be read")], elementNodes, ids };
  } catch { return { status: "unverified", diagnostics: [mismatch("carrier", "carrier extraction failed")], elementNodes: new Set(), ids: new Set() }; }
}

/** m3: the constructs the carrier owns are discounted before oef-map's drop guards read the counts. */
export function discountOefObservations(observations: readonly OefObservation[], extraction: OefCarrierExtraction): readonly OefObservation[] {
  // Properties are stripped even when the carrier element was removed.
  // Discount the same reserved keys here so the drop guard still checks all user facts.
  const ids = extraction.ids;
  let carriers = ids.size;
  return observations.filter((one) => {
    if (one.subject !== undefined && ids.has(one.subject)) return false;
    if (reservedKey(one.key) || (one.entry === "oef-property-key" && reservedKey(one.text))) return false;
    if (one.entry === "oef-element" && carriers > 0) { carriers -= 1; return false; }
    return true;
  });
}

/** M2: the two carrier properties leave a subject's facts before metadata projection, strictly too. */
export function stripOefCarrierProperties(properties: readonly OefPropertyFact[]): readonly OefPropertyFact[] {
  return properties.some((one) => reservedKey(one.key)) ? properties.filter((one) => !reservedKey(one.key)) : properties;
}

/** D2/D3: seals one model's carrier, minting each row over its D4-normalised record and facet entry. */
export function planOefCarrier(input: { readonly elements: readonly PivotElement[]; readonly relations: readonly PivotRelation[]; readonly metadata?: readonly PivotMetadataEntry[] }): { readonly status: "ok"; readonly plan: OefCarrierPlan } | Refused {
  try {
    if (!isRecord(input) || !Array.isArray(input.elements) || !Array.isArray(input.relations)) return refuse([invalid("input", "carrier input carries elements and relations")]);
    const records = [...input.elements.map((record) => ({ kind: "element" as const, record, ref: record.entity })), ...input.relations.map((record) => ({ kind: "connector" as const, record, ref: record.relation }))];
    if (records.length === 0) return refuse([invalid("input", "the model carries no record for a carrier")]);
    const entries = new Map((input.metadata ?? []).map((entry) => [entry.subject, entry] as const)), viewId = sparxViewId(records.map((r) => r.ref));
    for (const r of records) { const entry = entries.get(subjectOf(labelOf(r.kind), r.ref)), named = paddedReservedNames(entry?.fields, Object.keys(r.record.attributes).filter((key) => key !== "description" && key !== "accessType"));
      if (named.length > 0) return refuse(named.map((name) => invalid(`${labelOf(r.kind)}[${r.ref}]`, `the name ${name} is reserved to the carrier, padding included`))); }
    const tagsByRef = new Map<string, { engram_id: string; engram_hash: string }>(), rows: { recordRef: string; kind: "element" | "connector"; engram_hash: string }[] = [];
    for (const r of records) {
      const minted = occurrenceKey({ viewId, recordRef: r.ref, n: 0 }); if (minted.status !== "ok") return minted;
      const entry = entries.get(subjectOf(labelOf(r.kind), r.ref));
      const normalised = normaliseSparxSubject({ kind: r.kind, engram_id: minted.key, record: r.record, ...(entry === undefined ? {} : { entry }) });
      const hash = hashOf(normalised); if (hash === undefined) return refuse([invalid("record", "the row preimage is canonical JSON")]);
      tagsByRef.set(r.ref, { engram_id: minted.key, engram_hash: hash }); rows.push({ recordRef: r.ref, kind: r.kind, engram_hash: hash });
    }
    const semantic: CarrierSemanticSubgraph = { entities: input.elements.map((e) => ({ id: e.entity, name: e.name })), relations: input.relations.map((r) => ({ id: r.relation, ...(r.name !== undefined ? { name: r.name } : {}), profile: r.profile, type: r.type, ends: [{ role: r.ends[0]!.role, entity: r.ends[0]!.entity }, { role: r.ends[1]!.role, entity: r.ends[1]!.entity }] })) };
    const sealed = sealSparxCarrier({ semanticSubgraph: semantic, rows }); if (sealed.status !== "ok") return sealed;
    return { status: "ok", plan: { envelope: sealed.envelope, framed: frameSparxCarrier(sealed.envelope), id: carrierIdOf(sealed.envelope), tagsByRef } };
  } catch { return refuse([invalid("input", "the sparx OEF carrier could not be planned")]); }
}

/** Writer hook: the two carrier properties join one record's own properties, after its own. */
export function withOefCarrierTags(plan: OefCarrierPlan | undefined, recordRef: string, el: XEl): XEl {
  const tags = plan?.tagsByRef.get(recordRef); if (tags === undefined) return el;
  const added = [xEl("property", [xAttr("key", SPARX_TAG_ID), xAttr("value", tags.engram_id)]), xEl("property", [xAttr("key", SPARX_TAG_HASH), xAttr("value", tags.engram_hash)])];
  const at = el.children.findIndex((c) => typeof c !== "string" && local(c.name) === "properties");
  return at < 0 ? { ...el, children: [...el.children, xEl("properties", [], added)] } : { ...el, children: el.children.map((c, i) => (i === at && typeof c !== "string" ? { ...c, children: [...c.children, ...added] } : c)) };
}

/** Writer hook: one carrier element, last in the model's elements, so no user key shifts. */
export function withOefCarrierElement(plan: OefCarrierPlan | undefined, elements: readonly XEl[]): readonly XEl[] {
  if (plan === undefined) return elements;
  return [...elements, xEl("element", [xAttr("identifier", plan.id), xAttr("xsi:type", "Artifact", XSI_NS)], [xEl("name", [], [SPARX_CARRIER_NAME]), xEl("documentation", [], [plan.framed])])];
}

/** D4 rule 8: the written bytes, re-projected, must read every sealed record present. */
export function makeOefCarrierReproject(project: (bytes: Uint8Array) => OefProjectionResult): (bytes: Uint8Array) => OefCarrierReprojection | Refused {
  return (bytes) => {
    const read = readXml(bytes); if (read.status === "refused") return read;
    const proj = project(bytes); if (proj.status !== "ok") return refuse([invalid("carrier", `the written bytes do not re-project: ${proj.diagnostics.map((d) => d.code).join(", ") || "no diagnostic"}`)]);
    const carrier = extractOefCarrier(read.root), keep = (node: XmlElement): boolean => !carrier.elementNodes.has(node);
    const elementNodes = collectOf(read.root, "elements", "element").filter(keep), relationNodes = collectOf(read.root, "relationships", "relationship").filter(keep);
    if (elementNodes.length !== proj.pivot.elements.length || relationNodes.length !== proj.pivot.relations.length) return refuse([invalid("carrier", "the re-projected records and their nodes are not one-to-one")]);
    return { status: "ok", elementNodes, relationNodes, elements: proj.pivot.elements, relations: proj.pivot.relations, metadata: proj.pivot.metadata ?? [], ...(carrier.envelope === undefined ? {} : { carrier: carrier.envelope }) };
  };
}

/** D4 rule 8: re-project the written bytes, require every sealed record present, or refuse. */
export function sparxOefSelfCheck(input: { readonly bytes: Uint8Array; readonly envelope: SparxCarrierEnvelope; readonly reproject: (bytes: Uint8Array) => OefCarrierReprojection | Refused }): { readonly status: "ok" } | Refused {
  try {
    const observed = input.reproject(input.bytes); if (observed.status !== "ok") return refuse(observed.diagnostics);
    const diags: CodecDiagnostic[] = [];
    if (observed.carrier === undefined) diags.push(invalid("carrier", "the re-projected bytes carry no recognised carrier"));
    else if (observed.carrier.envelopeDigest !== input.envelope.envelopeDigest) diags.push(invalid("carrier", "the re-projected carrier digest differs from the written one"));
    const verified = verifyOefCarrierRecords(input.envelope, observed); if (verified.status !== "ok") diags.push(...verified.diagnostics);
    return diags.length > 0 ? refuse(diags) : { status: "ok" };
  } catch { return refuse([invalid("carrier", "the export self-check could not run")]); }
}

/** Writer hook: the carrier is kept only when the bytes just written prove it; an asked-for carrier that
 * cannot be proven refuses the export instead of being written without a claim (D4 rule 8). */
export function oefCarrierBytes(input: { readonly bytes: Uint8Array; readonly plan?: OefCarrierPlan; readonly project: (bytes: Uint8Array) => OefProjectionResult }): { readonly status: "ok"; readonly bytes: Uint8Array } | Refused {
  if (input.plan === undefined) return { status: "ok", bytes: input.bytes };
  const check = sparxOefSelfCheck({ bytes: input.bytes, envelope: input.plan.envelope, reproject: makeOefCarrierReproject(input.project) });
  return check.status === "ok" ? { status: "ok", bytes: input.bytes } : refuse(check.diagnostics);
}
