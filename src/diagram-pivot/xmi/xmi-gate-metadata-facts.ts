// engram.sparx-bridge/0.1 — per-construct XMI metadata export facts (lot M6
// helper, review r2). One fact per admitted metadata construct, each deciding
// on the ROUND-TRIPPED output alone: the re-admitted document (reAdm.root) and
// the re-projection it yields. The input XML is never evidence of export. The
// pivot carries no annotation reference, no constrained-element reference and
// no OpaqueExpression language, so the writer emits none of the three and the
// three facts naming those fields stay false: uml.ann, uml.conel and uml.lang
// stay listed in exportFaults (M5c review r1). M5c re-emits the comment body
// with its language and the specification body, so their facts decide on the
// round-tripped document. Every construct is read on its own distinguishing
// field: no two facts share a predicate, and two constructs the output cannot
// tell apart are a fault of the case design, never a pass
// (NOTE-M6-export-proof §1-§3). Pure, no I/O.
import type { PivotMetadataFields } from "../metadata-fields.js";
import type { XmlElement } from "../xml-read.js";
import { localNameOf } from "./xmi-admit-metadata.js";
import { attr, kids, textOf } from "./xmi-map-metadata-helpers.js";

/** The construct's own distinguishing field, read on the round-tripped
 * document — and, for the constructs the writer re-emits as a sheet, on the
 * re-projected fields of that document's single element. */
export interface XmiMetadataFact {
  readonly exported: (root: XmlElement, fields: PivotMetadataFields | undefined) => boolean;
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
const bodyText = (el: XmlElement): string => { const body = kids(el, "body")[0]; return body === undefined ? "" : textOf(body).trim(); };
const described = (fields: PivotMetadataFields, text: string, lang?: string): boolean =>
  (fields.description ?? []).some((one) => one.text === text && one.lang === lang);
const constrained = (fields: PivotMetadataFields, text: string, kind: string): boolean =>
  (fields.constraints ?? []).some((one) => one.text === text && one.kind === kind);
const onC1 = (el: XmlElement): boolean => attr(el, "xmi:idref") === "C1";

/** One fact per admitted metadata construct the merged writer re-emits as a
 * sheet. The three naming a field the pivot cannot carry (the annotation, the
 * constrained-element reference and the expression language) fail on purpose:
 * they stay in exportFaults until the pivot carries the field. */
export const XMI_METADATA_FACTS: Readonly<Record<string, XmiMetadataFact>> = Object.freeze({
  "uml.ann": { exported: (root) => anyOf(root, "annotatedElement", onC1) },
  "uml.conel": { exported: (root) => anyOf(root, "constrainedElement", onC1) },
  "uml.cmt": { exported: (_root, fields) => fields !== undefined && described(fields, "Note") },
  "uml.body": { exported: (root) => anyOf(root, "body", (one) => attr(one, "xml:lang") === "en" && textOf(one).trim() === "Note") },
  "uml.rule": { exported: (_root, fields) => fields !== undefined && constrained(fields, "Rule", "requirement") },
  "uml.spec": { exported: (root) => anyOf(root, "specification", (one) => bodyText(one) === "self.ok") },
  "uml.lang": { exported: (root) => anyOf(root, "language", (one) => textOf(one).trim() === "OCL") },
});
