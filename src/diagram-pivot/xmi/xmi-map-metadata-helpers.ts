// Strict calendar-date, scalar-conflict and incomplete-record helpers for A-M3.
import { digestOfPreimage } from "../../ontology-guardian/canonical.js";
import type { CodecDiagnostic } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import { compareCodePoints } from "../order.js";
import {
  constraintProvenanceKey, documentProvenanceKey, taggedValueProvenanceKey,
  type PivotMetadataConstraint, type PivotMetadataDocument, type PivotMetadataProvenance,
  type PivotMetadataStatus, type PivotTaggedValue,
} from "../metadata-fields.js";
import { attrKey, localNameOf } from "./xmi-admit-metadata.js";

export interface ScalarCand { readonly value: string; readonly ref: string; readonly at: number }
export interface RawTag { readonly item: PivotTaggedValue; readonly ref: string; readonly at: number }
export const STATUSES: ReadonlySet<string> = new Set(["draft", "proposed", "approved", "active", "deprecated", "retired"]);
const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(?:Z|([+-])(\d{2}):?(\d{2}))?)?$/;

export const attr = (el: XmlElement | undefined, key: string): string | undefined => el?.attributes.find((one) => attrKey(one) === key)?.value;
export const kids = (el: XmlElement, local: string): XmlElement[] => el.children.filter((one): one is XmlElement => typeof one !== "string" && localNameOf(one.name) === local);
export const textOf = (el: XmlElement): string => el.children.filter((one): one is string => typeof one === "string").join("");
export const langOf = (el: XmlElement): string | undefined => { const l = (attr(el, "xml:lang") ?? attr(el, "lang") ?? "").trim(); return l === "" ? undefined : l };
export const bodyOf = (el: XmlElement): string | undefined => {
  const v = attr(el, "body") ?? attr(el, "value"); if (v !== undefined) return v;
  const b = kids(el, "body")[0], t = b === undefined ? textOf(el) : textOf(b); return t.trim() === "" ? undefined : t;
};
export const prov = (ref: string): PivotMetadataProvenance => ({ origin: "tool-file", ref });
const invalidVal = (path: string, message: string): CodecDiagnostic => ({ kind: "refused", code: "codec-metadata-invalid-value", path, message });

export function isStrictIsoDate(value: string): boolean {
  const m = ISO_DATE.exec(value); if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  // Date.UTC maps years 0000-0099 onto 1900-1999; setUTCFullYear sets the year itself.
  const dt = new Date(0); dt.setUTCFullYear(y, mo - 1, d);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return false;
  if (m[4] !== undefined && (Number(m[4]) > 23 || Number(m[5]) > 59 || (m[6] !== undefined && Number(m[6]) > 59))) return false;
  if (m[8] !== undefined && (Number(m[8]) > 23 || Number(m[9]) > 59)) return false;
  return true;
}

// §1: a value its own field cannot hold has no route in that scalar, so it never competes there.
const scalarAccepts = (field: string, value: string): boolean =>
  field === "status" ? STATUSES.has(value.trim()) : field === "created" || field === "modified" ? isStrictIsoDate(value) : true;
const scalarValueOf = (field: string, value: string): string => (field === "status" ? value.trim() : value);

export function resolveScalarsAndTags(
  subject: string, scalarCands: ReadonlyMap<string, readonly ScalarCand[]>, rawTags: readonly RawTag[],
  scalars: Record<string, string>, provenance: Record<string, PivotMetadataProvenance>, diagnostics: CodecDiagnostic[],
): PivotTaggedValue[] {
  const combined: RawTag[] = [...rawTags];
  for (const field of [...scalarCands.keys()].sort(compareCodePoints)) {
    const cands = scalarCands.get(field) ?? [];
    if (cands.length === 0) continue;
    const sorted = [...cands].sort((a, b) => compareCodePoints(a.ref, b.ref) || compareCodePoints(digestOfPreimage(a.value), digestOfPreimage(b.value)));
    for (const c of sorted.filter((c) => !scalarAccepts(field, c.value))) combined.push({ item: { key: field, value: c.value }, ref: c.ref, at: c.at });
    const competing = sorted.filter((c) => scalarAccepts(field, c.value));
    if (competing.length === 0) continue;
    if (new Set(competing.map((c) => scalarValueOf(field, c.value))).size > 1) {
      const parts = competing.map((c) => `tool-file ref ${c.ref} value sha256:${digestOfPreimage(c.value)}`);
      diagnostics.push({ kind: "unverified", code: "codec-metadata-conflict", message: `metadata conflict at ${subject} ${field}: ${parts.join("; ")}`, path: `metadata{${subject}}.${field}` });
      continue;
    }
    const win = competing[0]!, value = scalarValueOf(field, win.value);
    scalars[field] = field === "status" ? (value as PivotMetadataStatus) : value;
    provenance[field] = prov(win.ref);
  }
  combined.sort((a, b) => a.at - b.at);
  const tagSeq = new Map<string, number>(), tagged: PivotTaggedValue[] = [];
  for (const { item, ref } of combined) {
    const group = `${item.definitionRef ?? item.key}\u0000${item.lang ?? ""}`, seq = tagSeq.get(group) ?? 0;
    tagSeq.set(group, seq + 1); tagged.push(item); provenance[taggedValueProvenanceKey(item, seq)] = prov(ref);
  }
  return tagged;
}

export function readTagItem(el: XmlElement, ref: string, strict: boolean, mappedTagKeys: readonly string[] | undefined, diagnostics: CodecDiagnostic[]): PivotTaggedValue | undefined {
  const key = (attr(el, "name") ?? attr(el, "key") ?? "").trim(), rawValue = attr(el, "value");
  if (key === "" || rawValue === undefined) { diagnostics.push(invalidVal(ref, "tag requires non-blank name/key and value")); return undefined }
  if (strict && !(mappedTagKeys ?? []).includes(key)) {
    diagnostics.push({ kind: "refused", code: "codec-metadata-tagged-unmapped", path: `${ref}/${key}`, message: `unmapped tagged value in strict mode: ${key}` }); return undefined;
  }
  const definitionRef = attr(el, "definitionRef"), valueKind = attr(el, "valueKind"), lang = langOf(el);
  return { key, value: rawValue, ...(definitionRef === undefined ? {} : { definitionRef }), ...(valueKind === undefined ? {} : { valueKind }), ...(lang === undefined ? {} : { lang }) };
}
/** A UML Constraint carries its expression in the body of its OpaqueExpression
 * specification, one level below the rule; `bodyOf` already reads a direct
 * `<body>`, so the nested body is the same field, not a new one. A blank body at
 * either level is no text at all, so the rule's name decides, as before. */
const nonBlank = (value: string | undefined): string | undefined => (value !== undefined && value.trim() !== "" ? value : undefined);
export const constraintTextOf = (el: XmlElement): string | undefined => {
  const spec = kids(el, "specification")[0], nested = spec === undefined ? undefined : nonBlank(bodyOf(spec));
  return attr(el, "text") ?? attr(el, "description") ?? nested ?? nonBlank(bodyOf(el)) ?? attr(el, "name");
};
export function readConstraintItem(el: XmlElement, ref: string, constraints: PivotMetadataConstraint[], provenance: Record<string, PivotMetadataProvenance>, diagnostics: CodecDiagnostic[]): void {
  const kind = attr(el, "kind") ?? attr(el, "type"), text = constraintTextOf(el);
  if (text === undefined || text.trim() === "") { diagnostics.push(invalidVal(ref, "constraint requires non-blank text")); return }
  const item: PivotMetadataConstraint = { kind: kind === "requirement" ? "requirement" : "constraint", text };
  constraints.push(item); provenance[constraintProvenanceKey(item)] = prov(ref);
}
export function readDocumentItem(el: XmlElement, ref: string, documents: PivotMetadataDocument[], provenance: Record<string, PivotMetadataProvenance>, diagnostics: CodecDiagnostic[]): void {
  const title = attr(el, "title") ?? "", reference = attr(el, "reference") ?? "";
  if (title.trim() === "" || reference.trim() === "") { diagnostics.push(invalidVal(ref, "document requires non-blank title and reference")); return }
  const item: PivotMetadataDocument = { title, reference };
  documents.push(item); provenance[documentProvenanceKey(item)] = prov(ref);
}
