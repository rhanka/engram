// M5c — model-part re-emission of the metadata constructs the projection reads
// from the modelling language itself (NOTE-M6-export-proof §1-§3): a comment
// carrying its body, and a constraint carrying the body of its expression, so
// re-admission and re-projection recover the field. An item whose provenance
// names the model part is re-emitted there and leaves the extension sheet; an
// item whose provenance names a sheet stays on the sheet. Never both, or
// re-projection would read the field twice. The pivot carries neither an
// annotation nor a constrained-element reference, so the writer emits neither:
// inventing one from ownership would name an element the input never named
// (uml.ann and uml.conel stay export faults). Pure, no I/O.
import { constraintProvenanceKey, descriptionProvenanceKey, type PivotDescriptionEntry, type PivotMetadataConstraint, type PivotMetadataEntry } from "../metadata-fields.js";
import type { XmlAttribute, XmlElement } from "../xml-read.js";
import { XML_NS } from "./xmi-inventory.js";
import { at, kid, type XmiAttr, xat } from "./xmi-write-helpers.js";

export interface XmiModelMetadata {
  /** The entry as the extension sheet must carry it: model-part items removed. */
  readonly sheet: PivotMetadataEntry | undefined;
  readonly comments: readonly PivotDescriptionEntry[];
  readonly rules: readonly PivotMetadataConstraint[];
}

const fromModel = (ref: string | undefined): boolean => ref !== undefined && ref.startsWith("model[");

/** A child holding nothing but text: `kid` takes elements only. */
const textKid = (name: string, attrs: readonly XmiAttr[], text: string): XmlElement =>
  ({ name, namespaceURI: null, attributes: attrs.map(([n, v, u]): XmlAttribute => ({ name: n, value: v, namespaceURI: u })), children: [text] });

/** Splits one subject's metadata: what the model part re-emits, and what the
 * extension sheet keeps. `withRules` is false for a relation, whose one rule
 * rides on the foreign-key emission and whose constraints stay on the sheet. */
export function planModelMetadata(entry: PivotMetadataEntry | undefined, withRules: boolean): XmiModelMetadata {
  if (entry === undefined) return { sheet: undefined, comments: [], rules: [] };
  const provenance = entry.provenance, comments: PivotDescriptionEntry[] = [], rest: PivotDescriptionEntry[] = [], seq = new Map<string, number>();
  for (const item of entry.fields.description ?? []) {
    const n = seq.get(item.lang ?? "") ?? 0; seq.set(item.lang ?? "", n + 1);
    const model = item.text.trim() !== "" && fromModel(provenance[descriptionProvenanceKey(item.lang, n)]?.ref);
    (model ? comments : rest).push(item);
  }
  const declared = entry.fields.constraints ?? [], rules: PivotMetadataConstraint[] = [], kept: PivotMetadataConstraint[] = [];
  for (const item of declared) {
    const model = withRules && item.text.trim() !== "" && fromModel(provenance[constraintProvenanceKey(item)]?.ref);
    (model ? rules : kept).push(item);
  }
  const fields = { ...entry.fields, ...(entry.fields.description === undefined ? {} : { description: rest }), ...(entry.fields.constraints === undefined ? {} : { constraints: kept }) };
  return { sheet: { ...entry, fields }, comments, rules };
}

/** `<ownedComment>` for one comment: its body with the entry's language. No
 * `xmi:id`: the pivot records no identifier for a comment, and an invented one
 * would read on re-import as a regenerated identifier bound to nothing. No
 * `annotatedElement` either: the pivot carries no annotation reference, so the
 * writer would have to invent the owning element. */
export function modelCommentKids(comments: readonly PivotDescriptionEntry[]): readonly XmlElement[] {
  return comments.map((one) => {
    const lang = one.lang === undefined || one.lang.trim() === "" ? [] : [at("xml:lang", one.lang.trim(), XML_NS)];
    return kid("ownedComment", [xat("type", "uml:Comment"), ...lang], [textKid("body", lang, one.text)]);
  });
}

/** `<ownedRule>` for one constraint: its kind and the body of its
 * OpaqueExpression specification. The expression language is not representable
 * in the pivot (uml.lang stays an export fault), and neither is the
 * constrained-element reference (uml.conel). */
export function modelRuleKids(rules: readonly PivotMetadataConstraint[]): readonly XmlElement[] {
  return rules.map((one) => kid("ownedRule", [xat("type", "uml:Constraint"), ...(one.kind === "requirement" ? [at("kind", "requirement")] : [])],
    [kid("specification", [xat("type", "uml:OpaqueExpression")], [textKid("body", [], one.text)])]));
}

/** Both construct families for one subject, in one list. */
export function modelMetadataKids(entry: PivotMetadataEntry | undefined, withRules: boolean): readonly XmlElement[] {
  const plan = planModelMetadata(entry, withRules);
  return [...modelCommentKids(plan.comments), ...modelRuleKids(plan.rules)];
}

/** The entry the extension sheet writes: the same entry without the items the
 * model part re-emits. */
export const sheetEntryOf = (entry: PivotMetadataEntry | undefined, withRules: boolean): PivotMetadataEntry | undefined =>
  planModelMetadata(entry, withRules).sheet;
