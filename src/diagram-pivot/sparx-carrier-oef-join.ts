// engram.sparx-carrier/0.1 in OEF — the observed side of the D3 join (steps 2 and 3, lot L5 fix r1).
// An OEF record's pivot key is rank-derived, so a file whose children were reordered arrives under
// each other's key: the key observed on the record is replaced by the sealed tuple's `recordRef`
// before the row preimage is built, and each connector end's own tag maps it the same way. Tags are
// an index, never evidence: the hash is recomputed from the rebuilt record and compared to the row.
import { invalid, refuse } from "./check-internal.js";
import type { CodecDiagnostic, Refused } from "./port.js";
import type { XmlElement } from "./xml-read.js";
import type { PivotElement, PivotRelation } from "./contract-fields.js";
import type { PivotMetadataEntry } from "./metadata-fields.js";
import type { SparxCarrierEnvelope } from "./sparx-carrier.js";
import { extractSparxTags, sparxRowHash, type SparxCarrierTags } from "./sparx-carrier-tags.js";
import { normaliseCarrierTags, normaliseSparxSubject, type SparxNormalisedSubject } from "./sparx-carrier-normalise.js";
import { oefAttr, oefChildren } from "./oef/oef-props.js";

/** The observed side: the projection's records, the nodes they came from, and their metadata facets. */
export interface OefCarrierObserved { readonly elements: readonly PivotElement[]; readonly relations: readonly PivotRelation[]; readonly metadata: readonly PivotMetadataEntry[]; readonly elementNodes: readonly XmlElement[]; readonly relationNodes: readonly XmlElement[] }
interface OefUnit { readonly kind: "element" | "connector"; readonly node: XmlElement; readonly element?: PivotElement | undefined; readonly relation?: PivotRelation | undefined }
const labelOf = (kind: string): string => (kind === "element" ? "entity" : "relation");
const subjectOf = (kind: string, key: string): string => `${kind}/${key.replaceAll("%", "%25").replaceAll("/", "%2F")}`;
const hashOf = (n: SparxNormalisedSubject): string | undefined => sparxRowHash({ kind: n.kind, engram_id: n.engram_id, record: n.record, ...(n.entry ? { entry: n.entry } : {}) });
const keyOf = (unit: OefUnit, source: PivotElement | PivotRelation): string => (unit.kind === "element" ? (source as PivotElement).entity : (source as PivotRelation).relation);
/** D3: the carrier tags one record's own node carries, D4.1/D4.4-normalised. */
const tagsOfNode = (node: XmlElement): SparxCarrierTags => normaliseCarrierTags(extractSparxTags(oefChildren(node, "properties").flatMap((props) => oefChildren(props, "property")).map((p) => ({ name: (oefAttr(p, "key") ?? "").trim(), value: oefAttr(p, "value") ?? "" }))));
const unitsOf = (observed: OefCarrierObserved): readonly OefUnit[] => [...observed.elementNodes.map((node, i) => ({ kind: "element" as const, node, element: observed.elements[i], relation: undefined })), ...observed.relationNodes.map((node, i) => ({ kind: "connector" as const, node, element: undefined, relation: observed.relations[i] }))];

/** Pair the nodes retained by re-projection with the same positional keys used by the writer self-check. */
export function oefTagsByKey(observed: OefCarrierObserved): ReadonlyMap<string, SparxCarrierTags> {
  const tags = new Map<string, SparxCarrierTags>();
  for (const unit of unitsOf(observed)) {
    const record = unit.element ?? unit.relation;
    if (record) tags.set(keyOf(unit, record), tagsOfNode(unit.node));
  }
  return tags;
}

/** D3 step 2/3: each observed element key reaches its sealed `recordRef` through its own tag, never a guess. */
function joinedRefs(units: readonly OefUnit[], tuples: ReadonlyMap<string, { readonly recordRef: string }>): Map<string, string> {
  const out = new Map<string, string>();
  for (const unit of units) {
    if (unit.element === undefined) continue;
    const ids = tagsOfNode(unit.node).ids, ref = ids.length === 1 ? tuples.get(ids[0]!.value)?.recordRef : undefined;
    if (ref !== undefined) out.set(unit.element.entity, ref);
  }
  return out;
}

/** D3 join + D4 over the observed side: every sealed row reads present, or the check refuses. */
export function verifyOefCarrierRecords(envelope: SparxCarrierEnvelope, observed: OefCarrierObserved): { readonly status: "ok" } | Refused {
  try {
    const diags: CodecDiagnostic[] = [], rows = new Map(envelope.rows.map((row) => [row.engram_id, row] as const)), tuples = new Map(envelope.carrier.tuples.map((t) => [t.key, t] as const));
    const entries = new Map(observed.metadata.map((entry) => [entry.subject, entry] as const)), claimed = new Set<string>(), units = unitsOf(observed), refs = joinedRefs(units, tuples);
    for (const unit of units) {
      const seen = tagsOfNode(unit.node), source: PivotElement | PivotRelation | undefined = unit.element ?? unit.relation;
      if (source === undefined) { diags.push(invalid(`carrier.rows[${unit.kind}]`, "an observed record is absent from the projection")); continue; }
      const key = keyOf(unit, source), at = `carrier.rows[${key}]`;
      if (seen.ids.length !== 1 || seen.hashes.length !== 1) { diags.push(invalid(at, "an observed record carries one engram_id and one engram_hash")); continue; }
      const id = seen.ids[0]!.value, row = rows.get(id), tuple = tuples.get(id);
      if (row === undefined || tuple === undefined) { diags.push(invalid(at, "the observed engram_id names no sealed row and tuple")); continue; }
      if (row.kind !== unit.kind) { diags.push(invalid(at, `the observed record is a ${unit.kind} where the row seals a ${row.kind}`)); continue; }
      if (claimed.has(id)) { diags.push(invalid(at, "two observed records claim one sealed row")); continue; }
      claimed.add(id); if (seen.hashes[0]!.value !== row.engram_hash) diags.push(invalid(at, "the observed engram_hash disagrees with the row"));
      const rebuilt: PivotElement | PivotRelation = unit.kind === "element" ? { ...(source as PivotElement), entity: tuple.recordRef }
        : { ...(source as PivotRelation), relation: tuple.recordRef, ends: (source as PivotRelation).ends.map((end) => ({ ...end, entity: refs.get(end.entity) ?? "" })) as unknown as PivotRelation["ends"] };
      if (unit.kind === "connector" && (rebuilt as PivotRelation).ends.some((end) => end.entity === "")) { diags.push(invalid(at, "a connector end joins no carried element")); continue; }
      const entry = entries.get(subjectOf(labelOf(unit.kind), key)), normalised = normaliseSparxSubject({ kind: unit.kind, engram_id: id, record: rebuilt, ...(entry === undefined ? {} : { entry }), tags: seen });
      if (hashOf(normalised) !== row.engram_hash) diags.push(invalid(at, "the rebuilt record hash disagrees with the row"));
    }
    const records = observed.elements.length + observed.relations.length;
    if (records !== envelope.rows.length || claimed.size !== envelope.rows.length) diags.push(invalid("carrier.rows", "observed records and sealed rows are not one-to-one"));
    return diags.length > 0 ? refuse(diags) : { status: "ok" };
  } catch { return refuse([invalid("carrier", "the carrier records could not be verified")]); }
}
