// engram.sparx-bridge/0.1 — the closed OEF inventory and its pins (lot O2).
// Design: PLAN-sparx-codec-lots-wonder.r2 §3.1 and ERRATUM-PLAN-sparx-r2.1 E2,
// with the metadata rows of NOTE-metadata-hover-r2 §5 row A-O2 and
// ERRATUM-metadata-hover-r3 E3. The inventory enumerates the exchange format's
// constructs, not its type vocabulary: `xsi:type` is one construct whose value
// domain the pinned schema validates, because enumerating a licensed vocabulary
// is neither in this tree nor in this lot. Closure is two levels: every element
// name the codec reads is listed, and every attribute is listed for the element
// that carries it (`xml:lang` is the one attribute the format allows anywhere a
// language tag is allowed, so it is listed once).
//
// Handling is one of three for every construct — projected to the pivot, kept as
// a typed property, or kept as a hash-pinned document extension (§3.1). No entry
// is handling `refused`: refusal belongs to content the inventory does not name,
// never to a construct the inventory admits, and `coverageFaults` reports a
// refused in-scope construct as a fault.
//
// Pins, three of them (§3.1): the exact pinned version string, the digest of the
// schema as obtained, and the digest of the inventory itself. The inventory
// digest is a real SHA-256 over the table below, frozen as a literal, so a
// silent edit of the table fails `oef-inventory.test.ts` until the pin is
// re-recorded. The schema digest is an acquisition-time slot: this host holds
// neither the schema nor a network, so its value is null and the standing below
// can only be `draft` — an unmeasured, blank or placeholder pin never freezes
// the inventory and no completeness claim may rest on it. The reconciliation
// record is validated here and never authored here: a self-authored inventory
// proves nothing about itself (§0, no self-certification).
import { digestOfPreimage } from "../../ontology-guardian/canonical.js";
import { isRecord } from "../check-internal.js";

export const OEF_INVENTORY_FORMAT = "engram.oef-inventory/0.1" as const;
/** The exchange dialect this inventory freezes (erratum E2 declared target). */
export const OEF_INVENTORY_NAMESPACE = "http://www.opengroup.org/xsd/archimate/3.0/" as const, OEF_INVENTORY_SCHEMA_VERSION = "3.1" as const;

export type OefPart = "model" | "view"; export type OefHandling = "projected" | "typed-property" | "extension"; export type OefForm = "element" | "attribute" | "property" | "extension";
export interface OefInventoryEntry { readonly id: string; readonly part: OefPart; readonly form: OefForm; readonly construct: string; readonly handling: OefHandling; readonly target: string; readonly repeats?: true }
/** One admitted construct as observed in a file: its entry, its route and the
 * value the route carries. `seq` ranks repeated values of one definition or
 * language in source order (erratum E1), never across languages. */
export interface OefObservation { readonly entry: string; readonly target: string; readonly handling: OefHandling; readonly text?: string; readonly lang?: string; readonly definitionRef?: string; readonly valueKind?: string; readonly seq?: number }
export interface OefInventoryPins { readonly format: typeof OEF_INVENTORY_FORMAT; readonly namespace: string; readonly schemaVersion: string; readonly schemaDigest: { readonly algorithm: "sha256"; readonly value: string | null }; readonly inventoryDigest: string }
export type InventoryStanding = { readonly status: "frozen" } | { readonly status: "draft"; readonly faults: readonly string[] };

const E = (id: string, part: OefPart, form: OefForm, construct: string, handling: OefHandling, target: string, repeats?: true): OefInventoryEntry =>
  Object.freeze(repeats === true ? { id, part, form, construct, handling, target, repeats } : { id, part, form, construct, handling, target });

/** The closed inventory: every construct the codec reads, and its one route. */
export const OEF_INVENTORY: readonly OefInventoryEntry[] = Object.freeze([
  E("oef-model", "model", "element", "model", "projected", "document"),
  E("oef-model-identifier", "model", "attribute", "model/@identifier", "projected", "document.id"),
  E("oef-model-version", "model", "attribute", "model/@version", "typed-property", "document.version"),
  E("oef-name", "model", "element", "name", "projected", "name"),
  E("oef-lang", "model", "attribute", "@xml:lang", "projected", "text.lang"),
  E("oef-documentation", "model", "element", "documentation", "projected", "description", true),
  E("oef-properties", "model", "element", "properties", "typed-property", "properties"),
  E("oef-property", "model", "element", "property", "typed-property", "taggedValues", true),
  E("oef-property-key", "model", "attribute", "property/@key", "typed-property", "taggedValues#key"),
  E("oef-property-ref", "model", "attribute", "property/@propertyDefinitionRef", "typed-property", "taggedValues#definitionRef"),
  E("oef-property-inline", "model", "attribute", "property/@value", "typed-property", "taggedValues#value"),
  E("oef-value", "model", "element", "value", "typed-property", "taggedValues#value", true),
  E("oef-property-definitions", "model", "element", "propertyDefinitions", "typed-property", "propertyDefinitions"),
  E("oef-property-definition", "model", "element", "propertyDefinition", "typed-property", "propertyDefinitions", true),
  E("oef-property-definition-id", "model", "attribute", "propertyDefinition/@identifier", "typed-property", "taggedValues#definitionRef"),
  E("oef-property-definition-type", "model", "attribute", "propertyDefinition/@type", "typed-property", "taggedValues#valueKind"),
  E("oef-element", "model", "element", "element", "projected", "elements", true),
  E("oef-element-identifier", "model", "attribute", "element/@identifier", "projected", "elements#id"),
  E("oef-element-type", "model", "attribute", "element/@type", "projected", "elements#type"),
  E("oef-relationship", "model", "element", "relationship", "projected", "relations", true),
  E("oef-relationship-identifier", "model", "attribute", "relationship/@identifier", "projected", "relations#id"),
  E("oef-relationship-type", "model", "attribute", "relationship/@type", "projected", "relations#type"),
  E("oef-relationship-source", "model", "attribute", "relationship/@source", "projected", "relations#from"),
  E("oef-relationship-target", "model", "attribute", "relationship/@target", "projected", "relations#to"),
  E("oef-relationship-access", "model", "attribute", "relationship/@accessType", "projected", "relations#accessType"),
  E("oef-extension", "model", "extension", "extension", "extension", "document.extensions"),
  E("oef-alias", "model", "property", "alias", "projected", "alias"),
  E("oef-stereotype", "model", "property", "stereotype", "projected", "stereotype"),
  E("oef-status", "model", "property", "status", "projected", "status"),
  E("oef-version", "model", "property", "version", "projected", "version"),
  E("oef-phase", "model", "property", "phase", "projected", "phase"),
  E("oef-author", "model", "property", "author", "projected", "author"),
  E("oef-created", "model", "property", "created", "projected", "created"),
  E("oef-modified", "model", "property", "modified", "projected", "modified"),
  E("oef-keywords", "model", "property", "keyword", "projected", "keywords"),
  E("oef-documents", "model", "property", "document", "projected", "documents"),
  E("oef-constraints", "model", "property", "constraint", "projected", "constraints"),
  E("oef-requirements", "model", "property", "requirement", "projected", "constraints"),
  E("oef-diagram", "view", "element", "diagram", "projected", "views"),
  E("oef-diagram-identifier", "view", "attribute", "diagram/@identifier", "projected", "views#id"),
  E("oef-diagram-viewpoint", "view", "attribute", "diagram/@viewpoint", "projected", "views#viewpoint"),
  E("oef-node", "view", "element", "node", "projected", "occurrences", true),
  E("oef-node-identifier", "view", "attribute", "node/@identifier", "projected", "occurrences#occurrence"),
  E("oef-node-ref", "view", "attribute", "node/@elementRef", "projected", "occurrences#entity"),
  E("oef-connection", "view", "element", "connection", "projected", "edges", true),
  E("oef-connection-identifier", "view", "attribute", "connection/@identifier", "projected", "edges#occurrence"),
  E("oef-connection-ref", "view", "attribute", "connection/@relationshipRef", "projected", "edges#relation"),
  E("oef-connection-source", "view", "attribute", "connection/@source", "projected", "edges#from"),
  E("oef-connection-target", "view", "attribute", "connection/@target", "projected", "edges#to"),
  E("oef-style", "view", "element", "style", "typed-property", "geometry.style"),
  E("oef-style-fill", "view", "attribute", "style/@fillColor", "typed-property", "geometry.style.fillColor"),
  E("oef-bounds", "view", "element", "bounds", "projected", "placement.box"),
  E("oef-bounds-x", "view", "attribute", "bounds/@x", "projected", "placement.box.x"),
  E("oef-bounds-y", "view", "attribute", "bounds/@y", "projected", "placement.box.y"),
  E("oef-bounds-width", "view", "attribute", "bounds/@width", "projected", "placement.box.width"),
  E("oef-bounds-height", "view", "attribute", "bounds/@height", "projected", "placement.box.height"),
  E("oef-bendpoint", "view", "element", "bendpoint", "projected", "placement.waypoints", true),
  E("oef-bendpoint-x", "view", "attribute", "bendpoint/@x", "projected", "placement.waypoints.x"),
  E("oef-bendpoint-y", "view", "attribute", "bendpoint/@y", "projected", "placement.waypoints.y"),
]);

const BY_KEY = new Map(OEF_INVENTORY.map((one) => [`${one.form}:${one.construct}`, one] as const));
/** The entry a construct names, or `undefined` for content outside the closed
 * inventory. Attributes are addressed as `<element>/@<attribute>`. */
export function entryFor(form: OefForm, construct: string): OefInventoryEntry | undefined { return BY_KEY.get(`${form}:${construct}`); }
/** SHA-256 over the inventory table's RFC 8785 canonical bytes. */
export function inventoryDigestOf(entries: readonly OefInventoryEntry[]): string { return digestOfPreimage([OEF_INVENTORY_FORMAT, entries.map((one) => [one.id, one.part, one.form, one.construct, one.handling, one.target])]); }
export const OEF_INVENTORY_PINS: OefInventoryPins = Object.freeze({
  format: OEF_INVENTORY_FORMAT, namespace: OEF_INVENTORY_NAMESPACE, schemaVersion: OEF_INVENTORY_SCHEMA_VERSION, schemaDigest: Object.freeze({ algorithm: "sha256", value: null }),
  inventoryDigest: "75314652a1c0dfedb45a3dc5e5c84ed780fad9cb10594052059b70fa07a0bf83",
});

const DIGEST = /^[0-9a-f]{64}$/, PLACEHOLDER = /unset|unmeasured|placeholder|todo|tbd|unknown|xxx/i, REPEATED = /^(.)\1*$/;
function digestFaults(field: string, value: string | null): readonly string[] {
  if (value === null) return [`unmeasured:${field}`];
  const trimmed = value.trim();
  return trimmed === "" ? [`blank:${field}`] : PLACEHOLDER.test(trimmed) || !DIGEST.test(trimmed) || REPEATED.test(trimmed) ? [`placeholder:${field}`] : [];
}
function pinFaults(pins: OefInventoryPins): readonly string[] {
  const faults = [...digestFaults("schemaDigest", pins.schemaDigest?.value ?? null)], format = digestFaults("inventoryDigest", pins.inventoryDigest ?? null);
  faults.push(...(format.length > 0 || pins.inventoryDigest === inventoryDigestOf(OEF_INVENTORY) ? format : ["mismatch:inventoryDigest"]));
  return faults;
}
const count = (value: unknown): value is number => typeof value === "number" && Number.isInteger(value) && value >= 0;
/** The independent reconciliation record is validated, never authored: zero
 * missing, zero extra, equal counts and the pins it reconciled against. */
function reconciliationFaults(pins: OefInventoryPins, record: unknown): readonly string[] {
  if (record === undefined || record === null) return ["absent:reconciliation"];
  if (!isRecord(record)) return ["shape:reconciliation"];
  const reconciled = record.pins, { schemaConstructs, inventory, missing, extra, outcome } = record;
  if (!isRecord(reconciled) || record.format !== OEF_INVENTORY_FORMAT || !count(schemaConstructs) || !count(inventory) || !count(missing) || !count(extra) || (outcome !== "pass" && outcome !== "fail")) return ["shape:reconciliation"];
  const faults: string[] = [];
  if (outcome !== "pass") faults.push("outcome:reconciliation");
  if (missing !== 0) faults.push("missing:reconciliation");
  if (extra !== 0) faults.push("extra:reconciliation");
  if (schemaConstructs !== inventory || inventory !== OEF_INVENTORY.length) faults.push("count:reconciliation");
  if (reconciled.namespace !== pins.namespace || reconciled.schemaVersion !== pins.schemaVersion || reconciled.inventoryDigest !== pins.inventoryDigest || reconciled.schemaDigest !== pins.schemaDigest.value) faults.push("pins:reconciliation");
  return faults;
}
/** Frozen only when every pin is real and the reconciliation record closes; a
 * draft is the honest state and O5 asserts no coverage claim on one (§3.1). */
export function inventoryStanding(pins: OefInventoryPins, record: unknown): InventoryStanding {
  const faults = [...pinFaults(pins), ...reconciliationFaults(pins, record)];
  return faults.length === 0 ? Object.freeze({ status: "frozen" as const }) : Object.freeze({ status: "draft" as const, faults: Object.freeze(faults) });
}
/** Per-construct proof: one import discriminator per entry. A construct left
 * uncovered, refused in scope, declared twice, or a case with no entry is a
 * fault named by id, so deleting any single case fails by name (§3.1). */
export function coverageFaults(entries: readonly OefInventoryEntry[], cases: readonly string[]): readonly string[] {
  const faults: string[] = [], declared = new Set<string>(), covered = new Set(cases);
  for (const one of entries) {
    if (declared.has(one.id)) { faults.push(`duplicate:${one.id}`); continue; }
    declared.add(one.id);
    if (one.handling !== "projected" && one.handling !== "typed-property" && one.handling !== "extension") faults.push(`refused-in-scope:${one.id}`);
    if (!covered.has(one.id)) faults.push(`uncovered:${one.id}`);
  }
  for (const id of cases) if (!declared.has(id)) faults.push(`extra:${id}`);
  return faults;
}
