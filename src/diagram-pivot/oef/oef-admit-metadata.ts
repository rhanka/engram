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
import { METADATA_FIELDS, type PivotMetadataStatus } from "../metadata-fields.js";
import type { XmlElement } from "../xml-read.js";
import { entryFor } from "./oef-inventory.js";
import type { OefInventoryEntry, OefObservation } from "./oef-inventory.js";

const XML = "http://www.w3.org/XML/1998/namespace";
/** The frozen route of one source key to one facet field (erratum E3). */
export const OEF_FIELD_ROUTES: Readonly<Record<string, string>> = Object.freeze({
  alias: "alias", stereotype: "stereotype", status: "status", version: "version", phase: "phase",
  author: "author", created: "created", modified: "modified", keyword: "keywords",
  document: "documents", constraint: "constraints", requirement: "constraints",
});
/** The closed lifecycle enum of the facet: a tool status outside it is kept as
 * a tagged value under its original key, never coerced (§1). */
export const OEF_STATUSES: readonly PivotMetadataStatus[] = Object.freeze(["draft", "proposed", "approved", "active", "deprecated", "retired"]);

const METADATA_NAMES: readonly string[] = METADATA_FIELDS;
export interface OefDefinition { readonly name: string; readonly type: string }
/** Ranks repeated values of one definition or language, in source order. */
export type OefCounters = Map<string, number>;
export const isMetadataField = (name: string): boolean => METADATA_NAMES.includes(name);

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
export function documentationObservations(node: XmlElement, subject: string, counters: OefCounters): readonly OefObservation[] {
  const entry = entryFor("element", "documentation");
  if (!entry) return Object.freeze([]);
  const text = textOf(node), lang = langOf(node), seq = nextSeq(counters, `${subject}|description|${lang ?? ""}`);
  const out: OefObservation[] = [observation(entry, lang === undefined ? { text, seq } : { text, lang, seq })];
  const langEntry = lang === undefined ? undefined : entryFor("attribute", "@xml:lang");
  if (langEntry) out.push(observation(langEntry, { text: lang }));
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
  const route = OEF_FIELD_ROUTES[key];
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
  node: XmlElement,
  definitions: ReadonlyMap<string, OefDefinition>,
  strict: boolean,
  subject: string,
  counters: OefCounters,
  diagnostics: CodecDiagnostic[],
): readonly OefObservation[] {
  const out: OefObservation[] = [];
  for (const name of ["key", "propertyDefinitionRef", "value"] as const) {
    const value = attributeOf(node, name), entry = entryFor("attribute", `property/@${name}`);
    if (value !== undefined && entry) out.push(observation(entry, { text: value }));
  }
  const ref = attributeOf(node, "propertyDefinitionRef");
  const definition = ref === undefined ? undefined : definitions.get(ref);
  const key = attributeOf(node, "key") ?? definition?.name;
  const values: { readonly text: string; readonly lang?: string }[] = [];
  const inline = attributeOf(node, "value");
  if (inline !== undefined) values.push({ text: inline });
  for (const child of elements(node)) {
    if (local(child.name) !== "value") continue;
    const text = textOf(child), lang = langOf(child);
    const valueEntry = entryFor("element", "value"), langEntry = entryFor("attribute", "@xml:lang");
    if (valueEntry) out.push(observation(valueEntry, lang === undefined ? { text } : { text, lang }));
    if (lang !== undefined && langEntry) out.push(observation(langEntry, { text: lang }));
    values.push(lang === undefined ? { text } : { text, lang });
  }
  for (const value of values) {
    const entry = targetEntry(key, value.text, strict, diagnostics);
    if (!entry) continue;
    const seq = nextSeq(counters, `${subject}|${ref ?? key}|${value.lang ?? ""}`);
    out.push(observation(entry, {
      text: value.text, seq,
      ...(value.lang === undefined ? {} : { lang: value.lang }),
      ...(ref === undefined ? {} : { definitionRef: ref }),
      ...(definition === undefined ? {} : { valueKind: definition.type }),
    }));
  }
  return Object.freeze(out);
}
