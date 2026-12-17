// engram.sparx-bridge/0.1 — exchange-file property and documentation facts (lot O3).
// Design: PLAN-sparx-codec-lots-wonder.r2 section O3 and the A-O3 row of
// NOTE-metadata-hover-r2 section 5 with erratum E1/E3. Admission (O2) already
// froze the routes; this module only reads the facts those routes carry, per
// subject: notes keep every language in source order, a definition-typed
// property keeps its declared name, kind, language and own sequence, and an
// inline value and a value element are the same fact in two spellings. The
// frozen route decisions themselves (OEF_FIELD_ROUTES, the status enum) stay
// in oef-admit-metadata.ts, the one table A-O2 froze; nothing is re-derived.
import { invalid } from "../check-internal.js";
import type { CodecDiagnostic } from "../port.js";
import { deriveSourceId } from "../sparx-ids.js";
import type { SparxBindingDialect } from "../sparx-ids-dup.js";
import type { XmlElement } from "../xml-read.js";
import { OEF_NAMESPACE } from "./oef-detect.js";

export interface OefDefinition { readonly identifier: string; readonly name: string; readonly type: string; readonly lang?: string }
export interface OefNameFact { readonly subject: string; readonly text: string; readonly seq: number; readonly lang?: string }
export interface OefPropertyFact { readonly key: string; readonly text: string; readonly seq: number; readonly lang?: string; readonly definitionRef?: string; readonly valueKind?: string }
export interface OefDescriptionFact { readonly text: string; readonly seq: number; readonly lang?: string }
export interface OefSubjectFacts { readonly descriptions: readonly OefDescriptionFact[]; readonly properties: readonly OefPropertyFact[] }
/** Ranks repeated values of one definition or language, in source order (E1). */
export type OefCounters = Map<string, number>;

const XML = "http://www.w3.org/XML/1998/namespace";
const local = (name: string): string => name.slice(name.indexOf(":") + 1);
/** Direct children in the exchange namespace with the given local name. */
export const oefChildren = (node: XmlElement, name: string): readonly XmlElement[] =>
  node.children.filter((c): c is XmlElement => typeof c !== "string" && c.namespaceURI === OEF_NAMESPACE && local(c.name) === name);
export const oefText = (node: XmlElement): string => node.children.filter((c): c is string => typeof c === "string").join("");
/** Admitted attributes include xsi:type and xml:lang. Namespace declarations are never data. */
export const oefAttr = (node: XmlElement, name: string): string | undefined => node.attributes.find((a) => a.namespaceURI !== "http://www.w3.org/2000/xmlns/" && local(a.name) === name)?.value;
/** The plain (unqualified) attribute: the spelling properties use (A-O2). */
const plainAttr = (node: XmlElement, name: string): string | undefined => node.attributes.find((a) => a.namespaceURI === null && local(a.name) === name)?.value;
const langOf = (node: XmlElement): string | undefined => node.attributes.find((a) => a.namespaceURI === XML && local(a.name) === "lang")?.value;
function nextSeq(counters: OefCounters, key: string): number { const at = counters.get(key) ?? 0; counters.set(key, at + 1); return at; }

/** Every declared property definition by identifier, read before any property
 * so a definition-typed property keeps its declared name and kind, and unused
 * definitions survive intact rather than only as a count. Stops at foreign
 * boundaries and refuses missing/duplicate identifiers or orphan metadata. */
export function collectOefDefinitions(root: XmlElement, diagnostics: CodecDiagnostic[]): ReadonlyMap<string, OefDefinition> {
  const out = new Map<string, OefDefinition>();
  const walk = (node: XmlElement, parent: string): void => {
    if (node.namespaceURI !== OEF_NAMESPACE) return;
    const name = local(node.name);
    if (name === "propertyDefinition" && parent === "propertyDefinitions") {
      const id = plainAttr(node, "identifier");
      if (id === undefined || id === "") { diagnostics.push(invalid("propertyDefinition/@identifier", "a property definition names its identifier")); return; }
      if (out.has(id)) { diagnostics.push(invalid("propertyDefinition/@identifier", `duplicate property definition identifier: ${id}`)); return; }
      for (const stray of ["documentation", "properties"] as const) if (oefChildren(node, stray).length > 0) diagnostics.push({ kind: "refused", code: "codec-metadata-subject-unresolved", path: `propertyDefinition.${stray}`, message: "metadata on a property definition has no facet subject and is refused, never dropped" });
      const declared = oefChildren(node, "name")[0], lang = declared === undefined ? undefined : langOf(declared);
      out.set(id, Object.freeze({ identifier: id, name: declared === undefined ? id : oefText(declared), type: plainAttr(node, "type") ?? "string", ...(lang === undefined ? {} : { lang }) }));
    }
    for (const c of node.children) if (typeof c !== "string") walk(c, name);
  };
  walk(root, "");
  return out;
}

/** The host's notes, one fact per documentation entry, sequenced per language. */
export function descriptionFactsOf(host: XmlElement, subjectKey: string, counters: OefCounters): readonly OefDescriptionFact[] {
  return Object.freeze(oefChildren(host, "documentation").map((node) => {
    const lang = langOf(node), seq = nextSeq(counters, `${subjectKey}|description|${lang ?? ""}`);
    return Object.freeze(lang === undefined ? { text: oefText(node), seq } : { text: oefText(node), lang, seq });
  }));
}

/** PascalCase exchange type names read as the pivot's kebab profile names. */
export const oefPivotTypeName = (raw: string): string => raw.replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Z]+)([A-Z][a-z])/g, "$1-$2").toLowerCase();
export const oefModelRefs = (): readonly string[] => Object.freeze(["model", "0"]); export const oefElementRefs = (type: string, n: number): readonly string[] => Object.freeze(["element", oefPivotTypeName(type), String(n)]);
export const oefRelationshipRefs = (type: string, src: readonly string[], tgt: readonly string[], n: number): readonly string[] => Object.freeze(["relationship", oefPivotTypeName(type), ...src, ...tgt, String(n)]); export const oefDiagramRefs = (viewpoint: string | undefined, n: number): readonly string[] => Object.freeze(["diagram", viewpoint ?? "", String(n)]);
export const oefNodeRefs = (diagram: readonly string[], element: readonly string[], n: number): readonly string[] => Object.freeze(["node", ...diagram, ...element, String(n)]); export const oefConnectionRefs = (diagram: readonly string[], rel: readonly string[], src: readonly string[], tgt: readonly string[], n: number): readonly string[] => Object.freeze(["connection", ...diagram, ...rel, ...src, ...tgt, String(n)]);
/** The pivot key a subject's refs recompute: domain-separated from the
 * derived source identifier, so a key never equals a tool identifier. */
export const oefPivotKeyOf = (kind: string, refs: readonly string[]): string => `${kind}:${deriveSourceId("exchange-3.1" as SparxBindingDialect, ["pivot", kind, ...refs])}`;
export const oefNamesOf = (node: XmlElement, subject: string, diagnostics: CodecDiagnostic[]): readonly OefNameFact[] => {
  const nodes = oefChildren(node, "name");
  if (nodes.length > 1) diagnostics.push(invalid(`${subject}.name`, "at most one name is admitted per subject"));
  return Object.freeze(nodes.map((n, seq) => { const lang = langOf(n); return Object.freeze({ subject, text: oefText(n), seq, ...(lang === undefined ? {} : { lang }) }); }));
};
export const oefNumOf = (node: XmlElement, name: string, path: string, diagnostics: CodecDiagnostic[]): number => { const raw = oefAttr(node, name), n = raw === undefined ? Number.NaN : Number(raw); if (!Number.isFinite(n)) diagnostics.push(invalid(`${path}/@${name}`, `${name} is a finite number`)); return Object.is(n, -0) ? 0 : n; };
/** Every value one host's properties carry. A property naming neither a key
 * nor a declared definition refuses by name (A-O2's rule), never drops. */
export function propertyFactsOf(host: XmlElement, definitions: ReadonlyMap<string, OefDefinition>, subjectKey: string, counters: OefCounters, diagnostics: CodecDiagnostic[]): readonly OefPropertyFact[] {
  const out: OefPropertyFact[] = [];
  for (const props of oefChildren(host, "properties")) for (const node of oefChildren(props, "property")) {
    const ref = plainAttr(node, "propertyDefinitionRef"), definition = ref === undefined ? undefined : definitions.get(ref);
    const key = plainAttr(node, "key") ?? definition?.name;
    if (key === undefined) { diagnostics.push(invalid(`${subjectKey}.property`, "a property names a key or a declared property definition")); continue; }
    const values: { readonly text: string; readonly lang?: string }[] = [];
    const inline = plainAttr(node, "value"), propLang = langOf(node);
    if (inline !== undefined) values.push(propLang === undefined ? { text: inline } : { text: inline, lang: propLang });
    for (const value of oefChildren(node, "value")) { const lang = langOf(value) ?? propLang; values.push(lang === undefined ? { text: oefText(value) } : { text: oefText(value), lang }); }
    for (const value of values) {
      const seq = nextSeq(counters, `${subjectKey}|${ref ?? key}|${value.lang ?? ""}`);
      out.push(Object.freeze({ key, text: value.text, seq, ...(value.lang === undefined ? {} : { lang: value.lang }), ...(ref === undefined ? {} : { definitionRef: ref }), ...(definition === undefined ? {} : { valueKind: definition.type }) }));
    }
  }
  return Object.freeze(out);
}
