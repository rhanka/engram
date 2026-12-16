// engram.sparx-bridge/0.1 — per-construct XMI metadata export facts (lot M6
// helper, review r1). Every admitted metadata construct is proven by two
// clauses: the witness document must exhibit the construct's own field, and
// the projection must carry the construct's contribution on the document's
// element. The merged M5 mapper reads metadata only from the subject's own
// children (it never follows annotatedElement/constrainedElement), takes a
// constraint text from @name before an OpaqueExpression body, and drops
// xml:lang on `<body>` and `<language>` — so those four fields are witness
// facts, and only the description/constraint contribution is round-tripped.
// Pure, no I/O.
import type { PivotMetadataFields } from "../metadata-fields.js";
import type { XmlElement } from "../xml-read.js";
import { localNameOf } from "./xmi-admit-metadata.js";
import { attr, kids, textOf } from "./xmi-map-metadata-helpers.js";

/** The construct's own field on the witness, and its projected contribution. */
export interface XmiMetadataFact {
  readonly witness: (root: XmlElement) => boolean;
  readonly projected: (fields: PivotMetadataFields) => boolean;
}

const every = (root: XmlElement): readonly XmlElement[] => {
  const out: XmlElement[] = [], stack: XmlElement[] = [root];
  while (stack.length > 0) {
    const el = stack.pop()!;
    out.push(el);
    for (const child of el.children) if (typeof child !== "string") stack.push(child);
  }
  return out;
};
const anyOf = (root: XmlElement, local: string, pred: (el: XmlElement) => boolean): boolean =>
  every(root).some((el) => localNameOf(el.name) === local && pred(el));
const refers = (el: XmlElement, local: string): boolean => kids(el, local).some((kid) => attr(kid, "xmi:idref") === "C1");
const bodyText = (el: XmlElement): string => { const body = kids(el, "body")[0]; return body === undefined ? "" : textOf(body).trim(); };
const described = (fields: PivotMetadataFields, text: string, lang?: string): boolean =>
  (fields.description ?? []).some((one) => one.text === text && one.lang === lang);
const constrained = (fields: PivotMetadataFields, text: string, kind: string): boolean =>
  (fields.constraints ?? []).some((one) => one.text === text && one.kind === kind);

/** One fact per admitted metadata construct the merged writer re-emits as a sheet. */
export const XMI_METADATA_FACTS: Readonly<Record<string, XmiMetadataFact>> = Object.freeze({
  "uml.ann": { witness: (root) => anyOf(root, "ownedComment", (one) => refers(one, "annotatedElement")), projected: (fields) => described(fields, "Note") },
  "uml.conel": { witness: (root) => anyOf(root, "ownedRule", (one) => refers(one, "constrainedElement")), projected: (fields) => constrained(fields, "Rule", "constraint") },
  "uml.cmt": { witness: (root) => anyOf(root, "ownedComment", (one) => bodyText(one) === "Note" && kids(one, "annotatedElement").length === 0), projected: (fields) => described(fields, "Note") },
  "uml.body": { witness: (root) => anyOf(root, "body", (one) => attr(one, "xml:lang") === "en" && textOf(one).trim() === "Note"), projected: (fields) => described(fields, "Note", "en") },
  "uml.rule": { witness: (root) => anyOf(root, "ownedRule", (one) => attr(one, "kind") === "requirement" && kids(one, "specification").length === 0), projected: (fields) => constrained(fields, "Rule", "requirement") },
  "uml.spec": { witness: (root) => anyOf(root, "specification", (one) => bodyText(one) === "self.ok"), projected: (fields) => constrained(fields, "Rule", "constraint") },
  "uml.lang": { witness: (root) => anyOf(root, "language", (one) => textOf(one).trim() === "OCL"), projected: (fields) => constrained(fields, "Rule", "constraint") },
});
