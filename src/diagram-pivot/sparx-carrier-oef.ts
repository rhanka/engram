// engram.sparx-carrier/0.1 in OEF 3.1 (D1, D3, D4 rule 8, lot L5). One carrier element, reserved name
// `engram-carrier` and its `documentation` payload: extracted first at the parse stage, before any rank is
// counted, so no user key shifts and the element is never an ordinary record; emitted last in the model's
// elements, after every element record, so foreign readers meet it last; its two `engram_*` properties
// stripped from the normal projection, in strict mode included. The carrier's own element, its documentation
// and the stripped properties are also discounted from the admission observations, or oef-map's drop guards
// would report a dropped fact. D4 rule 8 keeps the carrier only when the written bytes prove it: a model the
// self-check cannot round-trip exports with no claim, never with a false one.
import { invalid, isRecord, refuse } from "./check-internal.js"; import type { CodecDiagnostic, Refused } from "./port.js";
import { readXml, type XmlElement } from "./xml-read.js"; import { deriveSourceId } from "./sparx-ids.js"; import type { SparxBindingDialect } from "./sparx-ids-dup.js";
import { SPARX_CARRIER_NAME, sparxViewId, type SparxCarrierEnvelope } from "./sparx-carrier.js"; import { sealSparxCarrier } from "./sparx-carrier-seal.js"; import type { CarrierSemanticSubgraph } from "./carrier-projection.js";
import { frameSparxCarrier, readSparxCarrier, recognisesSparxCarrier } from "./sparx-carrier-read.js";
import { SPARX_TAG_HASH, SPARX_TAG_ID, checkReservedTags, extractSparxTags, isReservedTagName, reservedTagsIn, sparxRowHash, type SparxCarrierTags } from "./sparx-carrier-tags.js";
import { normaliseCarrierTags, normaliseCarrierText, normaliseSparxSubject, type SparxNormalisedSubject } from "./sparx-carrier-normalise.js";
import { occurrenceKey } from "./keys.js"; import { mismatch } from "./carrier-types.js";
import type { PivotElement, PivotRelation } from "./contract-fields.js"; import type { PivotMetadataEntry } from "./metadata-fields.js";
import { OEF_NAMESPACE } from "./oef/oef-detect.js"; import type { OefObservation } from "./oef/oef-inventory.js";
import { oefAttr, oefChildren, oefText, type OefPropertyFact } from "./oef/oef-props.js";
import { xAttr, xEl, XSI_NS, type XEl } from "./oef/oef-write-views.js"; import type { OefProjectionResult } from "./oef/oef-map.js";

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
export interface OefCarrierObserved { readonly elements: readonly PivotElement[]; readonly relations: readonly PivotRelation[]; readonly metadata: readonly PivotMetadataEntry[]; readonly elementNodes: readonly XmlElement[]; readonly relationNodes: readonly XmlElement[] }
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
  const ids = extraction.ids; if (ids.size === 0) return observations;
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
    for (const r of records) { const entry = entries.get(subjectOf(labelOf(r.kind), r.ref)); if (entry !== undefined && reservedTagsIn(entry.fields).length > 0) { const chk = checkReservedTags(entry.fields.taggedValues ?? []); if (chk.status !== "ok") return chk; } }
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

const attrOf = (el: XEl, name: string): string | undefined => el.attributes.find((a) => a.namespaceURI === null && local(a.name) === name)?.value;
const xChildText = (el: XEl, name: string): string | undefined => { const kid = el.children.find((c): c is XEl => typeof c !== "string" && local(c.name) === name); return kid === undefined ? undefined : kid.children.filter((c): c is string => typeof c === "string").join(""); };
/** D4 rule 8 fallback: the same tree with the carrier tags and the carrier element taken back out. */
export function withoutOefCarrier(root: XEl): XEl {
  const strip = (el: XEl): XEl => ({ ...el, children: el.children.flatMap((c): (string | XEl)[] => {
    if (typeof c === "string") return [c];
    if (local(c.name) === "element" && xChildText(c, "name") === SPARX_CARRIER_NAME && recognisesSparxCarrier(SPARX_CARRIER_NAME, normaliseCarrierText(xChildText(c, "documentation") ?? ""))) return [];
    if (local(c.name) !== "properties") return [strip(c)];
    const kept = c.children.filter((one) => typeof one === "string" || !reservedKey(attrOf(one, "key")));
    if (kept.length === c.children.length) return [c];
    return kept.some((one) => typeof one !== "string") ? [{ ...c, children: kept.map((one) => (typeof one === "string" ? one : strip(one))) }] : [];
  }) });
  return strip(root);
}

const tagsOfNode = (node: XmlElement): SparxCarrierTags => extractSparxTags(oefChildren(node, "properties").flatMap((props) => oefChildren(props, "property")).map((p) => ({ name: (oefAttr(p, "key") ?? "").trim(), value: oefAttr(p, "value") ?? "" })));

/** D3 join + D4 over the observed side: every sealed row reads present, or the check refuses. */
export function verifyOefCarrierRecords(envelope: SparxCarrierEnvelope, observed: OefCarrierObserved): { readonly status: "ok" } | Refused {
  try {
    const diags: CodecDiagnostic[] = [], rows = new Map(envelope.rows.map((row) => [row.engram_id, row] as const)), tuples = new Map(envelope.carrier.tuples.map((t) => [t.key, t] as const));
    const entries = new Map(observed.metadata.map((entry) => [entry.subject, entry] as const)), claimed = new Set<string>(), carried = new Set(observed.elements.map((el) => el.entity));
    const units = [...observed.elementNodes.map((node, i) => ({ kind: "element" as const, node, element: observed.elements[i], relation: undefined })), ...observed.relationNodes.map((node, i) => ({ kind: "connector" as const, node, element: undefined, relation: observed.relations[i] }))];
    for (const unit of units) {
      const seen = normaliseCarrierTags(tagsOfNode(unit.node)), source: PivotElement | PivotRelation | undefined = unit.element ?? unit.relation;
      if (source === undefined) { diags.push(invalid(`carrier.rows[${unit.kind}]`, "an observed record is absent from the projection")); continue; }
      const key = unit.kind === "element" ? (source as PivotElement).entity : (source as PivotRelation).relation, at = `carrier.rows[${key}]`;
      if (seen.ids.length !== 1 || seen.hashes.length !== 1) { diags.push(invalid(at, "an observed record carries one engram_id and one engram_hash")); continue; }
      const id = seen.ids[0]!.value, row = rows.get(id), tuple = tuples.get(id);
      if (row === undefined || tuple === undefined) { diags.push(invalid(at, "the observed engram_id names no sealed row and tuple")); continue; }
      if (row.kind !== unit.kind) { diags.push(invalid(at, `the observed record is a ${unit.kind} where the row seals a ${row.kind}`)); continue; }
      if (claimed.has(id)) { diags.push(invalid(at, "two observed records claim one sealed row")); continue; }
      claimed.add(id); if (seen.hashes[0]!.value !== row.engram_hash) diags.push(invalid(at, "the observed engram_hash disagrees with the row"));
      if (unit.kind === "connector" && (source as PivotRelation).ends.some((end) => !carried.has(end.entity))) diags.push(invalid(at, "a connector end joins no carried element"));
      const entry = entries.get(subjectOf(labelOf(unit.kind), key)), normalised = normaliseSparxSubject({ kind: unit.kind, engram_id: id, record: source, ...(entry === undefined ? {} : { entry }), tags: seen });
      if (hashOf(normalised) !== row.engram_hash) diags.push(invalid(at, "the rebuilt record hash disagrees with the row"));
    }
    const records = observed.elements.length + observed.relations.length;
    if (records !== envelope.rows.length || claimed.size !== envelope.rows.length) diags.push(invalid("carrier.rows", "observed records and sealed rows are not one-to-one"));
    return diags.length > 0 ? refuse(diags) : { status: "ok" };
  } catch { return refuse([invalid("carrier", "the carrier records could not be verified")]); }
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

/** Writer hook: the carrier is kept only when the bytes just written prove it, otherwise no claim is made. */
export function oefCarrierBytes(input: { readonly bytes: Uint8Array; readonly plan?: OefCarrierPlan; readonly project: (bytes: Uint8Array) => OefProjectionResult; readonly rewrite: () => Uint8Array | undefined }): Uint8Array {
  if (input.plan === undefined) return input.bytes;
  const check = sparxOefSelfCheck({ bytes: input.bytes, envelope: input.plan.envelope, reproject: makeOefCarrierReproject(input.project) });
  return check.status === "ok" ? input.bytes : input.rewrite() ?? input.bytes;
}
