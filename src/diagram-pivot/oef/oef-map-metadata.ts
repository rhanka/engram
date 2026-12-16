// engram.sparx-bridge/0.1 — metadata candidates of one projected subject (A-O3).
// Design: NOTE-metadata-hover-r2 section 5 row A-O3 and sections 1/3, erratum
// E1 (per-definition, per-language identity), E3 (the frozen routes), E4
// (per-item provenance) and E6. Facts arrive already read (oef-props.ts); this
// module routes each one to its facet target or its typed-property remainder:
// a definition-typed property always lands in taggedValues with its
// definitionRef, valueKind and lang intact (promotion is MH2's registry step,
// which by its own eligibility rule never takes a definition-typed item); a
// lifecycle value outside the closed enum is never forced into status and
// falls to taggedValues under its original key; scalar values each become
// their own candidate so a same-origin tie reaches MH2's conflict rule with a
// diagnostic instead of becoming a silent last-write-wins here. List items
// merge by identity (keywords as a set, documents and constraints by their
// key): an exact repeat is one item, a distinct item is never dropped.
import type { MetadataKind, PivotDescriptionEntry, PivotMetadataEntry, PivotMetadataProvenance, PivotTaggedValue } from "../metadata-fields.js";
import { constraintProvenanceKey, descriptionProvenanceKey, documentProvenanceKey, keywordProvenanceKey, taggedValueProvenanceKey } from "../metadata-fields.js";
import type { PivotMetadataStatus } from "../metadata-fields.js";
import { OEF_FIELD_ROUTES, OEF_STATUSES } from "./oef-admit-metadata.js";
import type { OefPropertyFact, OefSubjectFacts } from "./oef-props.js";

export type { OefSubjectFacts } from "./oef-props.js";
type Prov = PivotMetadataProvenance;
const SCALARS = new Set(["alias", "stereotype", "status", "version", "phase", "author", "created", "modified"]);

/** The candidates one subject's facts reach: one list candidate carrying its
 * notes and collections, plus one candidate per scalar value. `ref` is the
 * source fingerprint every tool-file record names; never a tool identifier. */
export function metadataCandidates(subject: string, kind: MetadataKind, facts: OefSubjectFacts, ref: string): readonly PivotMetadataEntry[] {
  const prov = (): Prov => Object.freeze({ origin: "tool-file", ref });
  const fields: Record<string, unknown> = {}, provenance: Record<string, Prov> = {}, scalars: PivotMetadataEntry[] = [];
  if (facts.descriptions.length > 0) {
    const seq = new Map<string, number>(), items: PivotDescriptionEntry[] = [];
    for (const fact of facts.descriptions) {
      const lang = fact.lang ?? "", n = seq.get(lang) ?? 0; seq.set(lang, n + 1);
      items.push(fact.lang === undefined ? { text: fact.text } : { lang: fact.lang, text: fact.text });
      provenance[descriptionProvenanceKey(fact.lang, n)] = prov();
    }
    fields.description = items;
  }
  const keywords: string[] = [], documents: { title: string; reference: string }[] = [], constraints: { kind: "constraint" | "requirement"; text: string }[] = [], tagged: PivotTaggedValue[] = [];
  const taggedSeq = new Map<string, number>();
  for (const fact of facts.properties) {
    const route = fact.definitionRef === undefined && fact.lang === undefined && Object.hasOwn(OEF_FIELD_ROUTES, fact.key) ? OEF_FIELD_ROUTES[fact.key] : undefined;
    if (route !== undefined && SCALARS.has(route) && !(fact.key === "status" && !OEF_STATUSES.includes(fact.text as PivotMetadataStatus))) {
      scalars.push(Object.freeze({ subject, kind, fields: Object.freeze({ [route]: fact.text }), provenance: Object.freeze({ [route]: prov() }) }));
    } else if (route === "keywords") {
      if (!keywords.includes(fact.text)) { keywords.push(fact.text); provenance[keywordProvenanceKey(fact.text)] = prov(); }
    } else if (route === "documents") {
      const item = { title: "", reference: fact.text };
      if (!documents.some((one) => one.reference === item.reference)) { documents.push(item); provenance[documentProvenanceKey(item)] = prov(); }
    } else if (route === "constraints") {
      const item = { kind: fact.key === "requirement" ? "requirement" as const : "constraint" as const, text: fact.text };
      if (!constraints.some((one) => one.kind === item.kind && one.text === item.text)) { constraints.push(item); provenance[constraintProvenanceKey(item)] = prov(); }
    } else {
      const item: PivotTaggedValue = { key: fact.key, value: fact.text, ...(fact.lang === undefined ? {} : { lang: fact.lang }), ...(fact.definitionRef === undefined ? {} : { definitionRef: fact.definitionRef }), ...(fact.valueKind === undefined ? {} : { valueKind: fact.valueKind }) };
      const group = `${fact.definitionRef ?? fact.key}\u0000${fact.lang ?? ""}`, n = taggedSeq.get(group) ?? 0; taggedSeq.set(group, n + 1);
      tagged.push(item); provenance[taggedValueProvenanceKey(item, n)] = prov();
    }
  }
  if (keywords.length > 0) fields.keywords = keywords;
  if (documents.length > 0) fields.documents = documents;
  if (constraints.length > 0) fields.constraints = constraints;
  if (tagged.length > 0) fields.taggedValues = tagged;
  const list = Object.keys(fields).length > 0 ? [Object.freeze({ subject, kind, fields: Object.freeze(fields), provenance: Object.freeze(provenance) })] : [];
  return Object.freeze([...list, ...scalars]);
}
