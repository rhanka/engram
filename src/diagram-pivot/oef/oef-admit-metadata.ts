// engram.sparx-bridge/0.1 — the exchange file's metadata rows (A-O2, admission).
// Design: NOTE-metadata-hover-r2 §5 row A-O2 and ERRATUM-metadata-hover-r3 E1
// and E3, admitted by lot O2. One row per source construct, each naming its
// facet target or its refusal: notes keep every language in source order, a
// definition-typed property keeps `definitionRef`, `valueKind`, `lang` and its
// own `seq`, a status outside the closed enum is never forced into it and falls
// to `taggedValues` under its original key, and an unmapped key is kept
// verbatim in lax mode and refused by name in strict mode. Nothing is dropped
// and nothing is merged here: merging, promotion and conflict are MH2's, and
// export proof is O4's.
import type { CodecDiagnostic } from "../port.js";
import { invalid } from "../check-internal.js";
import { isReservedTagName } from "../sparx-carrier-tags.js";
import type { PivotMetadataStatus } from "../metadata-fields.js";
import type { XmlElement } from "../xml-read.js";
import { OEF_FIELD_ROUTES, OEF_STATUSES } from "./oef-admit-tables.js";
import { OEF_NAMESPACE } from "./oef-detect.js";
import { entryFor } from "./oef-inventory.js";
import type { OefInventoryEntry, OefObservation } from "./oef-inventory.js";

export { OEF_FIELD_ROUTES, OEF_STATUSES, isMetadataField } from "./oef-admit-tables.js";
const XML = "http://www.w3.org/XML/1998/namespace", XMLNS = "http://www.w3.org/2000/xmlns/";
export interface OefDefinition { readonly name: string; readonly type: string }
/** Ranks repeated values of one definition or language, in source order. */
export type OefCounters = Map<string, number>;

const local = (name: string): string => name.slice(name.indexOf(":") + 1);
const elements = (node: XmlElement): readonly XmlElement[] => node.children.filter((child): child is XmlElement => typeof child !== "string");
const textOf = (node: XmlElement): string => node.children.filter((child): child is string => typeof child === "string").join("");
const attributeOf = (node: XmlElement, name: string): string | undefined =>
  node.attributes.find((one) => one.namespaceURI === null && local(one.name) === name)?.value;
const langOf = (node: XmlElement): string | undefined =>
  node.attributes.find((one) => one.namespaceURI === XML && local(one.name) === "lang")?.value;
function observation(entry: OefInventoryEntry, extra: Omit<OefObservation, "entry" | "target" | "handling">): OefObservation {
  return Object.freeze({ entry: entry.id, target: entry.target, handling: entry.handling, ...extra });
}
function nextSeq(counters: OefCounters, key: string): number {
  const at = counters.get(key) ?? 0;
  counters.set(key, at + 1);
  return at;
}

/** The row a documented note reaches: `description[{lang, text}]`, one entry per
 * language and per sequence, plus the language tag the format attaches to it. */
export function documentationObservations(node: XmlElement, subject: string, counters: OefCounters, diagnostics: CodecDiagnostic[]): readonly OefObservation[] {
  const entry = entryFor("element", "documentation");
  if (!entry) return Object.freeze([]);
  for (const attribute of node.attributes) if (attribute.namespaceURI !== XMLNS && !(attribute.namespaceURI === XML && local(attribute.name) === "lang")) diagnostics.push(invalid(`documentation/@${attribute.name}`, `attribute outside the inventory on documentation: ${attribute.name}`));
  for (const child of elements(node)) diagnostics.push(invalid(`documentation/${child.name}`, `documentation carries text only; found ${child.name}`));
  const text = textOf(node), lang = langOf(node), seq = nextSeq(counters, `${subject}|description|${lang ?? ""}`);
  const out: OefObservation[] = [observation(entry, lang === undefined ? { text, seq, subject } : { text, lang, seq, subject })];
  const langEntry = lang === undefined ? undefined : entryFor("attribute", "@xml:lang");
  if (langEntry) out.push(observation(langEntry, { text: lang, subject }));
  return Object.freeze(out);
}

/** The entry a property's value reaches, or `undefined` with the refusal named:
 * a key the frozen routes do not carry is `taggedValues` in lax mode and
 * `codec-metadata-tagged-unmapped` under its own name in strict mode. */
function targetEntry(key: string | undefined, text: string, strict: boolean, diagnostics: CodecDiagnostic[]): OefInventoryEntry | undefined {
  if (key === undefined) {
    diagnostics.push(invalid("tags", "a property names a key or a declared property definition"));
    return undefined;
  }
  if (isReservedTagName(key.trim())) return entryFor("element", "property"); // M2: the carrier owns these names, mapped in strict mode too
  const route = Object.hasOwn(OEF_FIELD_ROUTES, key) ? OEF_FIELD_ROUTES[key] : undefined;
  if (route === undefined) {
    if (strict) diagnostics.push({ kind: "refused", code: "codec-metadata-tagged-unmapped", path: `tags.${key}`, message: `unmapped tagged value refused in strict mode: ${key}` });
    return strict ? undefined : entryFor("element", "property");
  }
  if (key === "status" && !OEF_STATUSES.includes(text as PivotMetadataStatus)) return entryFor("element", "property");
  const entry = entryFor("property", key);
  if (entry && entry.target === route) return entry;
  diagnostics.push(invalid(`tags.${key}`, `the frozen route of ${key} disagrees with the inventory row`));
  return undefined;
}

/** Every row one property carries: its own attributes and value children are
 * admitted as constructs, and each value reaches the route its key names. */
export function propertyObservations(
  node: XmlElement, definitions: ReadonlyMap<string, OefDefinition>, strict: boolean, subject: string, counters: OefCounters, diagnostics: CodecDiagnostic[],
): readonly OefObservation[] {
  const out: OefObservation[] = [];
  for (const attribute of node.attributes) { const allowed = attribute.namespaceURI === XMLNS || (attribute.namespaceURI === XML && local(attribute.name) === "lang") || (attribute.namespaceURI === null && ["key", "propertyDefinitionRef", "value"].includes(local(attribute.name))); if (!allowed) diagnostics.push(invalid(`property/@${attribute.name}`, `attribute outside the inventory on property: ${attribute.name}`)); }
  if (textOf(node).trim() !== "") diagnostics.push(invalid("property", "a property carries its value in a value attribute or value children, not in bare text"));
  for (const name of ["key", "propertyDefinitionRef", "value"] as const) {
    const value = attributeOf(node, name), entry = entryFor("attribute", `property/@${name}`);
    if (value !== undefined && entry) out.push(observation(entry, { text: value }));
  }
  const propLang = langOf(node), langEntry = entryFor("attribute", "@xml:lang");
  if (propLang !== undefined && langEntry) out.push(observation(langEntry, { text: propLang, subject }));
  const ref = attributeOf(node, "propertyDefinitionRef"), definition = ref === undefined ? undefined : definitions.get(ref);
  if (ref !== undefined && definition === undefined) diagnostics.push(invalid("property/@propertyDefinitionRef", `undeclared propertyDefinitionRef: ${ref}`));
  const key = attributeOf(node, "key") ?? definition?.name;
  const values: { readonly text: string; readonly lang?: string }[] = [];
  const inline = attributeOf(node, "value");
  if (inline !== undefined) values.push(propLang === undefined ? { text: inline } : { text: inline, lang: propLang });
  for (const child of elements(node)) {
    if (child.namespaceURI !== OEF_NAMESPACE || local(child.name) !== "value") { diagnostics.push(invalid(`property/${child.name}`, `only a value child is admitted on property; found ${child.name}`)); continue; }
    for (const attribute of child.attributes) if (attribute.namespaceURI !== XMLNS && !(attribute.namespaceURI === XML && local(attribute.name) === "lang")) diagnostics.push(invalid(`value/@${attribute.name}`, `attribute outside the inventory on value: ${attribute.name}`));
    for (const grandchild of elements(child)) diagnostics.push(invalid(`value/${grandchild.name}`, `value carries text only; found ${grandchild.name}`));
    const text = textOf(child), ownLang = langOf(child), lang = ownLang ?? propLang, valueEntry = entryFor("element", "value");
    if (valueEntry) out.push(observation(valueEntry, lang === undefined ? { text } : { text, lang }));
    if (ownLang !== undefined && langEntry) out.push(observation(langEntry, { text: ownLang, subject }));
    values.push(lang === undefined ? { text } : { text, lang });
  }
  if (values.length === 0) { if (key === undefined) targetEntry(key, "", strict, diagnostics); diagnostics.push(invalid("property", "a property carries at least one value")); }
  for (const value of values) {
    const entry = targetEntry(key, value.text, strict, diagnostics);
    if (!entry) continue;
    const seq = nextSeq(counters, `${subject}|${ref ?? key}|${value.lang ?? ""}`);
    out.push(observation(entry, {
      text: value.text, seq, subject, ...(key === undefined ? {} : { key }), ...(value.lang === undefined ? {} : { lang: value.lang }),
      ...(ref === undefined ? {} : { definitionRef: ref }), ...(definition === undefined ? {} : { valueKind: definition.type }),
    }));
  }
  return Object.freeze(out);
}
