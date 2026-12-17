// Document facts have no entity, relation or view metadata subject. Keep them
// beside the names and definitions, with organization references in pivot keys.
import { deepFreeze } from "../check-internal.js";
import type { CodecDiagnostic } from "../port.js";
import type { XmlElement } from "../xml-read.js";
import { descriptionFactsOf, propertyFactsOf, oefNumOf, type OefDefinition, type OefCounters, oefAttr, oefChildren, oefText, type OefSubjectFacts } from "./oef-props.js";

interface OrganizationItem {
  readonly reference?: string;
  readonly labels: readonly { readonly text: string; readonly lang?: string }[];
  readonly items: readonly OrganizationItem[];
}
export interface OefModelFacts extends OefSubjectFacts {
  readonly schemaLocation?: string;
  readonly organizations?: readonly OrganizationItem[];
  readonly views: boolean;
}
function readOrganizations(root: XmlElement, subjects: readonly { id?: string; key: string }[], diagnostics: CodecDiagnostic[]) {
  const org = oefChildren(root, "organizations")[0];
  const keys = new Map<string, string>();
  for (const subject of subjects) {
    if (subject.id !== undefined) keys.set(subject.id, subject.key);
  }
  function resolveReference(ref: string | undefined) {
    if (ref === undefined) return undefined;
    const reference = keys.get(ref);
    if (reference === undefined) diagnostics.push({
      kind: "refused", code: "codec-occurrence-unresolved", path: "item/@identifierRef",
      message: "organization item must reference an element, relationship or view",
    });
    return reference;
  }
  let languages = 0;
  function item(node: XmlElement): OrganizationItem {
    const reference = resolveReference(oefAttr(node, "identifierRef"));
    const labels = oefChildren(node, "label").map(label => {
      const lang = oefAttr(label, "lang");
      if (lang !== undefined) languages++;
      return { text: oefText(label), ...(lang === undefined ? {} : { lang }) };
    });
    return { ...(reference === undefined ? {} : { reference }), labels, items: oefChildren(node, "item").map(item) };
  }
  const organizations = org && oefChildren(org, "item").map(item);
  return { organizations, languages };
}

export function readModelFacts(
  root: XmlElement, modelKey: string, subjects: readonly { id?: string; key: string }[],
  definitions: ReadonlyMap<string, OefDefinition>, counters: OefCounters, diagnostics: CodecDiagnostic[],
  views: boolean, schemaLocation: string | undefined,
) {
  const { organizations, languages } = readOrganizations(root, subjects, diagnostics);
  const model: OefModelFacts = deepFreeze({
    views, ...(schemaLocation === undefined ? {} : { schemaLocation }), ...(organizations ? { organizations } : {}),
    descriptions: descriptionFactsOf(root, modelKey, counters), properties: propertyFactsOf(root, definitions, modelKey, counters, diagnostics),
  });
  return { model, languages };
}

export function readBox(child: XmlElement, views: boolean, diagnostics: CodecDiagnostic[]) {
  const box = views ? child : oefChildren(child, "bounds")[0];
  if (!box) return undefined;
  const number = (attr: string) => oefNumOf(box, attr, views ? "view.node" : "diagram.node.bounds", diagnostics);
  return Object.freeze([number("x"), number("y"), number(views ? "w" : "width"), number(views ? "h" : "height")] as const);
}

export type OefStyleFact = {
  readonly view: string;
  readonly occurrence: string;
  readonly fillColor?: string;
  readonly colors?: readonly { name: "fillColor" | "lineColor"; r: string; g: string; b: string }[];
};
export function readStyles(host: XmlElement, view: string, occurrence: string, views: boolean): OefStyleFact[] {
  return oefChildren(host, "style").map(style => {
    const fillColor = oefAttr(style, "fillColor");
    const colors = (["fillColor", "lineColor"] as const).flatMap(name => oefChildren(style, name).map(color => ({
      name, r: oefAttr(color, "r")!, g: oefAttr(color, "g")!, b: oefAttr(color, "b")!,
    })));
    return deepFreeze({ view, occurrence, ...(views ? { colors } : fillColor === undefined ? {} : { fillColor }) });
  });
}
